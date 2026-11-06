import { describe, expect, it } from 'vitest';
import { buildArgv } from '../src/args.js';
import type { SchemaArg, SchemaCommand } from '../src/types.js';
import { command as fixtureCommand } from './helpers.js';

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

const orderGet = command('order-get', [
  arg('order_id'),
  arg('client_order_id'),
]);

const brokerStatus = command('broker-status', [arg('address')], false);
const walletShow = command('wallet-show', [arg('address')], false);

describe('order-place conditional validation', () => {
  it('rejects a price on MARKET orders', () => {
    const result = buildArgv(
      fixtureCommand('order-place'),
      {
        symbol: 'PERP_ETH_USDC',
        side: 'BUY',
        type: 'MARKET',
        quantity: 0.01,
        price: 2100,
      },
      testnet
    );
    expect('error' in result && result.error).toContain(
      'must be omitted for MARKET orders'
    );
  });

  it('requires a price for non-MARKET orders', () => {
    const result = buildArgv(
      fixtureCommand('order-place'),
      {
        symbol: 'PERP_ETH_USDC',
        side: 'BUY',
        type: 'LIMIT',
        quantity: 0.01,
      },
      testnet
    );
    expect('error' in result && result.error).toContain(
      'Argument "price" is required for LIMIT orders'
    );
  });
});

describe('conditional command validation', () => {
  it('requires a price or quantity for order-edit', () => {
    const result = buildArgv(
      fixtureCommand('order-edit'),
      { order_id: '123' },
      testnet
    );
    expect('error' in result && result.error).toContain(
      'requires price and/or quantity'
    );
  });

  it('requires an order id or client order id for order-get', () => {
    const result = buildArgv(orderGet, {}, testnet);
    expect('error' in result && result.error).toContain(
      'requires order_id or client_order_id'
    );
  });

  it('requires an address for broker-status and wallet-show', () => {
    for (const cmd of [brokerStatus, walletShow]) {
      const result = buildArgv(cmd, {}, testnet);
      expect('error' in result && result.error).toContain(
        'Missing required argument "address"'
      );
    }
  });
});

describe('algo-order-place conditional validation', () => {
  const base = {
    symbol: 'PERP_ETH_USDC',
    side: 'SELL',
    quantity: 0.01,
  };

  it('requires a trigger price for STOP', () => {
    const result = buildArgv(
      algoPlace,
      { ...base, algo_type: 'STOP' },
      testnet
    );
    expect('error' in result && result.error).toContain(
      'Argument "trigger_price" is required for STOP'
    );
  });

  it('requires a take-profit or stop-loss trigger for TP_SL', () => {
    const result = buildArgv(
      algoPlace,
      { ...base, algo_type: 'TP_SL' },
      testnet
    );
    expect('error' in result && result.error).toContain(
      'requires tp_trigger_price and/or sl_trigger_price'
    );
  });

  it('requires a callback rate for TRAILING_STOP', () => {
    const result = buildArgv(
      algoPlace,
      { ...base, algo_type: 'TRAILING_STOP' },
      testnet
    );
    expect('error' in result && result.error).toContain(
      'Argument "callback_rate" is required'
    );
  });

  it('rejects a callback rate outside 1-15 percent', () => {
    const result = buildArgv(
      algoPlace,
      { ...base, algo_type: 'TRAILING_STOP', callback_rate: 20 },
      testnet
    );
    expect('error' in result && result.error).toContain(
      'must be 1-15 (percent) or 0.01-0.15'
    );
  });

  it('requires both a trigger and a TP/SL leg for BRACKET', () => {
    const noTrigger = buildArgv(
      algoPlace,
      { ...base, algo_type: 'BRACKET', tp_trigger_price: 2600 },
      testnet
    );
    expect('error' in noTrigger && noTrigger.error).toContain(
      'Argument "trigger_price" is required for BRACKET'
    );

    const noLeg = buildArgv(
      algoPlace,
      { ...base, algo_type: 'BRACKET', trigger_price: 2500 },
      testnet
    );
    expect('error' in noLeg && noLeg.error).toContain(
      'requires tp_trigger_price and/or sl_trigger_price'
    );
  });
});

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
