import type { FetchFundNavs, FundNav } from './amfi.js';
import type { CredentialStore } from './credentials.js';
import { isPlausibleUsdInr } from './fx.js';
import { recordSnapshot } from './history.js';
import type { Logger } from './log.js';
import { FX_KEY, type Repo, type SourceState, type SourceStatus } from './repo.js';
import {
  NeedsSignInError,
  RateLimitedError,
  SOURCE_IDS,
  SOURCE_LABELS,
  isSourceId,
  type SourceAdapter,
  type SourceId,
} from './sources/types.js';
import { isMarketOpen, istDate, type Market } from './time.js';
import { valuePortfolio, type Valuation } from './valuation.js';

/** The part of a source's session the tracker drives. */
export interface SessionControl {
  startSignIn(): Promise<string | null>;
  finishSignIn(params: { code?: string; state?: string; error?: string }): Promise<void>;
  close(): Promise<void>;
}

export interface TrackerDeps {
  repo: Repo;
  creds: CredentialStore;
  sessions: Record<SourceId, SessionControl>;
  adapters: Record<SourceId, SourceAdapter>;
  /** Public daily USD/INR, or null. */
  publicUsdInr: () => Promise<number | null>;
  /** Latest and previous NAVs by ISIN, from AMFI. */
  fundNavs: FetchFundNavs;
  log: Logger;
  now?: () => Date;
  /** Minimum gap between timed price fetches for one source. */
  priceIntervalMs?: number;
}

export interface AppState {
  valuation: Valuation;
  sources: (SourceStatus & { label: string })[];
  /** When market prices were last fetched successfully. */
  pricesUpdatedAt: string | null;
  generatedAt: string;
}

const MARKET: Record<SourceId, Market> = { kite: 'IN', indmoney: 'US', groww: 'IN' };
const CLOSED_MARKET_INTERVAL_MS = 30 * 60_000;
const FX_INTERVAL_MS = 5 * 60_000;
/** NAVs change once a day, in the evening. */
const NAV_INTERVAL_MS = 30 * 60_000;
const NAV_RETRY_MS = 5 * 60_000;
const AMFI = 'amfi';
const BACKOFF_START_MS = 60_000;
export const BACKOFF_MAX_MS = 15 * 60_000;

/** Doubling wait after each rate-limit signal, cleared by a success. */
export class Backoff {
  private waitMs = 0;
  private blockedUntil = 0;

  hit(now: number): void {
    this.waitMs = this.waitMs === 0 ? BACKOFF_START_MS : Math.min(this.waitMs * 2, BACKOFF_MAX_MS);
    this.blockedUntil = now + this.waitMs;
  }

  success(): void {
    this.waitMs = 0;
    this.blockedUntil = 0;
  }

  blocked(now: number): boolean {
    return now < this.blockedUntil;
  }

  get currentWaitMs(): number {
    return this.waitMs;
  }
}

/** Ties sources, storage and valuation together. All source traffic passes through here. */
export class Tracker {
  private readonly now: () => Date;
  private readonly priceIntervalMs: number;
  private readonly backoff: Record<SourceId, Backoff> = {
    kite: new Backoff(),
    indmoney: new Backoff(),
    groww: new Backoff(),
  };
  private readonly lastPriceFetch: Partial<Record<SourceId, number>> = {};
  private lastFxFetch = 0;
  private nextNavFetch = 0;
  private readonly listeners = new Set<(state: AppState) => void>();

  constructor(private readonly deps: TrackerDeps) {
    this.now = deps.now ?? (() => new Date());
    this.priceIntervalMs = deps.priceIntervalMs ?? 60_000;
  }

  // ---- connecting ----

  /** Starts browser sign-in. Returns the provider URL, or null if the stored session still works. */
  async startSignIn(source: SourceId): Promise<string | null> {
    // An expired session must be replaced, not reused.
    if (this.deps.repo.status(source).state === 'needs_sign_in') {
      this.deps.creds.update(source, { tokens: undefined });
    }
    const url = await this.deps.sessions[source].startSignIn();
    if (url === null) await this.connected(source);
    return url;
  }

  /** Completes sign-in. On failure the source is left in the state it was in. */
  async finishSignIn(source: SourceId, params: { code?: string; state?: string; error?: string }): Promise<void> {
    await this.deps.sessions[source].finishSignIn(params);
    await this.connected(source);
  }

  private async connected(source: SourceId): Promise<void> {
    this.backoff[source].success();
    this.deps.repo.setStatus(source, { state: 'connected', lastError: null });
    await this.sync(source);
    await this.refreshPrices({ force: true });
    this.revalue();
  }

