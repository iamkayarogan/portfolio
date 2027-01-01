import { afterEach, describe, expect, test, vi } from 'vitest';
import { history } from '../src/history.js';
import { NeedsSignInError } from '../src/sources/types.js';
import { connect, harness, inr, type Harness } from './helpers.js';

afterEach(() => vi.useRealTimers());

async function priced(h: Harness, price: number): Promise<void> {
  connect(h, 'kite');
  h.kite.holdings = [inr('NSE:INFY', 10, 100)];
  h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price, previousClose: 100, currency: 'INR' }];
  await h.tracker.syncAll();
  await h.tracker.refreshPrices({ force: true });
}

describe('daily snapshot', () => {
  test('the first valuation of the day creates a snapshot', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-10T05:00:00Z'));
    const h = harness();
    await priced(h, 110);
    h.tracker.revalue();
    expect(h.repo.snapshots()).toEqual([
      { date: '2026-03-10', netWorth: 1100, invested: 1000, byAssetType: { in_stock: 1100 } },
    ]);
  });

  test('a later valuation the same day replaces it: still exactly one', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-10T05:00:00Z'));
    const h = harness();
    await priced(h, 110);
    h.tracker.revalue();
    vi.setSystemTime(new Date('2026-03-10T09:00:00Z'));
    h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price: 120, previousClose: 100, currency: 'INR' }];
    await h.tracker.refreshPrices({ force: true });
    h.tracker.revalue();
    expect(h.repo.snapshots()).toHaveLength(1);
    expect(h.repo.snapshots()[0]).toMatchObject({ date: '2026-03-10', netWorth: 1200 });
  });

  test('past midnight India time a new day starts and the previous one is untouched', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-10T18:00:00Z')); // 23:30 IST on the 10th
    const h = harness();
    await priced(h, 110);
    h.tracker.revalue();
    vi.setSystemTime(new Date('2026-03-10T18:45:00Z')); // 00:15 IST on the 11th, still the 10th in UTC
    h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price: 130, previousClose: 110, currency: 'INR' }];
    await h.tracker.refreshPrices({ force: true });
    h.tracker.revalue();
    expect(h.repo.snapshots().map((s) => [s.date, s.netWorth])).toEqual([
      ['2026-03-10', 1100],
      ['2026-03-11', 1300],
    ]);
  });
});

describe('incomplete valuations are not recorded', () => {
  test('a source that needs sign-in: nothing written, the existing snapshot is kept', async () => {
    const h = harness();
    await priced(h, 110);
    h.tracker.revalue();
    const before = h.repo.snapshots();
    h.kite.holdingsError = new NeedsSignInError();
    await h.tracker.syncAll();
    h.repo.addDeposit({
      bank: 'SBI', label: null, principal: 5000, ratePct: 7,
      startDate: '2020-01-01', maturityDate: '2040-01-01', interestType: 'payout',
    });
    h.tracker.revalue();
    expect(h.repo.snapshots()).toEqual(before);
  });

  test('a signed-out source that held nothing does not stop the record', async () => {
    const h = harness();
    connect(h, 'groww');
    await priced(h, 110);
    h.groww.holdingsError = new NeedsSignInError();
    await h.tracker.syncAll();
    h.tracker.revalue();
    expect(h.repo.status('groww').state).toBe('needs_sign_in');
    expect(h.repo.snapshots()).toHaveLength(1);
  });

  test('a signed-out source that never synced: nothing written, since what it holds is unknown', async () => {
    const h = harness();
    connect(h, 'groww');
    h.groww.holdingsError = new NeedsSignInError();
    await priced(h, 110);
    h.tracker.revalue();
    expect(h.repo.snapshots()).toHaveLength(0);
  });

  test('a failing source: nothing written', async () => {
    const h = harness();
    await priced(h, 110);
    h.kite.holdingsError = new Error('down');
    await h.tracker.syncAll();
    h.tracker.revalue();
    expect(h.repo.snapshots()).toEqual([]);
  });

  test('an unpriced holding: nothing written', async () => {
    const h = harness();
    await priced(h, 110);
    h.kite.holdings = [inr('NSE:INFY', 10, 100), inr('NSE:NEW', 1, 10)];
    await h.tracker.syncAll();
    h.tracker.revalue();
    expect(h.tracker.state().valuation.totals.incomplete).toBe(true);
    expect(h.repo.snapshots()).toEqual([]);
  });

  test('nothing is recorded before anything has been added', () => {
    const h = harness();
    h.tracker.revalue();
    expect(h.repo.snapshots()).toEqual([]);
  });
});

describe('history query', () => {
  const seed = (h: Harness, dates: string[]) =>
    dates.forEach((date, i) => h.repo.saveSnapshot({ date, netWorth: 1000 + i, invested: 900, byAssetType: {} }));

  test('no history yet returns an empty series', () => {
    expect(history(harness().repo, '3m', '2026-06-30')).toEqual([]);
  });

  test('three months returns that window in date order', () => {
    const h = harness();
    seed(h, ['2026-06-29', '2025-12-01', '2026-03-31', '2026-03-30', '2026-06-30']);
    expect(history(h.repo, '3m', '2026-06-30').map((s) => s.date)).toEqual(['2026-03-31', '2026-06-29', '2026-06-30']);
  });

  test.each([
    ['1m', ['2026-06-01', '2026-06-30']],
    ['1y', ['2025-07-01', '2026-06-01', '2026-06-30']],
    ['all', ['2024-01-01', '2025-07-01', '2026-06-01', '2026-06-30']],
  ] as const)('period %s', (period, expected) => {
    const h = harness();
    seed(h, ['2024-01-01', '2025-07-01', '2026-06-01', '2026-06-30']);
    expect(history(h.repo, period, '2026-06-30').map((s) => s.date)).toEqual(expected);
  });

  test('days the app did not run stay absent: nothing is backfilled', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-03-10T05:00:00Z'));
    const h = harness();
    await priced(h, 110);
    h.tracker.revalue();
    vi.setSystemTime(new Date('2026-03-14T05:00:00Z')); // started again after three days off
    await h.tracker.refreshPrices({ force: true });
    h.tracker.revalue();
    expect(history(h.repo, 'all', '2026-03-14').map((s) => s.date)).toEqual(['2026-03-10', '2026-03-14']);
  });
});
