# Tasks

## 1. Project setup

- [x] 1.1 Initialise a TypeScript Node project with a `server/` and `web/` layout, strict compiler settings and scripts for `dev`, `build`, `test` and `start`; verify `npm run build` exits cleanly on the empty skeleton
- [x] 1.2 Add dependencies (MCP TypeScript SDK, Fastify, better-sqlite3, React, Vite, Recharts, Vitest, a schema validation library) and verify `npm install` and `npm test` run with one placeholder test passing
- [x] 1.3 Add a `.gitignore` covering `node_modules`, build output and any local data or credential files; verify `git status` shows none of them after a build

## 2. Connection test for both MCP servers (gates everything after it)

- [x] 2.1 Write a standalone script that discovers OAuth metadata, registers a public client, and completes the browser sign-in with PKCE on a loopback redirect for Kite MCP; verify it prints "connected" and the server's tool list after a real login
- [x] 2.2 Extend the script to Tickertape MCP, requesting only the `portfolio` and `market_data` scopes; verify it connects, prints the tool list, and that the granted scope does not include `trade`
- [x] 2.3 Call the holdings and quote tools on each server and save redacted sample responses (quantities and values scrambled) under `server/test/fixtures/`; verify the fixtures contain no account identifiers or tokens
- [x] 2.4 Record findings in `design.md`: exact read tool names per server, whether Kite returns Coin mutual funds and NAVs, whether a USD/INR rate is available, token lifetime and refresh behaviour, and any rate-limit headers or published terms; verify every item under "What is not known" in the design's Context has an answer
- [x] 2.5 If a server refused registration or a required tool is missing, update `design.md`, the affected spec and the tasks below to use the documented fallback before continuing; verify `openspec validate add-portfolio-tracker --strict` passes after any such edit

## 3. Local storage

- [x] 3.1 Create the data directory under `~/Library/Application Support/portfolio-tracker/` at start-up with the database and credentials files at mode `600`; verify with a test that checks the path is outside the repository and the file modes are correct
- [x] 3.2 Implement SQL migrations for `holdings`, `holding_overrides`, `fixed_deposits`, `quotes`, `source_status` and `snapshots`, run automatically at start-up; verify a test that migrates an empty database and re-runs migrations without error
- [x] 3.3 Implement the credential store (client registrations and tokens per source) with read, write and delete; verify tests cover round-trip, delete, and that no token value appears in log output

## 4. Broker sync

- [x] 4.1 Define the source adapter contract and the normalised holding and quote record types; verify the project type-checks and a contract test suite exists that any adapter can be run against
- [x] 4.2 Implement the tool-call wrapper with a per-source allowlist populated from task 2.4, refusing and logging anything else before any network call; verify tests that an allowlisted tool is forwarded and a non-allowlisted tool is refused without a request being made
- [x] 4.3 Implement the OAuth connect and callback routes on the loopback address, reusing saved client registrations; verify tests for a successful callback, an abandoned sign-in and a provider refusal, each leaving the source in the state the spec requires
- [x] 4.4 Implement the Kite adapter (holdings including mutual funds, quotes) with schema validation of results; verify it passes the contract suite against the recorded fixtures and reports a sync failure on a malformed response
- [x] 4.5 Implement the Tickertape adapter (US ETF holdings in dollars, quotes) requesting read scopes only; verify it passes the contract suite against fixtures and a test asserts the requested scope excludes `trade`
- [x] 4.6 Implement the sync service: per-source replacement of holdings in one transaction, removal of holdings no longer returned, last-success time, and failure leaving existing holdings untouched; verify tests for each of the "Sync holdings" and "Keep last known holdings" scenarios
- [x] 4.7 Implement session handling: silent renewal where a refresh token exists, a needs-sign-in state where it does not, and no further calls to a source in that state; verify tests for both "Handle expired sessions" scenarios
- [x] 4.8 Implement rate-limit backoff (doubling up to 15 minutes, reset on success) and the minimum interval per source; verify with a fake clock test
- [x] 4.9 Implement disconnect, deleting the source's tokens and holdings while leaving snapshots; verify with a test
- [x] 4.10 Document connecting, the weekly Zerodha sign-in and disconnecting in `README.md`; verify the documented steps match the running app

