import { describe, expect, test } from 'vitest';
import { KiteAdapter } from '../src/sources/kite.js';
import { GrowwAdapter } from '../src/sources/groww.js';
import { IndmoneyAdapter } from '../src/sources/indmoney.js';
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

const indmoneyResponses = () => ({
  networth_holdings: fixture('ind-us-holdings'),
  get_us_stocks_details: fixture('ind-us-details'),
});

const growwResponses = () => ({
  get_equity_portfolio_holdings: fixture('groww-holdings'),
  get_ltp: fixture('groww-ltp-stocks'),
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
contract('indmoney', (r) => new IndmoneyAdapter(fakeCaller(r).caller), indmoneyResponses, 'networth_holdings');
contract('groww', (r) => new GrowwAdapter(fakeCaller(r).caller), growwResponses, 'get_equity_portfolio_holdings');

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

describe('indmoney adapter', () => {
  const adapterFor = (responses: Partial<ReturnType<typeof indmoneyResponses>> = {}) => {
    const { caller, calls } = fakeCaller({ ...indmoneyResponses(), ...responses });
    return { adapter: new IndmoneyAdapter(caller), calls };
  };
  /** How INDmoney returns any payload, failures included: JSON text inside `result`. */
  const wrapped = (payload: unknown): ToolResult => ({ structuredContent: { result: JSON.stringify(payload) }, isError: false });
  const row = (extra: Record<string, unknown>) => ({ investment_code: 'QQQ', investment: 'Invesco QQQ', total_units: 1, invested_value_usd: 600, ...extra });
  const list = (rows: unknown[], status = 'success') => wrapped({ holdings: rows, source_status: { holdings: status } });

  test('US holdings are in dollars, at the average price paid per unit', async () => {
    const holdings = await adapterFor().adapter.fetchHoldings();
    expect(holdings).toHaveLength(2);
    expect(holdings[0]).toMatchObject({
      instrumentKey: 'US:QQQ', name: 'Invesco QQQ Trust, Series 1', assetType: 'us_etf', currency: 'USD', quantity: 1.5, averagePrice: 600, investedInr: 84_150,
    });
  });

  test("only the user's own US account is asked for", async () => {
    const { adapter, calls } = adapterFor();
    await adapter.fetchHoldings();
    expect(calls).toEqual([{ tool: 'networth_holdings', args: { asset_type: 'US_STOCK' } }]);
  });

  test('an empty US account is no holdings, not an error', async () => {
    expect(await adapterFor({ networth_holdings: fixture('ind-us-holdings-empty') }).adapter.fetchHoldings()).toEqual([]);
  });

  test('several rows for one ticker become one holding', async () => {
    const rows = [row({ total_units: 1, invested_value_usd: 500 }), row({ total_units: 3, invested_value_usd: 1900 }), row({ investment_code: 'VOO', total_units: 0 })];
    const holdings = await adapterFor({ networth_holdings: list(rows) }).adapter.fetchHoldings();
    expect(holdings).toHaveLength(1);
    expect(holdings[0]).toMatchObject({ instrumentKey: 'US:QQQ', quantity: 4, averagePrice: 600 });
  });

  test('the rupees paid are added up, and unknown if any part is', async () => {
    const paid = async (...amounts: (number | null)[]) =>
      (await adapterFor({ networth_holdings: list(amounts.map((invested_amount) => row({ invested_amount }))) }).adapter.fetchHoldings())[0]!.investedInr;
    expect(await paid(50_000, 57_600)).toBe(107_600);
    expect(await paid(50_000, 0)).toBeNull();
    expect(await paid(null, 50_000)).toBeNull();
  });

  test('an incomplete list is a sync failure, so stored holdings are kept', async () => {
    await expect(adapterFor({ networth_holdings: list([], 'failed') }).adapter.fetchHoldings()).rejects.toBeInstanceOf(MalformedResponseError);
  });

  test('a row without a dollar cost is refused, not read as free', async () => {
    const rows = [row({ invested_value_usd: null })];
    await expect(adapterFor({ networth_holdings: list(rows) }).adapter.fetchHoldings()).rejects.toBeInstanceOf(MalformedResponseError);
  });

  test('failures inside an ordinary result are noticed', async () => {
    const failing = (message: string) => adapterFor({ networth_holdings: wrapped({ error: 'service_error', message }) }).adapter.fetchHoldings();
    await expect(failing('upstream timed out')).rejects.toThrow('INDmoney holdings failed: service_error: upstream timed out');
    await expect(failing('Token expired, please log in')).rejects.toBeInstanceOf(NeedsSignInError);
    await expect(failing('rate limit reached')).rejects.toBeInstanceOf(RateLimitedError);
  });

  test('prices carry the previous close, and unknown symbols are left out', async () => {
    const { adapter } = adapterFor();
    const quotes = await adapter.fetchQuotes(await adapter.fetchHoldings());
    expect(quotes.map((q) => q.instrumentKey)).toEqual(['US:QQQ', 'US:VOO']);
    expect(quotes[0]).toEqual({ instrumentKey: 'US:QQQ', price: 660.2, previousClose: 669.63, currency: 'USD' });
  });

  test('a batch with no known symbol gives no prices; any other failure is raised', async () => {
    const answer = (message: string) => adapterFor({ get_us_stocks_details: wrapped({ error: 'service_error', message }) }).adapter;
    const held = await adapterFor().adapter.fetchHoldings();
    expect(await answer('unknown symbol or no data upstream').fetchQuotes(held)).toEqual([]);
    await expect(answer('upstream timed out').fetchQuotes(held)).rejects.toThrow(/timed out/);
  });

  test('prices are asked for ten symbols at a time', async () => {
    const { adapter, calls } = adapterFor();
    const [first] = await adapter.fetchHoldings();
    await adapter.fetchQuotes(Array.from({ length: 12 }, (_, i) => ({ ...first!, instrumentKey: `US:T${i}` })));
    const asked = calls.filter((c) => c.tool === 'get_us_stocks_details').map((c) => (c.args.symbols as string[]).length);
    expect(asked).toEqual([10, 2]);
  });
});
