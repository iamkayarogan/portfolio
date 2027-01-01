import { createServer } from 'node:http';
import { describe, expect, test } from 'vitest';
import { GrowwAdapter } from '../src/sources/groww.js';
import { CallbackRelay } from '../src/sources/relay.js';
import { MalformedResponseError, type ToolCaller, type ToolResult } from '../src/sources/types.js';
import { connect, fakeCaller, fixture, harness, inr } from './helpers.js';

const row = (extra: object) => ({ trading_symbol: 'INFY', isin: 'INE009A01021', quantity: 10, average_price: 100, ...extra });
const holdings = (...rows: object[]): ToolResult => ({ structuredContent: { result: { holdings: rows } } });
const price = (symbol: string, ltp: number | null, prev_close = 1) => ({ symbol, ltp, prev_close });

/** Answers holdings from `rows`, and each price search through `search`. */
function adapter(rows: object[], search: (queries: string[], type: string) => object) {
  const searches: { queries: string[]; type: string }[] = [];
  const caller: ToolCaller = {
    async call(tool, args) {
      if (tool === 'get_equity_portfolio_holdings') return holdings(...rows);
      const queries = args.search_queries as string[];
      searches.push({ queries, type: args.query_type as string });
      return { structuredContent: { result: search(queries, args.query_type as string) } };
    },
  };
  return { groww: new GrowwAdapter(caller), searches };
}

describe('groww holdings', () => {
  test('stocks and ETFs are told apart by ISIN and keyed like Zerodha', async () => {
    const { caller } = fakeCaller({ get_equity_portfolio_holdings: fixture('groww-holdings') });
    expect(await new GrowwAdapter(caller).fetchHoldings()).toEqual([
      { source: 'groww', instrumentKey: 'NSE:INFY', name: 'Infosys', assetType: 'in_stock', quantity: 10, averagePrice: 1000.5, currency: 'INR', classHint: null },
      { source: 'groww', instrumentKey: 'NSE:GOLDBEES', name: 'Nippon India ETF Gold BeES', assetType: 'in_etf', quantity: 50, averagePrice: 80, currency: 'INR', classHint: 'other' },
    ]);
  });

  test('an account with nothing in it gives an empty list', async () => {
    const { caller } = fakeCaller({ get_equity_portfolio_holdings: fixture('groww-holdings-empty') });
    expect(await new GrowwAdapter(caller).fetchHoldings()).toEqual([]);
  });

  test('a message in place of the list is a failure, not an empty account', async () => {
    const { caller } = fakeCaller({
      get_equity_portfolio_holdings: { structuredContent: { result: { status: 'temporarily unavailable' } } },
    });
    await expect(new GrowwAdapter(caller).fetchHoldings()).rejects.toBeInstanceOf(MalformedResponseError);
  });

  test.each([
    ['are added when the amount invested counts them', 1300, 13],
    ['are not added twice when the quantity already has them', 1000, 10],
    ['are left out when the amount invested is unknown', null, 10],
  ])('shares being settled %s', async (_name, invested_value, quantity) => {
    const { groww } = adapter([row({ t1_quantity: 3, invested_value })], () => ({}));
    expect((await groww.fetchHoldings())[0]!.quantity).toBe(quantity);
  });
});

