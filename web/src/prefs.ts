import type { AssetType, SourceId } from './types';

// View preferences kept in the browser between visits. Only these fields are
// ever written: no holding names, amounts or account details.

export const SORT_KEYS = ['quantity', 'averagePrice', 'price', 'invested', 'value', 'pnl', 'pnlPct', 'dayChange'] as const;
export type SortKey = (typeof SORT_KEYS)[number];

const SOURCES = ['all', 'kite', 'indmoney', 'groww'] as const;
const ASSET_TYPES = ['all', 'in_stock', 'in_etf', 'mutual_fund', 'us_etf'] as const;

export interface HoldingsPrefs {
  sort: { key: SortKey; descending: boolean };
  source: SourceId | 'all';
  assetType: AssetType | 'all';
}

export const PREFS_KEY = 'portfolio-tracker:prefs:v1';

export const DEFAULT_PREFS: HoldingsPrefs = {
  sort: { key: 'value', descending: true },
  source: 'all',
  assetType: 'all',
};

const oneOf = <T extends string>(options: readonly T[], value: unknown, fallback: T): T =>
  typeof value === 'string' && (options as readonly string[]).includes(value) ? (value as T) : fallback;

/** Reads the stored preferences, falling back field by field on anything unexpected. */
export function loadPrefs(): HoldingsPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const stored = JSON.parse(raw) as { sort?: { key?: unknown; descending?: unknown }; source?: unknown; assetType?: unknown };
    const key = oneOf(SORT_KEYS, stored?.sort?.key, DEFAULT_PREFS.sort.key);
    const sortValid = key === stored?.sort?.key && typeof stored?.sort?.descending === 'boolean';
    return {
      sort: sortValid ? { key, descending: stored.sort!.descending as boolean } : DEFAULT_PREFS.sort,
      source: oneOf(SOURCES, stored?.source, 'all') as HoldingsPrefs['source'],
      assetType: oneOf(ASSET_TYPES, stored?.assetType, 'all') as HoldingsPrefs['assetType'],
    };
  } catch {
    return DEFAULT_PREFS; // storage unavailable or not JSON
  }
}

export function savePrefs(prefs: HoldingsPrefs): void {
  try {
    const { sort, source, assetType } = prefs;
    window.localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({ sort: { key: sort.key, descending: sort.descending }, source, assetType }),
    );
  } catch {
    // Private windows can refuse storage; the preference just does not persist.
  }
}
