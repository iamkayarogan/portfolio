import { useEffect, useState } from 'react';
import { ago, inr, when } from '../format';
import type { Totals } from '../types';
import { Change, Figure } from './Figures';

/** When prices were last updated, in words that keep themselves current while the page is open. */
function Freshness({ at }: { at: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="subtext small" data-testid="freshness">
      {at === null ? (
        'Prices have not been updated yet'
      ) : (
        <>
          Prices updated{' '}
          <time dateTime={at} title={when(at)} tabIndex={0}>
            {ago(at, now)}
          </time>
        </>
      )}
    </p>
  );
}

interface Props {
  totals: Totals;
  /** When prices were last fetched. Left out, no freshness line is shown. */
  pricesUpdatedAt?: string | null;
}

/** The headline figures. Sits at the top of the side panel, on every view. */
export function Summary({ totals, pricesUpdatedAt }: Props) {
  return (
    <section className="summary" aria-label="Net worth summary">
      <h2 className="eyebrow">Net worth</h2>
      <p className="headline" data-testid="net-worth">
        <Figure value={totals.netWorth} />
        {totals.incomplete && <span className="badge warn">Incomplete</span>}
        {totals.stale && <span className="badge stale">Stale</span>}
      </p>
      {totals.incomplete && (
        <p className="subtext" role="status">
          Leaves out {totals.missing.join(', ')}.
        </p>
      )}
      <dl className="stats">
        <div>
          <dt>Today</dt>
          <dd data-testid="day-change">
            <Change amount={totals.dayChange} percent={totals.dayChangePct} />
          </dd>
          {totals.dayChangeIncomplete && <dd className="subtext small">Some holdings have no previous close yet.</dd>}
        </div>
        <div>
          <dt>Total profit / loss</dt>
          <dd data-testid="total-pnl">
            <Change amount={totals.pnl} percent={totals.pnlPct} />
          </dd>
          <dd className="subtext small">on {inr(totals.invested)} invested</dd>
        </div>
      </dl>
      {pricesUpdatedAt !== undefined && <Freshness at={pricesUpdatedAt} />}
    </section>
  );
}
