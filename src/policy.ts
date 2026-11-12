import type { ServerConfig } from './config.js';
import type { SchemaCommand } from './types.js';

/**
 * Commands that can print secret material. Never exposed, in any profile,
 * including through orderly_run.
 *
 * auth-export-key is read-only in the CLI manifest (mutates=false) but prints a
 * private key, so it must be denied by name.
 */
export const SECRET_EXPORT: ReadonlySet<string> = new Set(['auth-export-key']);

/**
 * Commands whose secret is supplied by the user. Passing it as an argument
 * would put it in the model's context and in the process list, so they are not
 * tools: run `orderly-trading-mcp setup` (or the CLI) in a terminal instead.
 */
export const SECRET_INPUT: ReadonlySet<string> = new Set([
  'wallet-import',
  'auth-import',
]);

/**
 * Local key/credential administration. No secret is returned, but an agent
 * should not remove wallets, revoke keys or rotate credentials on its own.
 */
export const LOCAL_ADMIN: ReadonlySet<string> = new Set([
  'wallet-remove',
  'wallet-logout',
  'wallet-revoke-key',
  'auth-logout',
  'auth-cleanup',
  'broker-create',
]);

/**
 * Wallet onboarding. The private key is generated and stored inside the CLI
 * process and is never returned (wallet-add-key returns the public key), so
 * these are safe to expose. They are available in every profile: without them
 * a fresh install has no account to trade with.
 *
 * wallet-add-key additionally has its `scope` clamped to read/trading in
 * args.ts; `asset` scope can withdraw funds and is never granted by the MCP.
 */
export const ONBOARDING_MUTATIONS: ReadonlySet<string> = new Set([
  'wallet-create',
  'wallet-register',
  'wallet-add-key',
]);

/** Internal-only command; the MCP exposes the schema as a resource instead. */
const INTERNAL_COMMANDS: ReadonlySet<string> = new Set(['schema']);

/**
 * Read-only commands reviewed for exposure. Read commands are allowlisted too,
 * so a future CLI release that adds a sensitive read command stays hidden until
 * it is reviewed. Set ORDERLY_MCP_ALLOW_UNKNOWN_READS=1 to opt out.
 */
export const READ_COMMANDS: ReadonlySet<string> = new Set([
  'account-balance',
  'account-info',
  'account-limits',
  'account-liquidations',
  'account-statistics',
  'algo-order-get',
  'algo-order-list',
  'algo-order-trades',
  'asset-history',
  'auth-list',
  'auth-show',
  'broker-status',
  'chains',
  'deposit-info',
  'distribution-history',
  'fee-tier',
  'funding-history',
  'funding-rates',
  'key-info',
  'kline',
  'liquidated-positions',
  'market-orderbook',
  'market-price',
  'market-trades',
  'notification-inbox',
  'notification-unread',
  'open-interest',
  'order-get',
  'order-list',
  'order-trades',
  'positions-history',
  'positions-list',
  'predict-orderbook',
  'predict-round',
  'predict-rounds',
  'price-changes',
  'referral-info',
  'settle-pnl-history',
  'symbols',
  'system-status',
  'tokens',
  'trades',
  'volume-stats',
  'wallet-list',
  'wallet-show',
]);

/**
 * Mutating commands the MCP is allowed to run. This is an allowlist on purpose:
 * a new mutating CLI command stays invisible until it is reviewed here.
 */
export const TRADING_MUTATIONS: ReadonlySet<string> = new Set([
  'order-place',
  'order-cancel',
  'order-edit',
  'order-cancel-all',
  'order-cancel-by-client-id',
  'batch-order-place',
  'batch-order-cancel',
  'batch-order-cancel-by-client-id',
  'algo-order-place',
  'algo-order-cancel',
  'algo-order-edit',
  'algo-order-cancel-all',
  'algo-order-cancel-by-client-id',
  'positions-close',
  'leverage',
  'settle-pnl',
  'predict-buy',
  'predict-sell',
  'predict-close',
]);

