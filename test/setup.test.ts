import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { runSetup } from '../src/setup.js';
import type { DiscoveryResult } from '../src/types.js';
import { fixtureSchema } from './helpers.js';

function discovery(found: boolean): DiscoveryResult {
  return {
    location: found
      ? { bin: '/fake/orderly', version: '2.2.0', schema: fixtureSchema, kind: 'bundled' }
      : null,
    candidates: [],
    error: found ? null : 'No usable "orderly" CLI found.',
    bundledSchema: fixtureSchema,
  };
}

const config = loadConfig({ ORDERLY_MCP_NETWORK: 'testnet' } as NodeJS.ProcessEnv);

describe('setup', () => {
  it('refuses to run without a terminal', async () => {
    const code = await runSetup([], {
      isTTY: false,
      locate: async () => discovery(true),
      run: async () => 0,
      config,
    });
    expect(code).toBe(2);
  });

  it('reports a missing CLI', async () => {
    const code = await runSetup([], {
      isTTY: true,
      locate: async () => discovery(false),
      run: async () => 0,
      config,
    });
    expect(code).toBe(1);
  });

  it('runs wallet-import through the CLI with the resolved network', async () => {
    const calls: Array<{ bin: string; args: string[] }> = [];
    const code = await runSetup(['--type', 'EVM'], {
      isTTY: true,
      locate: async () => discovery(true),
      run: async (bin, args) => {
        calls.push({ bin, args });
        return 0;
      },
      config,
    });

    expect(code).toBe(0);
    expect(calls).toEqual([
      {
        bin: '/fake/orderly',
        args: ['wallet-import', '--type', 'EVM', '--network=testnet'],
      },
    ]);
  });

  it('passes the CLI exit code through', async () => {
    const code = await runSetup([], {
      isTTY: true,
      locate: async () => discovery(true),
      run: async () => 130,
      config,
    });
    expect(code).toBe(130);
  });
});