describe('groww prices', () => {
  test('recorded answers: NSE price and previous close, searched by ISIN and type', async () => {
    const searches: object[] = [];
    const groww = new GrowwAdapter({
      async call(tool, args) {
        if (tool === 'get_equity_portfolio_holdings') return fixture('groww-holdings');
        searches.push(args);
        return fixture(args.query_type === 'etf' ? 'groww-ltp-etf' : 'groww-ltp-stocks');
      },
    });
    expect(await groww.fetchQuotes(await groww.fetchHoldings())).toEqual([
      { instrumentKey: 'NSE:INFY', price: 1079, previousClose: 1086.4, currency: 'INR' },
      { instrumentKey: 'NSE:GOLDBEES', price: 101.66, previousClose: 101.44, currency: 'INR' },
    ]);
    expect(searches).toEqual([
      { search_queries: ['INE009A01021'], segment: 'CASH', query_type: 'Stocks' },
      { search_queries: ['INF204KB17I5'], segment: 'CASH', query_type: 'etf' },
    ]);
  });

  test("another company's price is never used", async () => {
    const { groww } = adapter([row({ isin: null })], () => ({
      ltp_results: { 'NSE-JSW Infrastructure': price('JSWINFRA', 332), 'NSE-GTL Infrastructure': price('GTLINFRA', 1) },
    }));
    expect(await groww.fetchQuotes(await groww.fetchHoldings())).toEqual([]);
  });

  test('a share listed only on BSE is priced by asking for its ISIN alone', async () => {
    const { groww, searches } = adapter(
      [row({}), row({ trading_symbol: 'CIANAGRO', isin: 'INE052V01019' })],
      (queries) => ({
        ltp_results: {
          ...(queries.includes('INE009A01021') ? { 'NSE-Infosys': price('INFY', 1079) } : {}),
          'BSE-CIAN Agro': price('519477', 870),
        },
      }),
    );
    const quotes = await groww.fetchQuotes(await groww.fetchHoldings());
    expect(quotes.map((q) => [q.instrumentKey, q.price])).toEqual([['NSE:INFY', 1079], ['NSE:CIANAGRO', 870]]);
    expect(searches.map((s) => s.queries)).toEqual([['INE009A01021', 'INE052V01019'], ['INE052V01019']]);
  });

  test('nothing found leaves the holding unpriced', async () => {
    const { groww } = adapter([row({})], () => ({ note: 'No data found' }));
    expect(await groww.fetchQuotes(await groww.fetchHoldings())).toEqual([]);
  });

  test('more than 50 holdings are asked for in batches', async () => {
    const rows = Array.from({ length: 51 }, (_, i) => row({ trading_symbol: `S${i}`, isin: null }));
    const { groww, searches } = adapter(rows, (q) => ({
      ltp_results: Object.fromEntries(q.map((s) => [`NSE-${s}`, price(s, 5)])),
    }));
    expect(await groww.fetchQuotes(await groww.fetchHoldings())).toHaveLength(51);
    expect(searches.map((s) => s.queries.length)).toEqual([50, 1]);
  });
});

describe('groww beside zerodha', () => {
  test('a share held at both keeps the price Zerodha supplied when Groww has none', async () => {
    const h = harness();
    connect(h, 'kite');
    connect(h, 'groww');
    h.kite.holdings = [inr('NSE:INFY', 1, 100)];
    h.kite.quotes = [{ instrumentKey: 'NSE:INFY', price: 120, previousClose: 110, currency: 'INR' }];
    h.groww.holdings = [inr('NSE:INFY', 2, 90, { source: 'groww' })];
    await h.tracker.syncAll();
    await h.tracker.refreshPrices({ force: true });
    await h.tracker.refreshPrices({ force: true });
    const { valuation } = h.tracker.state();
    expect(valuation.holdings.map((x) => [x.source, x.value, x.stale])).toEqual([['kite', 120, false], ['groww', 240, false]]);
    expect(valuation.totals.netWorth).toBe(360);
  });
});

describe('sign-in relay', () => {
  async function freePort(): Promise<number> {
    const s = createServer();
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const { port } = s.address() as { port: number };
    await new Promise((r) => s.close(r));
    return port;
  }

  test("passes the browser from the provider's address to the app's, then gives the port back", async () => {
    const port = await freePort();
    const relay = new CallbackRelay(new URL(`http://localhost:${port}/oauth/callback`), new URL('http://127.0.0.1:4700/auth/groww/callback'));
    await relay.open();
    const base = `http://127.0.0.1:${port}`;
    const res = await fetch(`${base}/oauth/callback?code=a%2Bb&state=s`, { redirect: 'manual' });
    expect([res.status, res.headers.get('location')]).toEqual([302, 'http://127.0.0.1:4700/auth/groww/callback?code=a%2Bb&state=s']);
    expect((await fetch(`${base}/other`, { redirect: 'manual' })).status).toBe(404);
    relay.close();
    await expect(fetch(`${base}/oauth/callback`)).rejects.toThrow();
  });

  test('fails when something else is using the port', async () => {
    const port = await freePort();
    const url = new URL(`http://localhost:${port}/oauth/callback`);
    const first = new CallbackRelay(url, url);
    await first.open();
    await expect(new CallbackRelay(url, url).open()).rejects.toThrow(/EADDRINUSE/);
    first.close();
  });
});
