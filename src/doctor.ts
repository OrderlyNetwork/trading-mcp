import type { ServerConfig } from './config.js';
import { ConfigError, loadConfig } from './config.js';
import { formatCandidate, locateCli } from './cli/locate.js';
import { bundledPackageName } from './cli/bundled-cli.js';
import { runOrderly } from './cli/run.js';
import { readCliDefaultNetwork, resolveNetwork } from './network.js';
import type { DiscoveryResult } from './types.js';
import { APP_VERSION } from './version.js';

export function buildDiscoveryReport(
  discovery: DiscoveryResult,
  config: ServerConfig
): string {
  const lines: string[] = [];
  lines.push(`orderly-trading-mcp ${APP_VERSION}`);
  lines.push('');
  lines.push('CLI discovery:');
  if (discovery.candidates.length === 0) {
    lines.push('  (no candidates found)');
  } else {
    for (const candidate of discovery.candidates) {
      lines.push(`  ${formatCandidate(candidate)}`);
    }
  }
  lines.push('');

  if (discovery.location) {
    lines.push(
      `Selected CLI:   ${discovery.location.bin} (v${discovery.location.version})`
    );
    lines.push(
      `CLI source:     ${
        discovery.location.kind === 'bundled'
          ? `bundled ${bundledPackageName(process.platform, process.arch) ?? ''}`.trim()
          : discovery.location.kind === 'env'
            ? 'ORDERLY_BIN'
            : 'PATH'
      }`
    );
    lines.push(`Schema version: ${discovery.location.schema.version}`);
    lines.push(`CLI commands:   ${discovery.location.schema.commands.length}`);
  } else {
    lines.push('Selected CLI:   none');
    if (discovery.bundledSchema) {
      lines.push(
        `Bundled schema: v${discovery.bundledSchema.version} (${discovery.bundledSchema.commands.length} commands, discovery only)`
      );
    }
    if (discovery.error) {
      lines.push('');
      lines.push(discovery.error);
    }
  }

  const cliDefault = readCliDefaultNetwork();
  lines.push(`Profile:        ${config.profile}`);
  lines.push(`Read-only:      ${config.readOnly ? 'yes' : 'no'}`);
  lines.push(
    `Strict profile: ${config.strictProfile ? 'yes' : 'no'}`
  );
  lines.push(
    `Unknown reads:  ${config.allowUnknownReads ? 'allowed' : 'blocked'}`
  );
  lines.push(
    `Mainnet muts:   ${config.allowMainnet ? 'allowed' : 'blocked'}`
  );
  lines.push(
    `Network:        ${resolveNetwork(config, undefined)} (CLI default: ${cliDefault}${
      config.network ? `, MCP override: ${config.network}` : ''
    })`
  );
  lines.push(`Timeout:        ${config.timeoutMs}ms`);
  lines.push(`Output cap:     ${config.maxOutputChars} chars`);
  lines.push(`Account:        ${config.account ?? '(auto)'}`);
  return lines.join('\n');
}

async function accountSummary(
  bin: string,
  network: string,
  config: ServerConfig
): Promise<{ summary: string; ids: string[] }> {
  const result = await runOrderly(
    bin,
    ['auth-list', '--network', network],
    config
  );
  if (!result.ok) {
    return {
      summary: result.error
        ? `unavailable (${result.error})`
        : `error (exit ${result.exitCode})`,
      ids: [],
    };
  }
  try {
    const parsed: unknown = JSON.parse(result.stdout);
    if (Array.isArray(parsed)) {
      return {
        summary: `${parsed.length} account(s)`,
        ids: parsed
          .map((entry) =>
            typeof entry === 'object' && entry !== null
              ? (entry as { accountId?: unknown }).accountId
              : undefined
          )
          .filter((id): id is string => typeof id === 'string'),
      };
    }
    return { summary: 'unexpected JSON shape', ids: [] };
  } catch {
    if (result.stdout.includes('No keys stored')) {
      return { summary: '0 accounts', ids: [] };
    }
    return { summary: 'non-JSON output', ids: [] };
  }
}

export async function runDoctor(): Promise<number> {
  let config: ServerConfig;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`Configuration error: ${error.message}\n`);
      return 2;
    }
    throw error;
  }

  const discovery = await locateCli();
  process.stdout.write(`${buildDiscoveryReport(discovery, config)}\n`);

  if (!discovery.location) return 1;

  process.stdout.write('\nAccounts:\n');
  for (const network of ['testnet', 'mainnet']) {
    const { summary, ids } = await accountSummary(
      discovery.location.bin,
      network,
      config
    );
    process.stdout.write(`  ${network}: ${summary}\n`);
    for (const id of ids) process.stdout.write(`    ${id}\n`);
    if (ids.length > 1 && !config.account) {
      process.stdout.write(
        '    multiple accounts: pass account=<id> or set ORDERLY_MCP_ACCOUNT\n'
      );
    }
  }

  process.stdout.write('\nMCP client config:\n');
  const serverEntry: Record<string, unknown> = {
    command: 'npx',
    args: ['-y', '@orderly.network/trading-mcp'],
  };
  // A bundled binary is resolved from this package's own node_modules; pinning
  // its absolute path in the client config would break on every upgrade.
  if (discovery.location.kind !== 'bundled') {
    serverEntry.env = { ORDERLY_BIN: discovery.location.bin };
  }
  process.stdout.write(
    `${JSON.stringify({ mcpServers: { 'orderly-trading': serverEntry } }, null, 2)}\n`
  );

  return 0;
}