  /** Forgets a source: its tokens and holdings go; recorded history stays. */
  async disconnect(source: SourceId): Promise<void> {
    await this.deps.sessions[source].close();
    this.deps.creds.delete(source);
    this.deps.repo.deleteHoldings(source);
    this.deps.repo.clearStatus(source);
    delete this.lastPriceFetch[source];
    this.deps.log.info(`${source}: disconnected`);
    this.revalue();
  }

  // ---- holdings ----

  /** Syncs one source's holdings. Does nothing for a source that is not signed in. */
  async sync(source: SourceId): Promise<void> {
    const { repo, log } = this.deps;
    const state = repo.status(source).state;
    if (state === 'disconnected' || state === 'needs_sign_in') return;
    if (this.backoff[source].blocked(this.now().getTime())) return;
    try {
      const holdings = await this.deps.adapters[source].fetchHoldings();
      repo.replaceHoldings(source, holdings);
      repo.setStatus(source, { state: 'connected', lastSuccessAt: this.now().toISOString(), lastError: null });
      this.backoff[source].success();
      log.info(`${source}: synced ${holdings.length} holdings`);
    } catch (err) {
      this.failed(source, err, 'holdings sync');
    }
  }

  async syncAll(): Promise<void> {
    // One source failing must not stop the others.
    await Promise.all(SOURCE_IDS.map((s) => this.sync(s)));
  }

  // ---- prices ----

  /**
   * Refreshes prices for every usable source. Timed calls respect each
   * source's interval and market hours; `force` (a user refresh) does not.
   */
  async refreshPrices(opts: { force?: boolean } = {}): Promise<void> {
    await Promise.all([
      ...SOURCE_IDS.map((s) => this.refreshSource(s, opts.force ?? false)),
      this.refreshNavs(opts.force ?? false),
    ]);
    await this.refreshFx(opts.force ?? false);
  }

  private priceFetchDue(source: SourceId, nowMs: number): boolean {
    const last = this.lastPriceFetch[source];
    if (last === undefined) return true;
    const gap = isMarketOpen(MARKET[source], new Date(nowMs)) ? this.priceIntervalMs : CLOSED_MARKET_INTERVAL_MS;
    return nowMs - last >= gap - 1000;
  }

  private async refreshSource(source: SourceId, force: boolean): Promise<void> {
    const { repo } = this.deps;
    const state = repo.status(source).state;
    if (state === 'disconnected' || state === 'needs_sign_in') return;
    const nowMs = this.now().getTime();
    if (this.backoff[source].blocked(nowMs)) return;
    if (!force && !this.priceFetchDue(source, nowMs)) return;
    // Funds AMFI has priced are left to it.
    const byAmfi = this.amfiPriced();
    const holdings = repo.holdings(source).filter((h) => !byAmfi.has(h.instrumentKey));
    if (holdings.length === 0) return;
    this.lastPriceFetch[source] = nowMs;
    try {
      const quotes = await this.deps.adapters[source].fetchQuotes(holdings);
      // Checked again: AMFI may have answered while this source was being asked.
      const nowByAmfi = this.amfiPriced();
      repo.saveQuotes(source, quotes.filter((q) => !nowByAmfi.has(q.instrumentKey)), this.now());
      const returned = new Set(quotes.map((q) => q.instrumentKey));
      const stored = repo.quotes();
      // A share held at two brokers has one price, and the other broker may have just supplied it.
      const pricedElsewhere = (key: string) => {
        const by = stored[key]?.source;
        return by !== undefined && by !== source && isSourceId(by) && repo.status(by).state === 'connected';
      };
      repo.markQuoteKeysStale(
        holdings.map((h) => h.instrumentKey).filter((k) => !returned.has(k) && !pricedElsewhere(k)),
      );
      if (state === 'failing') repo.setStatus(source, { state: 'connected', lastError: null });
      this.backoff[source].success();
      this.deps.log.info(`${source}: fetched ${quotes.length} prices${force ? ' (manual)' : ' (timed)'}`);
    } catch (err) {
      repo.markQuotesStale(source);
      this.failed(source, err, 'price refresh');
    }
  }

  private amfiPriced(): Set<string> {
    return new Set(Object.values(this.deps.repo.quotes()).filter((q) => q.source === AMFI).map((q) => q.instrumentKey));
  }

