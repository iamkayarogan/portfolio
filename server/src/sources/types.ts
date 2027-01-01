export const SOURCE_IDS = ['kite', 'indmoney', 'groww'] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

export const SOURCE_LABELS: Record<SourceId, string> = {
  kite: 'Zerodha',
  indmoney: 'INDmoney',
  groww: 'Groww',
};

export function isSourceId(value: string): value is SourceId {
  return (SOURCE_IDS as readonly string[]).includes(value);
}

export type AssetType = 'in_stock' | 'in_etf' | 'mutual_fund' | 'us_etf';
export type AssetClass = 'equity' | 'debt' | 'other';
export type Currency = 'INR' | 'USD';

/** One position, normalised across sources. */
export interface Holding {
  source: SourceId;
  /** Stable id: `NSE:INFY`, `MF:<isin>`, `US:QQQ`. */
  instrumentKey: string;
  name: string;
  assetType: AssetType;
  quantity: number;
  averagePrice: number;
  /** Rupees actually paid for a holding priced in dollars, when the source says. */
  investedInr?: number | null;
  currency: Currency;
  /** Class suggested by the source or the instrument's name; null when unknown. */
  classHint: AssetClass | null;
}

export interface Quote {
  instrumentKey: string;
  price: number;
  /** Previous close (previous NAV for funds). Null when the source does not give one. */
  previousClose: number | null;
  currency: Currency;
  /** For fund NAVs: the days `price` and `previousClose` were published for, YYYY-MM-DD. */
  navDate?: string | null;
  previousNavDate?: string | null;
}

/** Raw result of one MCP tool call. */
export interface ToolResult {
  structuredContent?: unknown;
  content?: unknown;
  isError?: boolean;
}

/** The only way adapters reach a source. Implementations enforce the allowlist. */
export interface ToolCaller {
  call(tool: string, args: Record<string, unknown>): Promise<ToolResult>;
}

/** What valuation and sync need from a source. */
export interface SourceAdapter {
  readonly id: SourceId;
  fetchHoldings(): Promise<Holding[]>;
  /** Current prices for the given holdings of this source. */
  fetchQuotes(holdings: Holding[]): Promise<Quote[]>;
}

/** The session is gone and cannot be renewed without the user. */
export class NeedsSignInError extends Error {
  constructor(message = 'sign-in required') {
    super(message);
    this.name = 'NeedsSignInError';
  }
}

/** The source asked us to slow down. */
export class RateLimitedError extends Error {
  constructor(message = 'rate limited') {
    super(message);
    this.name = 'RateLimitedError';
  }
}

/** The source answered, but not in the shape the adapter expects. */
export class MalformedResponseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MalformedResponseError';
  }
}

/** A call was refused locally because it is not an approved read operation. */
export class OperationNotAllowedError extends Error {
  constructor(source: SourceId, tool: string, mode: unknown) {
    super(
      `refused: ${source} operation "${tool}"${mode === undefined ? '' : ` mode "${String(mode)}"`} is not on the read allowlist`,
    );
    this.name = 'OperationNotAllowedError';
  }
}
