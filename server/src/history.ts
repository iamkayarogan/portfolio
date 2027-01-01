import type { Repo, Snapshot, SourceState } from './repo.js';
import { SOURCE_IDS, type SourceId } from './sources/types.js';
import { addDays } from './time.js';
import type { Valuation } from './valuation.js';

export const PERIODS = ['1m', '3m', '1y', 'all'] as const;
export type Period = (typeof PERIODS)[number];

const PERIOD_DAYS: Record<Exclude<Period, 'all'>, number> = { '1m': 30, '3m': 91, '1y': 365 };

/**
 * Records the day's snapshot from a valuation, replacing any earlier one for
 * the same India-time date. Returns false, writing nothing, when the valuation
 * should not be trusted as a record of the day.
 */
export function recordSnapshot(
  repo: Repo,
  valuation: Valuation,
  sourceStates: Record<SourceId, SourceState>,
): boolean {
  if (valuation.totals.incomplete) return false;
  // A source that was connected but is failing or signed out means stale holdings,
  // unless it is known to have held nothing: then there is nothing to be stale.
  const stale = SOURCE_IDS.filter((s) => sourceStates[s] === 'failing' || sourceStates[s] === 'needs_sign_in');
  const knownEmpty = (s: SourceId) =>
    repo.status(s).lastSuccessAt !== null && !valuation.holdings.some((h) => h.source === s);
  if (!stale.every(knownEmpty)) return false;
  // Nothing to record before the user has added anything.
  if (valuation.holdings.length === 0 && valuation.deposits.length === 0) return false;
  repo.saveSnapshot({
    date: valuation.today,
    netWorth: valuation.totals.netWorth,
    invested: valuation.totals.invested,
    byAssetType: Object.fromEntries(valuation.allocation.assetType.map((s) => [s.key, s.value])),
  });
  return true;
}

/** Recorded snapshots for a period, oldest first. Days without one are simply absent. */
export function history(repo: Repo, period: Period, today: string): Snapshot[] {
  return period === 'all' ? repo.snapshots() : repo.snapshots(addDays(today, -PERIOD_DAYS[period]));
}