  /** Prices mutual funds from AMFI. Needs no sign-in, so it runs whatever state the broker is in. */
  private async refreshNavs(force: boolean): Promise<void> {
    const { repo, log } = this.deps;
    const keyByIsin = new Map(
      repo
        .holdings()
        .filter((h) => h.assetType === 'mutual_fund')
        .map((h) => [h.instrumentKey.replace(/^MF:/, ''), h.instrumentKey]),
    );
    if (keyByIsin.size === 0) return;
    const nowMs = this.now().getTime();
    if (!force && nowMs < this.nextNavFetch) return;
    this.nextNavFetch = nowMs + NAV_RETRY_MS;

    const stored = repo.quotes();
    const known = new Map<string, FundNav>();
    for (const [isin, key] of keyByIsin) {
      const q = stored[key];
      if (q?.source !== AMFI || !q.navDate) continue;
      known.set(isin, {
        nav: q.price,
        date: q.navDate,
        previousNav: q.previousClose,
        previousDate: q.previousNavDate ?? null,
      });
    }

    try {
      const { navs, historyError } = await this.deps.fundNavs([...keyByIsin.keys()], known);
      repo.saveQuotes(
        AMFI,
        [...navs].map(([isin, n]) => ({
          instrumentKey: keyByIsin.get(isin)!,
          price: n.nav,
          previousClose: n.previousNav,
          currency: 'INR',
          navDate: n.date,
          previousNavDate: n.previousDate,
        })),
        this.now(),
      );
      repo.markQuoteKeysStale([...known.keys()].filter((isin) => !navs.has(isin)).map((isin) => keyByIsin.get(isin)!));
      const unlisted = keyByIsin.size - navs.size;
      if (unlisted > 0) log.warn(`amfi: ${unlisted} of ${keyByIsin.size} funds not listed; using the broker's NAV if it has one`);
      if (historyError !== null) {
        log.warn(`amfi: previous NAVs unavailable: ${historyError}`);
        return;
      }
      this.nextNavFetch = nowMs + NAV_INTERVAL_MS;
      log.info(`amfi: fetched ${navs.size} NAVs${force ? ' (manual)' : ' (timed)'}`);
    } catch (err) {
      repo.markQuotesStale(AMFI);
      log.error('amfi: NAV refresh failed; keeping the last NAVs', err);
    }
  }

  private async refreshFx(force: boolean): Promise<void> {
    const { repo } = this.deps;
    if (!repo.holdings().some((h) => h.currency === 'USD')) return;
    const nowMs = this.now().getTime();
    if (!force && nowMs - this.lastFxFetch < FX_INTERVAL_MS) return;
    this.lastFxFetch = nowMs;
    const rate = await this.deps.publicUsdInr().catch(() => null);
    if (isPlausibleUsdInr(rate)) {
      repo.saveQuotes('fx', [{ instrumentKey: FX_KEY, price: rate, previousClose: null, currency: 'INR' }], this.now());
    } else {
      repo.markQuotesStale('fx');
      this.deps.log.warn('USD/INR rate unavailable; using the last rate obtained');
    }
  }

  private failed(source: SourceId, err: unknown, what: string): void {
    const { repo, log } = this.deps;
    if (err instanceof NeedsSignInError) {
      repo.setStatus(source, { state: 'needs_sign_in', lastError: 'Sign-in required' });
      log.warn(`${source}: ${what} needs sign-in; not calling this source again until the user signs in`);
      return;
    }
    if (err instanceof RateLimitedError) {
      this.backoff[source].hit(this.now().getTime());
      log.warn(`${source}: asked to slow down; waiting ${this.backoff[source].currentWaitMs / 1000}s`);
    }
    const message = err instanceof Error ? err.message : String(err);
    repo.setStatus(source, { state: 'failing', lastError: message.slice(0, 300) });
    log.error(`${source}: ${what} failed`, err);
  }

  /** For tests and diagnostics. */
  backoffWaitMs(source: SourceId): number {
    return this.backoff[source].currentWaitMs;
  }

  // ---- state ----

  private sourceStates(): Record<SourceId, SourceState> {
    return {
      kite: this.deps.repo.status('kite').state,
      indmoney: this.deps.repo.status('indmoney').state,
      groww: this.deps.repo.status('groww').state,
    };
  }

  state(): AppState {
    const { repo } = this.deps;
    const now = this.now();
    const quotes = repo.quotes();
    const valuation = valuePortfolio({
      holdings: repo.holdings(),
      deposits: repo.deposits(),
      quotes,
      fx: quotes[FX_KEY] ?? null,
      classOverrides: repo.classOverrides(),
      sourceStates: this.sourceStates(),
      today: istDate(now),
    });
    const priceTimes = Object.values(quotes)
      .filter((q) => q.instrumentKey !== FX_KEY && !q.stale)
      .map((q) => q.fetchedAt)
      .sort();
    return {
      valuation,
      sources: SOURCE_IDS.map((s) => ({ ...repo.status(s), label: SOURCE_LABELS[s] })),
      pricesUpdatedAt: priceTimes.at(-1) ?? null,
      generatedAt: now.toISOString(),
    };
  }

  /** Values the portfolio, records the day's snapshot if trustworthy, and notifies open dashboards. */
  revalue(): AppState {
    const state = this.state();
    recordSnapshot(this.deps.repo, state.valuation, this.sourceStates());
    for (const listener of this.listeners) listener(state);
    return state;
  }

  subscribe(listener: (state: AppState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get listenerCount(): number {
    return this.listeners.size;
  }
}
