import { describe, expect, test } from 'vitest';
import { KiteAdapter } from '../src/sources/kite.js';
import { TickertapeAdapter } from '../src/sources/tickertape.js';
import {
  MalformedResponseError,
  NeedsSignInError,
  RateLimitedError,
  type SourceAdapter,
  type ToolResult,
} from '../src/sources/types.js';
import { fakeCaller, fixture } from './helpers.js';

const kiteResponses = () => ({
  'portfolio:holdings': fixture('kite-holdings'),
  'mutual_funds:holdings': fixture('kite-mf-holdings'),
  'market:ohlc': fixture('kite-ohlc'),
});

const tickertapeResponses = () => ({
  pf_useq_holdings_read: fixture('tt-useq-holdings'),
  us_quotes_get_latest_batch_read: fixture('tt-us-quotes'),
  pf_portfolio_value_summary_read: fixture('tt-value-summary'),
});

const errorResult = (text: string): ToolResult => ({ isError: true, content: [{ type: 'text', text }] });

/** Behaviour every source adapter must show, whatever it talks to. */
function contract(
  name: string,
  make: (responses: Record<string, ToolResult>) => SourceAdapter,
  good: () => Record<string, ToolResult>,
  holdingsTool: string,
) {
  describe(`${name} adapter contract`, () => {
    test('holdings are normalised with a key, name, positive quantity, price and currency', async () => {
      const holdings = await make(good()).fetchHoldings();
      expect(holdings.length).toBeGreaterThan(0);
      for (const h of holdings) {
        expect(h.source).toBe(make(good()).id);
        expect(h.instrumentKey).toMatch(/^[A-Z]+:.+/);
        expect(h.name).not.toBe('');
        expect(h.quantity).toBeGreaterThan(0);
        expect(h.averagePrice).toBeGreaterThanOrEqual(0);
        expect(['INR', 'USD']).toContain(h.currency);
      }
      expect(new Set(holdings.map((h) => h.instrumentKey)).size).toBe(holdings.length);
    });

    test('quotes come back keyed like the holdings, with positive prices', async () => {
      const adapter = make(good());
      const holdings = await adapter.fetchHoldings();
      const quotes = await adapter.fetchQuotes(holdings);
      const keys = new Set(holdings.map((h) => h.instrumentKey));
      expect(quotes.length).toBeGreaterThan(0);
      for (const q of quotes) {
        expect(keys.has(q.instrumentKey)).toBe(true);
        expect(q.price).toBeGreaterThan(0);
      }
    });

    test('a malformed response is a sync failure, not stored data', async () => {
      const responses = { ...good(), [holdingsTool]: { structuredContent: { data: [{ nonsense: true }] }, content: [{ type: 'text', text: '{"securities":[{"nonsense":true}]}' }] } };
      if (name === 'tickertape') delete (responses[holdingsTool] as ToolResult).structuredContent;
      await expect(make(responses).fetchHoldings()).rejects.toBeInstanceOf(MalformedResponseError);
    });

    test('an expired session reported by the tool means sign-in is needed', async () => {
      const responses = { ...good(), [holdingsTool]: errorResult('Session expired. Please log in again.') };
      await expect(make(responses).fetchHoldings()).rejects.toBeInstanceOf(NeedsSignInError);
    });

    test('a slow-down message is a rate-limit signal', async () => {
      const responses = { ...good(), [holdingsTool]: errorResult('Too many requests') };
      await expect(make(responses).fetchHoldings()).rejects.toBeInstanceOf(RateLimitedError);
    });
  });
}

contract('kite', (r) => new KiteAdapter(fakeCaller(r).caller), kiteResponses, 'portfolio:holdings');
contract('tickertape', (r) => new TickertapeAdapter(fakeCaller(r).caller), tickertapeResponses, 'pf_useq_holdings_read');

