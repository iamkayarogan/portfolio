import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { LOOPBACK_HOST, buildApp } from '../src/app.js';
import { silentLogger } from '../src/log.js';
import { PRICE_INTERVAL_MS, Scheduler } from '../src/scheduler.js';
import { connect, harness, inr, type Harness } from './helpers.js';

const PORT = 4700;
const HOST = { host: `127.0.0.1:${PORT}` };

function app(h: Harness = harness()) {
  return { h, app: buildApp({ tracker: h.tracker, repo: h.repo, log: silentLogger, port: PORT }) };
}

afterEach(() => vi.useRealTimers());

describe('local access only', () => {
  test('the listener is bound to the loopback address', async () => {
    const { app: a } = app();
    await a.listen({ host: LOOPBACK_HOST, port: 0 });
    expect((a.server.address() as AddressInfo).address).toBe('127.0.0.1');
    await a.close();
  });

  test('a request addressed to any other host name is refused', async () => {
    const { app: a } = app();
    expect((await a.inject({ url: '/api/state', headers: { host: '192.168.1.20:4700' } })).statusCode).toBe(403);
    expect((await a.inject({ url: '/api/state', headers: { host: 'evil.example' } })).statusCode).toBe(403);
    expect((await a.inject({ url: '/api/state', headers: HOST })).statusCode).toBe(200);
  });

  test('the dashboard needs no login of its own', async () => {
    const res = await app().app.inject({ url: '/api/state', headers: HOST });
    expect(res.json().sources.map((s: { state: string }) => s.state)).toEqual(['disconnected', 'disconnected', 'disconnected']);
  });
});

describe('connecting a source', () => {
  test('start sends the browser to the provider', async () => {
    const res = await app().app.inject({ url: '/auth/kite/start', headers: HOST });
    expect(res.statusCode).toBe(302);
    expect(res.headers.location).toBe('https://provider.example/authorize');
  });

  test('a successful callback connects the source and syncs it', async () => {
    const { h, app: a } = app();
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    const res = await a.inject({ url: '/auth/kite/callback?code=abc&state=s', headers: HOST });
    expect(res.headers.location).toBe('/');
    expect(h.repo.status('kite').state).toBe('connected');
    expect(h.repo.holdings('kite')).toHaveLength(1);
  });

  test('an abandoned sign-in leaves the source disconnected', async () => {
    const { h, app: a } = app();
    await a.inject({ url: '/auth/kite/start', headers: HOST });
    // The user closes the provider page: no callback ever arrives.
    expect(h.repo.status('kite').state).toBe('disconnected');
    expect(h.kite.holdingsCalls).toBe(0);
  });

  test('a provider refusal leaves it disconnected and reports the failure', async () => {
    const { h, app: a } = app();
    const res = await a.inject({ url: '/auth/indmoney/callback?error=access_denied', headers: HOST });
    expect(res.headers.location).toBe('/?signin_error=indmoney');
    expect(h.repo.status('indmoney').state).toBe('disconnected');
    expect(h.indmoney.holdingsCalls).toBe(0);
  });

  test('an unknown source is not found', async () => {
    expect((await app().app.inject({ url: '/auth/robinhood/start', headers: HOST })).statusCode).toBe(404);
  });

  test('no endpoint lets the browser name a tool to call', async () => {
    const { app: a } = app();
    await a.ready();
    const routes = a.printRoutes({ commonPrefix: false });
    expect(routes).not.toMatch(/tool|\/call\b|mcp|order|trade/i);
  });

  test('disconnect removes the source', async () => {
    const { h, app: a } = app();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    await h.tracker.syncAll();
    const res = await a.inject({ method: 'POST', url: '/api/sources/kite/disconnect', headers: HOST });
    expect(res.json().valuation.holdings).toEqual([]);
    expect(h.repo.status('kite').state).toBe('disconnected');
  });

  test('manual refresh syncs every connected source immediately', async () => {
    const { h, app: a } = app();
    connect(h, 'kite');
    connect(h, 'indmoney');
    await a.inject({ method: 'POST', url: '/api/refresh', headers: HOST });
    expect([h.kite.holdingsCalls, h.indmoney.holdingsCalls]).toEqual([1, 1]);
  });
});

