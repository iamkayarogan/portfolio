import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { FX_KEY } from '../src/repo.js';
import { NeedsSignInError, RateLimitedError } from '../src/sources/types.js';
import { BACKOFF_MAX_MS } from '../src/tracker.js';
import { connect, harness, inr, usd } from './helpers.js';

afterEach(() => vi.useRealTimers());

describe('syncing holdings', () => {
  test('records holdings from both connected sources', async () => {
    const h = harness();
    connect(h, 'kite');
    connect(h, 'tickertape');
    h.kite.holdings = [inr('NSE:INFY', 10, 100), inr('MF:INF1', 5, 50, { assetType: 'mutual_fund' })];
    h.tickertape.holdings = [usd('US:QQQ', 2, 500)];
    await h.tracker.syncAll();
    expect(h.repo.holdings('kite').map((x) => x.instrumentKey).sort()).toEqual(['MF:INF1', 'NSE:INFY']);
    expect(h.repo.holdings('tickertape')[0]).toMatchObject({ instrumentKey: 'US:QQQ', currency: 'USD', quantity: 2 });
    expect(h.repo.status('kite')).toMatchObject({ state: 'connected', lastError: null });
    expect(h.repo.status('kite').lastSuccessAt).not.toBeNull();
  });

  test('a holding no longer returned is removed', async () => {
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100), inr('NSE:TCS', 1, 3000)];
    await h.tracker.syncAll();
    h.kite.holdings = [inr('NSE:TCS', 1, 3000)];
    await h.tracker.syncAll();
    expect(h.repo.holdings().map((x) => x.instrumentKey)).toEqual(['NSE:TCS']);
  });

  test('only one source connected: it syncs, the other is not contacted', async () => {
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    await h.tracker.syncAll();
    expect(h.repo.holdings()).toHaveLength(1);
    expect(h.tickertape.holdingsCalls).toBe(0);
    expect(h.repo.status('tickertape').state).toBe('disconnected');
  });

  test('an unreachable source keeps its last holdings and is marked failing', async () => {
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    await h.tracker.syncAll();
    const lastGood = h.repo.status('kite').lastSuccessAt;
    h.kite.holdingsError = new Error('fetch failed');
    await h.tracker.syncAll();
    expect(h.repo.holdings('kite')).toHaveLength(1);
    expect(h.repo.status('kite')).toMatchObject({ state: 'failing', lastSuccessAt: lastGood, lastError: 'fetch failed' });
  });

  test('one source failing does not stop the other updating', async () => {
    const h = harness();
    connect(h, 'kite');
    connect(h, 'tickertape');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    h.tickertape.holdings = [usd('US:QQQ', 2, 500)];
    await h.tracker.syncAll();
    h.kite.holdingsError = new Error('boom');
    h.tickertape.holdings = [usd('US:QQQ', 3, 500)];
    await h.tracker.syncAll();
    expect(h.repo.holdings('kite')[0]!.quantity).toBe(10);
    expect(h.repo.holdings('tickertape')[0]!.quantity).toBe(3);
  });

  test('a failing source recovers on the next successful sync', async () => {
    const h = harness();
    connect(h, 'kite');
    h.kite.holdingsError = new Error('boom');
    await h.tracker.syncAll();
    h.kite.holdingsError = null;
    await h.tracker.syncAll();
    expect(h.repo.status('kite').state).toBe('connected');
  });

  test('needs no AI model, key or assistant, and the project depends on none', async () => {
    for (const key of Object.keys(process.env)) {
      if (/ANTHROPIC|OPENAI|GEMINI|CLAUDE/i.test(key)) vi.stubEnv(key, '');
    }
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    await h.tracker.syncAll();
    expect(h.repo.holdings()).toHaveLength(1);
    vi.unstubAllEnvs();
    const pkg = JSON.parse(readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8')) as {
      dependencies: Record<string, string>;
    };
    expect(Object.keys(pkg.dependencies).filter((d) => /anthropic|openai|langchain|genai|llm/i.test(d))).toEqual([]);
  });
});

