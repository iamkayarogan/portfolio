import { describe, expect, test } from 'vitest';
import type { StoredQuote } from '../src/repo.js';
import type { Holding } from '../src/sources/types.js';
import { valuePortfolio, type ValuationInput } from '../src/valuation.js';
import { inr, usd } from './helpers.js';

const AT = '2026-01-01T06:00:00.000Z';

const quote = (key: string, price: number, previousClose: number | null, extra: Partial<StoredQuote> = {}): StoredQuote => ({
  instrumentKey: key,
  source: key.startsWith('US:') ? 'indmoney' : 'kite',
  price,
  previousClose,
  currency: key.startsWith('US:') ? 'USD' : 'INR',
  fetchedAt: AT,
  stale: false,
  ...extra,
});

const fxQuote = (rate: number, stale = false): StoredQuote => ({
  instrumentKey: 'FX:USDINR',
  source: 'fx',
  price: rate,
  previousClose: null,
  currency: 'INR',
  fetchedAt: AT,
  stale,
});

function value(holdings: Holding[], quotes: StoredQuote[], over: Partial<ValuationInput> = {}) {
  return valuePortfolio({
    holdings,
    deposits: [],
    quotes: Object.fromEntries(quotes.map((q) => [q.instrumentKey, q])),
    fx: null,
    classOverrides: {},
    sourceStates: { kite: 'connected', indmoney: 'connected', groww: 'connected' },
    today: '2026-01-01',
    ...over,
  });
}

const deposit = (principal: number) => ({
  id: 1,
  bank: 'SBI',
  label: null,
  principal,
  ratePct: 7,
  startDate: '2026-01-01',
  maturityDate: '2027-01-01',
  interestType: 'payout' as const,
});

describe('per holding', () => {
  test('20 units bought at Rs 100, priced at Rs 125: value 2,500, invested 2,000, profit 500 (25%)', () => {
    const [h] = value([inr('NSE:A', 20, 100)], [quote('NSE:A', 125, 120)]).holdings;
    expect(h).toMatchObject({ value: 2500, invested: 2000, pnl: 500, pnlPct: 25, unpriced: false, stale: false });
  });

  test('10 US ETF units at $50 with USD/INR 85 are worth Rs 42,500, keeping the dollar price and rate', () => {
    const [h] = value([usd('US:QQQ', 10, 40)], [quote('US:QQQ', 50, 49)], { fx: fxQuote(85) }).holdings;
    expect(h).toMatchObject({ value: 42_500, price: 50, fxRate: 85, currency: 'USD' });
  });

  test('US profit counts the rupees paid, so a weaker dollar can turn a dollar gain into a rupee loss', () => {
    const bought = { ...usd('US:QQQ', 10, 49), investedInr: 10 * 49 * 90 };
    const v = value([bought], [quote('US:QQQ', 50, 50)], { fx: fxQuote(85) });
    expect(v.holdings[0]).toMatchObject({ value: 42_500, invested: 44_100, pnl: -1_600 });
    expect(v.totals).toMatchObject({ netWorth: 42_500, invested: 44_100, pnl: -1_600 });
  });

  test('without the rupees paid, US cost is converted at the current rate', () => {
    const [h] = value([usd('US:QQQ', 10, 40)], [quote('US:QQQ', 50, 49)], { fx: fxQuote(85) }).holdings;
    expect(h).toMatchObject({ invested: 34_000, pnl: 8_500, pnlPct: 25 });
  });

  test('rupee holdings carry no exchange rate', () => {
    expect(value([inr('NSE:A', 1, 1)], [quote('NSE:A', 2, 1)]).holdings[0]!.fxRate).toBeNull();
  });
});

