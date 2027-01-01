import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import { Allocation } from './components/Allocation';
import { Deposits } from './components/Deposits';
import { FirstRun } from './components/FirstRun';
import { HeroGraphic } from './components/HeroGraphic';
import { HistoryChart } from './components/HistoryChart';
import { HoldingsTable } from './components/HoldingsTable';
import { ExternalIcon, RefreshIcon } from './components/Icons';
import { SearchBox } from './components/SearchBox';
import { Sources } from './components/Sources';
import { Summary } from './components/Summary';
import type { Api, AppState, SourceId } from './types';

type Tab = 'holdings' | 'allocation' | 'deposits' | 'history' | 'accounts';

const TABS: { id: Tab; label: string }[] = [
  { id: 'holdings', label: 'Holdings' },
  { id: 'allocation', label: 'Allocation' },
  { id: 'deposits', label: 'Fixed deposits' },
  { id: 'history', label: 'History' },
  { id: 'accounts', label: 'Accounts' },
];

const TAB_IDS = TABS.map((t) => t.id);

/** The view an address names: "#history" is the History view; anything else is Holdings. */
function tabFromHash(hash: string): Tab {
  const id = hash.replace(/^#/, '');
  return (TAB_IDS as string[]).includes(id) ? (id as Tab) : 'holdings';
}

interface Notice {
  kind: 'success' | 'error';
  text: string;
}

const SUCCESS_NOTICE_MS = 5000;

function signInErrorFromUrl(search: string): SourceId | null {
  const value = new URLSearchParams(search).get('signin_error');
  return value === 'kite' || value === 'indmoney' || value === 'groww' ? value : null;
}

function Brand() {
  return (
    <header className="brand">
      <a className="logo" href="/" aria-label="Portfolio Tracker home">
        <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
          <rect x="1" y="1" width="26" height="26" rx="7" fill="none" stroke="#9B9B9B" strokeWidth="1.5" />
          <path d="M8 18.5 12.5 13l3 3L20 9.5" fill="none" stroke="#5282EB" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span>Portfolio Tracker</span>
      </a>
    </header>
  );
}

export function App({ api, search = window.location.search }: { api: Api; search?: string }) {
  const [state, setState] = useState<AppState | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [addingFirstDeposit, setAddingFirstDeposit] = useState(false);
  const [tab, setTabState] = useState<Tab>(() => tabFromHash(window.location.hash));
  const [query, setQuery] = useState('');
  const signInError = signInErrorFromUrl(search);

  useEffect(() => api.subscribe(setState, setConnectionError), [api]);

  // The selected view lives in the address, so reload, bookmarks and Back work.
  useEffect(() => {
    const follow = () => setTabState(tabFromHash(window.location.hash));
    window.addEventListener('popstate', follow);
    window.addEventListener('hashchange', follow);
    return () => {
      window.removeEventListener('popstate', follow);
      window.removeEventListener('hashchange', follow);
    };
  }, []);

  const setTab = (next: Tab) => {
    if (next !== tab) window.history.pushState(null, '', `#${next}`);
    setTabState(next);
  };

  // Good news clears itself; bad news stays until dismissed or the next success.
  useEffect(() => {
    if (notice?.kind !== 'success') return;
    const timer = setTimeout(() => setNotice(null), SUCCESS_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [notice]);

  /** Runs a change on the server, shows the state it returns straight away, and says it worked. */
  const act = useCallback(async (work: () => Promise<AppState>, done: string) => {
    const next = await work();
    setState(next);
    setNotice({ kind: 'success', text: done });
    return next;
  }, []);

  /** As `act`, and reports a failure instead of throwing. */
  const guarded = (work: () => Promise<AppState>, done: string, failed: string) =>
    act(work, done).catch((err: unknown) =>
      setNotice({ kind: 'error', text: err instanceof Error && err.message ? `${failed} ${err.message}` : failed }),
    );

  const refresh = () => {
    setRefreshing(true);
    void guarded(() => api.refresh(), 'Prices refreshed.', 'Refresh failed.').finally(() => setRefreshing(false));
  };

  const onTabKey = (e: KeyboardEvent) => {
    const at = TAB_IDS.indexOf(tab);
    const last = TAB_IDS.length - 1;
    const to =
      e.key === 'ArrowRight' ? (at === last ? 0 : at + 1)
      : e.key === 'ArrowLeft' ? (at === 0 ? last : at - 1)
      : e.key === 'Home' ? 0
      : e.key === 'End' ? last
      : null;
    if (to === null) return;
    e.preventDefault();
    const next = TAB_IDS[to]!;
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  };

  const loadHistory = useCallback((period: Parameters<Api['history']>[0]) => api.history(period), [api]);

  if (!state) {
    // Before the first data: the shape of the page, or why it is not coming.
    return (
      <div className="page shell" aria-busy={!connectionError}>
        <Brand />
        <h1 className="visually-hidden">Portfolio Tracker</h1>
        {connectionError ? (
          <main className="content unreachable">
            <p className="banner" role="alert">
              The tracker cannot be reached. {connectionError}
            </p>
          </main>
        ) : (
          <>
            <p className="visually-hidden" role="status">
              Loading your portfolio…
            </p>
            <div className="side skeleton" data-testid="loading-placeholder" aria-hidden="true">
              <span className="bone" style={{ width: 90, height: 12 }} />
              <span className="bone" style={{ width: 180, height: 24 }} />
              <span className="bone" style={{ width: '100%', height: 40 }} />
            </div>
            <div className="topnav" aria-hidden="true" />
            <main className="content skeleton" aria-hidden="true">
              <span className="bone" style={{ width: 160, height: 24 }} />
              {[0, 1, 2, 3].map((i) => (
                <span key={i} className="bone" style={{ width: '100%', height: 36 }} />
              ))}
            </main>
          </>
        )}
      </div>
    );
  }

  const { valuation, sources } = state;
  const firstRun =
    !addingFirstDeposit &&
    sources.every((s) => s.state === 'disconnected') &&
    valuation.deposits.length === 0 &&
    valuation.holdings.length === 0;
  const needAttention = sources.filter((s) => s.state === 'disconnected' || s.state === 'needs_sign_in');

  const search_ = (value: string) => {
    setQuery(value);
    // Typing a search shows where the matches are.
    if (value && tab !== 'deposits') setTab('holdings');
  };

  const toast = notice && (
    <div className="toasts">
      {notice.kind === 'success' ? (
        <p className="toast" role="status" data-testid="notice">
          {notice.text}
        </p>
      ) : (
        <p className="toast error" role="alert" data-testid="notice">
          {notice.text}
          <button type="button" onClick={() => setNotice(null)}>
            Dismiss
          </button>
        </p>
      )}
    </div>
  );

  const connectionBanner = connectionError && (
    <p className="banner" role="status">
      {connectionError}
    </p>
  );

  if (firstRun) {
    return (
      <div className="page welcome">
        <Brand />
        <main>
          {connectionBanner}
          <div className="welcome-head">
            <div>
              <h1 className="headline">Start tracking your portfolio</h1>
              <p className="subtext">
                Connect your accounts to pull in holdings and prices, and add any bank fixed deposits by hand. The
                tracker only ever reads, and everything stays on this computer.
              </p>
            </div>
            <HeroGraphic active={{ zerodha: false, groww: false, indmoney: false, deposits: false }} />
          </div>
          <h2 className="section-title">Get set up in four steps</h2>
          {signInError && (
            <p className="banner" role="alert">
              The sign-in did not complete. You can try again.
            </p>
          )}
          <FirstRun
            onAddDeposit={() => {
              setAddingFirstDeposit(true);
              setTab('deposits');
            }}
          />
        </main>
        {toast}
      </div>
    );
  }

  // In reading order: what it is worth, then the chosen view. The
  // grid puts the side panel on the left and the view menu along the top.
  return (
    <div className="page shell">
      <Brand />
      <h1 className="visually-hidden">Portfolio Tracker</h1>

      <aside className="side" aria-label="Net worth and search">
        <Summary totals={valuation.totals} pricesUpdatedAt={state.pricesUpdatedAt} />
        <div className="side-actions">
          <button type="button" className="link-action" onClick={refresh} disabled={refreshing}>
            <RefreshIcon size={14} />
            {refreshing ? 'Refreshing…' : 'Refresh now'}
          </button>
          {needAttention.map((s) => (
            <a key={s.source} className="link-action" href={`/auth/${s.source}/start`}>
              <ExternalIcon size={14} />
              {s.state === 'needs_sign_in' ? `Sign in to ${s.label}` : `Connect ${s.label}`}
            </a>
          ))}
          {valuation.fx && (
            <p className="fx" data-testid="fx">
              USD/INR ₹{valuation.fx.rate.toFixed(2)}
              {valuation.fx.stale && <span className="badge stale">Stale</span>}
            </p>
          )}
        </div>
        <SearchBox query={query} onQuery={search_} />
      </aside>

      <div className="topnav" role="tablist" aria-label="Portfolio views" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="tab-panel"
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <main className="content">
        {connectionBanner}
        <div className="panel fade" role="tabpanel" id="tab-panel" aria-labelledby={`tab-${tab}`} key={tab}>
          {tab === 'holdings' && (
            <HoldingsTable
              holdings={valuation.holdings}
              query={query}
              onClearSearch={() => setQuery('')}
              onSetClass={(key, assetClass) =>
                void guarded(() => api.setClass(key, assetClass), 'Class updated.', 'Could not change the class.')
              }
            />
          )}
          {tab === 'allocation' && <Allocation allocation={valuation.allocation} />}
          {tab === 'deposits' && (
            <Deposits
              deposits={valuation.deposits}
              query={query}
              startAdding={addingFirstDeposit && valuation.deposits.length === 0}
              onClearSearch={() => setQuery('')}
              onAdd={(input) => act(() => api.addDeposit(input), 'Deposit added.')}
              onUpdate={(id, input) => act(() => api.updateDeposit(id, input), 'Deposit updated.')}
              onDelete={(id) => guarded(() => api.deleteDeposit(id), 'Deposit deleted.', 'Could not delete the deposit.')}
            />
          )}
          {tab === 'history' && (
            <HistoryChart
              load={loadHistory}
              refreshKey={`${valuation.today}:${Math.round(valuation.totals.netWorth)}`}
            />
          )}
          {tab === 'accounts' && (
            <Sources
              sources={sources}
              pricesUpdatedAt={state.pricesUpdatedAt}
              refreshing={refreshing}
              signInError={signInError}
              onRefresh={refresh}
              onDisconnect={(source) => {
                const label = sources.find((s) => s.source === source)?.label ?? 'Account';
                void guarded(() => api.disconnect(source), `${label} disconnected.`, `Could not disconnect ${label}.`);
              }}
            />
          )}
        </div>
      </main>

      {toast}
    </div>
  );
}
