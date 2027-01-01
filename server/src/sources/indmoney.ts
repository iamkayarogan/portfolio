import { z } from 'zod';
import { jsonPayload, throwIfError } from './payload.js';
import { MalformedResponseError, type Holding, type Quote, type SourceAdapter, type ToolCaller } from './types.js';

/** The most symbols INDmoney accepts in one price call. */
const QUOTE_BATCH = 10;

const usHoldings = z.object({
  holdings: z.array(
    z.object({
      /** The ticker, for US rows. */
      investment_code: z.string().trim().min(1),
      investment: z.string().nullish(),
      total_units: z.number(),
      invested_value_usd: z.number(),
      /** Rupees paid, at the rates of the days of purchase. Zero when INDmoney does not know. */
      invested_amount: z.number().nullish(),
    }),
  ),
  // Anything but "success" means the list may be incomplete, and storing it
  // would drop holdings the user still has.
  source_status: z.object({ holdings: z.literal('success') }),
});

const usDetails = z.record(
  z.string(),
  z.object({
    entity_stats: z.object({ live_price: z.number().nullish(), prev_close: z.number().nullish() }).optional(),
  }),
);

const failure = z.object({ error: z.string(), message: z.string().optional().default('') });

/** US holdings through INDmoney's MCP server. Read operations only. */
export class IndmoneyAdapter implements SourceAdapter {
  readonly id = 'indmoney' as const;

  constructor(private readonly caller: ToolCaller) {}

  /**
   * Only the US account is read. INDmoney can also list funds and shares held
   * at other brokers, which would be counted twice next to Zerodha.
   */
  async fetchHoldings(): Promise<Holding[]> {
    const what = 'INDmoney holdings';
    const payload = await this.read('networth_holdings', { asset_type: 'US_STOCK' }, what);
    const error = failure.safeParse(payload);
    if (error.success) throwFailure(error.data, what);
    const { holdings } = parse(usHoldings, payload, what);

    // One ticker can appear on several rows; the tracker keeps one holding each.
    const byTicker = new Map<string, { name: string; units: number; invested: number; inr: number | null }>();
    for (const row of holdings) {
      if (row.total_units <= 0) continue;
      const ticker = row.investment_code.toUpperCase();
      const held = byTicker.get(ticker) ?? { name: row.investment || ticker, units: 0, invested: 0, inr: 0 };
      held.units += row.total_units;
      held.invested += row.invested_value_usd;
      // One unknown part makes the whole rupee cost unknown.
      held.inr = held.inr !== null && row.invested_amount && row.invested_amount > 0 ? held.inr + row.invested_amount : null;
      byTicker.set(ticker, held);
    }
    return [...byTicker].map(([ticker, held]) => ({
      source: 'indmoney' as const,
      instrumentKey: `US:${ticker}`,
      name: held.name,
      // The tracker's scope is US ETFs; anything held in the US account is shown under that type.
      assetType: 'us_etf' as const,
      quantity: held.units,
      averagePrice: held.invested / held.units,
      investedInr: held.inr,
      currency: 'USD' as const,
      classHint: null,
    }));
  }

  async fetchQuotes(holdings: Holding[]): Promise<Quote[]> {
    const what = 'INDmoney prices';
    const tickers = holdings.map((h) => h.instrumentKey.replace(/^US:/, ''));
    const quotes: Quote[] = [];
    for (let i = 0; i < tickers.length; i += QUOTE_BATCH) {
      const payload = await this.read('get_us_stocks_details', { symbols: tickers.slice(i, i + QUOTE_BATCH) }, what);
      const error = failure.safeParse(payload);
      if (error.success) {
        // How INDmoney answers when it knows none of the symbols asked for.
        if (/unknown symbol/i.test(error.data.message)) continue;
        throwFailure(error.data, what);
      }
      for (const [ticker, { entity_stats: stats }] of Object.entries(parse(usDetails, payload, what))) {
        // `live_price` is the regular-session price: live in session, otherwise the last close.
        if (!stats?.live_price || stats.live_price <= 0) continue;
        quotes.push({
          instrumentKey: `US:${ticker.toUpperCase()}`,
          price: stats.live_price,
          previousClose: stats.prev_close && stats.prev_close > 0 ? stats.prev_close : null,
          currency: 'USD',
        });
      }
    }
    return quotes;
  }

  /** INDmoney wraps its JSON as text in a single `result` field. */
  private async read(tool: string, args: Record<string, unknown>, what: string): Promise<unknown> {
    const payload = jsonPayload(await this.caller.call(tool, args), what);
    const wrapped = (payload as { result?: unknown } | null)?.result;
    if (typeof wrapped !== 'string') return payload;
    try {
      return JSON.parse(wrapped);
    } catch {
      throw new MalformedResponseError(`${what}: response is not JSON`);
    }
  }
}

function parse<T>(schema: z.ZodType<T>, payload: unknown, what: string): T {
  const parsed = schema.safeParse(payload);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  throw new MalformedResponseError(`${what}: ${issue?.path.join('.') ?? ''} ${issue?.message ?? 'invalid'}`);
}

/** INDmoney reports failures inside a result that is not flagged as an error. */
function throwFailure({ error, message }: z.infer<typeof failure>, what: string): never {
  throwIfError({ isError: true, content: [{ type: 'text', text: message ? `${error}: ${message}` : error }] }, what);
  throw new Error(`${what} failed`);
}
