# Proposal

## Why

My investments are spread across Zerodha (Indian stocks, ETFs and mutual funds), INDmoney (US ETFs) and bank fixed deposits, and no single place shows what they are worth together. Both Zerodha and INDmoney now publish MCP servers that expose holdings and prices, which makes it possible to build a personal tracker that stays current without typing holdings in by hand.

## What Changes

- Add a standalone dashboard app that runs locally on one Mac for a single user. No AI model or assistant is involved at any point; the app is a plain program.
- Sync Indian stock, ETF and mutual fund holdings and prices from Zerodha's hosted Kite MCP server (`https://mcp.kite.trade/mcp`), with the app acting as the MCP client.
- Sync US ETF holdings and prices from INDmoney's MCP server (`https://mcp.indmoney.com/mcp`), with the app acting as the MCP client.
- Sign in to each server through its standard OAuth browser login. The app registers itself as a client and stores the resulting tokens on the local machine only.
- Keep both connections strictly read-only. The app never places, changes or cancels an order. For INDmoney it requests only the `portfolio:read` and `market:read` scopes and never `insights:write`, and for both servers it calls only an explicit allowlist of read tools.
- Record bank fixed deposits by manual entry (principal, rate, start date, maturity date, compounding) and value them locally: at principal until maturity, then at maturity value. FDs are the only manual input.
- Value everything in rupees, converting US ETFs at the current USD/INR rate.
- Show these views:
  - net worth total with the day's change
  - holdings table with profit and loss per holding
  - allocation split by asset class, India versus US, and equity versus debt
  - FD list with current value, maturity value and maturity dates
  - net worth over time, as a chart
- Store one valuation snapshot per day so the net-worth-over-time chart builds up from the first day of use.
- Refresh market prices on a timer while the dashboard is open.

### Assumptions to confirm

These are proposed defaults that have not been explicitly agreed. The design should confirm or revise them.

- Prices refresh about once a minute (near-live), not tick by tick.
- The USD/INR rate comes from a free public source, since neither MCP server gives one.
- Mutual fund NAVs come from AMFI's published files, matched by ISIN. Kite MCP returns NAVs too, but undated and sometimes days old.

### Risks to prove first

These were not verifiable without logging in, so the first implementation task is a connection test against both servers.

- Whether each server accepts registration from an unknown client. The published OAuth metadata says both do, but nothing was registered to prove it.
- The exact tool lists, including whether Kite MCP returns Coin mutual fund holdings.
- Whether either server throttles or disallows timed polling by a non-assistant client. Neither publishes rate limits.
- How often re-login is needed. INDmoney advertises refresh tokens; Kite does not, so a daily login is likely.

Because of these, access to each server sits behind an adapter, so a source can be replaced (for example with the Kite Connect Personal API plus a public quote source) without changing the rest of the app.

### Out of scope

- XIRR and other time-weighted returns
- Dividends, tax lots and capital gains reporting
- Importing transaction history (tradebooks, contract notes)
- Placing or managing orders of any kind
- Hosting on the web, access from a phone, or more than one user
- Asset types beyond those listed (gold, EPF/PPF, crypto, property, loans)

## Capabilities

### New Capabilities

- `broker-sync`: Connecting to the Zerodha and INDmoney MCP servers as a read-only client, including sign-in, token storage, fetching holdings, and behaviour when a session expires or a source is unavailable.
- `fixed-deposits`: Recording bank fixed deposits by hand and valuing them at principal until maturity, then at maturity value.
- `portfolio-valuation`: Pricing every holding in rupees from current prices, NAVs and the USD/INR rate, and deriving net worth, day change, profit and loss, and allocation.
- `valuation-history`: Capturing one valuation snapshot per day and serving net worth over time.
- `portfolio-dashboard`: The local dashboard views, how often they refresh, and how stale or missing data is shown.

### Modified Capabilities

None. The project has no existing specs.

## Impact

- **Code**: Greenfield. The repository currently holds only a `README.md`, so this change introduces the whole application: a local backend, a browser dashboard and a SQLite database file.
- **External systems**: Zerodha Kite MCP and INDmoney MCP (both over OAuth), AMFI's public NAV files, and a public USD/INR source.
- **Dependencies**: An MCP client SDK, an OAuth/PKCE flow, SQLite, and a charting library. The language and framework are decided in the design.
- **Security**: OAuth tokens for a live brokerage account and a full record of personal net worth are stored on the local machine. They must stay out of git and must never be sent anywhere except the server that issued them.
- **Regular use**: A browser login to Zerodha is needed about once a week, when its token expires. INDmoney renews itself. (Measured in the connection test; the earlier estimate was daily.)