describe('kite adapter', () => {
  test('tells stocks from ETFs by ISIN and includes mutual funds', async () => {
    const holdings = await new KiteAdapter(fakeCaller(kiteResponses()).caller).fetchHoldings();
    const byKey = Object.fromEntries(holdings.map((h) => [h.instrumentKey, h]));
    expect(byKey['NSE:INFY']).toMatchObject({ assetType: 'in_stock', quantity: 15, averagePrice: 1010.5, currency: 'INR' });
    expect(byKey['NSE:NIFTYBEES']).toMatchObject({ assetType: 'in_etf', quantity: 40 });
    const funds = holdings.filter((h) => h.assetType === 'mutual_fund');
    expect(funds).toHaveLength(2);
    expect(funds[0]!.instrumentKey).toMatch(/^MF:INF/);
  });

  test('an account with no demat holdings yields only its funds', async () => {
    const responses = { ...kiteResponses(), 'portfolio:holdings': fixture('kite-holdings-empty') };
    const holdings = await new KiteAdapter(fakeCaller(responses).caller).fetchHoldings();
    expect(holdings.every((h) => h.assetType === 'mutual_fund')).toBe(true);
  });

  test('quotes carry the previous close for listed holdings and the NAV for funds', async () => {
    const adapter = new KiteAdapter(fakeCaller(kiteResponses()).caller);
    const quotes = await adapter.fetchQuotes(await adapter.fetchHoldings());
    const byKey = Object.fromEntries(quotes.map((q) => [q.instrumentKey, q]));
    expect(byKey['NSE:INFY']).toEqual({ instrumentKey: 'NSE:INFY', price: 1088, previousClose: 1088.5, currency: 'INR' });
    const nav = quotes.find((q) => q.instrumentKey.startsWith('MF:'))!;
    expect(nav.price).toBeGreaterThan(0);
    expect(nav.previousClose).toBeNull();
  });

  test('only approved read operations are used', async () => {
    const { caller, calls } = fakeCaller(kiteResponses());
    const adapter = new KiteAdapter(caller);
    await adapter.fetchQuotes(await adapter.fetchHoldings());
    expect(new Set(calls.map((c) => `${c.tool}:${String(c.args.mode)}`))).toEqual(
      new Set(['portfolio:holdings', 'mutual_funds:holdings', 'market:ohlc']),
    );
  });
});

describe('tickertape adapter', () => {
  test('US holdings are in dollars', async () => {
    const holdings = await new TickertapeAdapter(fakeCaller(tickertapeResponses()).caller).fetchHoldings();
    expect(holdings).toHaveLength(2);
    expect(holdings[0]).toMatchObject({ instrumentKey: 'US:QQQ', assetType: 'us_etf', currency: 'USD', quantity: 1.5, averagePrice: 600 });
  });

  test('quotes are read from CSV with the previous close', async () => {
    const adapter = new TickertapeAdapter(fakeCaller(tickertapeResponses()).caller);
    const quotes = await adapter.fetchQuotes(await adapter.fetchHoldings());
    expect(quotes).toContainEqual({ instrumentKey: 'US:QQQ', price: 669.241, previousClose: 674.72, currency: 'USD' });
  });

  test('the live USD/INR rate is read from the summary note', async () => {
    expect(await new TickertapeAdapter(fakeCaller(tickertapeResponses()).caller).fetchUsdInr()).toBe(93.57);
  });

  test('a reworded or implausible note yields no rate', async () => {
    const note = (text: string) => ({
      ...tickertapeResponses(),
      pf_portfolio_value_summary_read: { content: [{ type: 'text', text: JSON.stringify({ note: text }) }] },
    });
    expect(await new TickertapeAdapter(fakeCaller(note('converted at the usual rate')).caller).fetchUsdInr()).toBeNull();
    expect(await new TickertapeAdapter(fakeCaller(note('live USDINR ₹9357')).caller).fetchUsdInr()).toBeNull();
  });
});
