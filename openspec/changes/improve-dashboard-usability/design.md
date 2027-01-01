# Design

## Context

See proposal.md for motivation. Facts from the current code that shape the approach:

- `web/src/styles.css` has one layout breakpoint, `@media (max-width: 900px)`. Tables sit in `.table-wrap { overflow-x: auto }`, so narrow windows get a sideways-scrolling table inside the card.
- `.hero` has `min-height: 570px` and `.hero-body` `min-height: 498px` in every state.
- The selected tab, search text, sort and filters are React state in `App.tsx` and `HoldingsTable.tsx`; all are lost on reload.
- `Deposits.tsx` and `App.tsx` call `window.confirm`. `Deposits` takes a `confirm` prop that tests replace.
- `App.tsx` shows action failures in a `.banner`; successes show nothing. The initial state is a hero with "Loading…".
- Tabs are `role="tab"` buttons with click handlers only; all five are in the Tab order.
- The deposit form shows one `.form-error` line and sets `aria-invalid` on fields.
- Tests run in jsdom (Vitest and Testing Library), which does no layout and has no `HTMLDialogElement.showModal`.
- The server binds to 127.0.0.1 only. This change does not touch the server.

## Goals / Non-Goals

**Goals:**

- One DOM per list, presented two ways by CSS, so the table and stacked forms cannot drift apart.
- Behaviour that jsdom can test (state, roles, focus, storage); layout checked by screenshots.
- No new runtime dependencies.

**Non-Goals:**

- A client-side router, a component library, or a state library.
- Changing type sizes or colours.
- Any server change, including serving to other devices.

## Decisions

### 1. Stack rows with CSS on the existing table, switched by a container query

Keep the `<table>` markup. Give each cell a `data-label`, and under `@container (max-width: 720px)` on the panel set rows and cells to block or grid layout, hide the `<thead>` visually, and print the label with `td::before { content: attr(data-label) }`.

- Why a container query, not a media query: the list's space depends on the panel, not the window (padding, future side-by-side layouts). Safari, Chrome and Firefox have supported size container queries since 2023.
- Why not a second card component: two render paths for the same data double the tests and invite differences in badges and actions.
- Changing `display` on table elements drops their table semantics in some browsers. Add explicit `role="table"`, `rowgroup`, `row`, `columnheader`, `rowheader` and `cell` so both forms are announced the same way, and keep `data-label` text out of the accessibility tree by relying on the column header association.

### 2. Page frame modelled on the Kite holdings page

Replaces the compact hero, at the user's request (31 December 2026, with a screenshot of Kite's holdings page as the reference). A CSS grid places the brand and side panel on the left, the view menu along the top and the chosen view below it. The order in the document is brand, side panel, view menu, view, so the Tab key and narrow windows, where the four simply stack, both follow reading order and Tab still moves from the view menu into the view.

- The holdings view has underlined type tabs, four figures (total investment, current value, day's P&L, total P&L), Kite's column names and a total row. Kite's coloured bar of holdings was tried under the table and removed at the user's request.
- The four figures and the total row cover only the rows listed, so "Mutual funds" can be compared directly with Kite. Net worth in the side panel always covers everything, deposits included.
- The layout and colours are borrowed; Kite's name and logo are not used. The tracker keeps its own.
- A watchlist-style list of everything held was tried in the side panel and removed at the user's request: the views already show it.
- The graphic of sources flowing into net worth stays on the first-run screen only. The navbar's More and Accounts menus are gone: refresh and sign-in links are in the side panel, and accounts are a view.

### 3. View in the URL hash

`#holdings`, `#allocation`, `#deposits`, `#history`, `#accounts`. Read on load, write with `history.pushState` on tab change, listen for `popstate` and `hashchange`. Unknown or missing hash means holdings, without rewriting the address.

- Why the hash: the server serves one page and needs no route changes; the OAuth return (`/?signin_error=…`) keeps working because the query string is untouched.
- Search text is not put in the address: it is transient, and a name typed there would land in browser history.

### 4. Preferences in localStorage under one versioned key

`portfolio-tracker:prefs:v1` holds `{ sort: { key, descending }, source, assetType }`. Read through a small helper that validates against the known column keys and filter options and falls back to defaults on anything else, including a storage error (private windows). Only these fields are ever written, which is what the "nothing sensitive is stored" scenario tests.

### 5. Inline confirmation, not a dialog

Replace the row's actions with "Delete this deposit? Delete / Cancel" in place; same for Disconnect. Focus moves to Cancel when it opens and back to the trigger when cancelled; Escape cancels.

- Why not `<dialog>`: jsdom lacks `showModal`, so the tests would exercise a polyfill instead of the real thing. Inline confirmation also keeps the question next to the row it concerns.
- The `confirm` prop on `Deposits` is removed; tests click the inline buttons.

### 6. One status region for outcomes

A single `role="status"` region in `App.tsx`, fixed near the bottom of the window, fed by the existing `act`/`guarded` helpers. Successes clear after 5 seconds; failures use `role="alert"` and stay until dismissed or the next success. This replaces the current action-failure `.banner`; the connection banner stays where it is.

### 7. Tabs follow the ARIA tabs pattern with automatic activation

Roving `tabIndex` (selected tab 0, others -1); Left, Right, Home, End move focus and select. Automatic activation is appropriate because every view renders from state already in memory.

### 8. Field errors

Validation returns a map of field to message instead of the first message. Each field gets `aria-describedby` pointing at its error element. Server errors (which do not name a field) stay in the form-level line.

### 9. Relative time

A helper formats "just now", "N min ago", "N h ago", then the date. One 30-second interval in the summary re-renders it. The exact time goes in a `<time dateTime title>` element.

### 10. Layout verification by screenshot script

jsdom cannot check widths. Add `scripts/screenshots.mjs`: starts the built server on a spare port with `PORTFOLIO_TRACKER_DATA_DIR` pointing at a fresh temporary directory, seeds made-up holdings and deposits, takes widths as arguments so that several runs can go side by side, drives an installed Chromium-based browser over the debugging protocol at 320, 480, 768, 1280 and 1440px, saves images to `dist/shots/`, asserts `document.documentElement.scrollWidth <= innerWidth` for each tab, then stops the server and deletes the directory. It refuses to run if the data directory is the real one.

## Risks / Trade-offs

- [Stacked table semantics differ by browser] → explicit ARIA roles; check with VoiceOver in Safari as a task.
- [Container queries unsupported in an old browser] → the existing `.table-wrap` scroll remains as the fallback, so the table is still usable.
- [Hash navigation fights the OAuth return or the first-run flow] → hash is ignored while the first-run screen is showing; tests cover a load with `?signin_error=` plus a hash.
- [Remembered filter hides rows and the user forgets it is set] → the match count ("2 of 7 holdings") is shown whenever a filter or search narrows the list.
- [Screenshot script depends on a locally installed browser] → it reports a clear message and exits non-zero when none is found; component tests do not depend on it.
