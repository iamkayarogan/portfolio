import { direction, inr, signedInr, signedPct } from '../format';
import type { Totals } from '../types';

function Change({ amount, percent }: { amount: number; percent: number | null }) {
  return (
    <span className={`change ${direction(Math.round(amount))}`}>
      {signedInr(amount)} {percent !== null && <span className="muted-inline">({signedPct(percent)})</span>}
    </span>
  );
}

export function Summary({ totals }: { totals: Totals }) {
  return (
    <section className="summary" aria-label="Net worth summary">
      <div className="stat primary">
        <h2>Net worth</h2>
        <p className="figure" data-testid="net-worth">
          {inr(totals.netWorth)}
          {totals.incomplete && <span className="badge warn">Incomplete</span>}
          {totals.stale && <span className="badge stale">Stale</span>}
        </p>
        {totals.incomplete && (
          <p className="note warn-text" role="status">
            Leaves out {totals.missing.join(', ')}.
          </p>
        )}
      </div>
      <div className="stat">
        <h2>Today</h2>
        <p className="figure small" data-testid="day-change">
          <Change amount={totals.dayChange} percent={totals.dayChangePct} />
        </p>
        {totals.dayChangeIncomplete && <p className="note">Some holdings have no previous close yet.</p>}
      </div>
      <div className="stat">
        <h2>Total profit / loss</h2>
        <p className="figure small" data-testid="total-pnl">
          <Change amount={totals.pnl} percent={totals.pnlPct} />
        </p>
        <p className="note">on {inr(totals.invested)} invested</p>
      </div>
    </section>
  );
}
