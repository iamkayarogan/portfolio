# Design

## Context

The repository is empty apart from a `README.md`, so there is no existing stack or convention to follow. See `proposal.md` for motivation and scope, and `specs/` for required behaviour.

What is known about the two data sources, from the OAuth metadata each publishes (read without logging in):

| | Kite MCP (`mcp.kite.trade`) | Tickertape MCP (`mcp.tickertape.in`) |
|---|---|---|
| Transport | Streamable HTTP at `/mcp` | Streamable HTTP at `/mcp` |
| Auth | OAuth 2.1, authorization code + PKCE | OAuth 2.1, authorization code + PKCE |
| Client registration | Open dynamic registration | Open dynamic registration |
| Public client (no secret) | Yes | Yes |
| Refresh tokens | Not issued | Issued |
| Scopes | `default` only | `market_data`, `portfolio`, `trade` |
| Order placement | Present (`orders`, `gtt`), behind a user approval step | Available under `trade` |

### Connection test findings (2026-12-31)

`scripts/connection-test.ts` connected to both servers as a plain MCP client. This replaces the earlier list of unknowns, and corrects two rows of the table above: Kite's hosted server **does** expose order tools, and Kite tokens last seven days.

| Question | Kite MCP | Tickertape MCP |
|---|---|---|
| Unknown client accepted at registration | Yes | Yes |
| Token lifetime | About 7 days, no refresh token | 1 hour, with refresh token |
| Granted scope | `default` | `portfolio market_data` (`trade` not granted) |
| Tools listed | 8, each multi-purpose with a `mode` argument | 85, one purpose each, read tools end in `_read` |
| Write or trading tools visible | Yes: `orders`, `gtt`, `alerts`, and `session` mode=logout | Trading tools are not listed without the `trade` scope; `wl_write` and `screener_manage_write` are |
| Rate-limit signal | None seen in about 30 calls; none published | None seen in about 15 calls; none published |

Read operations the app needs, and nothing else goes on the allowlist:

| Purpose | Kite | Tickertape |
|---|---|---|
| Stock and ETF holdings | `portfolio` mode=`holdings` (paged, `structuredContent.data`) | - |
| Mutual fund holdings | `mutual_funds` mode=`holdings` | - |
| US holdings | - | `pf_useq_holdings_read` |
| Prices | `market` mode=`ohlc` (`last_price`, and `ohlc.close` is the previous close; up to 500 instruments; unknown ones come back in `meta.missing_instruments`) | `us_quotes_get_latest_batch_read` (CSV text: `p` price, `lcp` previous close, `session`) |
| USD/INR | Not available as a spot rate | Only inside a prose note on `pf_portfolio_value_summary_read` |

Other findings that shape the adapters:

- **Mutual funds come through Kite** with fund name, ISIN (in `tradingsymbol`), units, average price and latest NAV (`last_price`). The NAV date field is empty and no previous NAV is given.
- **Kite holdings carry no stock-versus-ETF flag**, and the instrument master marks both as `EQ`. The ISIN does distinguish them: Indian company shares start `INE`, fund units (which ETFs are) start `INF`.
- **Kite results are structured** (`structuredContent`); Tickertape results are JSON or CSV inside a text block and have no output schema.
- **Both accounts returned empty lists** for demat holdings and US holdings at test time, so the non-empty shapes for those two calls are taken from documentation (see `server/test/fixtures/README.md`) and must be confirmed against live data in task 9.1.

## Goals / Non-Goals

**Goals:**

- Prove the unknowns above before any other code depends on them.
- Keep each external source replaceable without touching valuation or the dashboard.
- Make read-only access structural, so no code path can reach a trading tool.
- Keep the whole thing one process and one command to start.

**Non-Goals:**

- Tick-by-tick streaming. Polling once a minute satisfies the specs.
- A general plugin system for new brokers. Two adapters with a shared shape is enough.
- Encrypting data at rest beyond file permissions.
- Packaging as a desktop app.

## Decisions

### 1. TypeScript on Node, as a single process

One Node process serves a JSON API and the built dashboard, runs the schedulers, and owns the database.

*Why:* The official MCP TypeScript SDK ships a client with Streamable HTTP transport and built-in support for the OAuth flow both servers use (metadata discovery, dynamic client registration, PKCE, token refresh). That is the hardest part of this app and the SDK already does it. A browser dashboard needs TypeScript or JavaScript anyway, so one language covers both halves.

