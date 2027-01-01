import { describe, expect, test } from 'vitest';
import { createLogger } from '../src/log.js';
import { READ_ALLOWLIST, guardCaller } from '../src/sources/guard.js';
import { OperationNotAllowedError } from '../src/sources/types.js';
import { fakeCaller } from './helpers.js';

function guarded(source: 'kite' | 'indmoney' | 'groww') {
  const { caller, calls } = fakeCaller({
    portfolio: { structuredContent: { data: [] } },
    orders: { structuredContent: {} },
    networth_holdings: { content: [] },
    save_analysis: { content: [] },
  });
  const lines: string[] = [];
  return { guard: guardCaller(source, caller, createLogger((l) => lines.push(l))), calls, lines };
}

describe('read allowlist', () => {
  test('an approved operation is forwarded', async () => {
    const { guard, calls } = guarded('kite');
    await guard.call('portfolio', { mode: 'holdings', limit: 500 });
    expect(calls).toEqual([{ tool: 'portfolio', args: { mode: 'holdings', limit: 500 } }]);
  });

  test.each([
    ['orders', { mode: 'place' }],
    ['orders', { mode: 'list' }],
    ['gtt', { mode: 'create' }],
    ['alerts', { mode: 'create' }],
    ['session', { mode: 'logout' }],
    ['portfolio', { mode: 'profile' }],
    ['portfolio', {}],
    ['market', { mode: 'historical' }],
  ])('kite %s %j is refused without contacting the source', async (tool, args) => {
    const { guard, calls, lines } = guarded('kite');
    await expect(guard.call(tool, args)).rejects.toBeInstanceOf(OperationNotAllowedError);
    expect(calls).toHaveLength(0);
    expect(lines.join('\n')).toContain('not on the read allowlist');
  });

  test.each(['save_analysis', 'us_stocks_orders', 'get_family_portfolio', 'networth_snapshot'])(
    'indmoney %s is refused without contacting the source',
    async (tool) => {
      const { guard, calls } = guarded('indmoney');
      await expect(guard.call(tool, {})).rejects.toBeInstanceOf(OperationNotAllowedError);
      expect(calls).toHaveLength(0);
    },
  );

  test.each(['place_order', 'get_my_trading_positions_today', 'get_order_details', 'get_available_margin_details'])(
    'groww %s is refused without contacting the source',
    async (tool) => {
      const { guard, calls } = guarded('groww');
      await expect(guard.call(tool, {})).rejects.toBeInstanceOf(OperationNotAllowedError);
      expect(calls).toHaveLength(0);
    },
  );

  test('a indmoney read tool cannot be called with a smuggled mode', async () => {
    const { guard, calls } = guarded('indmoney');
    await expect(guard.call('networth_holdings', { mode: 'x' })).rejects.toBeInstanceOf(OperationNotAllowedError);
    expect(calls).toHaveLength(0);
  });

  test('the allowlist holds only the read operations the tracker needs', () => {
    expect(READ_ALLOWLIST.kite).toEqual([
      { tool: 'portfolio', mode: 'holdings' },
      { tool: 'mutual_funds', mode: 'holdings' },
      { tool: 'market', mode: 'ohlc' },
    ]);
    expect(READ_ALLOWLIST.indmoney.map((op) => op.tool)).toEqual([
      'networth_holdings',
      'get_us_stocks_details',
    ]);
    expect(READ_ALLOWLIST.groww).toEqual([{ tool: 'get_equity_portfolio_holdings' }, { tool: 'get_ltp' }]);
    const all = Object.values(READ_ALLOWLIST).flat().map((op) => `${op.tool}:${op.mode ?? ''}`);
    expect(all.filter((op) => /order|gtt|alert|trade|write|save|place|cancel|modify|logout/i.test(op))).toEqual([]);
  });
});
