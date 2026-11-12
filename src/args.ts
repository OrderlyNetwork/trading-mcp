import type { NetworkName } from './config.js';
import type { SchemaArg, SchemaCommand } from './types.js';
import {
  argParamName,
  isBooleanArg,
  isEnumArg,
  isVariadicArg,
  positionalArgs,
} from './cli/schema.js';

export interface BuildArgvOptions {
  network: NetworkName;
}

export type BuildArgvResult =
  | { argv: string[] }
  | { error: string };

/**
 * The CLI validates a few conditional requirements itself; these are the only
 * required-argument overrides the manifest cannot express.
 */
const REQUIRED_OVERRIDES: Record<string, readonly string[]> = {
  'order-place': ['symbol', 'side', 'quantity'],
  leverage: ['symbol', 'value'],
  'broker-status': ['address'],
  'wallet-show': ['address'],
  // Interactively the CLI prompts; the MCP must never spawn a prompt.
  'wallet-register': ['broker_id', 'address'],
  'wallet-add-key': ['address'],
};

/** Required argument parameter names, including CLI quirks the manifest misses. */
export function requiredParams(cmd: SchemaCommand): string[] {
  const required = new Set(
    cmd.args.filter((arg) => arg.required).map((arg) => argParamName(arg))
  );
  for (const extra of REQUIRED_OVERRIDES[cmd.path] ?? []) required.add(extra);
  return [...required];
}

function hasValue(
  provided: Map<string, unknown>,
  ...names: string[]
): boolean {
  return names.some((name) => {
    const value = provided.get(name);
    return value !== undefined && value !== null && value !== '';
  });
}

/**
 * Conditional requirements the CLI enforces but the manifest cannot express.
 * Validating here keeps malformed calls from spawning a process and gives the
 * caller a precise message instead of the CLI's generic usage error.
 */
function conditionalError(
  cmd: SchemaCommand,
  provided: Map<string, unknown>
): string | null {
  switch (cmd.path) {
    case 'order-edit':
      return hasValue(provided, 'price', 'quantity')
        ? null
        : 'Argument "order-edit" requires price and/or quantity.';
    case 'algo-order-edit':
      return hasValue(
        provided,
        'price',
        'quantity',
        'trigger_price',
        'callback_rate'
      )
        ? null
        : 'Argument "algo-order-edit" requires at least one of price, quantity, trigger_price or callback_rate.';
    case 'order-get':
      return hasValue(provided, 'order_id', 'client_order_id')
        ? null
        : 'Argument "order-get" requires order_id or client_order_id.';
    case 'algo-order-place': {
      const raw = provided.get('algo_type') ?? provided.get('algoType');
      const algoType =
        typeof raw === 'string' ? raw.toUpperCase() : '';
      if (algoType === 'STOP' || algoType === 'BRACKET') {
        if (!hasValue(provided, 'trigger_price')) {
          return `Argument "trigger_price" is required for ${algoType} algo orders.`;
        }
      }
      if (algoType === 'TP_SL' || algoType === 'POSITIONAL_TP_SL' || algoType === 'BRACKET') {
        if (!hasValue(provided, 'tp_trigger_price', 'sl_trigger_price')) {
          return `Argument "${algoType}" requires tp_trigger_price and/or sl_trigger_price.`;
        }
      }
      if (algoType === 'TRAILING_STOP') {
        if (!hasValue(provided, 'callback_rate')) {
          return 'Argument "callback_rate" is required for TRAILING_STOP algo orders.';
        }
        const rawRate = provided.get('callback_rate');
        const rate = Number(rawRate);
        if (!Number.isFinite(rate) || rate <= 0) {
          return 'Argument "callback_rate" must be a number for TRAILING_STOP.';
        }
        const valid = (rate >= 1 && rate <= 15) || (rate >= 0.01 && rate <= 0.15);
        if (!valid) {
          return 'Argument "callback_rate" must be 1-15 (percent) or 0.01-0.15 (decimal) for TRAILING_STOP.';
        }
      }
      return null;
    }
    default:
      return null;
  }
}

interface Binding {
  arg: SchemaArg;
  param: string;
}

function bindingsFor(cmd: SchemaCommand): Map<string, Binding> {
  const bindings = new Map<string, Binding>();
  for (const arg of cmd.args) {
    const param = argParamName(arg);
    const binding: Binding = { arg, param };
    const aliases = new Set<string>([
      param,
      arg.name.replace(/-/g, '_'),
      arg.valueName?.replace(/-/g, '_') ?? param,
    ]);
    for (const alias of aliases) {
      if (!bindings.has(alias)) bindings.set(alias, binding);
    }
  }
  return bindings;
}

