import { describe, expect, it } from 'vitest';
import { BUNDLED_SCHEMA } from '../src/cli/bundled-schema.js';
import { MIN_CLI_VERSION, versionAtLeast } from '../src/cli/locate.js';
import { flattenCommands, parseSchema } from '../src/cli/schema.js';
import { loadConfig } from '../src/config.js';
import { buildTools } from '../src/tools/generate.js';

describe('bundled schema', () => {
  it('parses and meets the minimum CLI version', () => {
    const parsed = parseSchema(JSON.stringify(BUNDLED_SCHEMA));
    expect(parsed.name).toBe('orderly');
    expect(versionAtLeast(parsed.version, MIN_CLI_VERSION)).toBe(true);
    expect(parsed.commands.length).toBeGreaterThan(0);
  });

  it('exposes the reviewed core surface and hides secret commands', () => {
    const commands = flattenCommands(BUNDLED_SCHEMA);
    const names = buildTools(commands, loadConfig({})).map(
      (entry) => entry.tool.name
    );
    expect(names).toEqual(
      expect.arrayContaining([
        'order_place',
        'order_cancel',
        'order_cancel_all',
        'positions_list',
        'positions_close',
        'market_price',
        'market_orderbook',
        'kline',
        'leverage_set',
      ])
    );
    expect(names).toContain('wallet_create');
    expect(names).toContain('wallet_register');
    expect(names).toContain('wallet_add_key');
    expect(names).not.toContain('wallet_import');
    expect(names).not.toContain('auth_export_key');
    expect(names).not.toContain('wallet_remove');
    expect(names).not.toContain('withdraw');
  });
});
