# Fixtures

Sample MCP tool results used by the adapter tests. None contain account
identifiers, tokens or real position sizes.

Recorded from the live servers on 2026-12-31 by `scripts/connection-test.ts`,
which masks personal fields and scrambles quantities and values:

- `kite-holdings-empty.json` - `portfolio` mode=holdings with no demat holdings
- `kite-mf-holdings.json` - `mutual_funds` mode=holdings
- `kite-ohlc.json` - `market` mode=ohlc, including one unknown instrument
- `ind-us-holdings-empty.json` - `networth_holdings` asset_type=US_STOCK with no US holdings
- `ind-us-details.json` - `get_us_stocks_details`, including one unknown symbol

Recorded the same way from Groww on 2027-01-01:

- `groww-holdings-empty.json` - `get_equity_portfolio_holdings` with no holdings
- `groww-ltp-stocks.json`, `groww-ltp-etf.json` - `get_ltp` searched by ISIN. The
  numeric BSE symbols are scrambled

Cut from AMFI's public NAV files on 2026-12-31, unaltered apart from keeping
only a few funds and dates:

- `amfi-latest.txt` - `NAVAll.txt`
- `amfi-history.txt` - the NAV history report

Written by hand, because the accounts returned empty lists at recording time:

- `kite-holdings.json` - follows the Kite Connect holdings fields, which the
  MCP server passes through under `data`
- `ind-us-holdings.json` - the row fields seen live on the same tool's mutual fund
  rows, plus the dollar fields its description lists for US rows. A live US row
  on 2026-12-31 had exactly these fields
- `groww-holdings.json` - the columns `get_equity_portfolio_holdings` says it can
  return, with `trading_symbol` and `isin` as named in Groww's Trade API docs

The hand-written shapes must be re-checked against a live non-empty response
(task 9.1).
