// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { App } from './App';
import { Allocation } from './components/Allocation';
import { Deposits } from './components/Deposits';
import { HistoryChart, withGaps } from './components/HistoryChart';
import { HoldingsTable } from './components/HoldingsTable';
import { Sources } from './components/Sources';
import { Summary } from './components/Summary';
import { ago } from './format';
import { DEFAULT_PREFS, PREFS_KEY, loadPrefs } from './prefs';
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
beforeEach(() => {
  // View state is remembered in the browser; each test starts from a clean one.
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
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
  navDate: null,
  previousNavDate: null,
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
  holding({ instrumentKey: 'NSE:TCS', name: 'TCS', value: 30_000, invested: 32_000, pnl: -2_000, pnlPct: -6.25, dayChange: -300, dayChangePct: -1 }),
  holding({ instrumentKey: 'MF:INF1', name: 'Flexi Cap Fund', assetType: 'mutual_fund', value: 50_000, invested: 45_000, pnl: 5_000, pnlPct: 11 }),
  holding({
    source: 'indmoney', instrumentKey: 'US:QQQ', name: 'Invesco QQQ', assetType: 'us_etf', currency: 'USD',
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
  value: 100_000,
  accruedInterest: 0,
  maturityValue: 117_165.94,
  daysToMaturity: 365,
  matured: false,
  dayChange: 0,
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
  sources: sources ?? [source({}), source({ source: 'indmoney', label: 'INDmoney' })],
  pricesUpdatedAt: '2026-01-01T06:00:00Z',
  generatedAt: '2026-01-01T06:00:00Z',
});

const EMPTY_STATE = appState(
  { holdings: [], deposits: [], totals: totals({ netWorth: 0, invested: 0, pnl: 0, pnlPct: null, dayChange: 0, dayChangePct: null }), allocation: { assetType: [], geography: [], class: [] }, fx: null },
  [source({ state: 'disconnected', lastSuccessAt: null }), source({ source: 'indmoney', label: 'INDmoney', state: 'disconnected', lastSuccessAt: null })],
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
    expect(screen.getByTestId('day-change')).toHaveTextContent('▲ +₹2,500.00 +0.25%');
    expect(screen.getByTestId('total-pnl')).toHaveTextContent('▲ +₹1,00,000.00 +11.11%');
    expect(screen.getByText('on ₹9,00,000 invested')).toBeInTheDocument();
  });

  test('a loss carries a down arrow and a minus sign, not just colour', () => {
    render(<Summary totals={totals({ dayChange: -4_200, dayChangePct: -0.42, pnl: -50_000, pnlPct: -5.56 })} />);
    expect(screen.getByTestId('day-change')).toHaveTextContent('▼ −₹4,200.00 −0.42%');
    expect(screen.getByTestId('total-pnl')).toHaveTextContent('▼ −₹50,000.00 −5.56%');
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
  const names = () => screen.getAllByTestId('holding-row').map((r) => r.querySelector('.instrument')!.textContent);
  const show = () => render(<HoldingsTable holdings={[...HOLDINGS]} onSetClass={vi.fn()} />);

  test('lists every holding, largest value first', () => {
    show();
    expect(names()).toEqual(['Flexi Cap Fund', 'Invesco QQQ', 'TCS', 'INFY']);
  });

  test('sorting by profit or loss orders by it, and choosing it again reverses', async () => {
    show();
    const header = screen.getByRole('button', { name: /^P&L/ });
    await userEvent.click(header);
    expect(names()).toEqual(['Invesco QQQ', 'Flexi Cap Fund', 'INFY', 'TCS']);
    expect(screen.getByRole('columnheader', { name: /^P&L/ })).toHaveAttribute('aria-sort', 'descending');
    await userEvent.click(header);
    expect(names()).toEqual(['TCS', 'INFY', 'Flexi Cap Fund', 'Invesco QQQ']);
    expect(screen.getByRole('columnheader', { name: /^P&L/ })).toHaveAttribute('aria-sort', 'ascending');
  });

  test('filtering to US ETFs shows only them, with dollar price and rupee value', async () => {
    show();
    await userEvent.click(screen.getByRole('button', { name: 'US ETFs' }));
    expect(screen.getByRole('button', { name: 'US ETFs' })).toHaveAttribute('aria-pressed', 'true');
    expect(names()).toEqual(['Invesco QQQ']);
    const row = screen.getByTestId('holding-row');
    expect(row).toHaveTextContent('$50.00');
    expect(row).toHaveTextContent('42,500.00');
    expect(row).toHaveTextContent('at ₹85.00 per $');
  });

  test('a fund shows which days its NAV and day change are for', () => {
    const fund = { assetType: 'mutual_fund' as const, dayChange: -20, dayChangePct: -1.67 };
    render(
      <HoldingsTable
        holdings={[
          holding({ ...fund, instrumentKey: 'MF:INF1', name: 'Dated Fund', navDate: '2026-12-30', previousNavDate: '2026-12-29' }),
          holding({ ...fund, instrumentKey: 'MF:INF2', name: 'Undated Fund', dayChange: null, dayChangePct: null }),
        ]}
        onSetClass={vi.fn()}
      />,
    );
    const row = (name: string) => screen.getByText(name).closest('tr')!;
    expect(row('Dated Fund')).toHaveTextContent('NAV of 30 Dec');
    expect(row('Dated Fund')).toHaveTextContent('−1.67%−20.00 since 29 Dec');
    expect(row('Undated Fund')).toHaveTextContent('NAV date unknown');
  });

  test('filtering by source', async () => {
    show();
    expect(within(screen.getByLabelText('Source')).getByRole('option', { name: 'Groww' })).toHaveValue('groww');
    await userEvent.selectOptions(screen.getByLabelText('Source'), 'indmoney');
    expect(names()).toEqual(['Invesco QQQ']);
  });

  test('the four figures and the total row cover only the holdings listed', async () => {
    show();
    const figures = screen.getByTestId('holdings-figures');
    const total = screen.getByTestId('holdings-total');
    expect(figures).toHaveTextContent('Current value1,33,500.00');
    // Every row's own day change, added up: 100 - 300 + 100 + 100.
    expect(total).toHaveTextContent('0.00 (0.00%)');

    await userEvent.click(screen.getByRole('button', { name: 'Stocks' }));
    expect(screen.getByRole('heading', { name: 'Holdings (2)' })).toBeInTheDocument();
    expect(figures).toHaveTextContent('Total investment42,000.00');
    expect(figures).toHaveTextContent('Current value41,000.00');
    // -200 on yesterday's 41,200.
    expect(figures).toHaveTextContent("Day's P&L−200.00 −0.49%");
    expect(figures).toHaveTextContent('Total P&L−1,000.00 −2.38%');
    expect(total).toHaveTextContent('Total42,000.0041,000.00−1,000.00−2.38%−200.00 (−0.49%)');
  });

  test('figures that leave a holding out say so', () => {
    render(
      <HoldingsTable
        holdings={[holding({}), holding({ instrumentKey: 'NSE:NEW', price: null, value: null, invested: null, pnl: null, pnlPct: null, dayChange: null, dayChangePct: null, unpriced: true }), holding({ instrumentKey: 'MF:X', dayChange: null, dayChangePct: null })]}
        onSetClass={vi.fn()}
      />,
    );
    const figures = screen.getByTestId('holdings-figures');
    expect(figures).toHaveTextContent('Leaves out 1 without a price');
    expect(figures).toHaveTextContent('Leaves out 1 without a previous price');
    // The day's percentage is of the one holding that has a previous price.
    expect(figures).toHaveTextContent("Day's P&L+100.00 +0.92%");
  });

  test('a US holding shows the rate it was bought at beside the rate now', () => {
    render(<HoldingsTable holdings={[{ ...HOLDINGS[3]!, quantity: 10, invested: 38_400, pnl: 4_100 }, HOLDINGS[0]!]} onSetClass={vi.fn()} />);
    const [us, indian] = screen.getAllByTestId('holding-row');
    expect(us).toHaveTextContent('38,400.00at ₹96.00 per $');
    expect(us).toHaveTextContent('42,500.00at ₹85.00 per $');
    expect(indian).not.toHaveTextContent('per $');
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
    for (const text of ['HDFC Bank', '₹1,00,000', '8%', '1 Jan 2027', '₹1,17,166', '365']) {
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

  test('delete asks in the page, beside the button, and does nothing if cancelled', async () => {
    const onDelete = vi.fn(noop);
    const browserConfirm = vi.spyOn(window, 'confirm');
    render(<Deposits deposits={[depositRow()]} onAdd={noop} onUpdate={noop} onDelete={onDelete} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete HDFC Bank deposit' }));
    const question = screen.getByRole('group', { name: 'Delete the HDFC Bank deposit of ₹1,00,000?' });
    expect(within(question).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await userEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByTestId('deposit-row')).toBeInTheDocument();
    // Focus goes back to where the user was.
    expect(screen.getByRole('button', { name: 'Delete HDFC Bank deposit' })).toHaveFocus();
    expect(browserConfirm).not.toHaveBeenCalled();
    browserConfirm.mockRestore();
  });

  test('confirming the delete removes the deposit', async () => {
    const onDelete = vi.fn(noop);
    render(<Deposits deposits={[depositRow()]} onAdd={noop} onUpdate={noop} onDelete={onDelete} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete HDFC Bank deposit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledWith(1);
  });

  test('Escape cancels a pending delete', async () => {
    const onDelete = vi.fn(noop);
    render(<Deposits deposits={[depositRow()]} onAdd={noop} onUpdate={noop} onDelete={onDelete} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete HDFC Bank deposit' }));
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Delete HDFC Bank deposit' })).toHaveFocus();
  });

  test('an invalid form shows the error beside its field, focuses it, and keeps what was typed', async () => {
    const onAdd = vi.fn(noop);
    render(<Deposits deposits={[]} onAdd={onAdd} onUpdate={noop} onDelete={noop} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add fixed deposit' }));
    await userEvent.type(screen.getByLabelText('Bank'), 'SBI');
    await userEvent.type(screen.getByLabelText('Principal (₹)'), '250000');
    await userEvent.type(screen.getByLabelText('Interest rate (% a year)'), '7.1');
    await userEvent.type(screen.getByLabelText('Start date'), '2026-01-01');
    await userEvent.type(screen.getByLabelText('Maturity date'), '2025-06-01');
    await userEvent.click(screen.getByRole('button', { name: 'Add deposit' }));

    const maturity = screen.getByLabelText('Maturity date');
    expect(maturity).toHaveAttribute('aria-invalid', 'true');
    expect(maturity).toHaveAccessibleDescription('The maturity date must be after the start date.');
    expect(maturity).toHaveFocus();
    expect(screen.getByLabelText('Bank')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Bank')).toHaveValue('SBI');
    expect(screen.getByLabelText('Principal (₹)')).toHaveValue(250000);
    expect(onAdd).not.toHaveBeenCalled();
  });

  test('several invalid fields each show their own error and focus goes to the first', async () => {
    const onAdd = vi.fn(noop);
    render(<Deposits deposits={[]} onAdd={onAdd} onUpdate={noop} onDelete={noop} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add fixed deposit' }));
    await userEvent.type(screen.getByLabelText('Principal (₹)'), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Add deposit' }));
    expect(screen.getByLabelText('Bank')).toHaveAccessibleDescription("Enter the bank's name.");
    expect(screen.getByLabelText('Principal (₹)')).toHaveAccessibleDescription('Enter a principal above zero.');
    expect(screen.getByLabelText('Bank')).toHaveFocus();
    expect(onAdd).not.toHaveBeenCalled();
  });

  test('stacked rows: every value carries its column label and table roles are explicit', () => {
    render(<Deposits deposits={[depositRow()]} onAdd={noop} onUpdate={noop} onDelete={noop} />);
    const row = screen.getByTestId('deposit-row');
    expect(row).toHaveAttribute('role', 'row');
    const labels = within(row).getAllByRole('cell').map((c) => c.getAttribute('data-label'));
    expect(labels).toEqual(['Principal', 'Rate', 'Value today', 'Matures', 'Maturity value', 'Days left', null]);
    expect(within(row).getByRole('rowheader')).toHaveTextContent('HDFC Bank');
    // The actions stay with the row.
    expect(within(row).getByRole('button', { name: 'Edit HDFC Bank deposit' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Delete HDFC Bank deposit' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(8);
  });

  test('a search shows how many deposits match and can be cleared from an empty result', async () => {
    const onClear = vi.fn();
    const two = [depositRow(), depositRow({ id: 2, bank: 'SBI' })];
    const { rerender } = render(<Deposits deposits={two} query="hdfc" onClearSearch={onClear} onAdd={noop} onUpdate={noop} onDelete={noop} />);
    expect(screen.getByTestId('deposits-count')).toHaveTextContent('Showing 1 of 2 deposits');
    rerender(<Deposits deposits={two} query="zzz" onClearSearch={onClear} onAdd={noop} onUpdate={noop} onDelete={noop} />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(onClear).toHaveBeenCalled();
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
    render(<Sources {...props} sources={[source({ state: 'needs_sign_in' }), source({ source: 'indmoney', label: 'INDmoney' })]} />);
    const kite = within(screen.getByTestId('source-kite'));
    expect(kite.getByText('Needs sign-in')).toBeInTheDocument();
    expect(kite.getByRole('link', { name: 'Sign in to Zerodha' })).toHaveAttribute('href', '/auth/kite/start');
    expect(kite.getByText(/Last synced: 1 Jan/)).toBeInTheDocument();
    expect(kite.getByText(/holdings from the last sync/)).toBeInTheDocument();
    expect(within(screen.getByTestId('source-indmoney')).getByText('Connected')).toBeInTheDocument();
  });

  test('a failing source shows why; a disconnected one offers to connect', () => {
    render(<Sources {...props} sources={[source({ state: 'failing', lastError: 'fetch failed' }), source({ source: 'indmoney', label: 'INDmoney', state: 'disconnected', lastSuccessAt: null })]} />);
    expect(within(screen.getByTestId('source-kite')).getByText('fetch failed')).toBeInTheDocument();
    const tt = within(screen.getByTestId('source-indmoney'));
    expect(tt.getByRole('link', { name: 'Connect INDmoney' })).toHaveAttribute('href', '/auth/indmoney/start');
    expect(tt.queryByRole('button', { name: 'Disconnect' })).not.toBeInTheDocument();
  });

  test('shows when prices were last updated and offers refresh and disconnect', async () => {
    render(<Sources {...props} sources={[source({})]} />);
    expect(screen.getByTestId('prices-updated')).toHaveTextContent(/Prices updated: 1 Jan/);
    await userEvent.click(screen.getByRole('button', { name: 'Refresh now' }));
    expect(props.onRefresh).toHaveBeenCalled();
    // Disconnect asks in the page first, and says what will be lost.
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    expect(props.onDisconnect).not.toHaveBeenCalled();
    const question = screen.getByRole('group', { name: 'Disconnect Zerodha? Its holdings will be removed from the tracker.' });
    await userEvent.click(within(question).getByRole('button', { name: 'Disconnect' }));
    expect(props.onDisconnect).toHaveBeenCalledWith('kite');
  });

  test('cancelling a disconnect leaves the account connected', async () => {
    const onDisconnect = vi.fn();
    render(<Sources {...props} onDisconnect={onDisconnect} sources={[source({})]} />);
    await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDisconnect).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Disconnect' })).toHaveFocus();
  });

  test('a sign-in that did not complete says so and offers another try', () => {
    render(<Sources {...props} signInError="kite" sources={[source({ state: 'disconnected', lastSuccessAt: null })]} />);
    expect(screen.getByRole('alert')).toHaveTextContent('The sign-in to Zerodha did not complete. You can try again.');
    expect(screen.getByRole('link', { name: 'Connect Zerodha' })).toBeInTheDocument();
  });
});

// ---- whole dashboard ----

describe('dashboard', () => {
  test('a fresh install shows the starting actions instead of empty tables', () => {
    render(<App api={fakeApi(EMPTY_STATE).api} search="" />);
    expect(screen.getByRole('heading', { name: 'Start tracking your portfolio' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Connect Zerodha' })).toHaveAttribute('href', '/auth/kite/start');
    expect(screen.getByRole('link', { name: 'Connect INDmoney' })).toHaveAttribute('href', '/auth/indmoney/start');
    expect(screen.getByRole('link', { name: 'Connect Groww' })).toHaveAttribute('href', '/auth/groww/start');
    expect(screen.getByRole('button', { name: 'Add a fixed deposit' })).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByTestId('net-worth')).not.toBeInTheDocument();
  });

  test('from first run, adding a deposit updates the list and net worth without a reload', async () => {
    const after = appState({ holdings: [], deposits: [depositRow()], totals: totals({ netWorth: 100_000 }) }, EMPTY_STATE.sources);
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
    expect(screen.getByTestId('net-worth')).toHaveTextContent('₹1,00,000');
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
      [source({ state: 'needs_sign_in' }), source({ source: 'indmoney', label: 'INDmoney' })],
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

  test('the view tabs switch between views, one at a time', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    expect(screen.getByRole('tab', { name: 'Holdings' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByTestId('holding-row')).toHaveLength(4);

    await userEvent.click(screen.getByRole('tab', { name: 'Fixed deposits' }));
    expect(screen.getByRole('tab', { name: 'Fixed deposits' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('deposit-row')).toHaveTextContent('HDFC Bank');
    expect(screen.queryByTestId('holding-row')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Allocation' }));
    expect(screen.getByTestId('split-By geography')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(await screen.findByTestId('history-empty')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('tab', { name: 'Accounts' }));
    expect(screen.getByTestId('source-kite')).toHaveTextContent('Connected');
    // The headline figures stay in view on every tab.
    expect(screen.getByTestId('net-worth')).toHaveTextContent('₹10,00,000');
  });

  test('search filters holdings by name and brings the holdings view forward', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    await userEvent.click(screen.getByRole('tab', { name: 'Allocation' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search holdings and deposits' }), 'qqq');
    expect(screen.getByRole('tab', { name: 'Holdings' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getAllByTestId('holding-row')).toHaveLength(1);
    expect(screen.getByTestId('holding-row')).toHaveTextContent('Invesco QQQ');
  });

  test('search on the deposits view filters by bank and says when nothing matches', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    await userEvent.click(screen.getByRole('tab', { name: 'Fixed deposits' }));
    const box = screen.getByRole('searchbox', { name: 'Search holdings and deposits' });
    await userEvent.type(box, 'hdfc');
    expect(screen.getByTestId('deposit-row')).toBeInTheDocument();
    await userEvent.clear(box);
    await userEvent.type(box, 'zzz');
    expect(screen.queryByTestId('deposit-row')).not.toBeInTheDocument();
    expect(screen.getByText('No deposits match your search.')).toBeInTheDocument();
  });

  test('pressing "/" moves focus to the search field', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    await userEvent.keyboard('/');
    expect(screen.getByRole('searchbox', { name: 'Search holdings and deposits' })).toHaveFocus();
  });

  test('a disconnected source gets a connect link beside the net worth that leaves for the provider', () => {
    const state = appState({}, [source({}), source({ source: 'indmoney', label: 'INDmoney', state: 'disconnected', lastSuccessAt: null })]);
    render(<App api={fakeApi(state).api} search="" />);
    expect(screen.getByRole('link', { name: 'Connect INDmoney' })).toHaveAttribute('href', '/auth/indmoney/start');
    expect(screen.queryByRole('link', { name: /Zerodha/ })).not.toBeInTheDocument();
  });

  // ---- view state ----

  test('the selected view is kept in the address and restored on reload', async () => {
    const { unmount } = render(<App api={fakeApi(appState()).api} search="" />);
    await userEvent.click(screen.getByRole('tab', { name: 'History' }));
    expect(window.location.hash).toBe('#history');
    unmount();
    render(<App api={fakeApi(appState()).api} search="" />);
    expect(screen.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
  });

  test('the Back button returns to the previous view', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    await userEvent.click(screen.getByRole('tab', { name: 'Allocation' }));
    await userEvent.click(screen.getByRole('tab', { name: 'Accounts' }));
    window.history.back();
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Allocation' })).toHaveAttribute('aria-selected', 'true'));
    expect(screen.getByTestId('split-By geography')).toBeInTheDocument();
  });

  test('an address naming no known view opens holdings', () => {
    window.history.replaceState(null, '', '/#nonsense');
    render(<App api={fakeApi(appState()).api} search="" />);
    expect(screen.getByRole('tab', { name: 'Holdings' })).toHaveAttribute('aria-selected', 'true');
    expect(window.location.hash).toBe('#nonsense');
  });

  test('a failed sign-in return and a view in the address work together', () => {
    window.history.replaceState(null, '', '/?signin_error=kite#accounts');
    render(<App api={fakeApi(appState()).api} search="?signin_error=kite" />);
    expect(screen.getByRole('tab', { name: 'Accounts' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent('The sign-in to Zerodha did not complete.');
  });

  test('arrow keys, Home and End move between tabs, wrapping at the ends', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    const tab = (name: string) => screen.getByRole('tab', { name });
    tab('Holdings').focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Allocation')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Allocation')).toHaveFocus();
    expect(screen.getByTestId('split-By geography')).toBeInTheDocument();
    await userEvent.keyboard('{End}');
    expect(tab('Accounts')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(tab('Holdings')).toHaveAttribute('aria-selected', 'true');
    expect(tab('Holdings')).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(tab('Accounts')).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(tab('Holdings')).toHaveFocus();
  });

  test('only the selected tab is in the Tab order, and Tab moves on into the view', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.filter((t) => t.tabIndex === 0)).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'Holdings' })).toHaveAttribute('tabindex', '0');
    screen.getByRole('tab', { name: 'Holdings' }).focus();
    await userEvent.tab();
    expect(document.activeElement).not.toHaveAttribute('role', 'tab');
    expect(screen.getByRole('tabpanel')).toContainElement(document.activeElement as HTMLElement);
  });

  // ---- layout states ----

  test('first run shows no view menu or search', () => {
    render(<App api={fakeApi(EMPTY_STATE).api} search="" />);
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  test('before any data arrives a placeholder is shown and the page is marked busy', () => {
    const api = { ...fakeApi(appState()).api, subscribe: () => () => {} };
    const { container } = render(<App api={api} search="" />);
    expect(screen.getByTestId('loading-placeholder')).toBeInTheDocument();
    expect(container.querySelector('.page')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Loading your portfolio…');
    expect(screen.queryByTestId('net-worth')).not.toBeInTheDocument();
  });

  test('if the tracker cannot be reached before any data, the page says so', () => {
    const api: Api = {
      ...fakeApi(appState()).api,
      subscribe(_onState, onError) {
        onError('Lost contact with the tracker. Retrying…');
        return () => {};
      },
    };
    render(<App api={api} search="" />);
    expect(screen.getByRole('alert')).toHaveTextContent('The tracker cannot be reached.');
    expect(screen.queryByTestId('loading-placeholder')).not.toBeInTheDocument();
  });

  // ---- search feedback ----

  test('search shows a match count and a clear button that keeps focus in the field', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    const box = screen.getByRole('searchbox', { name: 'Search holdings and deposits' });
    expect(screen.queryByRole('button', { name: 'Clear search field' })).not.toBeInTheDocument();
    await userEvent.type(box, 'fund');
    expect(screen.getByTestId('holdings-count')).toHaveTextContent('Showing 1 of 4 holdings');
    await userEvent.click(screen.getByRole('button', { name: 'Clear search field' }));
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();
    expect(screen.getAllByTestId('holding-row')).toHaveLength(4);
    expect(screen.queryByTestId('holdings-count')).not.toBeInTheDocument();
  });

  test('a search with no matches offers to clear it', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search holdings and deposits' }), 'zzz');
    expect(screen.getByText('No holdings match your search.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getAllByTestId('holding-row')).toHaveLength(4);
  });

  // ---- outcome messages ----

  test('a successful action says so and the message clears on its own', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      render(<App api={fakeApi(appState()).api} search="" />);
      await user.click(screen.getByRole('button', { name: 'Refresh now' }));
      expect(await screen.findByTestId('notice')).toHaveTextContent('Prices refreshed.');
      expect(screen.getByTestId('notice')).toHaveAttribute('role', 'status');
      act(() => {
        vi.advanceTimersByTime(5000);
      });
      expect(screen.queryByTestId('notice')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  test('a failed action says why and stays until dismissed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      const { api } = fakeApi(appState(), { refresh: vi.fn(async () => { throw new Error('Zerodha did not answer.'); }) });
      render(<App api={api} search="" />);
      await user.click(screen.getByRole('button', { name: 'Refresh now' }));
      const notice = await screen.findByTestId('notice');
      expect(notice).toHaveAttribute('role', 'alert');
      expect(notice).toHaveTextContent('Refresh failed. Zerodha did not answer.');
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(screen.getByTestId('notice')).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: 'Dismiss' }));
      expect(screen.queryByTestId('notice')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  test('deleting a deposit, changing a class and disconnecting each report their outcome', async () => {
    const { api } = fakeApi(appState());
    render(<App api={api} search="" />);
    await userEvent.selectOptions(screen.getByLabelText('Class for Flexi Cap Fund'), 'debt');
    expect(await screen.findByTestId('notice')).toHaveTextContent('Class updated.');

    await userEvent.click(screen.getByRole('tab', { name: 'Fixed deposits' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete HDFC Bank deposit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.getByTestId('notice')).toHaveTextContent('Deposit deleted.'));
    expect(api.deleteDeposit).toHaveBeenCalledWith(1);

    await userEvent.click(screen.getByRole('tab', { name: 'Accounts' }));
    await userEvent.click(within(screen.getByTestId('source-kite')).getByRole('button', { name: 'Disconnect' }));
    await userEvent.click(within(screen.getByTestId('source-kite')).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(screen.getByTestId('notice')).toHaveTextContent('Zerodha disconnected.'));
    expect(api.disconnect).toHaveBeenCalledWith('kite');
  });

  test('adding a deposit reports that it was added', async () => {
    render(<App api={fakeApi(appState()).api} search="" />);
    await userEvent.click(screen.getByRole('tab', { name: 'Fixed deposits' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add fixed deposit' }));
    await userEvent.type(screen.getByLabelText('Bank'), 'SBI');
    await userEvent.type(screen.getByLabelText('Principal (₹)'), '250000');
    await userEvent.type(screen.getByLabelText('Interest rate (% a year)'), '7.1');
    await userEvent.type(screen.getByLabelText('Start date'), '2026-01-01');
    await userEvent.type(screen.getByLabelText('Maturity date'), '2028-01-01');
    await userEvent.click(screen.getByRole('button', { name: 'Add deposit' }));
    expect(await screen.findByTestId('notice')).toHaveTextContent('Deposit added.');
  });
});

// ---- holdings: stacked rows, sort control, remembered choices ----

describe('holdings view state', () => {
  const rowNames = () => screen.getAllByTestId('holding-row').map((r) => r.querySelector('.instrument')!.textContent);

  test('every value carries its column label and table roles are explicit', () => {
    render(<HoldingsTable holdings={HOLDINGS} onSetClass={() => {}} />);
    const row = screen.getAllByTestId('holding-row')[0]!;
    expect(row).toHaveAttribute('role', 'row');
    expect(within(row).getAllByRole('cell').map((c) => c.getAttribute('data-label'))).toEqual([
      'Class', 'Qty.', 'Avg. cost', 'LTP', 'Invested', 'Cur. val', 'P&L', 'Net chg.', 'Day chg.',
    ]);
    expect(within(row).getByRole('rowheader')).toHaveTextContent('Zerodha · Mutual fund');
    expect(screen.getByRole('table', { name: 'Holdings' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader')).toHaveLength(10);
  });

  test('the sort control gives the same orderings as the headers and stays in step with them', async () => {
    render(<HoldingsTable holdings={HOLDINGS} onSetClass={() => {}} />);
    const control = screen.getByLabelText('Sort by');
    expect(control).toHaveValue('value:desc');
    expect(within(control).getByRole('option', { name: 'P&L, highest first' })).toHaveValue('pnl:desc');
    await userEvent.selectOptions(control, 'pnl:desc');
    expect(rowNames()).toEqual(['Invesco QQQ', 'Flexi Cap Fund', 'INFY', 'TCS']);
    await userEvent.selectOptions(control, 'pnl:asc');
    expect(rowNames()[0]).toBe('TCS');
    // A header click shows up in the control.
    await userEvent.click(screen.getByRole('button', { name: /^Day chg/ }));
    expect(control).toHaveValue('dayChange:desc');
  });

  test('sort and filters survive leaving and coming back', async () => {
    const { unmount } = render(<HoldingsTable holdings={HOLDINGS} onSetClass={() => {}} />);
    await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'pnl:asc');
    await userEvent.selectOptions(screen.getByLabelText('Source'), 'kite');
    unmount();
    render(<HoldingsTable holdings={HOLDINGS} onSetClass={() => {}} />);
    expect(screen.getByLabelText('Sort by')).toHaveValue('pnl:asc');
    expect(screen.getByLabelText('Source')).toHaveValue('kite');
    expect(rowNames()).toEqual(['TCS', 'INFY', 'Flexi Cap Fund']);
    expect(screen.getByTestId('holdings-count')).toHaveTextContent('Showing 3 of 4 holdings');
  });

  test('only view preferences are stored, never portfolio data', async () => {
    render(<HoldingsTable holdings={HOLDINGS} onSetClass={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: 'US ETFs' }));
    expect(Object.keys(window.localStorage)).toEqual([PREFS_KEY]);
    expect(JSON.parse(window.localStorage.getItem(PREFS_KEY)!)).toEqual({
      sort: { key: 'value', descending: true },
      source: 'all',
      assetType: 'us_etf',
    });
  });

  test('stored values that no longer make sense fall back to the defaults', () => {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify({ sort: { key: 'name', descending: 'yes' }, source: 'oldbroker', assetType: 'us_etf' }));
    expect(loadPrefs()).toEqual({ ...DEFAULT_PREFS, assetType: 'us_etf' });
    window.localStorage.setItem(PREFS_KEY, 'not json');
    expect(loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  test('a browser that refuses storage still works', async () => {
    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    try {
      render(<HoldingsTable holdings={HOLDINGS} onSetClass={() => {}} />);
      await userEvent.selectOptions(screen.getByLabelText('Sort by'), 'pnl:desc');
      expect(rowNames()[0]).toBe('Invesco QQQ');
    } finally {
      get.mockRestore();
      set.mockRestore();
    }
  });
});

// ---- price freshness ----

describe('price freshness', () => {
  const NOW = new Date('2026-01-01T06:00:00Z').getTime();

  test('time since the last update, in words', () => {
    expect(ago('2026-01-01T05:59:30Z', NOW)).toBe('just now');
    expect(ago('2026-01-01T05:59:00Z', NOW)).toBe('1 minute ago');
    expect(ago('2026-01-01T05:58:00Z', NOW)).toBe('2 minutes ago');
    expect(ago('2026-01-01T03:00:00Z', NOW)).toBe('3 hours ago');
    expect(ago('2025-12-29T06:00:00Z', NOW)).toMatch(/29 Dec/);
  });

  test('the summary states when prices were updated, with the exact time on the element', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(NOW);
      render(<Summary totals={totals()} pricesUpdatedAt="2026-01-01T05:58:00Z" />);
      expect(screen.getByTestId('freshness')).toHaveTextContent('Prices updated 2 minutes ago');
      const time = screen.getByTestId('freshness').querySelector('time')!;
      expect(time).toHaveAttribute('datetime', '2026-01-01T05:58:00Z');
      expect(time.getAttribute('title')).toMatch(/1 Jan/);
      // It keeps itself current while the page stays open.
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(screen.getByTestId('freshness')).toHaveTextContent('Prices updated 3 minutes ago');
    } finally {
      vi.useRealTimers();
    }
  });

  test('says so when prices have never been fetched', () => {
    render(<Summary totals={totals()} pricesUpdatedAt={null} />);
    expect(screen.getByTestId('freshness')).toHaveTextContent('Prices have not been updated yet');
  });
});