function isBooleanLike(value: unknown): boolean {
  return (
    typeof value === 'boolean' ||
    value === 1 ||
    value === 0 ||
    (typeof value === 'string' &&
      ['true', 'false', '1', '0'].includes(value.toLowerCase()))
  );
}

function coerceBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 1 || value === '1' || value === 'true') return true;
  if (value === 0 || value === '0' || value === 'false') return false;
  return null;
}

/** Enum values exposed by the MCP, including CLI short forms and exclusions. */
const ENUM_OVERRIDES: Record<string, Record<string, readonly string[]>> = {
  'order-place': {
    side: ['BUY', 'SELL', 'BID', 'ASK'],
    type: ['LIMIT', 'MARKET', 'IOC', 'FOK', 'POST_ONLY'],
  },
  // The CLI manifest reuses the BID/ASK side short forms here, but they are
  // not order types. Only expose values the filter actually accepts.
  'order-list': {
    order_type: ['LIMIT', 'MARKET', 'IOC', 'FOK', 'POST_ONLY'],
  },
  // Free-form in the manifest, but the MCP only ever grants these two: an
  // `asset` key can withdraw funds. Enforced in buildArgv as well.
  'wallet-add-key': {
    scope: ['read', 'trading'],
  },
};

export function enumValuesFor(
  cmdPath: string,
  arg: SchemaArg
): readonly string[] {
  return ENUM_OVERRIDES[cmdPath]?.[argParamName(arg)] ?? arg.possibleValues;
}

/** Parameters that must be strictly positive when numeric. */
const POSITIVE_PARAMS: ReadonlySet<string> = new Set([
  'quantity',
  'price',
  'value',
  'depth',
  'size',
  'shares',
  'amount',
  'trigger_price',
  'callback_rate',
  'tp_trigger_price',
  'tp_price',
  'sl_trigger_price',
  'sl_price',
  'chain_id',
]);

interface ValidationContext {
  cmdPath: string;
  algoType?: string;
}

/**
 * POSITIONAL_TP_SL is a positional take-profit/stop-loss: the CLI requires
 * quantity to be exactly 0 because the position size is resolved at trigger
 * time.
 */
function isZeroQuantityAlgo(ctx: ValidationContext): boolean {
  return ctx.cmdPath === 'algo-order-place' && ctx.algoType === 'POSITIONAL_TP_SL';
}

function numericError(
  param: string,
  value: unknown,
  ctx: ValidationContext
): string | null {
  if (!POSITIVE_PARAMS.has(param)) return null;
  let number: number;
  if (typeof value === 'number') number = value;
  else if (typeof value === 'string' && value.trim() !== '') number = Number(value);
  else return null;
  if (!Number.isFinite(number)) return null;
  if (param === 'quantity' && isZeroQuantityAlgo(ctx)) {
    if (number !== 0) {
      return `Argument "quantity" must be 0 for POSITIONAL_TP_SL orders (got ${JSON.stringify(
        value
      )}); the position size is resolved when the order triggers.`;
    }
    return null;
  }
  if (number <= 0) {
    return `Argument "${param}" must be a positive number (got ${JSON.stringify(
      value
    )}).`;
  }
  if (param === 'size' && number > 1000) {
    return `Argument "size" must be <= 1000 (got ${number}).`;
  }
  return null;
}

function coerceScalar(
  value: unknown,
  binding: Binding,
  ctx: ValidationContext
): string | { error: string } {
  const { arg } = binding;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return { error: `Argument "${binding.param}" must be a finite number.` };
    }
    const range = numericError(binding.param, value, ctx);
    if (range) return { error: range };
    return String(value);
  }
  if (typeof value === 'string') {
    if (isEnumArg(arg)) {
      const allowed = enumValuesFor(ctx.cmdPath, arg);
      const allUppercase = allowed.every(
        (candidate) => candidate === candidate.toUpperCase()
      );
      const candidate = allUppercase ? value.toUpperCase() : value;
      if (!allowed.includes(candidate)) {
        return {
          error: `Argument "${binding.param}" must be one of: ${allowed.join(
            ', '
          )} (got "${value}").`,
        };
      }
      return candidate;
    }
    const range = numericError(binding.param, value, ctx);
    if (range) return { error: range };
    return value;
  }
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return {
    error: `Argument "${binding.param}" must be a string or number.`,
  };
}