describe('expired sessions', () => {
  test('a session that cannot be renewed stops all calls to that source', async () => {
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    await h.tracker.syncAll();
    h.kite.holdingsError = new NeedsSignInError();
    await h.tracker.syncAll();
    expect(h.repo.status('kite').state).toBe('needs_sign_in');
    expect(h.repo.holdings('kite')).toHaveLength(1);

    const before = { holdings: h.kite.holdingsCalls, quotes: h.kite.quotesCalls };
    await h.tracker.syncAll();
    await h.tracker.refreshPrices({ force: true });
    expect({ holdings: h.kite.holdingsCalls, quotes: h.kite.quotesCalls }).toEqual(before);
  });

  test('a renewed session is invisible: the sync just succeeds', async () => {
    // Renewal happens inside the session; the adapter call resolves normally.
    const h = harness();
    connect(h, 'tickertape');
    h.tickertape.holdings = [usd('US:QQQ', 2, 500)];
    await h.tracker.syncAll();
    expect(h.repo.status('tickertape').state).toBe('connected');
  });

  test('signing in again clears the expired token and resumes syncing', async () => {
    const h = harness();
    h.creds.update('kite', { tokens: { access_token: 'old-token-value' } });
    h.repo.setStatus('kite', { state: 'needs_sign_in' });
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    expect(await h.tracker.startSignIn('kite')).toBe('https://provider.example/authorize');
    expect(h.creds.hasTokens('kite')).toBe(false);
    await h.tracker.finishSignIn('kite', { code: 'c', state: 's' });
    expect(h.repo.status('kite').state).toBe('connected');
    expect(h.repo.holdings('kite')).toHaveLength(1);
  });
});

describe('respecting source limits', () => {
  test('rate-limit signals double the wait up to 15 minutes, and success resets it', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T05:00:00Z')); // 10:30 IST, a Wednesday
    const h = harness();
    connect(h, 'kite');
    h.kite.holdingsError = new RateLimitedError();

    const waits: number[] = [];
    for (let i = 0; i < 6; i++) {
      await h.tracker.syncAll();
      waits.push(h.tracker.backoffWaitMs('kite'));
      vi.advanceTimersByTime(h.tracker.backoffWaitMs('kite'));
    }
    expect(waits).toEqual([60_000, 120_000, 240_000, 480_000, 900_000, BACKOFF_MAX_MS]);

    // While waiting, the source is not contacted at all.
    const calls = h.kite.holdingsCalls;
    await h.tracker.syncAll(); // sets a new wait
    await h.tracker.syncAll();
    await h.tracker.refreshPrices({ force: true });
    expect(h.kite.holdingsCalls).toBe(calls + 1);
    expect(h.kite.quotesCalls).toBe(0);

    vi.advanceTimersByTime(BACKOFF_MAX_MS);
    h.kite.holdingsError = null;
    await h.tracker.syncAll();
    expect(h.tracker.backoffWaitMs('kite')).toBe(0);
    expect(h.repo.status('kite').state).toBe('connected');
  });

  test('timed price fetches are never closer together than the interval', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T05:00:00Z'));
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price: 110, previousClose: 105, currency: 'INR' }];
    await h.tracker.syncAll();
    await h.tracker.refreshPrices();
    await h.tracker.refreshPrices();
    vi.advanceTimersByTime(30_000);
    await h.tracker.refreshPrices();
    expect(h.kite.quotesCalls).toBe(1);
    vi.advanceTimersByTime(30_000);
    await h.tracker.refreshPrices();
    expect(h.kite.quotesCalls).toBe(2);
  });

  test('with the market closed, timed fetches drop to one every 30 minutes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T16:00:00Z')); // 21:30 IST
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price: 110, previousClose: 105, currency: 'INR' }];
    await h.tracker.syncAll();
    await h.tracker.refreshPrices();
    vi.advanceTimersByTime(10 * 60_000);
    await h.tracker.refreshPrices();
    expect(h.kite.quotesCalls).toBe(1);
    vi.advanceTimersByTime(20 * 60_000);
    await h.tracker.refreshPrices();
    expect(h.kite.quotesCalls).toBe(2);
  });
});

