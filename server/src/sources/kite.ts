import { z } from 'zod';
import { classHintFromName, jsonPayload } from './payload.js';
import {
  MalformedResponseError,
  type Holding,
  type Quote,
  type SourceAdapter,
  type ToolCaller,
} from './types.js';

const PAGE_SIZE = 500;
const QUOTE_BATCH = 500;

const holdingsPage = z.object({
  data: z
    .array(
      z.object({
        tradingsymbol: z.string().min(1),
        exchange: z.string().min(1),
        isin: z.string().optional().default(''),
        quantity: z.number(),
        t1_quantity: z.number().optional().default(0),
        average_price: z.number(),
      }),
    )
    .nullable(),
  pagination: z.object({ has_more: z.boolean() }).optional(),
});

const fundHoldings = z.object({
  data: z
    .array(
      z.object({
        fund: z.string().min(1),
        tradingsymbol: z.string().min(1),
        quantity: z.number(),
        average_price: z.number(),
        last_price: z.number(),
      }),
    )
    .nullable(),
});

const ohlc = z.object({
  data: z.record(z.string(), z.object({ last_price: z.number(), ohlc: z.object({ close: z.number() }) })),
});

function parse<T>(schema: z.ZodType<T>, payload: unknown, what: string): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new MalformedResponseError(`${what}: ${issue?.path.join('.') ?? ''} ${issue?.message ?? 'invalid'}`);
  }
  return result.data;
}

/** Zerodha through the hosted Kite MCP server. Read operations only. */
export class KiteAdapter implements SourceAdapter {
  readonly id = 'kite' as const;

  constructor(private readonly caller: ToolCaller) {}

  async fetchHoldings(): Promise<Holding[]> {
    const holdings: Holding[] = [];

    for (let from = 0; ; from += PAGE_SIZE) {
      const result = await this.caller.call('portfolio', { mode: 'holdings', from, limit: PAGE_SIZE });
      const page = parse(holdingsPage, jsonPayload(result, 'Zerodha holdings'), 'Zerodha holdings');
      for (const row of page.data ?? []) {
        // Shares bought in the last settlement cycle sit in t1_quantity until delivered.
        const quantity = row.quantity + row.t1_quantity;
        if (quantity <= 0) continue;
        // Indian company shares have ISINs starting INE; fund units, which ETFs are, start INF.
        const isEtf = row.isin.toUpperCase().startsWith('INF');
        holdings.push({
          source: 'kite',
          instrumentKey: `${row.exchange}:${row.tradingsymbol}`,
          name: row.tradingsymbol,
          assetType: isEtf ? 'in_etf' : 'in_stock',
          quantity,
          averagePrice: row.average_price,
          currency: 'INR',
          classHint: isEtf ? classHintFromName(row.tradingsymbol) : null,
        });
      }
      if (!page.pagination?.has_more) break;
    }

    for (const fund of await this.funds()) {
      if (fund.quantity <= 0) continue;
      holdings.push({
        source: 'kite',
        instrumentKey: `MF:${fund.tradingsymbol}`,
        name: fund.fund,
        assetType: 'mutual_fund',
        quantity: fund.quantity,
        averagePrice: fund.average_price,
        currency: 'INR',
        classHint: classHintFromName(fund.fund),
      });
    }
    return holdings;
  }

  async fetchQuotes(holdings: Holding[]): Promise<Quote[]> {
    const quotes: Quote[] = [];
    const listed = holdings.filter((h) => h.assetType !== 'mutual_fund').map((h) => h.instrumentKey);

    for (let i = 0; i < listed.length; i += QUOTE_BATCH) {
      const instruments = listed.slice(i, i + QUOTE_BATCH);
      const result = await this.caller.call('market', { mode: 'ohlc', instruments });
      const { data } = parse(ohlc, jsonPayload(result, 'Zerodha quotes'), 'Zerodha quotes');
      for (const [instrumentKey, q] of Object.entries(data)) {
        quotes.push({
          instrumentKey,
          price: q.last_price,
          // During and after the session, ohlc.close is the previous day's close.
          previousClose: q.ohlc.close > 0 ? q.ohlc.close : null,
          currency: 'INR',
        });
      }
    }

    if (holdings.some((h) => h.assetType === 'mutual_fund')) {
      for (const fund of await this.funds()) {
        // Undated and sometimes days old, so only a stand-in for funds AMFI has not priced.
        quotes.push({
          instrumentKey: `MF:${fund.tradingsymbol}`,
          price: fund.last_price,
          previousClose: null,
          currency: 'INR',
        });
      }
    }
    return quotes;
  }

  private async funds() {
    const result = await this.caller.call('mutual_funds', { mode: 'holdings' });
    return parse(fundHoldings, jsonPayload(result, 'Zerodha mutual funds'), 'Zerodha mutual funds').data ?? [];
  }
}
