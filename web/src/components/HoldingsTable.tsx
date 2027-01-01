import { useEffect, useMemo, useState } from 'react';
import { amount, dayShort, direction, qty, signedAmount, signedPct, usdPrice } from '../format';
import { loadPrefs, savePrefs, type SortKey } from '../prefs';
import type { AssetClass, AssetType, HoldingRow, SourceId } from '../types';
import { Change, Figure } from './Figures';

export const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  in_stock: 'Indian stock',
  in_etf: 'Indian ETF',
  mutual_fund: 'Mutual fund',
  us_etf: 'US ETF',
};

const SOURCE_LABELS: Record<SourceId, string> = { kite: 'Zerodha', indmoney: 'INDmoney', groww: 'Groww' };

const TYPE_TABS: { key: AssetType | 'all'; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'in_stock', label: 'Stocks' },
  { key: 'in_etf', label: 'ETFs' },
  { key: 'mutual_fund', label: 'Mutual funds' },
  { key: 'us_etf', label: 'US ETFs' },
];

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'quantity', label: 'Qty.' },
  { key: 'averagePrice', label: 'Avg. cost' },
  { key: 'price', label: 'LTP' },
  { key: 'invested', label: 'Invested' },
  { key: 'value', label: 'Cur. val' },
  { key: 'pnl', label: 'P&L' },
  { key: 'pnlPct', label: 'Net chg.' },
  { key: 'dayChange', label: 'Day chg.' },
];

const COLUMN_CLASS: Partial<Record<SortKey, string>> = { quantity: ' divide', invested: ' divide', pnl: ' pnl-col' };

// The same orderings as the column headers, for when rows are stacked and there are no headers to click.
const SORT_OPTIONS = COLUMNS.flatMap((c) => [
  { value: `${c.key}:desc`, label: `${c.label}, highest first` },
  { value: `${c.key}:asc`, label: `${c.label}, lowest first` },
]);

/** Average USD/INR rate a US holding was bought at. */
function costRate(h: HoldingRow): number | null {
  const dollars = h.quantity * h.averagePrice;
  return h.currency === 'USD' && h.invested !== null && dollars > 0 ? h.invested / dollars : null;
}

/** Sort value in rupees, so dollar and rupee prices compare sensibly. */
function sortValue(h: HoldingRow, key: SortKey): number | null {
  if (key === 'averagePrice') return h.averagePrice * (h.fxRate ?? 1);
  if (key === 'price') return h.price === null ? null : h.price * (h.fxRate ?? 1);
  return h[key];
}

/** Rupee totals of the given rows. Unpriced rows are left out and counted. */
export function sumHoldings(rows: HoldingRow[]) {
  const priced = rows.filter((h) => h.value !== null);
  const add = (list: HoldingRow[], key: 'invested' | 'value' | 'pnl' | 'dayChange') => list.reduce((sum, h) => sum + (h[key] ?? 0), 0);
  const [invested, value, pnl, dayChange] = [add(priced, 'invested'), add(priced, 'value'), add(priced, 'pnl'), add(priced, 'dayChange')];
  // The day's percentage is of yesterday's value, over only the rows that have one.
  const previous = add(priced.filter((h) => h.dayChange !== null), 'value') - dayChange;
  return {
    invested,
    value,
    pnl,
    pnlPct: invested > 0 ? (pnl / invested) * 100 : null,
    dayChange,
    dayChangePct: previous > 0 ? (dayChange / previous) * 100 : null,
    unpriced: rows.length - priced.length,
    withoutDayChange: priced.filter((h) => h.dayChange === null).length,
  };
}

interface Props {
  holdings: HoldingRow[];
  /** Free-text filter from the search field. */
  query?: string;
  onSetClass: (instrumentKey: string, assetClass: AssetClass) => void;
  /** Empties the search field; offered when a search matches nothing. */
  onClearSearch?: () => void;
}

