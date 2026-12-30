import { useMemo, useState } from 'react';
import { direction, inr, inrPrice, qty, signedInr, signedPct, usdPrice } from '../format';
import type { AssetClass, AssetType, HoldingRow, SourceId } from '../types';

export const ASSET_TYPE_LABELS: Record<AssetType, string> = {
  in_stock: 'Indian stock',
  in_etf: 'Indian ETF',
  mutual_fund: 'Mutual fund',
  us_etf: 'US ETF',
};

const SOURCE_LABELS: Record<SourceId, string> = { kite: 'Zerodha', tickertape: 'Tickertape' };

type SortKey = 'quantity' | 'averagePrice' | 'price' | 'value' | 'dayChange' | 'pnl';

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: 'quantity', label: 'Qty' },
  { key: 'averagePrice', label: 'Avg price' },
  { key: 'price', label: 'Price' },
  { key: 'value', label: 'Value' },
  { key: 'dayChange', label: 'Day change' },
  { key: 'pnl', label: 'Profit / loss' },
];

/** Sort value in rupees, so dollar and rupee prices compare sensibly. */
function sortValue(h: HoldingRow, key: SortKey): number | null {
  if (key === 'averagePrice') return h.averagePrice * (h.fxRate ?? 1);
  if (key === 'price') return h.price === null ? null : h.price * (h.fxRate ?? 1);
  return h[key];
}

interface Props {
  holdings: HoldingRow[];
  onSetClass: (instrumentKey: string, assetClass: AssetClass) => void;
}

export function HoldingsTable({ holdings, onSetClass }: Props) {
  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: 'value', descending: true });
  const [source, setSource] = useState<SourceId | 'all'>('all');
  const [assetType, setAssetType] = useState<AssetType | 'all'>('all');

  const rows = useMemo(() => {
    const filtered = holdings.filter(
      (h) => (source === 'all' || h.source === source) && (assetType === 'all' || h.assetType === assetType),
    );
    return filtered.sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // unpriced always last
      return sort.descending ? y - x : x - y;
    });
  }, [holdings, sort, source, assetType]);

  const toggle = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, descending: !s.descending } : { key, descending: true }));

  const money = (h: HoldingRow, value: number) => (h.currency === 'USD' ? usdPrice(value) : inrPrice(value));

  return (
    <section aria-labelledby="holdings-heading">
      <div className="section-head">
        <h2 id="holdings-heading">Holdings</h2>
        <div className="filters">
          <label>
            Source
            <select value={source} onChange={(e) => setSource(e.target.value as SourceId | 'all')}>
              <option value="all">All</option>
              <option value="kite">Zerodha</option>
              <option value="tickertape">Tickertape</option>
            </select>
          </label>
          <label>
            Type
            <select value={assetType} onChange={(e) => setAssetType(e.target.value as AssetType | 'all')}>
              <option value="all">All</option>
              {Object.entries(ASSET_TYPE_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="empty">{holdings.length === 0 ? 'No holdings synced yet.' : 'No holdings match these filters.'}</p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Source</th>
                <th scope="col">Type</th>
                <th scope="col">Class</th>
                {COLUMNS.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className="num"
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
            <tbody>
              {rows.map((h) => (
                <tr key={`${h.source}:${h.instrumentKey}`} data-testid="holding-row">
                  <th scope="row">
                    {h.name}
                    {h.stale && <span className="badge stale">Stale</span>}
                    {h.unpriced && <span className="badge warn">Unpriced</span>}
                  </th>
                  <td>{SOURCE_LABELS[h.source]}</td>
                  <td>{ASSET_TYPE_LABELS[h.assetType]}</td>
                  <td>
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
                  <td className="num">{qty(h.quantity)}</td>
                  <td className="num">{money(h, h.averagePrice)}</td>
                  <td className="num">{h.price === null ? '—' : money(h, h.price)}</td>
                  <td className="num">
                    {h.value === null ? '—' : inr(h.value)}
                    {h.currency === 'USD' && h.fxRate !== null && (
                      <span className="sub">at ₹{h.fxRate.toFixed(2)} per $</span>
                    )}
                  </td>
                  <td className={`num change ${h.dayChange === null ? '' : direction(Math.round(h.dayChange))}`}>
                    {h.dayChange === null ? '—' : signedInr(h.dayChange)}
                    {h.dayChangePct !== null && <span className="sub">{signedPct(h.dayChangePct)}</span>}
                  </td>
                  <td className={`num change ${h.pnl === null ? '' : direction(Math.round(h.pnl))}`}>
                    {h.pnl === null ? '—' : signedInr(h.pnl)}
                    {h.pnlPct !== null && <span className="sub">{signedPct(h.pnlPct)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
