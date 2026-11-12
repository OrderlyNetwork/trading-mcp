import type { ServerContext } from './context.js';
import { effectiveSchema } from './context.js';
import { runOrderly } from './cli/run.js';
import { readCliDefaultNetwork, resolveNetwork } from './network.js';
import { buildToolRegistry } from './tools/registry.js';
import { APP_VERSION } from './version.js';

export interface ResourceDefinition {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
}

export const RESOURCE_DEFINITIONS: ResourceDefinition[] = [
  {
    uri: 'orderly://schema',
    name: 'Orderly CLI schema',
    description:
      'Machine-readable manifest of every installed CLI command, argument and mutates flag.',
    mimeType: 'application/json',
  },
  {
    uri: 'orderly://accounts',
    name: 'Stored Orderly accounts',
    description:
      'Accounts stored in the OS keychain for testnet and mainnet (public account IDs only).',
    mimeType: 'application/json',
  },
  {
    uri: 'orderly://config',
    name: 'Effective MCP configuration',
    description:
      'CLI binary, versions, profile, network, safety gates and limits. Never contains secrets.',
    mimeType: 'application/json',
  },
  {
    uri: 'orderly://guide',
    name: 'Orderly trading guide',
    description:
      'Setup, preview-then-execute flow, perps vs Predict, escape hatch and error codes.',
    mimeType: 'text/markdown',
  },
];

const GUIDE = `# Orderly trading MCP

This server wraps the \`orderly\` CLI, whose binary ships with this package as a
platform dependency (pinned release). Private keys live in the OS keychain; the
MCP process never sees them and never signs anything itself.

## Setup

1. Nothing to install: the pinned CLI binary is resolved from this package.
   \`ORDERLY_BIN\` overrides it when you want a different build.

2. Check accounts:

   \`\`\`sh
   orderly auth-list
   \`\`\`

3. If the list is empty, onboard in three tool calls:

   - \`wallet_create\` with \`type: "EVM"\` or \`"SOL"\`
   - \`wallet_register\` with \`broker_id\` and the returned \`address\`
   - \`wallet_add_key\` with \`address\` and \`broker_id\` (scope is read/trading only)

   To import an existing wallet instead, run \`orderly-trading-mcp setup\` in a
   terminal; the private key is typed into the CLI prompt, never into the model.

Wallet import/export, key removal and broker creation are intentionally not
exposed as MCP tools.

## Before every trade

1. \`auth_list\` to pick an account ID (omit it when exactly one account exists).
   Set \`ORDERLY_MCP_ACCOUNT\` to avoid repeating it.
2. \`account_balance\` and \`positions_list\` to see the current state.
3. For any mutating command that supports it, call it with \`dry_run: true\` first,
   show the user the exact request, then repeat with \`dry_run: false\`.

## Perpetual futures vs Orderly Predict

- \`order_place\`, \`order_edit\`, \`order_cancel\`, \`positions_close\`,
  \`leverage_get\` and \`leverage_set\` are perpetual-futures tools.
- Predict round symbols are permanent and per-round. Always read them from
  \`predict_rounds\` (or the dedicated \`predict_round\` tool) and never construct
  or reuse one.
- Buying DOWN at \`d\` is sent to the UP book as SELL at \`1 - d\`. Use
  \`predict_orderbook\` to read \`down_asks\` / \`down_bids\`.
- Predict accepts only LIMIT, IOC and POST_ONLY, with isolated margin.

## Commands without a dedicated tool

Use the meta-tools:

1. \`orderly_commands({ query, offset, limit })\` returns the exact command name,
   usage, argument names, enums and required flags. Results are paginated.
2. \`orderly_read({ command, args, network })\` runs a read-only command. It
   rejects mutations and is annotated read-only.
3. \`orderly_run({ command, args, network })\` runs any allowed command with
   structured arguments. A top-level \`network\` overrides the server default.

Examples of commands reached this way: \`algo_order_place\`, \`order_get\`,
\`order_edit\`, \`trades\`, \`funding_rates\`, \`symbols\`, \`fee_tier\`,
\`positions_history\`.

Batch responses include per-item \`success\` flags; the MCP reports a partial
failure as an error. Output larger than \`ORDERLY_MCP_MAX_OUTPUT\` is rejected
instead of returned as truncated JSON.

## Predict limits

- Predict positions below the round's $1 minimum notional cannot be closed; they
  settle at expiry.
- Position quantities can lag a moment after a fill. Re-read before closing.
- A sell or close below the minimum is rejected even with \`dry_run\`.

## Testnet faucet

\`faucet_account\` (full profile) credits the Orderly account directly and can
wait for the balance. It can take up to 120 seconds, so raise
\`ORDERLY_MCP_TIMEOUT_MS\` (for example to \`180000\`) before using \`--wait\`.
\`faucet_account\` requires CLI v2.1.0+; on v2.0.1 use \`faucet_usdc\` with the
wallet address instead. The faucet is limited per account; an exhausted limit is
an account state, not a malformed request.

## Exit codes

| Code | Meaning | What to do |
| --- | --- | --- |
| 0 | Success | — |
| 2 | Usage / validation | \`orderly_commands\` for the exact spec |
| 3 | Authentication | Check \`auth_list\`; set up a key with the CLI |
| 4 | Trading rejection | Check balance, leverage, symbol and price |
| 5 | Transient | Retry after a short delay |

Settle PnL is limited to once every 10 minutes. Predict minimum-notional,
position-size and faucet-limit errors are business errors even when the CLI
returns a generic exit code; the MCP adds a specific hint.

## Safety switches

- \`ORDERLY_MCP_READ_ONLY=1\` disables every mutating command.
- \`ORDERLY_MCP_ALLOW_MAINNET=0\` blocks mainnet mutations.
- \`ORDERLY_MCP_ACCOUNT\` sets the default account ID.
- \`ORDERLY_MCP_PROFILE=core|predict|algo|all|full\` controls the dedicated tool
  surface. The escape hatch still reaches every allowed command unless
  \`ORDERLY_MCP_STRICT_PROFILE=1\`.
- \`ORDERLY_MCP_ALLOW_UNKNOWN_READS=1\` exposes read commands that have not been
  reviewed by the MCP (off by default).
- Wallet import/export, key removal, auth administration and broker creation are
  never available. Onboarding a new wallet (\`wallet_create\` → \`wallet_register\`
  → \`wallet_add_key\`) is available; import an existing wallet with
  \`orderly-trading-mcp setup\` in a terminal.
`;

