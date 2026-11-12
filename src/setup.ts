import { spawn } from 'node:child_process';
import type { ServerConfig } from './config.js';
import { ConfigError, loadConfig } from './config.js';
import { locateCli } from './cli/locate.js';
import { cleanEnv } from './cli/process.js';
import { resolveNetwork } from './network.js';
import type { DiscoveryResult } from './types.js';

/**
 * `orderly-trading-mcp setup` — the human path for anything that needs a
 * secret typed by hand. It runs the bundled CLI attached to this terminal, so
 * the key is entered through the CLI's own prompt and never passes through an
 * MCP client or the model's context.
 *
 * Importing an existing wallet is the only step the tools cannot do:
 * wallet_create / wallet_register / wallet_add_key generate their keys inside
 * the CLI process and are available as MCP tools.
 */
export interface SetupDeps {
  isTTY: boolean;
  locate: () => Promise<DiscoveryResult>;
  run: (bin: string, args: string[]) => Promise<number>;
  config?: ServerConfig;
}

function write(text: string): void {
  process.stderr.write(text);
}

const defaultDeps: SetupDeps = {
  isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  locate: () => locateCli(),
  run: (bin, args) =>
    new Promise((resolve) => {
      const child = spawn(bin, args, { stdio: 'inherit', env: cleanEnv() });
      child.on('error', (error) => {
        write(`setup: cannot run ${bin}: ${error.message}\n`);
        resolve(1);
      });
      child.on('close', (code) => resolve(code ?? 1));
    }),
};

export async function runSetup(
  argv: string[],
  deps: SetupDeps = defaultDeps
): Promise<number> {
  if (!deps.isTTY) {
    write(
      [
        'setup needs an interactive terminal: it imports a wallet by prompting for the private key.',
        'Run it from your own shell, not through an MCP client:',
        '',
        '  orderly-trading-mcp setup',
        '',
        'A fresh wallet needs no setup; call wallet_create, wallet_register and',
        'wallet_add_key from your MCP client instead.',
        '',
      ].join('\n')
    );
    return 2;
  }

  let config: ServerConfig;
  try {
    config = deps.config ?? loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      write(`setup: ${error.message}\n`);
      return 2;
    }
    throw error;
  }

  const discovery = await deps.locate();
  if (!discovery.location) {
    write(`setup: no usable "orderly" CLI.\n\n${discovery.error ?? ''}\n`);
    return 1;
  }

  const network = resolveNetwork(config, undefined);
  const args = ['wallet-import', ...argv, `--network=${network}`];
  write(
    `setup: running "${discovery.location.bin}" ${args.join(' ')}\n` +
      'The private key is entered in the CLI prompt and stored in the OS keychain.\n\n'
  );

  const code = await deps.run(discovery.location.bin, args);
  if (code === 0) {
    write(
      [
        '',
        'Imported. Finish onboarding from your MCP client, or with the CLI:',
        '  wallet_register   (needs a broker ID, e.g. "demo" on testnet)',
        '  wallet_add_key    (grants read/trading scope)',
        '',
      ].join('\n')
    );
  }
  return code;
}
