import { z } from 'zod';
import { jsonPayload, parseCsv, resultText, throwIfError } from './payload.js';
import {
  MalformedResponseError,
  type Holding,
  type Quote,
  type SourceAdapter,
  type ToolCaller,
} from './types.js';

const QUOTE_BATCH = 50;

const usHoldings = z.object({
  securities: z.array(
    z.object({
      ticker: z.string().min(1),
      name: z.string().optional().default(''),
      quantity: z.coerce.number(),
      averagePrice: z.coerce.number(),
    }),
  ),
});

const valueSummary = z.object({ note: z.string().optional().default('') });

/** US holdings through Tickertape's MCP server. Read operations only. */
export class TickertapeAdapter implements SourceAdapter {
  readonly id = 'tickertape' as const;

  constructor(private readonly caller: ToolCaller) {}

  async fetchHoldings(): Promise<Holding[]> {
    const result = await this.caller.call('pf_useq_holdings_read', {});
    const parsed = usHoldings.safeParse(jsonPayload(result, 'Tickertape holdings'));
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      throw new MalformedResponseError(
        `Tickertape holdings: ${issue?.path.join('.') ?? ''} ${issue?.message ?? 'invalid'}`,
      );
    }
    return parsed.data.securities
      .filter((s) => s.quantity > 0)
      .map((s) => ({
        source: 'tickertape' as const,
        instrumentKey: `US:${s.ticker.toUpperCase()}`,
        name: s.name || s.ticker,
        // The tracker's scope is US ETFs; anything held in the US account is shown under that type.
        assetType: 'us_etf' as const,
        quantity: s.quantity,
        averagePrice: s.averagePrice,
        currency: 'USD' as const,
        classHint: null,
      }));
  }

  async fetchQuotes(holdings: Holding[]): Promise<Quote[]> {
    const tickers = holdings.map((h) => h.instrumentKey.replace(/^US:/, ''));
    const quotes: Quote[] = [];
    for (let i = 0; i < tickers.length; i += QUOTE_BATCH) {
      const batch = tickers.slice(i, i + QUOTE_BATCH);
      const result = await this.caller.call('us_quotes_get_latest_batch_read', {
        market: 'US',
        tickers: batch.join(','),
      });
      throwIfError(result, 'Tickertape quotes');
      const rows = parseCsv(resultText(result));
      if (rows.length === 0 || !('ticker' in rows[0]!) || !('p' in rows[0]!)) {
        throw new MalformedResponseError('Tickertape quotes: expected CSV with ticker and p columns');
      }
      for (const row of rows) {
        // `p` is the regular-session price: live in session, otherwise the last close.
        const price = Number(row.p);
        const previous = Number(row.lcp);
        if (!row.ticker || !Number.isFinite(price) || price <= 0) continue;
        quotes.push({
          instrumentKey: `US:${row.ticker.toUpperCase()}`,
          price,
          previousClose: Number.isFinite(previous) && previous > 0 ? previous : null,
          currency: 'USD',
        });
      }
    }
    return quotes;
  }

  /**
   * The live USD/INR rate Tickertape quotes in the prose note of its value
   * summary. Returns null when the note is absent, reworded or implausible.
   */
  async fetchUsdInr(): Promise<number | null> {
    const result = await this.caller.call('pf_portfolio_value_summary_read', {});
    const parsed = valueSummary.safeParse(jsonPayload(result, 'Tickertape value summary'));
    if (!parsed.success) return null;
    const match = /USD\s*\/?\s*INR[^0-9]{0,6}([0-9]+(?:\.[0-9]+)?)/i.exec(parsed.data.note);
    const rate = match ? Number(match[1]) : NaN;
    return Number.isFinite(rate) && rate >= 50 && rate <= 200 ? rate : null;
  }
}