*Alternatives:* Python with FastAPI has a comparable MCP SDK but means two languages and two toolchains. Go would need a hand-written OAuth client for MCP. Next.js was considered and rejected because long-lived schedulers and in-memory MCP sessions fit poorly with its request-scoped server model.

Supporting choices: Fastify for the API, React with Vite for the dashboard, Recharts for charts, Vitest for tests.

### 2. Source adapters behind one interface

Each source implements the same small contract: connection status, start sign-in, complete sign-in, fetch holdings, fetch quotes for a list of instruments, disconnect. Valuation and the dashboard depend only on that contract and on normalised holding and quote records.

*Why:* The proposal requires that a source can be swapped if polling an assistant-oriented server proves unworkable. The fallback for Zerodha is the Kite Connect Personal API for holdings plus a public quote source; the adapter boundary makes that a contained change.

*Alternative:* Calling MCP tools directly from valuation code would be less code now but would spread tool names and result shapes across the app.

### 3. Read-only enforced in three layers

1. **Scope.** The Tickertape sign-in requests `portfolio` and `market_data` only. The server then refuses trading calls regardless of what the app does.
2. **Allowlist.** All tool calls go through one wrapper that holds, per source, an explicit list of permitted operations. Anything else is refused before any network call and logged. Because Kite's tools are multi-purpose, an operation is a tool name **plus its `mode`**, not a tool name alone: `portfolio` is permitted only with mode `holdings`, `mutual_funds` only with `holdings`, `market` only with `ohlc`. A call with no mode, or an unlisted mode, is refused. Tickertape operations are tool names with no mode. The permitted set is exactly the table under "Connection test findings".
3. **No generic passthrough.** The API exposes no endpoint that accepts a tool name from the browser.

*Why:* Kite's hosted server exposes order, GTT and alert tools to every signed-in client and offers no narrower scope, so for Kite the allowlist is the only barrier and must be exact. Tickertape can be narrowed by scope, and the allowlist backs that up. Relying on any single layer leaves a path to an order if that layer is wrong.

### 4. OAuth through a loopback redirect

The app registers itself with each server as a public client with redirect URI `http://127.0.0.1:<port>/auth/<source>/callback`. "Connect" opens the provider's authorization URL in the default browser; the callback exchanges the code using PKCE. Client registrations are saved so the app registers once per server, not on every start.

*Why:* This is the standard flow for a local app and what both servers' metadata supports. It needs no secret and the user's password never passes through the app.

*Alternative:* Self-hosting the open-source Kite MCP server was rejected: it needs paid Kite Connect credentials for quotes, which removes the reason for using MCP.

### 5. Tokens and data live outside the repository

All state goes under `~/Library/Application Support/portfolio-tracker/`: `tracker.db` (SQLite) and `credentials.json` (client registrations and tokens), both created with mode `600`. The repository holds code only.

*Why:* The folder being outside the repo makes it impossible to commit a token or holdings by accident, which a `.gitignore` entry cannot guarantee.

*Alternative:* The macOS Keychain is stronger for tokens but needs either a native module or shelling out to `security`. These tokens are read-only and many are short-lived, so file permissions are a proportionate start. Moving to the Keychain later only touches the credential store module.

### 6. SQLite with a small schema

Accessed through `better-sqlite3`, with plain SQL migrations run at start-up.

| Table | Holds |
|---|---|
| `holdings` | Current holdings per source: instrument key, name, asset type, quantity, average price, currency. Replaced per source in one transaction on each successful sync. |
| `holding_overrides` | User-set class per instrument, kept separate so a sync cannot erase it. |
| `fixed_deposits` | The terms the user entered. Values are computed, never stored. |
| `quotes` | Last price, previous close, currency and fetch time per instrument, plus the USD/INR rate. Survives restarts so stale values can be shown. |
| `source_status` | State, last success time and last error per source. |
| `snapshots` | One row per India-time date: net worth, invested amount, value per asset type. |

*Why:* Synchronous SQLite suits a single-user, single-process app, and a file is trivially backed up.

### 7. Scheduling