export function HoldingsTable({ holdings, query = '', onSetClass, onClearSearch }: Props) {
  const [initial] = useState(loadPrefs);
  const [sort, setSort] = useState(initial.sort);
  const [source, setSource] = useState(initial.source);
  const [assetType, setAssetType] = useState(initial.assetType);
  const searching = query.trim() !== '';

  // Sort and filters are remembered between visits.
  useEffect(() => savePrefs({ sort, source, assetType }), [sort, source, assetType]);

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const filtered = holdings.filter(
      (h) =>
        (source === 'all' || h.source === source) &&
        (assetType === 'all' || h.assetType === assetType) &&
        (needle === '' || h.name.toLowerCase().includes(needle) || h.instrumentKey.toLowerCase().includes(needle)),
    );
    return filtered.sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // unpriced always last
      return sort.descending ? y - x : x - y;
    });
  }, [holdings, sort, source, assetType, query]);

  const toggle = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, descending: !s.descending } : { key, descending: true }));

  const totals = sumHoldings(rows);
  const money = (h: HoldingRow, value: number) => (h.currency === 'USD' ? usdPrice(value) : amount(value));
  const way = (value: number | null) => (value === null ? '' : direction(Math.round(value * 100)));

  return (
    <section aria-labelledby="holdings-heading">
      <div className="type-tabs" role="group" aria-label="Type">
        {TYPE_TABS.map((t) => (
          <button key={t.key} type="button" aria-pressed={assetType === t.key} onClick={() => setAssetType(t.key)}>
            {t.label}
          </button>
        ))}
      </div>
      <div className="section-head">
        <h2 id="holdings-heading">Holdings ({rows.length})</h2>
        <div className="filters">
          <label className="sort-select">
            Sort by
            <select
              value={`${sort.key}:${sort.descending ? 'desc' : 'asc'}`}
              onChange={(e) => {
                const [key, order] = e.target.value.split(':');
                setSort({ key: key as SortKey, descending: order === 'desc' });
              }}
            >
              {SORT_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Source
            <select value={source} onChange={(e) => setSource(e.target.value as SourceId | 'all')}>
              <option value="all">All</option>
              <option value="kite">Zerodha</option>
              <option value="indmoney">INDmoney</option>
              <option value="groww">Groww</option>
            </select>
          </label>
        </div>
      </div>
      {holdings.length > 0 && rows.length !== holdings.length && (
        <p className="count" data-testid="holdings-count">
          Showing {rows.length} of {holdings.length} holdings
        </p>
      )}
      {rows.length === 0 ? (
        <p className="empty">
          {holdings.length === 0
            ? 'No holdings synced yet.'
            : searching
              ? 'No holdings match your search.'
              : 'No holdings match these filters.'}
          {holdings.length > 0 && searching && onClearSearch && (
            <button type="button" className="link-button" onClick={onClearSearch}>
              Clear search
            </button>
          )}
        </p>
      ) : (
        <>
          <dl className="figures" data-testid="holdings-figures">
            <div>
              <dt>Total investment</dt>
              <dd><Figure value={totals.invested} symbol={false} /></dd>
            </div>
            <div>
              <dt>Current value</dt>
              <dd><Figure value={totals.value} symbol={false} /></dd>
              {totals.unpriced > 0 && <dd className="sub">Leaves out {totals.unpriced} without a price</dd>}
            </div>
            <div>
              <dt>Day's P&L</dt>
              <dd><Change plain amount={totals.dayChange} percent={totals.dayChangePct} /></dd>
              {totals.withoutDayChange > 0 && <dd className="sub">Leaves out {totals.withoutDayChange} without a previous price</dd>}
            </div>
            <div>
              <dt>Total P&L</dt>
              <dd><Change plain amount={totals.pnl} percent={totals.pnlPct} /></dd>
            </div>
          </dl>
          <div className="table-wrap">
            <table role="table" aria-label="Holdings" className="holdings">
              <thead role="rowgroup">
                <tr role="row">
                  <th scope="col" role="columnheader">Instrument</th>
                  <th scope="col" role="columnheader">Class</th>
                  {COLUMNS.map((c) => (
                    <th
                      key={c.key}
                      scope="col"
                      role="columnheader"
                      className={`num${COLUMN_CLASS[c.key] ?? ''}`}
                      aria-sort={sort.key === c.key ? (sort.descending ? 'descending' : 'ascending') : 'none'}
                    >
                      <button type="button" className="sort" onClick={() => toggle(c.key)}>
                        {c.label}
                        <span aria-hidden="true">{sort.key === c.key ? (sort.descending ? ' ↓' : ' ↑') : ''}</span>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody role="rowgroup">
                {rows.map((h) => (
                  <tr key={`${h.source}:${h.instrumentKey}`} role="row" data-testid="holding-row">
                    <th scope="row" role="rowheader">
                      <span className="instrument">{h.name}</span>
                      {h.stale && <span className="badge stale">Stale</span>}
                      {h.unpriced && <span className="badge warn">Unpriced</span>}
                      <span className="sub">
                        {SOURCE_LABELS[h.source]} · {ASSET_TYPE_LABELS[h.assetType]}
                      </span>
                    </th>
                    <td role="cell" data-label="Class" className="class-col">
                      {h.assetType === 'in_stock' ? (
                        'Equity'
                      ) : (
                        <select
                          aria-label={`Class for ${h.name}`}
                          value={h.class}
                          onChange={(e) => onSetClass(h.instrumentKey, e.target.value as AssetClass)}
                        >
                          <option value="equity">Equity</option>
                          <option value="debt">Debt</option>
                          <option value="other">Other</option>
                        </select>
                      )}
                    </td>
                    <td role="cell" data-label="Qty." className="num divide">{qty(h.quantity)}</td>
                    <td role="cell" data-label="Avg. cost" className="num">{money(h, h.averagePrice)}</td>
                    <td role="cell" data-label="LTP" className="num">
                      {h.price === null ? '—' : money(h, h.price)}
                      {h.assetType === 'mutual_fund' && h.price !== null && (
                        <span className="sub">{h.navDate ? `NAV of ${dayShort(h.navDate)}` : 'NAV date unknown'}</span>
                      )}
                    </td>
                    <td role="cell" data-label="Invested" className="num divide">
                      {h.invested === null ? '—' : amount(h.invested)}
                      {costRate(h) !== null && <span className="sub">at ₹{costRate(h)!.toFixed(2)} per $</span>}
                    </td>
                    <td role="cell" data-label="Cur. val" className="num">
                      {h.value === null ? '—' : amount(h.value)}
                      {h.currency === 'USD' && h.fxRate !== null && <span className="sub">at ₹{h.fxRate.toFixed(2)} per $</span>}
                    </td>
                    <td role="cell" data-label="P&L" className={`num pnl-col change ${way(h.pnl)}`}>
                      {h.pnl === null ? '—' : signedAmount(h.pnl)}
                    </td>
                    <td role="cell" data-label="Net chg." className={`num small-col change ${way(h.pnlPct)}`}>
                      {h.pnlPct === null ? '—' : signedPct(h.pnlPct)}
                    </td>
                    <td role="cell" data-label="Day chg." className={`num small-col change ${way(h.dayChange)}`}>
                      {h.dayChange === null ? '—' : h.dayChangePct === null ? signedAmount(h.dayChange) : signedPct(h.dayChangePct)}
                      {h.dayChange !== null && h.dayChangePct !== null && (
                        <span className="sub">
                          {signedAmount(h.dayChange)}
                          {h.previousNavDate && ` since ${dayShort(h.previousNavDate)}`}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot role="rowgroup">
                <tr role="row" data-testid="holdings-total">
                  <th scope="row" role="rowheader" colSpan={5} className="num total-label">Total</th>
                  <td role="cell" data-label="Invested" className="num">{amount(totals.invested)}</td>
                  <td role="cell" data-label="Cur. val" className="num">{amount(totals.value)}</td>
                  <td role="cell" data-label="P&L" className={`num pnl-col change ${way(totals.pnl)}`}>{signedAmount(totals.pnl)}</td>
                  <td role="cell" data-label="Net chg." className={`num change ${way(totals.pnlPct)}`}>
                    {totals.pnlPct === null ? '—' : signedPct(totals.pnlPct)}
                  </td>
                  <td role="cell" data-label="Day chg." className="num">
                    <span>
                      {signedAmount(totals.dayChange)}{' '}
                      {totals.dayChangePct !== null && (
                        <span className={`change ${way(totals.dayChange)}`}>({signedPct(totals.dayChangePct)})</span>
                      )}
                    </span>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
