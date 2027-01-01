import { inr, pct } from '../format';
import type { Slice, Valuation } from '../types';

function Split({ title, slices }: { title: string; slices: Slice[] }) {
  return (
    <div className="split" data-testid={`split-${title}`}>
      <h3>{title}</h3>
      {slices.length === 0 ? (
        <p className="empty">Nothing to show yet.</p>
      ) : (
        <>
          <div className="bar" role="img" aria-label={slices.map((s) => `${s.label} ${pct(s.pct)}`).join(', ')}>
            {slices.map((s, i) => (
              <span key={s.key} className={`seg seg-${i % 5}`} style={{ width: `${s.pct}%` }} />
            ))}
          </div>
          <ul>
            {slices.map((s, i) => (
              <li key={s.key}>
                <span className={`dot seg-${i % 5}`} aria-hidden="true" />
                <span className="label">{s.label}</span>
                <span className="amount">{inr(s.value)}</span>
                <span className="share">{pct(s.pct)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function Allocation({ allocation }: { allocation: Valuation['allocation'] }) {
  return (
    <section aria-labelledby="allocation-heading">
      <div className="section-head">
        <h2 id="allocation-heading">Allocation</h2>
      </div>
      <div className="splits">
        <Split title="By asset type" slices={allocation.assetType} />
        <Split title="By geography" slices={allocation.geography} />
        <Split title="By class" slices={allocation.class} />
      </div>
    </section>
  );
}