describe('prices', () => {
  test('a failed refresh keeps the earlier price and its time, marked stale', async () => {
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price: 110, previousClose: 105, currency: 'INR' }];
    await h.tracker.syncAll();
    await h.tracker.refreshPrices({ force: true });
    const first = h.repo.quotes()['NSE:INFY']!;
    expect(first).toMatchObject({ price: 110, stale: false });

    h.kite.quotesError = new Error('timeout');
    await h.tracker.refreshPrices({ force: true });
    expect(h.repo.quotes()['NSE:INFY']).toEqual({ ...first, stale: true });
    expect(h.tracker.state().valuation.holdings[0]).toMatchObject({ price: 110, stale: true, priceAt: first.fetchedAt });
  });

  test('a fund with no previous NAV gains one when its NAV changes', async () => {
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('MF:INF1', 10, 100, { assetType: 'mutual_fund' })];
    h.kite.quotes = [{ instrumentKey: 'MF:INF1', price: 120, previousClose: null, currency: 'INR' }];
    await h.tracker.syncAll();
    await h.tracker.refreshPrices({ force: true });
    expect(h.repo.quotes()['MF:INF1']!.previousClose).toBeNull();
    expect(h.tracker.state().valuation.totals.dayChangeIncomplete).toBe(true);

    await h.tracker.refreshPrices({ force: true }); // same NAV: nothing to learn
    expect(h.repo.quotes()['MF:INF1']!.previousClose).toBeNull();

    h.kite.quotes = [{ instrumentKey: 'MF:INF1', price: 121.5, previousClose: null, currency: 'INR' }];
    await h.tracker.refreshPrices({ force: true });
    expect(h.repo.quotes()['MF:INF1']).toMatchObject({ price: 121.5, previousClose: 120 });
    expect(h.tracker.state().valuation.holdings[0]!.dayChange).toBeCloseTo(15, 6);
  });

  test('USD/INR prefers the live rate and falls back to the public one', async () => {
    const h = harness();
    connect(h, 'tickertape');
    h.tickertape.holdings = [usd('US:QQQ', 10, 40)];
    h.tickertape.quotes = [{ instrumentKey: 'US:QQQ', price: 50, previousClose: 49, currency: 'USD' }];
    await h.tracker.syncAll();

    h.fx.live = 85;
    h.fx.public = 84;
    await h.tracker.refreshPrices({ force: true });
    expect(h.repo.quotes()[FX_KEY]).toMatchObject({ price: 85, stale: false });
    expect(h.fx.publicCalls).toBe(0);

    h.fx.live = null;
    await h.tracker.refreshPrices({ force: true });
    expect(h.repo.quotes()[FX_KEY]).toMatchObject({ price: 84, stale: false });
  });

  test('an unavailable rate falls back to the last one obtained, marked stale', async () => {
    const h = harness();
    connect(h, 'tickertape');
    h.tickertape.holdings = [usd('US:QQQ', 10, 40)];
    h.tickertape.quotes = [{ instrumentKey: 'US:QQQ', price: 50, previousClose: 49, currency: 'USD' }];
    await h.tracker.syncAll();
    h.fx.live = 85;
    await h.tracker.refreshPrices({ force: true });

    h.fx.live = null;
    h.fx.public = null;
    await h.tracker.refreshPrices({ force: true });
    expect(h.repo.quotes()[FX_KEY]).toMatchObject({ price: 85, stale: true });
    const us = h.tracker.state().valuation.holdings[0]!;
    expect(us.value).toBe(42_500);
    expect(us.stale).toBe(true);
  });

  test('a rupee-only portfolio never asks for an exchange rate', async () => {
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    await h.tracker.syncAll();
    await h.tracker.refreshPrices({ force: true });
    expect(h.fx.liveCalls + h.fx.publicCalls).toBe(0);
  });
});

describe('class overrides', () => {
  test('an override survives a sync', async () => {
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:GOLDETF', 10, 50, { assetType: 'in_etf' })];
    h.kite.quotes = [{ instrumentKey: 'NSE:GOLDETF', price: 60, previousClose: 59, currency: 'INR' }];
    await h.tracker.syncAll();
    await h.tracker.refreshPrices({ force: true });
    h.repo.setClassOverride('NSE:GOLDETF', 'other');
    await h.tracker.syncAll();
    const state = h.tracker.state();
    expect(state.valuation.holdings[0]!.class).toBe('other');
    expect(state.valuation.allocation.class).toEqual([{ key: 'other', label: 'Other', value: 600, pct: 100 }]);
  });
});

describe('disconnecting', () => {
  test('removes tokens and holdings but keeps recorded history', async () => {
    const h = harness();
    connect(h, 'kite');
    h.creds.update('kite', { tokens: { access_token: 'some-token-value' }, client: { client_id: 'c' } });
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price: 110, previousClose: 105, currency: 'INR' }];
    await h.tracker.syncAll();
    await h.tracker.refreshPrices({ force: true });
    h.tracker.revalue();
    const before = h.repo.snapshots();
    expect(before).toHaveLength(1);

    await h.tracker.disconnect('kite');
    expect(h.creds.get('kite')).toEqual({});
    expect(h.repo.holdings()).toEqual([]);
    expect(h.repo.status('kite').state).toBe('disconnected');
    expect(h.sessions.kite.closed).toBe(true);
    expect(h.repo.snapshots()).toEqual(before);
  });
});