/** Higher-risk fund movements, only in the `full` profile. */
const FULL_ONLY_MUTATIONS: ReadonlySet<string> = new Set([
  'withdraw',
  'faucet-usdc',
  'faucet-account',
]);

/** Profile `core`: the high-frequency trading path (plus the two manual tools). */
export const CORE_COMMANDS: readonly string[] = [
  'auth-list',
  'account-balance',
  'positions-list',
  'order-list',
  'market-price',
  'market-orderbook',
  'kline',
  'order-place',
  'order-cancel',
  'order-cancel-all',
  'positions-close',
  'leverage',
];

const PREDICT_COMMANDS: readonly string[] = [
  'predict-rounds',
  'predict-round',
  'predict-orderbook',
  'predict-buy',
  'predict-sell',
  'predict-close',
];

const ALGO_COMMANDS: readonly string[] = [
  'algo-order-place',
  'algo-order-cancel',
  'algo-order-list',
];

export interface PolicyDecision {
  allowed: boolean;
  reason?: string;
}

export function isCommandAllowed(
  command: SchemaCommand,
  config: ServerConfig
): PolicyDecision {
  if (SECRET_EXPORT.has(command.path)) {
    return {
      allowed: false,
      reason: `"${command.path}" prints secret material and is not available through the MCP. Use the orderly CLI directly.`,
    };
  }
  if (SECRET_INPUT.has(command.path)) {
    return {
      allowed: false,
      reason: `"${command.path}" requires a secret to be typed by the user and is not available through the MCP. Run \`orderly-trading-mcp setup\` in a terminal.`,
    };
  }
  if (LOCAL_ADMIN.has(command.path)) {
    return {
      allowed: false,
      reason: `"${command.path}" administers stored keys and credentials; use the orderly CLI directly.`,
    };
  }
  if (INTERNAL_COMMANDS.has(command.path)) {
    return {
      allowed: false,
      reason: 'The schema is exposed as the orderly://schema resource.',
    };
  }
  if (!command.mutates) {
    if (!READ_COMMANDS.has(command.path) && !config.allowUnknownReads) {
      return {
        allowed: false,
        reason: `"${command.path}" is a read command that has not been reviewed by the MCP. Set ORDERLY_MCP_ALLOW_UNKNOWN_READS=1 to expose it.`,
      };
    }
    return { allowed: true };
  }
  if (command.mutates) {
    if (config.readOnly) {
      return {
        allowed: false,
        reason: 'The server is running with ORDERLY_MCP_READ_ONLY=1; mutating commands are disabled.',
      };
    }
    const allowed =
      TRADING_MUTATIONS.has(command.path) ||
      ONBOARDING_MUTATIONS.has(command.path) ||
      (config.profile === 'full' && FULL_ONLY_MUTATIONS.has(command.path));
    if (!allowed) {
      return {
        allowed: false,
        reason: `"${command.path}" is not in the MCP trading allowlist for profile "${config.profile}".`,
      };
    }
  }
  return { allowed: true };
}

export function visibleCommands(
  commands: SchemaCommand[],
  config: ServerConfig
): SchemaCommand[] {
  return commands.filter((command) => isCommandAllowed(command, config).allowed);
}

function profileCommandSet(config: ServerConfig): Set<string> | null {
  if (config.profile === 'all' || config.profile === 'full') return null;
  const selected = new Set<string>(CORE_COMMANDS);
  // Onboarding is not optional: without it a fresh install cannot trade.
  for (const path of ONBOARDING_MUTATIONS) selected.add(path);
  if (config.profile === 'predict') {
    for (const command of PREDICT_COMMANDS) selected.add(command);
  }
  if (config.profile === 'algo') {
    for (const command of ALGO_COMMANDS) selected.add(command);
  }
  return selected;
}

export function commandsForProfile(
  commands: SchemaCommand[],
  config: ServerConfig
): SchemaCommand[] {
  const allowed = visibleCommands(commands, config);
  const selected = profileCommandSet(config);
  if (selected === null) return allowed;
  return allowed.filter((command) => selected.has(command.path));
}
