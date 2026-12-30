import { describe, expect, test } from 'vitest';
import { createLogger } from '../src/log.js';
import { READ_ALLOWLIST, guardCaller } from '../src/sources/guard.js';
import { OperationNotAllowedError } from '../src/sources/types.js';
import { fakeCaller } from './helpers.js';

function guarded(source: 'kite' | 'tickertape') {
  const { caller, calls } = fakeCaller({
    portfolio: { structuredContent: { data: [] } },
    orders: { structuredContent: {} },
    pf_useq_holdings_read: { content: [] },
    wl_write: { content: [] },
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

  test.each(['wl_write', 'screener_manage_write', 'us_trade_place_write', 'us_trade_cancel_write'])(
    'tickertape %s is refused without contacting the source',
    async (tool) => {
      const { guard, calls } = guarded('tickertape');
      await expect(guard.call(tool, {})).rejects.toBeInstanceOf(OperationNotAllowedError);
      expect(calls).toHaveLength(0);
    },
  );

  test('a tickertape read tool cannot be called with a smuggled mode', async () => {
    const { guard, calls } = guarded('tickertape');
    await expect(guard.call('pf_useq_holdings_read', { mode: 'x' })).rejects.toBeInstanceOf(OperationNotAllowedError);
    expect(calls).toHaveLength(0);
  });

  test('the allowlist holds only the read operations the tracker needs', () => {
    expect(READ_ALLOWLIST.kite).toEqual([
      { tool: 'portfolio', mode: 'holdings' },
      { tool: 'mutual_funds', mode: 'holdings' },
      { tool: 'market', mode: 'ohlc' },
    ]);
    expect(READ_ALLOWLIST.tickertape.map((op) => op.tool)).toEqual([
      'pf_useq_holdings_read',
      'us_quotes_get_latest_batch_read',
      'pf_portfolio_value_summary_read',
    ]);
    const all = [...READ_ALLOWLIST.kite, ...READ_ALLOWLIST.tickertape].map((op) => `${op.tool}:${op.mode ?? ''}`);
    expect(all.filter((op) => /order|gtt|alert|trade|write|place|cancel|modify|logout/i.test(op))).toEqual([]);
  });
});
