# End-to-end check

Run on 2026-12-31 against the built app (`npm run build`, then the `npm start` command) with both real accounts. No personal figures are recorded here.

## 9.1 Real accounts and net worth

- Connected Zerodha and Tickertape through the dashboard's own sign-in routes. Both reached "connected".
- Granted scopes as stored: Zerodha `default`; Tickertape `portfolio market_data` (no `trade`), with a refresh token.
- Zerodha synced 2 holdings, both mutual funds, both priced. Tickertape synced 0 holdings.
- Added one fixed deposit (Rs 1,00,000 at 8%, quarterly, started one year earlier). Its value came out at Rs 1,08,243.22, matching the spec as it then stood (daily accrual). The rule has since changed to principal until maturity.
- Net worth equalled the sum of the Indian, US and fixed-deposit parts to the paisa. All three allocation splits totalled 100%.
- A snapshot for the day was recorded. The test deposit was then deleted, and the snapshot was replaced by the valuation without it.

**Not covered:** at the time of the check the Zerodha account held no stocks or ETFs and the Tickertape account held no US positions, so the US part of the sum was zero and the stock, ETF and US ETF paths ran only against fixtures. See task 9.6.

## 9.2 Timed refresh during market hours

**Not done.** The check ran after the Indian market had closed, and with no US positions there was nothing for the US-hours refresh to fetch. The 60-second refresh, and its stopping when the last dashboard closes, are covered by fake-clock tests (`server/test/app.test.ts`, "timed refresh") but have not been watched live.

## 9.3 Access from another device

Checked from the same machine by addressing the server through the Mac's own network address instead of loopback, which is the path another device would use: the connection was refused (nothing listens on that interface; the listener is `127.0.0.1:4700` only). A request to loopback carrying a foreign `Host` header got 403. A physical second device was not used.

## 9.4 Read-only and repository hygiene

- The server log for the session shows only sign-ins, holdings syncs and price fetches. It contains no refused operation and no order, GTT, alert or trade call.
- Every source call in the app goes through the allowlist wrapper, which permits six operations in total, all reads.
- `git status --ignored` shows no database, credential or token file in the repository. The live files are in `~/Library/Application Support/portfolio-tracker/`, mode 600.

## 9.5 Validation and tests

`openspec validate add-portfolio-tracker --strict` passes. The full suite passes: 177 tests in 10 files.

**Later change:** this check was made while Tickertape was the US source. INDmoney replaced it on 31 December 2026; see section 10 of `tasks.md`.