describe('net worth', () => {
  test('Rs 5,00,000 Indian + Rs 2,00,000 US + Rs 3,00,000 deposits = Rs 10,00,000', () => {
    const v = value(
      [inr('NSE:A', 5000, 80), usd('US:QQQ', 40, 50)],
      [quote('NSE:A', 100, 100), quote('US:QQQ', 50, 50)],
      { fx: fxQuote(100), deposits: [deposit(300_000)] },
    );
    expect(v.totals.netWorth).toBe(1_000_000);
    expect(v.totals.invested).toBe(400_000 + 200_000 + 300_000);
    expect(v.totals.incomplete).toBe(false);
  });

  test('an empty portfolio is worth Rs 0', () => {
    const v = value([], []);
    expect(v.totals).toMatchObject({ netWorth: 0, invested: 0, pnl: 0, pnlPct: null, dayChange: 0, incomplete: false });
    expect(v.allocation).toEqual({ assetType: [], geography: [], class: [] });
  });
});

describe("the day's change", () => {
  test('10 units that closed at Rs 200 and now trade at Rs 210 are up Rs 100 (5%)', () => {
    const v = value([inr('NSE:A', 10, 150)], [quote('NSE:A', 210, 200)]);
    expect(v.holdings[0]).toMatchObject({ dayChange: 100, dayChangePct: 5 });
    expect(v.totals).toMatchObject({ dayChange: 100, dayChangePct: 5, dayChangeIncomplete: false });
  });

  test('a holding with no previous close is left out and the change is flagged incomplete', () => {
    const v = value([inr('NSE:A', 10, 150), inr('NSE:B', 1, 10)], [quote('NSE:A', 210, 200), quote('NSE:B', 50, null)]);
    expect(v.holdings[1]).toMatchObject({ dayChange: null, value: 50 });
    expect(v.totals.dayChange).toBe(100);
    expect(v.totals.dayChangeIncomplete).toBe(true);
    expect(v.totals.netWorth).toBe(2150);
  });

  const running = { ...deposit(100_000), startDate: '2025-01-01', interestType: 'quarterly' as const, ratePct: 8 };

  test('a deposit before maturity adds nothing to the day change or to profit', () => {
    const v = value([], [], { deposits: [{ ...running, maturityDate: '2027-01-01' }] });
    expect(v.deposits[0]).toMatchObject({ value: 100_000, accruedInterest: 0, dayChange: 0 });
    expect(v.totals).toMatchObject({ netWorth: 100_000, pnl: 0, dayChange: 0 });
  });

  test('on its maturity date a deposit adds its interest to the day change', () => {
    const v = value([], [], { deposits: [{ ...running, maturityDate: '2026-01-01' }] });
    expect(v.totals.dayChange).toBeCloseTo(8_243.22, 2);
    expect(v.totals.pnl).toBeCloseTo(8_243.22, 2);
    expect(v.totals.netWorth).toBeCloseTo(108_243.22, 2);
    expect(v.totals.dayChangePct).toBeCloseTo(8.24322, 4);
  });
});

