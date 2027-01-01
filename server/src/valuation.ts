import { valueDeposit, type Deposit, type DepositValuation } from './fd.js';
import type { SourceState, StoredQuote } from './repo.js';
import type { AssetClass, AssetType, Holding, SourceId } from './sources/types.js';

export interface ValuationInput {
  holdings: Holding[];
  deposits: Deposit[];
  /** Last known quote per instrument key. */
  quotes: Record<string, StoredQuote>;
  /** Last known USD/INR rate, if one was ever obtained. */
  fx: StoredQuote | null;
  classOverrides: Record<string, AssetClass>;
  sourceStates: Record<SourceId, SourceState>;
  /** Today's date in India, YYYY-MM-DD. */
  today: string;
}

export interface HoldingValuation extends Holding {
  class: AssetClass;
  /** Price in the holding's own currency. Null when never priced. */
  price: number | null;
  priceAt: string | null;
  /** For funds priced by AMFI: the days the NAV and the one before it are for. */
  navDate: string | null;
  previousNavDate: string | null;
  /** USD/INR rate applied; null for rupee holdings. */
  fxRate: number | null;
  /** Rupee figures. Null when the holding cannot be priced. */
  value: number | null;
  invested: number | null;
  pnl: number | null;
  pnlPct: number | null;
  dayChange: number | null;
  dayChangePct: number | null;
  /** Based on an old price, an old exchange rate, or holdings from a source that is not syncing. */
  stale: boolean;
  unpriced: boolean;
}

export type AssetTypeKey = AssetType | 'fixed_deposit';

export interface AllocationSlice {
  key: string;
  label: string;
  value: number;
  pct: number;
}

export interface Valuation {
  today: string;
  holdings: HoldingValuation[];
  deposits: DepositValuation[];
  totals: {
    netWorth: number;
    invested: number;
    pnl: number;
    pnlPct: number | null;
    dayChange: number;
    dayChangePct: number | null;
    /** Net worth leaves something out. `missing` names what. */
    incomplete: boolean;
    missing: string[];
    /** Some holding had no previous close, so the day's change leaves it out. */
    dayChangeIncomplete: boolean;
    /** Some figure in the totals rests on stale data. */
    stale: boolean;
  };
  allocation: {
    assetType: AllocationSlice[];
    geography: AllocationSlice[];
    class: AllocationSlice[];
  };
  fx: { rate: number; at: string; stale: boolean } | null;
}

export const ASSET_TYPE_LABELS: Record<AssetTypeKey, string> = {
  in_stock: 'Indian stocks',
  in_etf: 'Indian ETFs',
  mutual_fund: 'Mutual funds',
  us_etf: 'US ETFs',
  fixed_deposit: 'Fixed deposits',
};

const CLASS_LABELS: Record<AssetClass, string> = { equity: 'Equity', debt: 'Debt', other: 'Other' };

export function defaultClass(holding: Holding): AssetClass {
  if (holding.assetType === 'in_stock') return 'equity';
  return holding.classHint ?? 'equity';
}

const pct = (part: number, whole: number): number | null => (whole !== 0 ? (part / whole) * 100 : null);

function slices(totals: Map<string, number>, labels: Record<string, string>, order: string[]): AllocationSlice[] {
  const sum = [...totals.values()].reduce((a, b) => a + b, 0);
  return order
    .filter((key) => (totals.get(key) ?? 0) > 0)
    .map((key) => {
      const value = totals.get(key)!;
      return { key, label: labels[key] ?? key, value, pct: sum > 0 ? (value / sum) * 100 : 0 };
    });
}

/**
 * Values the whole portfolio in rupees. Pure: no I/O, no clock. Never invents
 * a number: anything that cannot be priced is left out and reported.
 */