- **Holdings sync:** at start-up, immediately after a sign-in, on manual refresh, and every 15 minutes while the process runs.
- **Price refresh:** every 60 seconds, only while at least one dashboard is connected. The dashboard holds a Server-Sent Events connection; the server counts open connections to decide whether to poll and pushes each new valuation down the same connection.
- **Market awareness:** while a source's market is closed, its timed price fetch drops from every minute to every 30 minutes. It does not stop entirely, because mutual fund NAVs are published in the evening, after the market closes. NSE hours are 09:15 to 15:30 IST on weekdays; US hours are 09:30 to 16:00 New York time. Holidays are not modelled: a holiday just produces unchanged prices.
- **Exchange rate:** refreshed at most every 5 minutes, and only while a US holding exists.
- **Backoff:** on a rate-limit signal a source's interval doubles, up to 15 minutes, and resets after a success.

*Why SSE over WebSockets:* Updates flow one way, SSE reconnects by itself, and it needs no extra library. *Why not poll from the browser:* the server needs to know whether anyone is watching in order to stop fetching.

### 8. Valuation is a pure function

Valuation takes holdings, deposits, quotes, the exchange rate and the current time, and returns the full result (per-holding figures, totals, allocation, stale and incomplete flags). It performs no I/O.

*Why:* Every numeric scenario in the `portfolio-valuation` and `fixed-deposits` specs becomes a direct unit test with fixed inputs, with no network or database in the way.

Fixed deposit maths: for compounding deposits, `value = principal * (1 + rate/n)^(n * t)` where `n` is compounding periods per year and `t` is years elapsed on an actual/365 basis, capped at the maturity date. Paid-out deposits stay at principal.

### 9. Supplementary price sources

Decided from the connection test:

- **Mutual fund NAVs:** taken from Kite's mutual fund holdings. The AMFI file is not needed.
- **Previous NAV for the day's change:** Kite gives only the latest NAV, so the tracker keeps its own. When a fetched NAV differs from the stored one, the stored value becomes the previous NAV. Until a fund's NAV has been seen to change once, that fund has no previous value and is left out of the day's change, which is then flagged incomplete as the spec requires.
- **USD/INR:** a small chain behind one adapter. First, the live rate Tickertape states in the note on `pf_portfolio_value_summary_read`, parsed and accepted only if it is a number between 50 and 200. If that is missing or fails the check, a free public daily rate (`https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR`). If both fail, the last stored rate, marked stale.

*Why a chain:* the Tickertape figure is live and is the rate the user sees in their Tickertape app, but it lives in prose and could be reworded at any time. The public rate is structured and stable but updates only once a day.

### 10. Snapshots written by the valuation loop

After each valuation that is complete and based on live sources, the day's snapshot row is upserted, keyed by the India-time date. There is no separate end-of-day job.

*Why:* A local app may not be running at any particular time, so a scheduled close-of-day job would often not fire. Upserting on every good valuation means the last one of the day wins, whenever that was.

## Risks / Trade-offs

- **A server rejects an unknown client at registration** → The connection test is the first task and gates everything else. If Kite refuses, switch its adapter to the Kite Connect Personal API. If Tickertape refuses, fall back to manual entry of US ETFs with a public quote source.
- **Polling is throttled or against the provider's terms** → One-minute interval only while the dashboard is open, backoff on rate-limit signals, and the interval is a single configuration value. Check each provider's terms during the connection test.
- **Kite needs a fresh login about once a week** (no refresh token) → Accepted. The dashboard shows a clear sign-in prompt and keeps the last holdings visible, marked stale.
- **MCP tool names or result shapes change without notice** → Each adapter validates results against a schema and reports a sync failure instead of storing malformed data. Recorded sample responses back the adapter tests.
- **The exchange rate is not offered as data by either server** → The chain in decision 9.
- **Non-empty holdings shapes are unconfirmed** → Adapters validate every result and fail the sync on a mismatch instead of storing bad data; task 9.1 confirms against live holdings.
- **History has gaps and no backfill** → Accepted and specified. The chart draws gaps honestly.
- **Tokens in a plain file** → Mode `600`, outside the repo, read-only scopes. Keychain is a later hardening step.
- **Equity/debt class for funds may be wrong by default** → The user can override per holding, and overrides survive syncs.

## Open Questions

- Whether US ETF prices from Tickertape are live or delayed. This affects only how fresh the US figures are, not the design.
- Whether either provider publishes limits or terms for non-assistant clients. To be checked during the connection test; the polling interval is configurable either way.
