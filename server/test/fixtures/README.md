# Fixtures

Sample MCP tool results used by the adapter tests. None contain account
identifiers, tokens or real position sizes.

Recorded from the live servers on 2026-12-31 by `scripts/connection-test.ts`,
which masks personal fields and scrambles quantities and values:

- `kite-holdings-empty.json` - `portfolio` mode=holdings with no demat holdings
- `kite-mf-holdings.json` - `mutual_funds` mode=holdings
- `kite-ohlc.json` - `market` mode=ohlc, including one unknown instrument
- `tt-holdings-status.json` - `pf_holdings_status_read`
- `tt-us-quotes.json` - `us_quotes_get_latest_batch_read` (CSV text)
- `tt-value-summary.json` - `pf_portfolio_value_summary_read` (source of the USD/INR note)

Written by hand, because the accounts returned empty lists at recording time:

- `kite-holdings.json` - follows the Kite Connect holdings fields, which the
  MCP server passes through under `data`
- `tt-useq-holdings.json` - follows the field list in the tool's description
- `tt-useq-performance.json` - follows the field list in the tool's description

The hand-written shapes must be re-checked against a live non-empty response
(task 9.1).
