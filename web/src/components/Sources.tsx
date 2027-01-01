import { when } from '../format';
import { ConfirmButton } from './ConfirmButton';
import type { SourceId, SourceInfo } from '../types';

const STATE_TEXT: Record<SourceInfo['state'], string> = {
  disconnected: 'Not connected',
  connected: 'Connected',
  needs_sign_in: 'Needs sign-in',
  failing: 'Failing',
};

interface Props {
  sources: SourceInfo[];
  pricesUpdatedAt: string | null;
  refreshing: boolean;
  /** Source whose last sign-in attempt did not complete, if any. */
  signInError: SourceId | null;
  onRefresh: () => void;
  onDisconnect: (source: SourceId) => void;
}

export function Sources({ sources, pricesUpdatedAt, refreshing, signInError, onRefresh, onDisconnect }: Props) {
  return (
    <section className="sources" aria-labelledby="sources-heading">
      <div className="section-head">
        <h2 id="sources-heading">Accounts</h2>
        <div className="freshness">
          <span data-testid="prices-updated">Prices updated: {when(pricesUpdatedAt)}</span>
          <button type="button" onClick={onRefresh} disabled={refreshing}>
            {refreshing ? 'Refreshing…' : 'Refresh now'}
          </button>
        </div>
      </div>
      <ul>
        {sources.map((s) => (
          <li key={s.source} data-testid={`source-${s.source}`} className={`source ${s.state}`}>
            <div>
              <strong>{s.label}</strong>
              <span className={`state ${s.state}`}>{STATE_TEXT[s.state]}</span>
              {s.state !== 'disconnected' && <span className="sub">Last synced: {when(s.lastSuccessAt)}</span>}
              {s.state === 'failing' && s.lastError && <span className="sub warn-text">{s.lastError}</span>}
              {s.state === 'needs_sign_in' && (
                <span className="sub warn-text">Showing holdings from the last sync until you sign in again.</span>
              )}
              {signInError === s.source && (
                <span className="sub warn-text" role="alert">
                  The sign-in to {s.label} did not complete. You can try again.
                </span>
              )}
            </div>
            <div className="actions">
              {s.state === 'disconnected' && (
                <a className="button primary" href={`/auth/${s.source}/start`}>
                  Connect {s.label}
                </a>
              )}
              {s.state === 'needs_sign_in' && (
                <a className="button primary" href={`/auth/${s.source}/start`}>
                  Sign in to {s.label}
                </a>
              )}
              {s.state !== 'disconnected' && (
                <ConfirmButton
                  label="Disconnect"
                  question={`Disconnect ${s.label}? Its holdings will be removed from the tracker.`}
                  onConfirm={() => onDisconnect(s.source)}
                />
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