describe('allocation', () => {
  test('Rs 8,00,000 in India and Rs 2,00,000 in the US split 80% / 20%', () => {
    const v = value(
      [inr('NSE:A', 8000, 80), usd('US:QQQ', 40, 50)],
      [quote('NSE:A', 100, 100), quote('US:QQQ', 50, 50)],
      { fx: fxQuote(100) },
    );
    expect(v.allocation.geography).toEqual([
      { key: 'india', label: 'India', value: 800_000, pct: 80 },
      { key: 'us', label: 'US', value: 200_000, pct: 20 },
    ]);
  });

  test('every split totals 100% across all five asset types', () => {
    const v = value(
      [
        inr('NSE:A', 10, 10),
        inr('NSE:ETF', 10, 10, { assetType: 'in_etf' }),
        inr('MF:X', 10, 10, { assetType: 'mutual_fund' }),
        usd('US:QQQ', 3, 10),
      ],
      [quote('NSE:A', 33, 30), quote('NSE:ETF', 17, 16), quote('MF:X', 41, 40), quote('US:QQQ', 7, 7)],
      { fx: fxQuote(91.3), deposits: [deposit(12_345)] },
    );
    for (const split of Object.values(v.allocation)) {
      expect(split.reduce((a, s) => a + s.pct, 0)).toBeCloseTo(100, 9);
      expect(split.reduce((a, s) => a + s.value, 0)).toBeCloseTo(v.totals.netWorth, 6);
    }
    expect(v.allocation.assetType.map((s) => s.key)).toEqual(['in_stock', 'in_etf', 'mutual_fund', 'us_etf', 'fixed_deposit']);
  });

  test('default classes: deposits are debt, stocks equity, funds and ETFs equity unless identified otherwise', () => {
    const v = value(
      [
        inr('NSE:A', 1, 1),
        inr('NSE:ETF', 1, 1, { assetType: 'in_etf' }),
        inr('MF:LIQ', 1, 1, { assetType: 'mutual_fund', classHint: 'debt' }),
        inr('NSE:GOLD', 1, 1, { assetType: 'in_etf', classHint: 'other' }),
      ],
      [quote('NSE:A', 100, 100), quote('NSE:ETF', 100, 100), quote('MF:LIQ', 100, 100), quote('NSE:GOLD', 100, 100)],
      { deposits: [deposit(100)] },
    );
    expect(v.holdings.map((h) => h.class)).toEqual(['equity', 'equity', 'debt', 'other']);
    expect(Object.fromEntries(v.allocation.class.map((s) => [s.key, s.value]))).toEqual({ equity: 200, debt: 200, other: 100 });
  });

  test('a user override wins over the default', () => {
    const v = value([inr('NSE:ETF', 1, 1, { assetType: 'in_etf' })], [quote('NSE:ETF', 100, 100)], {
      classOverrides: { 'NSE:ETF': 'other' },
    });
    expect(v.holdings[0]!.class).toBe('other');
  });
});

describe('never inventing a value', () => {
  test('a holding never priced is unpriced, excluded, and net worth is flagged incomplete', () => {
    const v = value([inr('NSE:A', 10, 100), inr('NSE:NEW', 5, 10)], [quote('NSE:A', 110, 100)]);
    expect(v.holdings[1]).toMatchObject({ unpriced: true, value: null, price: null });
    expect(v.totals.netWorth).toBe(1100);
    expect(v.totals.incomplete).toBe(true);
    expect(v.totals.missing).toEqual(['NSE:NEW (no price)']);
  });

  test('a US holding with no rate ever obtained is unpriced', () => {
    const v = value([usd('US:QQQ', 10, 40)], [quote('US:QQQ', 50, 49)]);
    expect(v.holdings[0]).toMatchObject({ unpriced: true, value: null, price: 50 });
    expect(v.totals.missing).toEqual(['US:QQQ (no USD/INR rate)']);
  });

  test('a stale price is still used and marked with its time', () => {
    const v = value([inr('NSE:A', 10, 100)], [quote('NSE:A', 110, 100, { stale: true })]);
    expect(v.holdings[0]).toMatchObject({ value: 1100, stale: true, priceAt: AT });
    expect(v.totals).toMatchObject({ stale: true, incomplete: false });
  });

  test('a stale exchange rate marks US holdings stale but not rupee ones', () => {
    const v = value([inr('NSE:A', 1, 1), usd('US:QQQ', 10, 40)], [quote('NSE:A', 2, 1), quote('US:QQQ', 50, 49)], {
      fx: fxQuote(85, true),
    });
    expect(v.holdings.map((h) => h.stale)).toEqual([false, true]);
    expect(v.holdings[1]!.value).toBe(42_500);
    expect(v.fx).toEqual({ rate: 85, at: AT, stale: true });
  });

  test('holdings from a source that needs sign-in are marked stale', () => {
    const v = value([inr('NSE:A', 10, 100)], [quote('NSE:A', 110, 100)], {
      sourceStates: { kite: 'needs_sign_in', indmoney: 'disconnected', groww: 'disconnected' },
    });
    expect(v.holdings[0]!.stale).toBe(true);
  });
});