describe('deposits API', () => {
  const valid = {
    bank: 'HDFC Bank', principal: 100000, ratePct: 8,
    startDate: '2025-01-01', maturityDate: '2099-01-01', interestType: 'quarterly',
  };
  const post = (a: ReturnType<typeof app>['app'], body: object) =>
    a.inject({ method: 'POST', url: '/api/deposits', headers: HOST, payload: body });

  test('a valid deposit is saved and appears in the state', async () => {
    const { app: a } = app();
    const res = await post(a, valid);
    expect(res.statusCode).toBe(200);
    expect(res.json().valuation.deposits).toHaveLength(1);
    expect(res.json().valuation.totals.netWorth).toBe(100000);
    expect(res.json().valuation.totals.pnl).toBe(0);
  });

  test.each([
    [{ maturityDate: '2025-01-01' }, 'maturityDate'],
    [{ principal: 0 }, 'principal'],
    [{ ratePct: -2 }, 'ratePct'],
  ])('%j is rejected and nothing is saved', async (patch, field) => {
    const { h, app: a } = app();
    const res = await post(a, { ...valid, ...patch });
    expect(res.statusCode).toBe(400);
    expect(res.json().field).toBe(field);
    expect(h.repo.deposits()).toEqual([]);
  });

  test('edit is validated the same way; delete removes it', async () => {
    const { h, app: a } = app();
    await post(a, valid);
    const id = h.repo.deposits()[0]!.id;
    const bad = await a.inject({ method: 'PUT', url: `/api/deposits/${id}`, headers: HOST, payload: { ...valid, principal: -1 } });
    expect(bad.statusCode).toBe(400);
    const good = await a.inject({ method: 'PUT', url: `/api/deposits/${id}`, headers: HOST, payload: { ...valid, ratePct: 6.5 } });
    expect(good.json().valuation.deposits[0].ratePct).toBe(6.5);
    const gone = await a.inject({ method: 'DELETE', url: `/api/deposits/${id}`, headers: HOST });
    expect(gone.json().valuation.deposits).toEqual([]);
    expect((await a.inject({ method: 'DELETE', url: `/api/deposits/${id}`, headers: HOST })).statusCode).toBe(404);
  });
});

describe('holding class and history API', () => {
  test('an ETF can be reclassified; a stock cannot', async () => {
    const { h, app: a } = app();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:GOLDETF', 1, 1, { assetType: 'in_etf' }), inr('NSE:INFY', 1, 1)];
    await h.tracker.syncAll();
    const put = (body: object) => a.inject({ method: 'PUT', url: '/api/holdings/class', headers: HOST, payload: body });
    expect((await put({ instrumentKey: 'NSE:GOLDETF', class: 'other' })).statusCode).toBe(200);
    expect(h.repo.classOverrides()).toEqual({ 'NSE:GOLDETF': 'other' });
    expect((await put({ instrumentKey: 'NSE:INFY', class: 'debt' })).statusCode).toBe(400);
    expect((await put({ instrumentKey: 'NSE:GOLDETF', class: 'crypto' })).statusCode).toBe(400);
    expect((await put({ instrumentKey: 'NSE:NOPE', class: 'debt' })).statusCode).toBe(404);
  });

  test('history returns snapshots for a period and rejects unknown periods', async () => {
    const { h, app: a } = app();
    h.repo.saveSnapshot({ date: '2020-01-01', netWorth: 1, invested: 1, byAssetType: {} });
    const all = await a.inject({ url: '/api/history?period=all', headers: HOST });
    expect(all.json().snapshots).toHaveLength(1);
    expect((await a.inject({ url: '/api/history?period=1m', headers: HOST })).json().snapshots).toEqual([]);
    expect((await a.inject({ url: '/api/history?period=5y', headers: HOST })).statusCode).toBe(400);
  });
});

describe('timed refresh', () => {
  async function running() {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T05:00:00Z')); // 10:30 IST, market open
    const h = harness();
    connect(h, 'kite');
    h.kite.holdings = [inr('NSE:INFY', 10, 100)];
    h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price: 110, previousClose: 105, currency: 'INR' }];
    await h.tracker.syncAll();
    const scheduler = new Scheduler(h.tracker, silentLogger);
    scheduler.start();
    return { h, scheduler };
  }

  test('prices refresh every 60 seconds while a dashboard is open, and each refresh is pushed to it', async () => {
    const { h, scheduler } = await running();
    const pushed: number[] = [];
    const close = h.tracker.subscribe((s) => pushed.push(s.valuation.totals.netWorth));
    await vi.advanceTimersByTimeAsync(PRICE_INTERVAL_MS * 3);
    expect(h.kite.quotesCalls).toBe(3);
    expect(pushed).toEqual([1100, 1100, 1100]);

    h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price: 120, previousClose: 105, currency: 'INR' }];
    await vi.advanceTimersByTimeAsync(PRICE_INTERVAL_MS);
    expect(pushed.at(-1)).toBe(1200);
    close();
    scheduler.stop();
  });

  test('timed price fetches stop when the last dashboard closes', async () => {
    const { h, scheduler } = await running();
    const closeA = h.tracker.subscribe(() => {});
    const closeB = h.tracker.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(PRICE_INTERVAL_MS);
    closeA();
    await vi.advanceTimersByTimeAsync(PRICE_INTERVAL_MS);
    expect(h.kite.quotesCalls).toBe(2);
    closeB();
    await vi.advanceTimersByTimeAsync(PRICE_INTERVAL_MS * 10);
    expect(h.kite.quotesCalls).toBe(2);
    scheduler.stop();
  });

  test('with no dashboard open, no timed price fetch is ever made', async () => {
    const { h, scheduler } = await running();
    await vi.advanceTimersByTimeAsync(PRICE_INTERVAL_MS * 20);
    expect(h.kite.quotesCalls).toBe(0);
    scheduler.stop();
  });

  test('holdings still sync every 15 minutes with no dashboard open', async () => {
    const { h, scheduler } = await running();
    const before = h.kite.holdingsCalls;
    await vi.advanceTimersByTimeAsync(31 * 60_000);
    expect(h.kite.holdingsCalls).toBe(before + 2);
    scheduler.stop();
  });
});