export function valuePortfolio(input: ValuationInput): Valuation {
  const { quotes, fx, today } = input;
  const missing: string[] = [];
  let dayChangeIncomplete = false;
  let stale = false;
  let previousTotal = 0;

  const holdings: HoldingValuation[] = input.holdings.map((h) => {
    const quote = quotes[h.instrumentKey];
    const needsFx = h.currency === 'USD';
    const rate = needsFx ? (fx?.price ?? null) : 1;
    const sourceStale = input.sourceStates[h.source] !== 'connected';
    const base = {
      ...h,
      class: h.assetType === 'in_stock' ? 'equity' : (input.classOverrides[h.instrumentKey] ?? defaultClass(h)),
      price: quote?.price ?? null,
      priceAt: quote?.fetchedAt ?? null,
      navDate: quote?.navDate ?? null,
      previousNavDate: quote?.previousNavDate ?? null,
      fxRate: needsFx ? rate : null,
    } as const;

    if (!quote || rate === null) {
      missing.push(!quote ? `${h.name} (no price)` : `${h.name} (no USD/INR rate)`);
      return {
        ...base,
        value: null,
        invested: null,
        pnl: null,
        pnlPct: null,
        dayChange: null,
        dayChangePct: null,
        stale: sourceStale,
        unpriced: true,
      };
    }

    const value = h.quantity * quote.price * rate;
    // The rupees paid count exchange-rate changes since; without them, cost is taken at today's rate.
    const invested = h.investedInr ?? h.quantity * h.averagePrice * rate;
    const isStale = sourceStale || quote.stale || (needsFx && (fx?.stale ?? false));
    if (isStale) stale = true;

    let dayChange: number | null = null;
    let dayChangePct: number | null = null;
    if (quote.previousClose !== null) {
      const previous = h.quantity * quote.previousClose * rate;
      dayChange = value - previous;
      dayChangePct = pct(dayChange, previous);
      previousTotal += previous;
    } else {
      dayChangeIncomplete = true;
    }

    return {
      ...base,
      value,
      invested,
      pnl: value - invested,
      pnlPct: pct(value - invested, invested),
      dayChange,
      dayChangePct,
      stale: isStale,
      unpriced: false,
    };
  });

  const deposits = input.deposits.map((d) => valueDeposit(d, today));

  const priced = holdings.filter((h) => !h.unpriced);
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
  const holdingsValue = sum(priced.map((h) => h.value!));
  const depositsValue = sum(deposits.map((d) => d.value));
  const netWorth = holdingsValue + depositsValue;
  const invested = sum(priced.map((h) => h.invested!)) + sum(deposits.map((d) => d.principal));
  const depositsDayChange = sum(deposits.map((d) => d.dayChange));
  const dayChange = sum(priced.map((h) => h.dayChange ?? 0)) + depositsDayChange;
  previousTotal += depositsValue - depositsDayChange;

  const byType = new Map<string, number>();
  const byGeo = new Map<string, number>();
  const byClass = new Map<string, number>();
  const add = (map: Map<string, number>, key: string, value: number) => map.set(key, (map.get(key) ?? 0) + value);
  for (const h of priced) {
    add(byType, h.assetType, h.value!);
    add(byGeo, h.assetType === 'us_etf' ? 'us' : 'india', h.value!);
    add(byClass, h.class, h.value!);
  }
  if (depositsValue > 0) {
    add(byType, 'fixed_deposit', depositsValue);
    add(byGeo, 'india', depositsValue);
    add(byClass, 'debt', depositsValue);
  }

  return {
    today,
    holdings,
    deposits,
    totals: {
      netWorth,
      invested,
      pnl: netWorth - invested,
      pnlPct: pct(netWorth - invested, invested),
      dayChange,
      dayChangePct: pct(dayChange, previousTotal),
      incomplete: missing.length > 0,
      missing,
      dayChangeIncomplete,
      stale,
    },
    allocation: {
      assetType: slices(byType, ASSET_TYPE_LABELS, ['in_stock', 'in_etf', 'mutual_fund', 'us_etf', 'fixed_deposit']),
      geography: slices(byGeo, { india: 'India', us: 'US' }, ['india', 'us']),
      class: slices(byClass, CLASS_LABELS, ['equity', 'debt', 'other']),
    },
    fx: fx ? { rate: fx.price, at: fx.fetchedAt, stale: fx.stale } : null,
  };
}
