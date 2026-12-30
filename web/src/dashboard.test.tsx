// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { App } from './App';
import { Allocation } from './components/Allocation';
import { Deposits } from './components/Deposits';
import { HistoryChart, withGaps } from './components/HistoryChart';
import { HoldingsTable } from './components/HoldingsTable';
import { Sources } from './components/Sources';
import { Summary } from './components/Summary';
import {
  ApiError,
  type Api,
  type AppState,
  type DepositRow,
  type HoldingRow,
  type Snapshot,
  type SourceInfo,
  type Totals,
} from './types';

beforeAll(() => {
  // jsdom has no layout; the chart library only needs this to exist.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterEach(cleanup);

// ---- sample data ----

const totals = (over: Partial<Totals> = {}): Totals => ({
  netWorth: 1_000_000,
  invested: 900_000,
  pnl: 100_000,
  pnlPct: 11.11,
  dayChange: 2_500,
  dayChangePct: 0.25,
  incomplete: false,
  missing: [],
  dayChangeIncomplete: false,
  stale: false,
  ...over,
});

const holding = (over: Partial<HoldingRow>): HoldingRow => ({
  source: 'kite',
  instrumentKey: 'NSE:INFY',
  name: 'INFY',
  assetType: 'in_stock',
  quantity: 10,
  averagePrice: 1000,
  currency: 'INR',
  class: 'equity',
  price: 1100,
  priceAt: '2026-01-01T06:00:00Z',
  fxRate: null,
  value: 11_000,
  invested: 10_000,
  pnl: 1_000,
  pnlPct: 10,
  dayChange: 100,
  dayChangePct: 0.92,
  stale: false,
  unpriced: false,
  ...over,
});

const HOLDINGS: HoldingRow[] = [
  holding({}),
  holding({ instrumentKey: 'NSE:TCS', name: 'TCS', value: 30_000, pnl: -2_000, pnlPct: -6.25, dayChange: -300, dayChangePct: -1 }),
  holding({ instrumentKey: 'MF:INF1', name: 'Flexi Cap Fund', assetType: 'mutual_fund', value: 50_000, pnl: 5_000, pnlPct: 11 }),
  holding({
    source: 'tickertape', instrumentKey: 'US:QQQ', name: 'Invesco QQQ', assetType: 'us_etf', currency: 'USD',
    averagePrice: 40, price: 50, fxRate: 85, value: 42_500, invested: 34_000, pnl: 8_500, pnlPct: 25,
  }),
];

const depositRow = (over: Partial<DepositRow> = {}): DepositRow => ({
  id: 1,
  bank: 'HDFC Bank',
  label: null,
  principal: 100_000,
  ratePct: 8,
  startDate: '2025-01-01',
  maturityDate: '2027-01-01',
  interestType: 'quarterly',
  value: 108_243.22,
  accruedInterest: 8_243.22,
  maturityValue: 117_165.94,
  daysToMaturity: 365,
  matured: false,
  dayChange: 23,
  ...over,
});

const source = (over: Partial<SourceInfo>): SourceInfo => ({
  source: 'kite',
  label: 'Zerodha',
  state: 'connected',
  lastSuccessAt: '2026-01-01T06:00:00Z',
  lastError: null,
  ...over,
});

const ALLOCATION = {
  assetType: [
    { key: 'in_stock', label: 'Indian stocks', value: 600_000, pct: 60 },
    { key: 'us_etf', label: 'US ETFs', value: 200_000, pct: 20 },
    { key: 'fixed_deposit', label: 'Fixed deposits', value: 200_000, pct: 20 },
  ],
  geography: [
    { key: 'india', label: 'India', value: 800_000, pct: 80 },
    { key: 'us', label: 'US', value: 200_000, pct: 20 },
  ],
  class: [
    { key: 'equity', label: 'Equity', value: 800_000, pct: 80 },
    { key: 'debt', label: 'Debt', value: 200_000, pct: 20 },
  ],
};

const appState = (over: Partial<AppState['valuation']> = {}, sources?: SourceInfo[]): AppState => ({
  valuation: {
    today: '2026-01-01',
    holdings: HOLDINGS,
    deposits: [depositRow()],
    totals: totals(),
    allocation: ALLOCATION,
    fx: { rate: 85, at: '2026-01-01T06:00:00Z', stale: false },
    ...over,
  },
  sources: sources ?? [source({}), source({ source: 'tickertape', label: 'Tickertape' })],
  pricesUpdatedAt: '2026-01-01T06:00:00Z',
  generatedAt: '2026-01-01T06:00:00Z',
});

const EMPTY_STATE = appState(
  { holdings: [], deposits: [], totals: totals({ netWorth: 0, invested: 0, pnl: 0, pnlPct: null, dayChange: 0, dayChangePct: null }), allocation: { assetType: [], geography: [], class: [] }, fx: null },
  [source({ state: 'disconnected', lastSuccessAt: null }), source({ source: 'tickertape', label: 'Tickertape', state: 'disconnected', lastSuccessAt: null })],
);

function fakeApi(initial: AppState, over: Partial<Api> = {}) {
  let push: (s: AppState) => void = () => {};
  const api: Api = {
    subscribe(onState) {
      push = onState;
      onState(initial);
      return () => {};
    },
    refresh: vi.fn(async () => initial),
    addDeposit: vi.fn(async () => initial),
    updateDeposit: vi.fn(async () => initial),
    deleteDeposit: vi.fn(async () => initial),
    setClass: vi.fn(async () => initial),
    disconnect: vi.fn(async () => initial),
    history: vi.fn(async () => []),
    ...over,
  };
  return { api, push: (s: AppState) => push(s) };
}

// ---- net worth summary ----

describe('net worth summary', () => {
  test('shows net worth, day change and total profit in Indian number format', () => {
    render(<Summary totals={totals()} />);
    expect(screen.getByTestId('net-worth')).toHaveTextContent('₹10,00,000');
    expect(screen.getByTestId('day-change')).toHaveTextContent('▲ +₹2,500 (+0.25%)');
    expect(screen.getByTestId('total-pnl')).toHaveTextContent('▲ +₹1,00,000 (+11.11%)');
    expect(screen.getByText('on ₹9,00,000 invested')).toBeInTheDocument();
  });

  test('a loss carries a down arrow and a minus sign, not just colour', () => {
    render(<Summary totals={totals({ dayChange: -4_200, dayChangePct: -0.42, pnl: -50_000, pnlPct: -5.56 })} />);
    expect(screen.getByTestId('day-change')).toHaveTextContent('▼ −₹4,200 (−0.42%)');
    expect(screen.getByTestId('total-pnl')).toHaveTextContent('▼ −₹50,000 (−5.56%)');
    expect(screen.getByTestId('day-change').querySelector('.change')).toHaveClass('down');
  });

  test('an incomplete total is marked and names what is missing', () => {
    render(<Summary totals={totals({ incomplete: true, missing: ['NEWCO (no price)'] })} />);
    expect(within(screen.getByTestId('net-worth')).getByText('Incomplete')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Leaves out NEWCO (no price).');
  });

  test('stale totals are marked', () => {
    render(<Summary totals={totals({ stale: true })} />);
    expect(within(screen.getByTestId('net-worth')).getByText('Stale')).toBeInTheDocument();
  });
});

// ---- holdings table ----

describe('holdings table', () => {
  const names = () => screen.getAllByTestId('holding-row').map((r) => within(r).getByRole('rowheader').textContent);
  const show = () => render(<HoldingsTable holdings={[...HOLDINGS]} onSetClass={vi.fn()} />);

  test('lists every holding, largest value first', () => {
    show();
    expect(names()).toEqual(['Flexi Cap Fund', 'Invesco QQQ', 'TCS', 'INFY']);
  });

  test('sorting by profit or loss orders by it, and choosing it again reverses', async () => {
    show();
    const header = screen.getByRole('button', { name: /Profit \/ loss/ });
    await userEvent.click(header);
    expect(names()).toEqual(['Invesco QQQ', 'Flexi Cap Fund', 'INFY', 'TCS']);
    expect(screen.getByRole('columnheader', { name: /Profit \/ loss/ })).toHaveAttribute('aria-sort', 'descending');
    await userEvent.click(header);
    expect(names()).toEqual(['TCS', 'INFY', 'Flexi Cap Fund', 'Invesco QQQ']);
    expect(screen.getByRole('columnheader', { name: /Profit \/ loss/ })).toHaveAttribute('aria-sort', 'ascending');
  });

  test('filtering to US ETFs shows only them, with dollar price and rupee value', async () => {
    show();
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'us_etf');
    expect(names()).toEqual(['Invesco QQQ']);
    const row = screen.getByTestId('holding-row');
    expect(row).toHaveTextContent('$50.00');
    expect(row).toHaveTextContent('₹42,500');
    expect(row).toHaveTextContent('at ₹85.00 per $');
  });

  test('filtering by source', async () => {
    show();
    await userEvent.selectOptions(screen.getByLabelText('Source'), 'tickertape');
    expect(names()).toEqual(['Invesco QQQ']);
  });

  test('stale and unpriced holdings are marked, and unpriced ones show no invented value', () => {
    render(
      <HoldingsTable
        holdings={[holding({ stale: true }), holding({ instrumentKey: 'NSE:NEW', name: 'NEWCO', price: null, value: null, pnl: null, pnlPct: null, dayChange: null, dayChangePct: null, unpriced: true })]}
        onSetClass={vi.fn()}
      />,
    );
    const [first, second] = screen.getAllByTestId('holding-row');
    expect(within(first!).getByText('Stale')).toBeInTheDocument();
    expect(within(second!).getByText('Unpriced')).toBeInTheDocument();
    expect(second).not.toHaveTextContent('₹0');
  });

  test('a fund can be reclassified; a stock cannot', async () => {
    const onSetClass = vi.fn();
    render(<HoldingsTable holdings={[...HOLDINGS]} onSetClass={onSetClass} />);
    await userEvent.selectOptions(screen.getByLabelText('Class for Flexi Cap Fund'), 'debt');
    expect(onSetClass).toHaveBeenCalledWith('MF:INF1', 'debt');
    expect(screen.queryByLabelText('Class for INFY')).not.toBeInTheDocument();
  });
});

// ---- allocation ----

describe('allocation view', () => {
  test('shows all three splits with amounts and percentages', () => {
    render(<Allocation allocation={ALLOCATION} />);
    const type = within(screen.getByTestId('split-By asset type'));
    expect(type.getByText('Indian stocks')).toBeInTheDocument();
    expect(type.getByText('₹6,00,000')).toBeInTheDocument();
    expect(type.getByText('60.0%')).toBeInTheDocument();
    const geo = within(screen.getByTestId('split-By geography'));
    expect(geo.getByText('India')).toBeInTheDocument();
    expect(geo.getByText('80.0%')).toBeInTheDocument();
    expect(geo.getByText('US')).toBeInTheDocument();
    const cls = within(screen.getByTestId('split-By class'));
    expect(cls.getByText('Equity')).toBeInTheDocument();
    expect(cls.getByText('Debt')).toBeInTheDocument();
    expect(cls.getByText('₹2,00,000')).toBeInTheDocument();
  });
});

// ---- fixed deposits ----

describe('fixed deposit view', () => {
  const noop = async () => {};

  test('lists a deposit with its terms, value, maturity and days left', () => {
    render(<Deposits deposits={[depositRow()]} onAdd={noop} onUpdate={noop} onDelete={noop} />);
    const row = screen.getByTestId('deposit-row');
    for (const text of ['HDFC Bank', '₹1,00,000', '8%', '₹1,08,243', '1 Jan 2027', '₹1,17,166', '365']) {
      expect(row).toHaveTextContent(text);
    }
    expect(row).not.toHaveTextContent('Maturing soon');
    expect(row).not.toHaveTextContent('Matured');
  });

  test('a deposit maturing within 30 days is highlighted', () => {
    render(<Deposits deposits={[depositRow({ daysToMaturity: 30 })]} onAdd={noop} onUpdate={noop} onDelete={noop} />);
    expect(screen.getByTestId('deposit-row')).toHaveClass('soon');
    expect(screen.getByText('Maturing soon')).toBeInTheDocument();
  });

  test('a deposit 31 days out is not', () => {
    render(<Deposits deposits={[depositRow({ daysToMaturity: 31 })]} onAdd={noop} onUpdate={noop} onDelete={noop} />);
    expect(screen.queryByText('Maturing soon')).not.toBeInTheDocument();
  });

  test('a matured deposit is marked', () => {
    render(<Deposits deposits={[depositRow({ matured: true, daysToMaturity: -40 })]} onAdd={noop} onUpdate={noop} onDelete={noop} />);
    expect(screen.getByTestId('deposit-row')).toHaveClass('matured');
    expect(screen.getByText('Matured')).toBeInTheDocument();
    expect(screen.queryByText('Maturing soon')).not.toBeInTheDocument();
  });

  async function fillForm() {
    await userEvent.type(screen.getByLabelText('Bank'), 'SBI');
    await userEvent.type(screen.getByLabelText('Principal (₹)'), '250000');
    await userEvent.type(screen.getByLabelText('Interest rate (% a year)'), '7.1');
    await userEvent.type(screen.getByLabelText('Start date'), '2026-01-01');
    await userEvent.type(screen.getByLabelText('Maturity date'), '2028-01-01');
  }

  test('adding sends the entered terms', async () => {
    const onAdd = vi.fn(noop);
    render(<Deposits deposits={[]} onAdd={onAdd} onUpdate={noop} onDelete={noop} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add fixed deposit' }));
    await fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Add deposit' }));
    expect(onAdd).toHaveBeenCalledWith({
      bank: 'SBI', label: null, principal: 250000, ratePct: 7.1,
      startDate: '2026-01-01', maturityDate: '2028-01-01', interestType: 'quarterly',
    });
    await waitFor(() => expect(screen.queryByLabelText('Bank')).not.toBeInTheDocument());
  });

  test('a rejected deposit shows the reason, marks the field, and keeps the form open', async () => {
    const onAdd = vi.fn(async () => {
      throw new ApiError('Maturity date must be after the start date.', 'maturityDate');
    });
    render(<Deposits deposits={[]} onAdd={onAdd} onUpdate={noop} onDelete={noop} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add fixed deposit' }));
    await fillForm();
    await userEvent.click(screen.getByRole('button', { name: 'Add deposit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Maturity date must be after the start date.');
    expect(screen.getByLabelText('Maturity date')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Bank')).toHaveValue('SBI');
  });

  test('editing starts from the saved terms and sends the change', async () => {
    const onUpdate = vi.fn(noop);
    render(<Deposits deposits={[depositRow()]} onAdd={noop} onUpdate={onUpdate} onDelete={noop} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit HDFC Bank deposit' }));
    const rate = screen.getByLabelText('Interest rate (% a year)');
    expect(rate).toHaveValue(8);
    await userEvent.clear(rate);
    await userEvent.type(rate, '7.5');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(onUpdate).toHaveBeenCalledWith(1, expect.objectContaining({ ratePct: 7.5, bank: 'HDFC Bank', principal: 100000 }));
  });

  test('delete asks first and does nothing if declined', async () => {
    const onDelete = vi.fn(noop);
    const confirm = vi.fn(() => false);
    render(<Deposits deposits={[depositRow()]} onAdd={noop} onUpdate={noop} onDelete={onDelete} confirm={confirm} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete HDFC Bank deposit' }));
    expect(confirm).toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    await userEvent.click(screen.getByRole('button', { name: 'Delete HDFC Bank deposit' }));
    expect(onDelete).toHaveBeenCalledWith(1);
  });
});

// ---- history chart ----

const snap = (date: string, netWorth: number): Snapshot => ({ date, netWorth, invested: 0, byAssetType: {} });

describe('net worth history chart', () => {
  test('days without a snapshot become gaps, never values', () => {
    expect(withGaps([snap('2026-03-10', 100), snap('2026-03-11', 110), snap('2026-03-14', 130)])).toEqual([
      { date: '2026-03-10', netWorth: 100 },
      { date: '2026-03-11', netWorth: 110 },
      { date: '2026-03-12', netWorth: null },
      { date: '2026-03-13', netWorth: null },
      { date: '2026-03-14', netWorth: 130 },
    ]);
    expect(withGaps([])).toEqual([]);
  });

  test('draws the recorded points and leaves the missing days as gaps', async () => {
    const load = vi.fn(async () => [snap('2026-03-10', 100), snap('2026-03-11', 110), snap('2026-03-14', 130)]);
    render(<HistoryChart load={load} refreshKey="a" />);
    const chart = await screen.findByTestId('history-chart');
    expect(chart).toHaveAttribute('data-points', '3');
    expect(chart).toHaveAttribute('data-gaps', '2');
  });

  test('changing the period loads that period', async () => {
    const load = vi.fn(async () => [snap('2026-03-10', 100), snap('2026-03-11', 110)]);
    render(<HistoryChart load={load} refreshKey="a" />);
    await screen.findByTestId('history-chart');
    expect(load).toHaveBeenLastCalledWith('3m');
    await userEvent.click(screen.getByRole('button', { name: '1 year' }));
    await waitFor(() => expect(load).toHaveBeenLastCalledWith('1y'));
    expect(screen.getByRole('button', { name: '1 year' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '3 months' })).toHaveAttribute('aria-pressed', 'false');
  });

  test.each([[[]], [[snap('2026-03-10', 100)]]])('with fewer than two snapshots it explains that history builds up', async (snaps) => {
    render(<HistoryChart load={async () => snaps} refreshKey="a" />);
    expect(await screen.findByTestId('history-empty')).toHaveTextContent('History builds up from daily use');
    expect(screen.queryByTestId('history-chart')).not.toBeInTheDocument();
  });
});

// ---- source status ----

describe('source status and freshness', () => {
  const props = { pricesUpdatedAt: '2026-01-01T06:00:00Z', refreshing: false, signInError: null, onRefresh: vi.fn(), onDisconnect: vi.fn() };

  test('Zerodha needing sign-in shows that, with a sign-in control and its last sync time', () => {
    render(<Sources {...props} sources={[source({ state: 'needs_sign_in' }), source({ source: 'tickertape', label: 'Tickertape' })]} />);
    const kite = within(screen.getByTestId('source-kite'));
    expect(kite.getByText('Needs sign-in')).toBeInTheDocument();
    expect(kite.getByRole('link', { name: 'Sign in to Zerodha' })).toHaveAttribute('href', '/auth/kite/start');
    expect(kite.getByText(/Last synced: 1 Jan/)).toBeInTheDocument();
    expect(kite.getByText(/holdings from the last sync/)).toBeInTheDocument();
    expect(within(screen.getByTestId('source-tickertape')).getByText('Connected')).toBeInTheDocument();
  });

  test('a failing source shows why; a disconnected one offers to connect', () => {
    render(<Sources {...props} sources={[source({ state: 'failing', lastError: 'fetch failed' }), source({ source: 'tickertape', label: 'Tickertape', state: 'disconnected', lastSuccessAt: null })]} />);
    expect(within(screen.getByTestId('source-kite')).getByText('fetch failed')).toBeInTheDocument();
    const tt = within(screen.getByTestId('source-tickertape'));
    expect(tt.getByRole('link', { name: 'Connect Tickertape' })).toHaveAttribute('href', '/auth/tickertape/start');
    expect(tt.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument();
  });

  test('shows when prices were last updated and offers refresh and disconnect', async () => {
    render(<Sources {...props} sources={[source({})]} />);
    expect(screen.getByTestId('prices-updated')).toHaveTextContent(/Prices updated: 1 Jan/);
    await userEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
    expect(props.onRefresh).toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(props.onDisconnect).toHaveBeenCalledWith('kite');
  });

  test('a sign-in that did not complete says so and offers another try', () => {
    render(<Sources {...props} signInError="kite" sources={[source({ state: 'disconnected', lastSuccessAt: null })]} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The sign-in to Zerodha did not complete. You can try again.');
    expect(screen.getByRole('link', { name: 'Connect Zerodha' })).toBeInTheDocument();
  });
});

// ---- whole dashboard ----

describe('dashboard', () => {
  test('a fresh install shows the three starting actions instead of empty tables', () => {
    render(<App api={fakeApi(EMPTY_STATE).api} search="" />);
    expect(screen.getByRole('heading', { name: 'Start tracking your portfolio' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connect Zerodha' })).toHaveAttribute('href', '/auth/kite/start');
    expect(screen.getByRole('link', { name: 'Connect Tickertape' })).toHaveAttribute('href', '/auth/tickertape/start');
    expect(screen.getByRole('button', { name: 'Add a fixed deposit' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('net-worth')).not.toBeInTheDocument();
  });

  test('from first run, adding a deposit updates the list and net worth without a reload', async () => {
    const after = appState({ holdings: [], deposits: [depositRow()], totals: totals({ netWorth: 108_243 }) }, EMPTY_STATE.sources);
    const { api } = fakeApi(EMPTY_STATE, { addDeposit: vi.fn(async () => after) });
    render(<App api={api} search="" />);
    await userEvent.click(screen.getByRole('button', { name: 'Add a fixed deposit' }));
    await userEvent.type(screen.getByLabelText('Bank'), 'HDFC Bank');
    await userEvent.type(screen.getByLabelText('Principal (₹)'), '100000');
    await userEvent.type(screen.getByLabelText('Interest rate (% a year)'), '8');
    await userEvent.type(screen.getByLabelText('Start date'), '2025-01-01');
    await userEvent.type(screen.getByLabelText('Maturity date'), '2027-01-01');
    await userEvent.click(screen.getByRole('button', { name: 'Add deposit' }));
    expect(await screen.findByTestId('deposit-row')).toHaveTextContent('HDFC Bank');
    expect(screen.getByTestId('net-worth')).toHaveTextContent('₹1,08,243');
  });

  test('figures update when the server pushes a new valuation', async () => {
    const { api, push } = fakeApi(appState());
    render(<App api={api} search="" />);
    expect(screen.getByTestId('net-worth')).toHaveTextContent('₹10,00,000');
    push(appState({ totals: totals({ netWorth: 1_012_345 }) }));
    await waitFor(() => expect(screen.getByTestId('net-worth')).toHaveTextContent('₹10,12,345'));
  });

  test('Zerodha needing sign-in: stale holdings stay visible and marked', () => {
    const state = appState(
      { holdings: [holding({ stale: true })], totals: totals({ stale: true }) },
      [source({ state: 'needs_sign_in' }), source({ source: 'tickertape', label: 'Tickertape' })],
    );
    render(<App api={fakeApi(state).api} search="" />);
    expect(screen.getByRole('link', { name: 'Sign in to Zerodha' })).toBeInTheDocument();
    expect(within(screen.getByTestId('holding-row')).getByText('Stale')).toBeInTheDocument();
    expect(within(screen.getByTestId('net-worth')).getByText('Stale')).toBeInTheDocument();
  });

  test('the refresh control asks the server for an immediate refresh', async () => {
    const { api } = fakeApi(appState());
    render(<App api={api} search="" />);
    await userEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
    expect(api.refresh).toHaveBeenCalledTimes(1);
  });

  test('the exchange rate in use is shown, and marked when stale', () => {
    render(<App api={fakeApi(appState({ fx: { rate: 93.57, at: '2026-01-01T06:00:00Z', stale: true } })).api} search="" />);
    expect(screen.getByTestId('fx')).toHaveTextContent('USD/INR ₹93.57');
    expect(within(screen.getByTestId('fx')).getByText('Stale')).toBeInTheDocument();
  });
});
