import type { Db } from './db.js';
import type { Deposit, DepositTerms, InterestType } from './fd.js';
import type { AssetClass, AssetType, Currency, Holding, Quote, SourceId } from './sources/types.js';

export type SourceState = 'disconnected' | 'connected' | 'needs_sign_in' | 'failing';

export interface SourceStatus {
  source: SourceId;
  state: SourceState;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export interface StoredQuote extends Quote {
  /** Which source or service supplied it: a source id, or `fx`. */
  source: string;
  fetchedAt: string;
  stale: boolean;
}

export const FX_KEY = 'FX:USDINR';

export interface Snapshot {
  date: string;
  netWorth: number;
  invested: number;
  byAssetType: Record<string, number>;
}

/** All database access. Nothing outside this file writes SQL. */
export class Repo {
  constructor(private readonly db: Db) {}

  // ---- holdings ----

  /** Replaces a source's holdings atomically: rows no longer returned disappear. */
  replaceHoldings(source: SourceId, holdings: Holding[]): void {
    const insert = this.db.prepare(
      `INSERT INTO holdings (source, instrument_key, name, asset_type, quantity, average_price, currency, class_hint)
       VALUES (@source, @instrumentKey, @name, @assetType, @quantity, @averagePrice, @currency, @classHint)`,
    );
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM holdings WHERE source = ?').run(source);
      for (const h of holdings) insert.run({ ...h, source });
    })();
  }

  deleteHoldings(source: SourceId): void {
    this.db.prepare('DELETE FROM holdings WHERE source = ?').run(source);
    this.db.prepare('DELETE FROM quotes WHERE source = ?').run(source);
  }

  holdings(source?: SourceId): Holding[] {
    const rows = (
      source
        ? this.db.prepare('SELECT * FROM holdings WHERE source = ? ORDER BY name').all(source)
        : this.db.prepare('SELECT * FROM holdings ORDER BY name').all()
    ) as Record<string, unknown>[];
    return rows.map((r) => ({
      source: r.source as SourceId,
      instrumentKey: r.instrument_key as string,
      name: r.name as string,
      assetType: r.asset_type as AssetType,
      quantity: r.quantity as number,
      averagePrice: r.average_price as number,
      currency: r.currency as Currency,
      classHint: (r.class_hint as AssetClass | null) ?? null,
    }));
  }

  // ---- class overrides ----

  setClassOverride(instrumentKey: string, assetClass: AssetClass): void {
    this.db
      .prepare(
        `INSERT INTO holding_overrides (instrument_key, class) VALUES (?, ?)
         ON CONFLICT(instrument_key) DO UPDATE SET class = excluded.class`,
      )
      .run(instrumentKey, assetClass);
  }

  classOverrides(): Record<string, AssetClass> {
    const rows = this.db.prepare('SELECT instrument_key, class FROM holding_overrides').all() as {
      instrument_key: string;
      class: AssetClass;
    }[];
    return Object.fromEntries(rows.map((r) => [r.instrument_key, r.class]));
  }

  // ---- source status ----

  status(source: SourceId): SourceStatus {
    const r = this.db.prepare('SELECT * FROM source_status WHERE source = ?').get(source) as
      | Record<string, unknown>
      | undefined;
    return {
      source,
      state: (r?.state as SourceState | undefined) ?? 'disconnected',
      lastSuccessAt: (r?.last_success_at as string | null | undefined) ?? null,
      lastError: (r?.last_error as string | null | undefined) ?? null,
    };
  }

  setStatus(source: SourceId, patch: Partial<Omit<SourceStatus, 'source'>>): void {
    const next = { ...this.status(source), ...patch };
    this.db
      .prepare(
        `INSERT INTO source_status (source, state, last_success_at, last_error)
         VALUES (@source, @state, @lastSuccessAt, @lastError)
         ON CONFLICT(source) DO UPDATE SET
           state = excluded.state, last_success_at = excluded.last_success_at, last_error = excluded.last_error`,
      )
      .run(next);
  }

  clearStatus(source: SourceId): void {
    this.db.prepare('DELETE FROM source_status WHERE source = ?').run(source);
  }

  // ---- quotes ----

  /**
   * Stores fresh quotes. Where a source gives no previous close (fund NAVs),
   * the previous value is tracked here: when the price changes, the old price
   * becomes the previous close.
   */
  saveQuotes(source: string, quotes: Quote[], now: Date): void {
    const existing = this.db.prepare('SELECT price, previous_close FROM quotes WHERE instrument_key = ?');
    const upsert = this.db.prepare(
      `INSERT INTO quotes (instrument_key, source, price, previous_close, currency, fetched_at, stale)
       VALUES (@instrumentKey, @source, @price, @previousClose, @currency, @fetchedAt, 0)
       ON CONFLICT(instrument_key) DO UPDATE SET
         source = excluded.source, price = excluded.price, previous_close = excluded.previous_close,
         currency = excluded.currency, fetched_at = excluded.fetched_at, stale = 0`,
    );
    this.db.transaction(() => {
      for (const q of quotes) {
        let previousClose = q.previousClose;
        if (previousClose === null) {
          const old = existing.get(q.instrumentKey) as { price: number; previous_close: number | null } | undefined;
          if (old) previousClose = old.price !== q.price ? old.price : old.previous_close;
        }
        upsert.run({ ...q, previousClose, source, fetchedAt: now.toISOString() });
      }
    })();
  }

  /** Marks a source's stored quotes as stale after a failed refresh. Prices are kept. */
  markQuotesStale(source: string): void {
    this.db.prepare('UPDATE quotes SET stale = 1 WHERE source = ?').run(source);
  }

  /** Marks individual quotes stale, e.g. instruments a refresh did not return. */
  markQuoteKeysStale(keys: string[]): void {
    const stmt = this.db.prepare('UPDATE quotes SET stale = 1 WHERE instrument_key = ?');
    this.db.transaction(() => keys.forEach((k) => stmt.run(k)))();
  }

  quotes(): Record<string, StoredQuote> {
    const rows = this.db.prepare('SELECT * FROM quotes').all() as Record<string, unknown>[];
    return Object.fromEntries(
      rows.map((r) => [
        r.instrument_key as string,
        {
          instrumentKey: r.instrument_key as string,
          source: r.source as string,
          price: r.price as number,
          previousClose: (r.previous_close as number | null) ?? null,
          currency: r.currency as Currency,
          fetchedAt: r.fetched_at as string,
          stale: r.stale === 1,
        },
      ]),
    );
  }

  // ---- fixed deposits ----

  deposits(): Deposit[] {
    const rows = this.db.prepare('SELECT * FROM fixed_deposits ORDER BY maturity_date, id').all() as Record<
      string,
      unknown
    >[];
    return rows.map(toDeposit);
  }

  addDeposit(terms: DepositTerms): Deposit {
    const info = this.db
      .prepare(
        `INSERT INTO fixed_deposits (bank, label, principal, rate_pct, start_date, maturity_date, interest_type)
         VALUES (@bank, @label, @principal, @ratePct, @startDate, @maturityDate, @interestType)`,
      )
      .run(terms);
    return { ...terms, id: Number(info.lastInsertRowid) };
  }

  updateDeposit(id: number, terms: DepositTerms): Deposit | null {
    const info = this.db
      .prepare(
        `UPDATE fixed_deposits SET bank = @bank, label = @label, principal = @principal, rate_pct = @ratePct,
           start_date = @startDate, maturity_date = @maturityDate, interest_type = @interestType
         WHERE id = @id`,
      )
      .run({ ...terms, id });
    return info.changes ? { ...terms, id } : null;
  }

  deleteDeposit(id: number): boolean {
    return this.db.prepare('DELETE FROM fixed_deposits WHERE id = ?').run(id).changes > 0;
  }

  // ---- snapshots ----

  /** Creates or replaces the snapshot for one date. */
  saveSnapshot(snapshot: Snapshot): void {
    this.db
      .prepare(
        `INSERT INTO snapshots (date, net_worth, invested, by_asset_type)
         VALUES (@date, @netWorth, @invested, @byAssetType)
         ON CONFLICT(date) DO UPDATE SET
           net_worth = excluded.net_worth, invested = excluded.invested, by_asset_type = excluded.by_asset_type`,
      )
      .run({ ...snapshot, byAssetType: JSON.stringify(snapshot.byAssetType) });
  }

  /** Snapshots on or after `fromDate` (all of them when omitted), oldest first. */
  snapshots(fromDate?: string): Snapshot[] {
    const rows = (
      fromDate
        ? this.db.prepare('SELECT * FROM snapshots WHERE date >= ? ORDER BY date').all(fromDate)
        : this.db.prepare('SELECT * FROM snapshots ORDER BY date').all()
    ) as Record<string, unknown>[];
    return rows.map((r) => ({
      date: r.date as string,
      netWorth: r.net_worth as number,
      invested: r.invested as number,
      byAssetType: JSON.parse(r.by_asset_type as string) as Record<string, number>,
    }));
  }
}

function toDeposit(r: Record<string, unknown>): Deposit {
  return {
    id: r.id as number,
    bank: r.bank as string,
    label: (r.label as string | null) ?? null,
    principal: r.principal as number,
    ratePct: r.rate_pct as number,
    startDate: r.start_date as string,
    maturityDate: r.maturity_date as string,
    interestType: r.interest_type as InterestType,
  };
}
