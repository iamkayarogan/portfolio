import { z } from 'zod';
import { classHintFromName, jsonPayload } from './payload.js';
import { MalformedResponseError, type Holding, type Quote, type SourceAdapter, type ToolCaller } from './types.js';

/** The most searches Groww accepts in one price call. */
const QUOTE_BATCH = 50;

/** Groww writes some figures as text. */
const figure = z.union([z.number(), z.string().regex(/^-?[\d,]*\.?\d+$/)]).transform((v) => Number(String(v).replaceAll(',', '')));

const holdingsResult = z.object({
  result: z.object({
    holdings: z.array(
      z.object({
        trading_symbol: z.string().trim().min(1),
        isin: z.string().nullish(),
        title: z.string().nullish(),
        quantity: figure,
        t1_quantity: figure.nullish(),
        average_price: figure,
        invested_value: figure.nullish(),
      }),
    ),
  }),
});
type Row = z.infer<typeof holdingsResult>['result']['holdings'][number];

const pricesResult = z.object({
  result: z.union([
    z.object({
      /** Keyed by exchange and company, e.g. `NSE-Infosys`. */
      ltp_results: z.record(
        z.string(),
        z.object({ symbol: z.string(), ltp: z.number().nullish(), prev_close: z.number().nullish() }),
      ),
    }),
    // How Groww answers when nothing matched.
    z.object({ note: z.string() }),
  ]),
});

interface Price {
  exchange: string;
  company: string;
  symbol: string;
  ltp: number | null;
  previousClose: number | null;
}

/** Stocks and ETFs through Groww's MCP server, which does not offer mutual funds. Read operations only. */
export class GrowwAdapter implements SourceAdapter {
  readonly id = 'groww' as const;
  /** ISINs from the last sync. Groww finds an instrument exactly by ISIN, but only loosely by symbol. */
  private readonly isins = new Map<string, string>();

  constructor(private readonly caller: ToolCaller) {}

  async fetchHoldings(): Promise<Holding[]> {
    const what = 'Groww holdings';
    const result = await this.caller.call('get_equity_portfolio_holdings', {
      extra_cols: ['quantity', 'average_price', 't1_quantity', 'invested_value', 'title'],
    });
    const rows = parse(holdingsResult, jsonPayload(result, what), what).result.holdings;
    const holdings: Holding[] = [];
    for (const row of rows) {
      const quantity = heldQuantity(row);
      if (quantity <= 0) continue;
      const symbol = row.trading_symbol.toUpperCase();
      const isin = row.isin?.trim().toUpperCase() ?? '';
      const name = row.title?.trim() || symbol;
      // Indian company shares have ISINs starting INE; fund units, which ETFs are, start INF.
      const isEtf = isin.startsWith('INF');
      // Keys match Zerodha's, so a share held at both has one price. BSE symbols are numeric codes.
      const instrumentKey = `${/^\d+$/.test(symbol) ? 'BSE' : 'NSE'}:${symbol}`;
      if (isin) this.isins.set(instrumentKey, isin);
      holdings.push({
        source: 'groww',
        instrumentKey,
        name,
        assetType: isEtf ? 'in_etf' : 'in_stock',
        quantity,
        averagePrice: row.average_price,
        currency: 'INR',
        classHint: isEtf ? classHintFromName(`${name} ${symbol}`) : null,
      });
    }
    return holdings;
  }

  async fetchQuotes(holdings: Holding[]): Promise<Quote[]> {
    const quotes: Quote[] = [];
    for (const [type, queryType] of [['in_stock', 'Stocks'], ['in_etf', 'etf']] as const) {
      const wanted = holdings.filter((h) => h.assetType === type);
      for (let i = 0; i < wanted.length; i += QUOTE_BATCH) {
        const batch = wanted.slice(i, i + QUOTE_BATCH);
        const prices = await this.search(batch.map((h) => this.isins.get(h.instrumentKey) ?? symbolOf(h)), queryType);
        for (const h of batch) {
          // A search can return other companies too, so only the exact symbol counts.
          let found = preferNse(prices.filter((p) => p.symbol === symbolOf(h)));
          const isin = this.isins.get(h.instrumentKey);
          if (!found && isin) {
            // Shares listed only on BSE are priced under a code, not their symbol. Ask for this one alone.
            const alone = await this.search([isin], queryType);
            if (new Set(alone.map((p) => p.company)).size === 1) found = preferNse(alone);
          }
          if (!found?.ltp || found.ltp <= 0) continue;
          quotes.push({
            instrumentKey: h.instrumentKey,
            price: found.ltp,
            previousClose: found.previousClose && found.previousClose > 0 ? found.previousClose : null,
            currency: 'INR',
          });
        }
      }
    }
    return quotes;
  }

  private async search(queries: string[], queryType: 'Stocks' | 'etf'): Promise<Price[]> {
    const what = 'Groww prices';
    const answer = await this.caller.call('get_ltp', { search_queries: queries, segment: 'CASH', query_type: queryType });
    const { result } = parse(pricesResult, jsonPayload(answer, what), what);
    if (!('ltp_results' in result)) return [];
    return Object.entries(result.ltp_results).map(([key, p]) => ({
      exchange: key.slice(0, key.indexOf('-')),
      company: key.slice(key.indexOf('-') + 1),
      symbol: p.symbol.toUpperCase(),
      ltp: p.ltp ?? null,
      previousClose: p.prev_close ?? null,
    }));
  }
}

/**
 * Groww does not say whether `quantity` already counts shares still being
 * settled, so when there are any, the amount invested decides.
 */
function heldQuantity({ quantity, t1_quantity: settling, average_price: price, invested_value: invested }: Row): number {
  if (!settling || !invested || price <= 0) return quantity;
  const implied = invested / price;
  return Math.abs(implied - (quantity + settling)) < Math.abs(implied - quantity) ? quantity + settling : quantity;
}

const symbolOf = (h: Holding) => h.instrumentKey.slice(h.instrumentKey.indexOf(':') + 1);
const preferNse = (prices: Price[]) => prices.find((p) => p.exchange === 'NSE') ?? prices[0];

function parse<T>(schema: z.ZodType<T>, payload: unknown, what: string): T {
  const parsed = schema.safeParse(payload);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw new MalformedResponseError(`${what}: ${issue?.path.join('.') ?? ''} ${issue?.message ?? 'invalid'}`);
}
