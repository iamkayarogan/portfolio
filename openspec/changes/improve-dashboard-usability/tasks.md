# Tasks

## 1. Layout check tooling

- [x] 1.1 Add `scripts/screenshots.mjs` and an `npm run screenshots` script: start the built server on a spare port with a fresh temporary data directory, seed made-up holdings and deposits, capture each tab at 320, 480, 768, 1280 and 1440px into `dist/shots/`, fail if any tab's page is wider than its window, then stop the server and delete the directory. It must refuse to run against the real data directory. Verify by running it on the current build and seeing it fail on the narrow widths (the baseline this change fixes)
- [x] 1.2 Document the script in README.md under Development and verify the documented command runs as written

## 2. Responsive layout

- [x] 2.1 Make the page fit from 320px up: wrap long names, let the nav, hero actions, filters and pills wrap or scroll within themselves. Verify `npm run screenshots` reports no page wider than its window at any width
- [x] 2.2 Stack holdings rows in narrow panels: add cell labels and explicit table roles in `HoldingsTable.tsx`, and container-query rules in `styles.css`. Verify with a component test that every cell carries its column label and role, and with the 480px and 1280px screenshots that rows stack and tabulate respectively
- [x] 2.3 Stack fixed deposit rows the same way in `Deposits.tsx`, keeping edit and delete actions in each block. Verify with a component test for labels and roles and the 480px screenshot
- [x] 2.4 Add a sort control to the holdings view that is shown in the stacked form and shares state with the column headers. Verify with component tests that choosing an option reorders rows and that a header sort is reflected in the control
- [x] 2.5 Add the compact hero state when the portfolio has data, keeping the full-height hero on first run, and hide the graphic below 900px. Verify with component tests for the state class in both cases, and with the 1440 by 900 screenshot that net worth, tabs and two holdings are visible without scrolling
- [x] 2.6 Raise every button, tab, select and text field to at least 32px tall. Verify by a check in the screenshot script that measures all controls on each tab and fails on any shorter than 32px

## 3. View state

- [x] 3.1 Keep the selected view in the URL hash in `App.tsx`: read on load, push on change, follow Back and Forward, fall back to holdings. Verify with component tests for reload on a hash, Back after a tab change, an unknown hash, and a load with both `?signin_error=` and a hash
- [x] 3.2 Implement the tabs keyboard pattern (roving tabindex; Left, Right, Home, End with wrapping). Verify with component tests for each key and for Tab moving into the panel
- [x] 3.3 Add a validated preferences helper over local storage and use it for holdings sort and filters. Verify with tests that a sort survives a remount, that an invalid or unknown stored value falls back to defaults, that a storage error is tolerated, and that the stored value contains only the preference fields

## 4. Feedback

- [x] 4.1 Add the search clear button and the "N of M" match count in holdings and deposits, and a "Clear search" action in the no-match message. Verify with component tests for the count, clearing with focus kept in the field, and the empty-state action
- [x] 4.2 Replace `window.confirm` for deposit delete and account disconnect with inline confirmation, including focus handling and Escape; remove the `confirm` prop. Verify with component tests for confirm, cancel with focus returned, Escape, and the disconnect wording, and with a search showing no `confirm(` call remains in `web/src`
- [x] 4.3 Add the single outcome message region and report success and failure for refresh, deposit add, edit and delete, disconnect and class change; remove the action-failure banner. Verify with component tests using fake timers that a success message appears and clears, and that a failure message stays until dismissed
- [x] 4.4 Replace the "Loading…" hero with a placeholder marked busy, and show the unreachable message when the connection fails before any data. Verify with component tests for both states
- [x] 4.5 Show deposit form errors beside their fields with `aria-describedby`, move focus to the first invalid field, and keep server errors at form level. Verify with component tests for a single error, several errors, kept values, and a server rejection
- [x] 4.6 Add the relative "prices updated" line to the summary with the exact time in a `time` element, refreshing while open. Verify with tests for "just now", minutes, hours, never updated, and a fake-timer test that the text advances

## 5. Integration check

- [x] 5.1 Run `npm test`, `npm run build` and `npm run screenshots` together and verify all pass; review the saved screenshots at each width for every tab and the first-run screen
- [ ] 5.2 Check the stacked holdings and deposits with VoiceOver in Safari and verify each value is announced with its column label
- [x] 5.3 Restart the local tracker on the new build and verify, read-only against the live data, that the page loads on each tab's address and that no deposit or holding was added, changed or removed by the check

## 6. Kite-style layout

- [x] 6.1 Replace the hero, navbar and pill tabs with the page frame in design decision 2, and drop the code it leaves unused. Verify component tests for net worth on every view and for no view menu on first run, and the layout check at every width
- [x] 6.2 Rework the holdings view: type tabs, four figures and a total row over the listed rows, and Kite's columns. Verify with component tests for the figures under a type tab, and rows left out of a total
