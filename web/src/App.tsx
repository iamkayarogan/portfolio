import { useCallback, useEffect, useState } from 'react';
import { Allocation } from './components/Allocation';
import { Deposits } from './components/Deposits';
import { FirstRun } from './components/FirstRun';
import { HistoryChart } from './components/HistoryChart';
import { HoldingsTable } from './components/HoldingsTable';
import { Sources } from './components/Sources';
import { Summary } from './components/Summary';
import type { Api, AppState, SourceId } from './types';

function signInErrorFromUrl(search: string): SourceId | null {
  const value = new URLSearchParams(search).get('signin_error');
  return value === 'kite' || value === 'tickertape' ? value : null;
}

export function App({ api, search = window.location.search }: { api: Api; search?: string }) {
  const [state, setState] = useState<AppState | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [addingFirstDeposit, setAddingFirstDeposit] = useState(false);
  const signInError = signInErrorFromUrl(search);

  useEffect(() => api.subscribe(setState, setConnectionError), [api]);

  /** Runs a change on the server and shows the state it returns straight away. */
  const act = useCallback(async (work: () => Promise<AppState>) => {
    setActionError(null);
    const next = await work();
    setState(next);
    return next;
  }, []);

  const guarded = (work: () => Promise<AppState>) => {
    act(work).catch((err: unknown) => setActionError(err instanceof Error ? err.message : 'Something went wrong.'));
  };

  const loadHistory = useCallback((period: Parameters<Api['history']>[0]) => api.history(period), [api]);

  if (!state) {
    return (
      <main>
        <h1>Portfolio Tracker</h1>
        <p className="empty">{connectionError ?? 'Loading…'}</p>
      </main>
    );
  }

  const { valuation, sources } = state;
  const firstRun =
    !addingFirstDeposit &&
    sources.every((s) => s.state === 'disconnected') &&
    valuation.deposits.length === 0 &&
    valuation.holdings.length === 0;

  return (
    <main>
      <header className="top">
        <h1>Portfolio Tracker</h1>
        {valuation.fx && (
          <span className="fx" data-testid="fx">
            USD/INR ₹{valuation.fx.rate.toFixed(2)}
            {valuation.fx.stale && <span className="badge stale">Stale</span>}
          </span>
        )}
      </header>

      {connectionError && (
        <p className="banner" role="status">
          {connectionError}
        </p>
      )}
      {actionError && (
        <p className="banner" role="alert">
          {actionError}
        </p>
      )}

      {firstRun ? (
        <>
          <FirstRun onAddDeposit={() => setAddingFirstDeposit(true)} />
          {signInError && (
            <p className="banner" role="alert">
              The sign-in did not complete. You can try again.
            </p>
          )}
        </>
      ) : (
        <>
          <Summary totals={valuation.totals} />
          <Sources
            sources={sources}
            pricesUpdatedAt={state.pricesUpdatedAt}
            refreshing={refreshing}
            signInError={signInError}
            onRefresh={() => {
              setRefreshing(true);
              act(() => api.refresh())
                .catch((err: unknown) => setActionError(err instanceof Error ? err.message : 'Refresh failed.'))
                .finally(() => setRefreshing(false));
            }}
            onDisconnect={(source) => {
              if (window.confirm('Disconnect this account? Its holdings will be removed from the tracker.')) {
                guarded(() => api.disconnect(source));
              }
            }}
          />
          <HistoryChart load={loadHistory} refreshKey={`${valuation.today}:${Math.round(valuation.totals.netWorth)}`} />
          <Allocation allocation={valuation.allocation} />
          <HoldingsTable
            holdings={valuation.holdings}
            onSetClass={(key, assetClass) => guarded(() => api.setClass(key, assetClass))}
          />
          <Deposits
            deposits={valuation.deposits}
            startAdding={addingFirstDeposit && valuation.deposits.length === 0}
            onAdd={(input) => act(() => api.addDeposit(input))}
            onUpdate={(id, input) => act(() => api.updateDeposit(id, input))}
            onDelete={(id) => act(() => api.deleteDeposit(id))}
          />
        </>
      )}
    </main>
  );
}