## 5. Fixed deposits

- [x] 5.1 Implement the deposit value and maturity functions: current value is principal before the maturity date and maturity value from it; maturity value compounds monthly, quarterly, half-yearly or yearly over the full term on actual/365; paid-out deposits stay at principal; matured from the maturity date. Verify unit tests including Rs 1,00,000 at 8% quarterly worth Rs 1,00,000 one year into a two-year term and Rs 1,08,243.22 on the maturity date of a one-year term, a future start date, and a deposit past maturity
- [x] 5.2 Implement create, read, update and delete for deposits with validation of dates, principal and rate; verify API tests for a valid deposit and each rejected input in the spec
- [x] 5.3 Verify with a test that deposits persist across a restart and work with no source connected
- [x] 5.4 Update the valuation, API and dashboard tests for the principal-until-maturity rule (zero profit and zero day change before maturity, the interest landing on the maturity date), and verify the full suite passes

## 6. Portfolio valuation

- [x] 6.1 Implement the quote store and price refresh for connected sources, keeping price, previous close, currency and fetch time; verify tests that a failed refresh keeps the earlier price and its time
- [x] 6.2 If task 2.4 found mutual fund NAVs missing from Kite MCP, implement the AMFI NAV adapter matched by ISIN; verify against a saved sample of the NAV file. If not needed, mark this task done with a note saying so. **First marked not needed because Kite MCP returns a NAV; done later, once those NAVs proved to be undated and days old (design decision 9).**
- [x] 6.3 Implement the USD/INR rate source chosen in task 2.4 behind its own adapter; verify a test that an unavailable rate falls back to the last rate obtained and is marked stale
- [x] 6.4 Implement valuation as a pure function returning per-holding value, invested amount, profit and loss, day change, net worth, and stale and incomplete flags; verify unit tests for every numeric scenario in the `portfolio-valuation` spec, including the US ETF conversion (10 units at $50 and a rate of 85 giving Rs 42,500) and the empty portfolio
- [x] 6.5 Implement allocation by asset type, geography and class with default class assignment; verify tests that each split totals 100% and defaults match the spec
- [x] 6.6 Implement class overrides per instrument that survive a sync; verify a test that sets an override, runs a sync and finds it intact
- [x] 6.7 Implement the unpriced and stale paths: unpriced holdings excluded from totals with totals flagged incomplete; verify tests for all three "Never invent a missing value" scenarios

## 7. Valuation history

- [x] 7.1 Implement the daily snapshot upsert keyed by India-time date, called after each valuation; verify tests for first valuation of the day, a later valuation the same day, and rollover past midnight IST using a fake clock
- [x] 7.2 Skip the snapshot when the valuation is incomplete or a source is failing or signed out; verify tests for both "Do not record incomplete valuations" scenarios
- [x] 7.3 Implement the history query for one month, three months, one year and all, in date order and with no rows invented for missing days; verify tests including the empty-history case and a three-day gap

## 8. Dashboard

