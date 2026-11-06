import { describe, expect, it } from 'vitest';
import { buildArgv } from '../src/args.js';
import type { SchemaArg, SchemaCommand } from '../src/types.js';

const testnet = { network: 'testnet' as const };

function arg(
  name: string,
  overrides: Partial<SchemaArg> = {}
): SchemaArg {
  return {
    name,
    long: name,
    short: null,
    valueName: name,
    required: false,
    takesValue: true,
    possibleValues: [],
    defaultValue: null,
    numArgs: null,
    help: null,
    ...overrides,
  };
}

function command(
  path: string,
  args: SchemaArg[],
  mutates = true
): SchemaCommand {
  return {
    path,
    about: path,
    longAbout: null,
    mutates,
    args,
    subcommands: [],
  };
}

const algoPlace = command('algo-order-place', [
  arg('symbol', { long: null, required: true, valueName: 'symbol' }),
  arg('side', {
    long: null,
    required: true,
    possibleValues: ['BUY', 'SELL'],
  }),
  arg('algo_type', {
    long: null,
    required: true,
    valueName: 'algoType',
    possibleValues: [
      'STOP',
      'TP_SL',
      'POSITIONAL_TP_SL',
      'TRAILING_STOP',
      'BRACKET',
    ],
  }),
  arg('quantity', { long: null, required: true }),
  arg('trigger_price'),
  arg('callback_rate'),
  arg('tp_trigger_price', { long: 'tp-trigger-price' }),
  arg('sl_trigger_price', { long: 'sl-trigger-price' }),
  arg('dry_run', { long: 'dry-run', takesValue: false }),
]);

describe('algo-order-place validation', () => {
  it('allows quantity 0 for POSITIONAL_TP_SL', () => {
    const result = buildArgv(
      algoPlace,
      {
        symbol: 'PERP_ETH_USDC',
        side: 'SELL',
        algo_type: 'POSITIONAL_TP_SL',
        quantity: 0,
        tp_trigger_price: 2600,
        dry_run: true,
      },
      testnet
    );
    expect(result).toEqual({
      argv: [
        'algo-order-place',
        '--network=testnet',
        '--tp-trigger-price=2600',
        '--dry-run',
        '--',
        'PERP_ETH_USDC',
        'SELL',
        'POSITIONAL_TP_SL',
        '0',
      ],
    });
  });

  it('rejects a non-zero quantity for POSITIONAL_TP_SL', () => {
    const result = buildArgv(
      algoPlace,
      {
        symbol: 'PERP_ETH_USDC',
        side: 'SELL',
        algo_type: 'POSITIONAL_TP_SL',
        quantity: 0.01,
        tp_trigger_price: 2600,
      },
      testnet
    );
    expect('error' in result && result.error).toContain(
      'must be 0 for POSITIONAL_TP_SL'
    );
  });

  it('still rejects zero quantity for other algo types', () => {
    const result = buildArgv(
      algoPlace,
      {
        symbol: 'PERP_ETH_USDC',
        side: 'BUY',
        algo_type: 'STOP',
        quantity: 0,
        trigger_price: 2500,
      },
      testnet
    );
    expect('error' in result && result.error).toContain(
      'must be a positive number'
    );
  });
});