function usageLine(cmd: SchemaCommand): string {
  const parts = [`orderly ${cmd.path}`];
  for (const arg of positionalArgs(cmd)) {
    const name = arg.valueName ?? arg.name;
    parts.push(arg.required ? `<${name}>` : `[${name}]`);
  }
  parts.push('[options]');
  return parts.join(' ');
}

function availableParams(cmd: SchemaCommand, bindings: Map<string, Binding>): string {
  const params = new Set<string>();
  for (const binding of bindings.values()) params.add(binding.param);
  params.add('network');
  return [...params].sort().join(', ');
}

/**
 * Convert an MCP tool input into the CLI argv. Pure and fully testable: no
 * process is spawned here.
 */
export function buildArgv(
  cmd: SchemaCommand,
  input: Record<string, unknown>,
  options: BuildArgvOptions
): BuildArgvResult {
  const bindings = bindingsFor(cmd);
  const provided = new Map<string, unknown>();

  for (const [rawKey, value] of Object.entries(input)) {
    if (value === undefined || value === null) continue;
    const key = rawKey
      .trim()
      .replace(/-/g, '_')
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase();
    if (key === 'network' || key === 'dry_run') {
      provided.set(key, value);
      continue;
    }
    const binding = bindings.get(key);
    if (!binding) {
      return {
        error: `Unknown argument "${rawKey}" for "orderly ${cmd.path}". Available arguments: ${availableParams(
          cmd,
          bindings
        )}.`,
      };
    }
    if (provided.has(binding.param)) {
      return {
        error: `Argument "${binding.param}" was provided more than once.`,
      };
    }
    provided.set(binding.param, value);
  }

  // wallet-add-key: an `asset`-scoped key can withdraw funds. The MCP only
  // ever issues read/trading keys, whatever the model sends.
  if (cmd.path === 'wallet-add-key') {
    const raw = provided.get('scope');
    if (typeof raw === 'string' && raw.trim() !== '') {
      const scopes = [
        ...new Set(
          raw
            .split(',')
            .map((scope) => scope.trim().toLowerCase())
            .filter((scope) => scope.length > 0)
        ),
      ];
      const blocked = scopes.filter(
        (scope) => scope !== 'read' && scope !== 'trading'
      );
      if (blocked.length > 0) {
        return {
          error: `Argument "scope" may only contain read and/or trading through the MCP (got "${blocked.join(
            ', '
          )}"). Asset (withdrawal) scope must be granted with the orderly CLI directly.`,
        };
      }
      provided.set('scope', scopes.join(','));
    } else if (raw !== undefined && raw !== null) {
      // An empty scope would send `--scope=`; let the CLI apply its default.
      provided.delete('scope');
    }
  }

  const required = new Set(requiredParams(cmd));

  for (const name of required) {
    const value = provided.get(name);
    if (value === undefined || value === null || value === '') {
      return {
        error: `Missing required argument "${name}" for "orderly ${cmd.path}".\nUsage: ${usageLine(
          cmd
        )}\nAvailable arguments: ${availableParams(cmd, bindings)}.`,
      };
    }
  }

  // order-place has two forms: <symbol> <side> <type> <quantity> and the
  // shorter <symbol> BID|ASK <quantity> market form. Translate the short form
  // to an explicit MARKET order so the API never receives order_type=BID/ASK.
  if (cmd.path === 'order-place') {
    const side = provided.get('side');
    if (typeof side === 'string') {
      const short = side.toUpperCase();
      if (short === 'BID' || short === 'ASK') {
        if (provided.has('type')) {
          return {
            error: `Argument "type" must be omitted when side is ${short}; it is a short form for a market ${
              short === 'BID' ? 'buy' : 'sell'
            }.`,
          };
        }
        if (provided.has('price')) {
          return {
            error: `Argument "price" must be omitted when side is ${short}; it is a market order short form. Use side=BUY or SELL with type=LIMIT for a priced order.`,
          };
        }
        provided.set('side', short === 'BID' ? 'BUY' : 'SELL');
        provided.set('type', 'MARKET');
      } else if (short === 'BUY' || short === 'SELL') {
        if (!provided.has('type')) {
          return {
            error: `Missing required argument "type" for "orderly order-place". Use LIMIT, MARKET, IOC, FOK or POST_ONLY, or use side=BID/ASK for a market order.`,
          };
        }
      }
    }

    const type = provided.get('type');
    if (typeof type === 'string' && ['BID', 'ASK'].includes(type.toUpperCase())) {
      return {
        error:
          'Argument "type" must be LIMIT, MARKET, IOC, FOK or POST_ONLY. Use side=BID/ASK for the market short form.',
      };
    }
    if (typeof type === 'string') {
      const orderType = type.toUpperCase();
      if (orderType === 'MARKET') {
        if (provided.has('price')) {
          return {
            error:
              'Argument "price" must be omitted for MARKET orders; the exchange fills at the best available price.',
          };
        }
      } else if (!hasValue(provided, 'price')) {
        return {
          error: `Argument "price" is required for ${orderType} orders.`,
        };
      }
    }
  }

  const conditional = conditionalError(cmd, provided);
  if (conditional) return { error: conditional };

  const flags: string[] = [`--network=${options.network}`];
  const positionals: string[] = [];
  const seen = new Set<string>();
  const rawAlgoType = provided.get('algo_type') ?? provided.get('algoType');
  const validationContext: ValidationContext = {
    cmdPath: cmd.path,
    algoType:
      typeof rawAlgoType === 'string' ? rawAlgoType.toUpperCase() : undefined,
  };

  const emitValue = (binding: Binding, value: unknown): string | null => {
    const { arg, param } = binding;
    if (seen.has(param)) {
      return `Argument "${param}" was provided more than once.`;
    }
    seen.add(param);

    if (isBooleanArg(arg)) {
      if (!isBooleanLike(value)) {
        return `Argument "${param}" is a flag and accepts true or false (got ${JSON.stringify(
          value
        )}).`;
      }
      const enabled = coerceBoolean(value);
      if (enabled === null) {
        return `Argument "${param}" is a flag and accepts true or false.`;
      }
      if (enabled && arg.long) flags.push(`--${arg.long}`);
      return null;
    }

    if (Array.isArray(value)) {
      if (param === 'orders') {
        const text = JSON.stringify(value);
        if (arg.long !== null) flags.push(`--${arg.long}=${text}`);
        else positionals.push(text);
        return null;
      }
      const values = value.map((item) => {
        if (item === null || item === undefined) {
          return { error: `Argument "${param}" contains an empty value.` };
        }
        return coerceScalar(item, binding, validationContext);
      });
      const failure = values.find(
        (item): item is { error: string } => typeof item === 'object' && 'error' in item
      );
      if (failure) return failure.error;
      const strings = values.map((item) => item as string);
      if (isVariadicArg(cmd, arg)) {
        if (arg.long !== null) {
          flags.push(`--${arg.long}=${strings.join(',')}`);
        } else {
          positionals.push(...strings);
        }
        return null;
      }
      if (param === 'order_ids' || param === 'client_order_ids') {
        if (arg.long !== null) flags.push(`--${arg.long}=${JSON.stringify(strings)}`);
        else positionals.push(JSON.stringify(strings));
        return null;
      }
      return `Argument "${param}" accepts a single value, not an array.`;
    }

    if (typeof value === 'object') {
      if (param === 'orders') {
        const text = JSON.stringify([value]);
        if (arg.long !== null) flags.push(`--${arg.long}=${text}`);
        else positionals.push(text);
        return null;
      }
      return `Argument "${param}" does not accept an object.`;
    }

    const scalar = coerceScalar(value, binding, validationContext);
    if (typeof scalar === 'object') return scalar.error;
    if (arg.long !== null) flags.push(`--${arg.long}=${scalar}`);
    else positionals.push(scalar);
    return null;
  };

  for (const arg of cmd.args) {
    const param = argParamName(arg);
    if (!provided.has(param)) continue;
    const error = emitValue({ arg, param }, provided.get(param));
    if (error) return { error };
  }

  // dry_run is not a manifest argument on every command; only accept it where
  // the CLI actually implements it.
  if (provided.has('dry_run')) {
    const dryRunBinding = [...bindings.values()].find(
      (binding) => binding.param === 'dry_run'
    );
    if (!dryRunBinding) {
      return {
        error: `"orderly ${cmd.path}" does not support dry_run. Call orderly_commands({ command: "${cmd.path}" }) to see its arguments.`,
      };
    }
  }

  const network = provided.get('network');
  if (network !== undefined) {
    if (network !== 'mainnet' && network !== 'testnet') {
      return { error: `Argument "network" must be mainnet or testnet.` };
    }
    const index = flags.findIndex((flag) => flag.startsWith('--network='));
    if (index >= 0) flags[index] = `--network=${network}`;
  }

  const argv = [cmd.path, ...flags];
  if (positionals.length > 0) argv.push('--', ...positionals);
  return { argv };
}
