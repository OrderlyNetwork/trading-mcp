import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { DIST_INDEX, FAKE_BIN, stringEnv } from './helpers.js';
import { BUNDLED_SCHEMA } from '../src/cli/bundled-schema.js';

interface TextContent {
  type: string;
  text?: string;
}

function textOf(result: unknown): string {
  if (typeof result !== 'object' || result === null) return '';
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return '';
  const first = content[0] as TextContent | undefined;
  return first?.type === 'text' ? (first.text ?? '') : '';
}

async function withClient<T>(
  env: Record<string, string | undefined>,
  run: (client: Client) => Promise<T>
): Promise<T> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [DIST_INDEX],
    env: stringEnv({ ORDERLY_BIN: FAKE_BIN, ...env }),
  });
  const client = new Client({ name: 'protocol-test', version: '0.0.0' });
  await client.connect(transport);
  try {
    return await run(client);
  } finally {
    await client.close();
  }
}

describe('MCP protocol', () => {
  it('registers the 17-tool core surface', async () => {
    await withClient({}, async (client) => {
      const { tools } = await client.listTools();
      const names = tools.map((tool) => tool.name);
      expect(names).toHaveLength(17);
      expect(names).toContain('order_place');
      expect(names).toContain('leverage_get');
      expect(names).toContain('leverage_set');
      expect(names).not.toContain('leverage');
      expect(names).toContain('orderly_commands');
      expect(names).toContain('orderly_run');
      expect(names).toContain('orderly_read');
      expect(names).toContain('orderly_status');
      expect(names).not.toContain('wallet_import');
      expect(names).not.toContain('auth_export_key');
      expect(names).not.toContain('withdraw');
      expect(names).not.toContain('order_edit');
    });
  });

  it('publishes safety instructions and reference links', async () => {
    await withClient({}, async (client) => {
      const instructions = client.getInstructions() ?? '';
      expect(instructions).toContain('local stdio MCP server');
      expect(instructions).toContain('OS keychain');
      expect(instructions).toContain('ORDERLY_MCP_READ_ONLY=1');
      expect(instructions).toContain('ORDERLY_MCP_NETWORK=testnet');
      expect(instructions).toContain('explicit user approval');
      expect(instructions).toContain('mutation allowlist');
      expect(instructions).toContain('https://mcp.orderly.network/');
      expect(instructions).toContain(
        'https://orderly.network/docs/ai-agents/overview'
      );
      expect(instructions).toContain('https://orderly.network/skill.md');
    });
  });

  it('runs read-only commands through orderly_read', async () => {
    await withClient({}, async (client) => {
      const { tools } = await client.listTools();
      const readTool = tools.find((tool) => tool.name === 'orderly_read');
      expect(readTool?.annotations?.readOnlyHint).toBe(true);

      const result = await client.callTool({
        name: 'orderly_read',
        arguments: { command: 'auth-list' },
      });
      const payload = JSON.parse(textOf(result)) as { argv: string[] };
      expect(payload.argv[0]).toBe('auth-list');
    });
  });

  it('rejects mutations through orderly_read', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'orderly_read',
        arguments: {
          command: 'order-place',
          args: { symbol: 'PERP_ETH_USDC', side: 'BUY', type: 'MARKET', quantity: 1 },
        },
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('cannot run through orderly_read');
    });
  });

  it('suggests the closest tool for a typo', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'order_plce',
        arguments: {},
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('Did you mean: order_place');
    });
  });

  it('explains when a tool exists but is not registered in the profile', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'order_edit',
        arguments: { order_id: '1', price: 3500, dry_run: true },
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('not registered in profile "core"');
    });
  });

  it('executes a dry-run order through the fake CLI', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'order_place',
        arguments: {
          symbol: 'PERP_ETH_USDC',
          side: 'BUY',
          type: 'LIMIT',
          quantity: 0.01,
          price: 3500,
          dry_run: true,
        },
      });
      const payload = JSON.parse(textOf(result)) as {
        argv: string[];
        dryRun: boolean;
      };
      expect(payload.dryRun).toBe(true);
      expect(payload.argv[0]).toBe('order-place');
      expect(payload.argv).toContain('--dry-run');
      expect(payload.argv).toContain('--network=testnet');
      expect(payload.argv.slice(-4)).toEqual([
        'PERP_ETH_USDC',
        'BUY',
        'LIMIT',
        '0.01',
      ]);
    });
  });

  it('reads leverage without passing a mutation value', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'leverage_get',
        arguments: { symbol: 'PERP_ETH_USDC', account: '0xabc' },
      });
      const payload = JSON.parse(textOf(result)) as { argv: string[] };
      expect(payload.argv).toEqual([
        'leverage',
        '--network=testnet',
        '--account=0xabc',
        '--',
        'PERP_ETH_USDC',
      ]);
    });
  });

  it('injects ORDERLY_MCP_ACCOUNT when account is omitted', async () => {
    await withClient({ ORDERLY_MCP_ACCOUNT: '0xabc' }, async (client) => {
      const result = await client.callTool({
        name: 'account_balance',
        arguments: {},
      });
      const payload = JSON.parse(textOf(result)) as { argv: string[] };
      expect(payload.argv).toContain('--account=0xabc');
    });
  });

  it('explains how to fix multiple accounts', async () => {
    await withClient({ FAKE_MODE: 'multiple-accounts' }, async (client) => {
      const result = await client.callTool({
        name: 'account_balance',
        arguments: {},
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('ORDERLY_MCP_ACCOUNT');
      expect(textOf(result)).toContain('orderly://accounts');
    });
  });

  it('returns actionable validation errors without spawning', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'order_place',
        arguments: { symbol: 'PERP_ETH_USDC', side: 'BUY' },
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('Missing required argument "quantity"');
    });
  });

  it('reaches non-core commands through orderly_run', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'orderly_run',
        arguments: {
          command: 'order_edit',
          args: { order_id: '123', price: 3500, dry_run: true },
        },
      });
      const payload = JSON.parse(textOf(result)) as { argv: string[] };
      expect(payload.argv[0]).toBe('order-edit');
      expect(payload.argv.slice(-2)).toEqual(['--', '123']);
    });
  });

  it('honours the top-level network override on orderly_run', async () => {
    await withClient(
      { ORDERLY_MCP_NETWORK: 'mainnet' },
      async (client) => {
        const result = await client.callTool({
          name: 'orderly_run',
          arguments: {
            command: 'auth-list',
            args: {},
            network: 'testnet',
          },
        });
        const payload = JSON.parse(textOf(result)) as { argv: string[] };
        expect(payload.argv).toContain('--network=testnet');
        expect(payload.argv).not.toContain('--network=mainnet');
      }
    );
  });

  it('honours args.network on orderly_run', async () => {
    await withClient(
      { ORDERLY_MCP_NETWORK: 'mainnet' },
      async (client) => {
        const result = await client.callTool({
          name: 'orderly_run',
          arguments: {
            command: 'auth-list',
            args: { network: 'testnet' },
          },
        });
        const payload = JSON.parse(textOf(result)) as { argv: string[] };
        expect(payload.argv).toContain('--network=testnet');
      }
    );
  });

  it('suggests the closest command for a typo', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'orderly_run',
        arguments: { command: 'order-plce' },
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('Did you mean: order-place');
    });
  });

  it('enforces strict profiles for the escape hatch', async () => {
    await withClient(
      { ORDERLY_MCP_STRICT_PROFILE: '1' },
      async (client) => {
        const result = await client.callTool({
          name: 'orderly_run',
          arguments: {
            command: 'order_edit',
            args: { order_id: '123', price: 3500, dry_run: true },
          },
        });
        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain('ORDERLY_MCP_STRICT_PROFILE');
      }
    );
  });

  it('blocks secret-input and secret-export commands through the escape hatch', async () => {
    await withClient({}, async (client) => {
      const imported = await client.callTool({
        name: 'orderly_run',
        arguments: { command: 'wallet-import' },
      });
      expect(imported.isError).toBe(true);
      expect(textOf(imported)).toContain('requires a secret to be typed');

      const exported = await client.callTool({
        name: 'orderly_run',
        arguments: { command: 'auth-export-key' },
      });
      expect(exported.isError).toBe(true);
      expect(textOf(exported)).toContain('prints secret material');
    });
  });

  it('searches the CLI schema for the exact argument spec', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'orderly_commands',
        arguments: { query: 'order-place' },
      });
      const payload = JSON.parse(textOf(result)) as {
        count: number;
        commands: Array<{
          command: string;
          args: Array<{ name: string; possibleValues?: string[] }>;
        }>;
      };
      expect(payload.count).toBe(1);
      expect(payload.commands[0]?.command).toBe('order-place');
      expect(payload.commands[0]?.args.map((arg) => arg.name)).toContain('symbol');
      expect(payload.commands[0]?.args.map((arg) => arg.name)).toContain('dry_run');
      const side = payload.commands[0]?.args.find((arg) => arg.name === 'side');
      expect(side?.possibleValues).toContain('BID');
      const type = payload.commands[0]?.args.find((arg) => arg.name === 'type');
      expect(type?.possibleValues).not.toContain('BID');
    });
  });

  it('paginates the command list', async () => {
    await withClient({}, async (client) => {
      const result = await client.callTool({
        name: 'orderly_commands',
        arguments: { offset: 5, limit: 5 },
      });
      const payload = JSON.parse(textOf(result)) as {
        count: number;
        offset: number;
        showing: number;
        next_offset?: number;
        commands: Array<{ command: string }>;
      };
      expect(payload.offset).toBe(5);
      expect(payload.showing).toBe(5);
      expect(payload.commands).toHaveLength(5);
      expect(payload.count).toBeGreaterThan(10);
      expect(payload.next_offset).toBe(10);
    });
  });

  it('exposes configuration as a resource without secrets', async () => {
    await withClient({}, async (client) => {
      const result = await client.readResource({ uri: 'orderly://config' });
      const first = result.contents[0] as { text?: string };
      const payload = JSON.parse(first.text ?? '{}') as {
        profile: string;
        schemaSource: string;
        cli: { bin: string };
        cliCommands: number;
        mcpTools: number;
      };
      expect(payload.profile).toBe('core');
      expect(payload.schemaSource).toBe('cli');
      expect(payload.cli.bin).toBe(FAKE_BIN);
      expect(payload.cliCommands).toBe(20);
      expect(payload.mcpTools).toBe(17);
    });
  });

  it('removes mutating tools in read-only mode and blocks the escape hatch', async () => {
    await withClient({ ORDERLY_MCP_READ_ONLY: '1' }, async (client) => {
      const { tools } = await client.listTools();
      const names = tools.map((tool) => tool.name);
      expect(names).toContain('market_price');
      expect(names).toContain('leverage_get');
      expect(names).not.toContain('leverage_set');
      expect(names).not.toContain('order_place');

      const unavailable = await client.callTool({
        name: 'order_place',
        arguments: {
          symbol: 'PERP_ETH_USDC',
          side: 'BUY',
          type: 'MARKET',
          quantity: 1,
        },
      });
      expect(unavailable.isError).toBe(true);
      expect(textOf(unavailable)).toContain('ORDERLY_MCP_READ_ONLY=1');

      const result = await client.callTool({
        name: 'orderly_run',
        arguments: {
          command: 'order-place',
          args: { symbol: 'PERP_ETH_USDC', side: 'BUY', quantity: 1 },
        },
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('READ_ONLY');
    });
  });

  it('enforces the mainnet mutation gate', async () => {
    await withClient({ ORDERLY_MCP_ALLOW_MAINNET: '0' }, async (client) => {
      const result = await client.callTool({
        name: 'order_place',
        arguments: {
          symbol: 'PERP_ETH_USDC',
          side: 'BUY',
          type: 'MARKET',
          quantity: 0.01,
          network: 'mainnet',
          dry_run: true,
        },
      });
      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain('Mainnet mutations are disabled');
    });
  });

  it('lists the bundled trading surface when the CLI is missing', async () => {
    await withClient(
      { ORDERLY_BIN: '/definitely/missing/orderly' },
      async (client) => {
        const { tools } = await client.listTools();
        const names = tools.map((tool) => tool.name);
        expect(names).toHaveLength(20);
        for (const name of [
          'order_place',
          'order_cancel',
          'positions_list',
          'market_price',
          'orderly_commands',
          'orderly_status',
        ]) {
          expect(names).toContain(name);
        }

        const status = await client.callTool({
          name: 'orderly_status',
          arguments: {},
        });
        expect(status.isError).not.toBe(true);
        expect(textOf(status)).toContain(`Bundled schema: v${BUNDLED_SCHEMA.version}`);

        const commands = await client.callTool({
          name: 'orderly_commands',
          arguments: { query: 'order-place' },
        });
        expect(commands.isError).not.toBe(true);
        expect(textOf(commands)).toContain('order-place');

        const result = await client.callTool({
          name: 'order_place',
          arguments: {
            symbol: 'PERP_ETH_USDC',
            side: 'BUY',
            type: 'MARKET',
            quantity: 1,
          },
        });
        expect(result.isError).toBe(true);
        expect(textOf(result)).toContain('was not executed');
        expect(textOf(result)).toContain(`bundled orderly v${BUNDLED_SCHEMA.version}`);
      }
    );
  });

  it('can disable the bundled schema fallback', async () => {
    await withClient(
      {
        ORDERLY_BIN: '/definitely/missing/orderly',
        ORDERLY_MCP_BUNDLED_SCHEMA: '0',
      },
      async (client) => {
        const { tools } = await client.listTools();
        expect(tools.map((tool) => tool.name)).toEqual(['orderly_status']);
      }
    );
  });
});
