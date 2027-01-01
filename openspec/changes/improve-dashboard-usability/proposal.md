# Proposal

## Why

The dashboard was restyled twice for looks, but it has only one breakpoint (900px) and several rough edges in everyday use. In a narrow window the ten-column holdings table scrolls sideways inside its card, the 570px hero pushes the portfolio below the first screen, the selected tab is lost on every reload, deletions rely on browser pop-ups, and actions give no confirmation that they worked.

## What Changes

Responsive layout:

- Holdings and fixed deposits reflow into stacked cards when their panel is narrow, so nothing needs sideways scrolling.
- The page never scrolls sideways at any window width from 320px up.
- Once the portfolio has data, the page follows the layout of Kite's holdings page: a side panel with net worth and search, the views along the top, and a holdings view with type tabs, four figures and a total row. The decorative graphic stays on the first-run screen.
- A sort control is offered in the stacked view, where there are no column headers to click.
- Clickable controls are at least 32px tall.

Ease of use:

- The selected tab is kept in the address, so reload, bookmark and the Back button work.
- Tabs follow the standard keyboard pattern (arrow keys, Home, End).
- Sort order and filters on the holdings table are remembered between visits.
- Search gains a clear button, a count of matches, and a "clear search" action in the empty result.
- Deleting a deposit or disconnecting an account is confirmed in the page, next to the control, instead of in a browser pop-up.
- Every action (refresh, add, edit, delete, disconnect, reclassify) reports its outcome in a short status message that screen readers announce.
- The first load shows a placeholder of the page shape instead of a bare "Loading…".
- Deposit form errors appear beside the field they concern, and focus moves to the first invalid field.
- The time prices were last updated is shown beside the summary, as relative time ("2 min ago").

Out of scope:

- Use from a phone or another device. The tracker stays reachable only from this computer; "responsive" here means any window width on it.
- New data, new views, or any change to the server's valuation, sync or read-only rules.

Assumption recorded: "user friendly" was not itemised in the request, so the list above comes from inspecting the current dashboard. Items can be dropped or added before applying.

## Capabilities

### New Capabilities

- `responsive-layout`: how the dashboard adapts to the width of its window: no sideways scrolling, stacked rows in narrow panels, a side panel that folds away, and minimum control sizes.
- `dashboard-interaction`: how the dashboard behaves when used: view state that survives reloads, keyboard operation of tabs, search feedback, in-page confirmation, outcome messages, loading placeholders and form error placement.

### Modified Capabilities

None. The `portfolio-dashboard` capability is still inside the unarchived `add-portfolio-tracker` change, so it is not in `openspec/specs/` to modify. Nothing in this change contradicts its requirements; this change only adds to how the same views are presented and operated.

## Impact

- Code: `web/src/App.tsx`, `web/src/styles.css`, `web/src/components/` (HoldingsTable, Deposits, Nav, Summary, Sources, FirstRun), and `web/src/dashboard.test.tsx`. No server code changes.
- Storage: the browser's local storage holds the holdings sort and filter choice. No holdings, amounts or tokens are written there.
- Dependencies: none added.
- Sequencing: builds on `add-portfolio-tracker`, which has 2 open tasks and is not archived. This change can be applied on top of its branch.
- Verification needs a headless browser for screenshots at several widths, run against made-up data in a throwaway data directory, never the live database.