export interface ResourceContents {
  contents: Array<{ uri: string; mimeType: string; text: string }>;
}

async function accountsResource(ctx: ServerContext): Promise<string> {
  if (!ctx.discovery.location) {
    return ctx.discovery.error ?? 'No compatible orderly CLI found.';
  }
  const networks = ['testnet', 'mainnet'] as const;
  const entries = await Promise.all(
    networks.map(async (network) => {
      const result = await runOrderly(
        ctx.discovery.location!.bin,
        ['auth-list', '--network', network],
        ctx.config
      );
      if (!result.ok) {
        return [
          network,
          {
            error: result.timedOut
              ? 'timed out'
              : `orderly exited with code ${result.exitCode}`,
            stderr: result.stderr.trim(),
          },
        ] as const;
      }
      try {
        return [network, JSON.parse(result.stdout)] as const;
      } catch {
        return [network, result.stdout.trim()] as const;
      }
    })
  );
  return JSON.stringify(Object.fromEntries(entries), null, 2);
}

export async function readResource(
  uri: string,
  ctx: ServerContext
): Promise<ResourceContents> {
  switch (uri) {
    case 'orderly://schema': {
      const effective = effectiveSchema(ctx.discovery);
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: effective
              ? JSON.stringify(effective.schema)
              : ctx.discovery.error ?? 'No compatible orderly CLI found.',
          },
        ],
      };
    }
    case 'orderly://accounts':
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: await accountsResource(ctx),
          },
        ],
      };
    case 'orderly://config': {
      const effective = effectiveSchema(ctx.discovery);
      const mcpTools = buildToolRegistry(ctx.commands, ctx.config).tools.length;
      return {
        contents: [
          {
            uri,
            mimeType: 'application/json',
            text: JSON.stringify(
              {
                server: { name: 'orderly-trading-mcp', version: APP_VERSION },
                cli: ctx.discovery.location
                  ? {
                      bin: ctx.discovery.location.bin,
                      version: ctx.discovery.location.version,
                      schemaVersion: ctx.discovery.location.schema.version,
                    }
                  : null,
                schemaSource: ctx.schemaSource ?? 'none',
                schemaVersion: effective?.schema.version ?? null,
                profile: ctx.config.profile,
                readOnly: ctx.config.readOnly,
                allowMainnet: ctx.config.allowMainnet,
                allowUnknownReads: ctx.config.allowUnknownReads,
                strictProfile: ctx.config.strictProfile,
                account: ctx.config.account,
                network: {
                  override: ctx.config.network,
                  cliDefault: readCliDefaultNetwork(),
                  effective: resolveNetwork(ctx.config, undefined),
                },
                timeoutMs: ctx.config.timeoutMs,
                maxOutputChars: ctx.config.maxOutputChars,
                cliCommands: effective?.schema.commands.length ?? 0,
                reviewedCommands: ctx.commands.length,
                mcpTools,
                error: ctx.discovery.error,
              },
              null,
              2
            ),
          },
        ],
      };
    }
    case 'orderly://guide':
      return {
        contents: [{ uri, mimeType: 'text/markdown', text: GUIDE }],
      };
    default:
      return {
        contents: [
          {
            uri,
            mimeType: 'text/plain',
            text: `Unknown resource: ${uri}`,
          },
        ],
      };
  }
}