- [x] 8.1 Bind the server to `127.0.0.1` only and serve the built dashboard and API from it; verify a test that the listener address is loopback and document the address in `README.md`
- [x] 8.2 Implement the Server-Sent Events stream that pushes each new valuation, with the price refresh timer running only while at least one stream is open; verify a fake-clock test that refreshes happen every 60 seconds with a client connected and stop when the last one disconnects
- [x] 8.3 Build the net worth summary (net worth, day change, total profit and loss) in Indian number format with sign or arrow indicators as well as colour; verify component tests for a gain, a loss and an incomplete total
- [x] 8.4 Build the holdings table with sorting on numeric columns, filters for source and asset type, and dollar price for US holdings; verify component tests for sort, reverse sort and the US ETF filter
- [x] 8.5 Build the allocation view for the three splits with amounts and percentages; verify a component test renders all three from a sample valuation
- [x] 8.6 Build the fixed deposit list with add, edit and delete forms, validation messages, matured marking and a "maturing soon" highlight within 30 days; verify component tests for each and that net worth updates after an add without a reload
- [x] 8.7 Build the net worth history chart with the four period choices, gaps left undrawn and the "too little history" message; verify component tests for a period change, a gap and fewer than two snapshots
- [x] 8.8 Build the source status area (connected, needs sign-in, failing; last sync time; price update time; connect, sign-in, disconnect and refresh controls) and stale markers on affected figures; verify component tests for the "Zerodha needs sign-in" and "Net worth incomplete" scenarios
- [x] 8.9 Build the first-run state with the three starting actions; verify a component test with no sources and no deposits
- [x] 8.10 Restyle the dashboard to the user's design brief: dark gradient hero holding the navbar (logo, search with rotating placeholder and "/" shortcut, links, More and Accounts menus) and the net worth summary beside an inline SVG graphic of the three sources flowing into the tracker; pill tabs switching between holdings, allocation, fixed deposits, history and accounts inside a light panel; numbered steps on first run; reduced-motion and narrow-screen handling. Verify component tests for tab switching, search filtering and the "/" shortcut, and screenshots at 1440px and 480px against made-up data
- [x] 8.11 Apply the user's text and colour style without changing layout or content: bundled Open Sans with tabular figures, the grey text and white surface tokens, gain and loss colours on the numbers only, summary numbers with smaller paise and percentage badges, 11px muted table headers, 13px cells, 10px day change cells and a shaded profit / loss column; no gradients or heavy shadows. Verify the component tests and a screenshot against made-up data

## 9. End-to-end check

- [x] 9.1 Start the app with `npm start`, connect both real accounts, add one fixed deposit, and confirm net worth equals the sum of the three parts shown; record the result in the change folder as a short note with no personal figures
- [ ] 9.2 Leave the dashboard open for five minutes during market hours and confirm prices update without a reload, then close it and confirm from the server log that timed fetches stop
- [x] 9.3 From a second device on the same network, confirm the dashboard address refuses the connection
- [x] 9.4 Confirm no order-related tool was called at any point by searching the server log for refused or unexpected tool names, and confirm no token or holdings file is inside the repository with `git status --ignored`
- [x] 9.5 Run `openspec validate add-portfolio-tracker --strict` and the full test suite; verify both pass
- [ ] 9.6 Once the Zerodha account holds a stock or ETF and the INDmoney account holds a US ETF, sync and confirm they appear with correct type, quantity, price and rupee value, proving the hand-written fixture shapes (`kite-holdings.json`, `ind-us-holdings.json`) match the live responses; replace those fixtures with redacted live samples. Added during apply because both accounts were empty of these at check time (see `end-to-end-check.md`) **US half confirmed on 31 December 2026: a live US ETF synced with the same fields as the sample, and its type, quantity, cost and dollar value matched INDmoney's own figures. The sample stays made up, so that the real holding is not in the repository. The Zerodha stock or ETF half is still open.**

## 10. INDmoney in place of Tickertape

- [x] 10.1 Extend the connection test to INDmoney MCP with the `portfolio:read` and `market:read` scopes and a client secret; verify it connects, `insights:write` is not granted, and record redacted samples
- [x] 10.2 Implement the INDmoney adapter (US holdings in dollars, prices in batches of 10), noticing failures reported inside ordinary results; verify the contract suite and tests for an incomplete list, a missing cost, repeated tickers and unknown symbols
- [x] 10.3 Remove Tickertape: adapter, endpoint, allowlist, fixtures and dashboard labels, with its stored holdings, prices, status and sign-in dropped at the next start and history kept; verify storage tests and the full suite
- [x] 10.4 Connect INDmoney from the dashboard and confirm it reaches "connected"
- [x] 10.5 Work out US profit from the rupees paid instead of the dollar cost at today's rate, falling back to the latter when unknown, and show the purchase rate in the holdings table; verify valuation, adapter, storage and table tests, and compare a live holding with INDmoney's own figure

## 11. Groww

- [x] 11.1 Connect to Groww's MCP server as a plain client and record its tools, sign-in rules and sample results
- [x] 11.2 Add the Groww adapter, allowlist, sign-in relay and dashboard controls, with tests
- [x] 11.3 Connect Groww from the dashboard at port 4700 and confirm the sign-in completes
- [ ] 11.4 Once the Groww account holds a stock or ETF, confirm it appears with the right type, quantity, price and value, proving the hand-written `groww-holdings.json`
