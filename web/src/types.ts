// Shapes sent by the server (see server/src/tracker.ts and valuation.ts).

export type SourceId = 'kite' | 'indmoney' | 'groww';
export type SourceState = 'disconnected' | 'connected' | 'needs_sign_in' | 'failing';
export type AssetType = 'in_stock' | 'in_etf' | 'mutual_fund' | 'us_etf';
export type AssetClass = 'equity' | 'debt' | 'other';
export type InterestType = 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'payout';
export type Period = '1m' | '3m' | '1y' | 'all';

export interface SourceInfo {
  source: SourceId;
  label: string;
  state: SourceState;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export interface HoldingRow {
  source: SourceId;
  instrumentKey: string;
  name: string;
  assetType: AssetType;
  quantity: number;
  averagePrice: number;
  currency: 'INR' | 'USD';
  class: AssetClass;
  price: number | null;
  priceAt: string | null;
  navDate: string | null;
  previousNavDate: string | null;
  fxRate: number | null;
  value: number | null;
  invested: number | null;
  pnl: number | null;
  pnlPct: number | null;
  dayChange: number | null;
  dayChangePct: number | null;
  stale: boolean;
  unpriced: boolean;
}

export interface DepositInput {
  bank: string;
  label: string | null;
  principal: number;
  ratePct: number;
  startDate: string;
  maturityDate: string;
  interestType: InterestType;
}

export interface DepositRow extends DepositInput {
  id: number;
  value: number;
  accruedInterest: number;
  maturityValue: number;
  daysToMaturity: number;
  matured: boolean;
  dayChange: number;
}

export interface Slice {
  key: string;
  label: string;
  value: number;
  pct: number;
}

export interface Totals {
  netWorth: number;
  invested: number;
  pnl: number;
  pnlPct: number | null;
  dayChange: number;
  dayChangePct: number | null;
  incomplete: boolean;
  missing: string[];
  dayChangeIncomplete: boolean;
  stale: boolean;
}

export interface Valuation {
  today: string;
  holdings: HoldingRow[];
  deposits: DepositRow[];
  totals: Totals;
  allocation: { assetType: Slice[]; geography: Slice[]; class: Slice[] };
  fx: { rate: number; at: string; stale: boolean } | null;
}

export interface AppState {
  valuation: Valuation;
  sources: SourceInfo[];
  pricesUpdatedAt: string | null;
  generatedAt: string;
}

export interface Snapshot {
  date: string;
  netWorth: number;
  invested: number;
  byAssetType: Record<string, number>;
}

/** Everything the dashboard asks of the server. Tests substitute a fake. */
export interface Api {
  /** Calls back with every new state, starting with the current one. Returns a function that stops it. */
  subscribe(onState: (state: AppState) => void, onError: (message: string | null) => void): () => void;
  refresh(): Promise<AppState>;
  addDeposit(input: DepositInput): Promise<AppState>;
  updateDeposit(id: number, input: DepositInput): Promise<AppState>;
  deleteDeposit(id: number): Promise<AppState>;
  setClass(instrumentKey: string, assetClass: AssetClass): Promise<AppState>;
  disconnect(source: SourceId): Promise<AppState>;
  history(period: Period): Promise<Snapshot[]>;
}

/** A rejected request. `field` names the form field at fault, when there is one. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}
