import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { buildTools } from '../src/tools/generate.js';
import type { SchemaArg, SchemaCommand } from '../src/types.js';
import { command as fixtureCommand } from './helpers.js';

function arg(name: string, overrides: Partial<SchemaArg> = {}): SchemaArg {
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

const config = loadConfig({
  ORDERLY_MCP_PROFILE: 'all',
} as NodeJS.ProcessEnv);

function schemaFor(commands: SchemaCommand[], name: string) {
  const entry = buildTools(commands, config).find(
    (candidate) => candidate.tool.name === name
  );
  if (!entry) throw new Error(`missing tool ${name}`);
  return entry.tool.inputSchema as Record<string, unknown>;
}

describe('generated input schemas', () => {
  it('documents the two order-place forms', () => {
    const schema = schemaFor([fixtureCommand('order-place')], 'order_place');
    expect(Array.isArray(schema.oneOf)).toBe(true);
    expect((schema.oneOf as unknown[]).length).toBe(3);
  });

  it('requires an order id or client order id for order-get', () => {
    const orderGet = command('order-get', [
      arg('order_id'),
      arg('client_order_id'),
    ], false);
    const schema = schemaFor([orderGet], 'order_get');
    expect(schema.anyOf).toEqual([
      { required: ['order_id'] },
      { required: ['client_order_id'] },
    ]);
  });

  it('requires price or quantity for order-edit', () => {
    const schema = schemaFor([fixtureCommand('order-edit')], 'order_edit');
    expect(schema.anyOf).toEqual([
      { required: ['price'] },
      { required: ['quantity'] },
    ]);
  });

  it('documents algo-order-place conditional flags', () => {
    const algo = command('algo-order-place', [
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
        possibleValues: ['STOP', 'TP_SL', 'POSITIONAL_TP_SL', 'TRAILING_STOP', 'BRACKET'],
      }),
      arg('quantity', { long: null, required: true }),
      arg('trigger_price'),
      arg('callback_rate'),
      arg('tp_trigger_price'),
      arg('sl_trigger_price'),
    ]);
    const schema = schemaFor([algo], 'algo_order_place');
    expect(Array.isArray(schema.allOf)).toBe(true);
    expect((schema.allOf as unknown[]).length).toBe(5);
    const properties = schema.properties as Record<string, unknown>;
    expect(properties.algo_type).toBeDefined();
    expect(properties.algoType).toBeUndefined();
  });

  it('drops BID/ASK from the order-list order type filter', () => {
    const orderList = command(
      'order-list',
      [
        arg('order_type', {
          possibleValues: ['LIMIT', 'MARKET', 'IOC', 'FOK', 'POST_ONLY', 'ASK', 'BID'],
        }),
      ],
      false
    );
    const schema = schemaFor([orderList], 'order_list');
    const orderType = (schema.properties as Record<string, { enum?: string[] }>)
      .order_type;
    expect(orderType?.enum).toEqual(['LIMIT', 'MARKET', 'IOC', 'FOK', 'POST_ONLY']);
  });

  it('requires an address for broker-status', () => {
    const broker = command('broker-status', [arg('address')], false);
    const schema = schemaFor([broker], 'broker_status');
    expect(schema.required).toEqual(['address']);
  });
});
