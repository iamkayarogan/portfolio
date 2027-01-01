# Portfolio Tracker

A personal dashboard that shows what your investments are worth in one place:

- Indian stocks, ETFs and mutual funds held at **Zerodha**
- Indian stocks and ETFs held at **Groww**
- US ETFs held at **INDmoney**
- Bank **fixed deposits**, entered by hand

It runs on your own Mac, for one person. It only ever reads from your
accounts: it cannot place, change or cancel an order. No AI model is involved;
the app talks to Zerodha's, Groww's and INDmoney's MCP servers directly.

## Running it

Requires Node 22 or later.

```sh
npm install
npm run build
npm start
```

Then open <http://127.0.0.1:4700>. The dashboard is reachable only from this
machine and has no login of its own.

Keep the port at 4700. Zerodha and INDmoney record the sign-in return address
`http://127.0.0.1:4700/auth/<source>/callback` when you first connect, so
changing the port (the `PORT` variable) means connecting them again.

## Connecting your accounts

On first run the dashboard offers **Connect Zerodha**, **Connect
INDmoney** and **Connect Groww**. Each opens that provider's own sign-in page in your browser. You
type your password there, never into the tracker. When you finish, you are
sent back to the dashboard and your holdings appear.

You can connect any of them, or none. Fixed deposits work without any account.

- **Zerodha** signs you out about once a week. The dashboard then shows
  "Needs sign-in" with a **Sign in to Zerodha** button, and keeps showing your
  last synced holdings, marked stale, until you do.
- **INDmoney** renews itself, so you normally sign in once. The tracker asks
  INDmoney only for permission to read your portfolio and market data, never to
  write anything. It reads only your US holdings there: funds and shares that
  INDmoney shows from other brokers are left out, so nothing is counted twice.

- **Groww** signs you out every morning at about 6, so expect to sign in once a
  day to see fresh figures. Until you do, its last synced holdings are shown,
  marked stale, and no net-worth point is recorded for the day unless the Groww
  account was empty. Groww's server does not offer mutual funds, so funds held
  there are not shown. Its sign-in page also lists permission to place orders,
  because Groww has no read-only choice; the tracker refuses every call except
  reading holdings and prices.

Groww returns you only to port 52155 on this computer. The tracker listens there
just while you sign in. If Cursor, VS Code or another Groww tool is using that
port, close it and try again.

If a sign-in is closed or refused, nothing changes and you can try again.

**Disconnect** on an account removes its saved sign-in and its holdings from
the tracker. Your recorded net-worth history is kept.

## What you see

- **Net worth**, the day's change, and total profit or loss, in rupees, beside
  every view
- **Net worth over time**, one point for each day the tracker ran
- **Allocation** by asset type, India versus US, and equity versus debt
- **Holdings** with price, value and profit or loss; sortable and filterable.
  The four figures at the top and the total row cover only the holdings listed,
  so the Mutual funds tab can be checked against Kite.
  For ETFs and funds you can set the class (equity, debt, other) yourself
- **Fixed deposits** with today's value, maturity date and maturity value. A
  deposit counts at its principal until its maturity date and at its maturity
  value from then on, so interest is not shown as profit before it is paid

Prices refresh about once a minute while the dashboard is open, and stop when
you close it. **Refresh now** forces an update. Anything based on old data is
marked "Stale"; a total that leaves something out is marked "Incomplete" and
says what is missing.

Mutual fund NAVs come from AMFI, which publishes them once a day in the
evening. A fund's day change is the move between its two latest NAVs, and the
table shows both dates.

US holdings are converted at the latest daily USD/INR reference rate, shown under
your net worth, so the rupee value can differ slightly from INDmoney's own.
Their profit or loss is measured from the rupees you paid, so it includes changes
in the exchange rate since you bought.

## Where your data lives

Nothing personal is stored in this folder. The tracker keeps its files in

```
~/Library/Application Support/portfolio-tracker/
  tracker.db         holdings, deposits, prices, history
  credentials.json   saved sign-ins
```

both readable only by your user account. To back up your deposits and history,
copy `tracker.db`. To start completely fresh, delete the folder.

## Development

```sh
npm run dev     # server on 4700 and the dashboard with live reload on 5173
npm test        # all tests
npm run connection-test -- kite         # check the Zerodha MCP connection
npm run connection-test -- indmoney     # check the INDmoney MCP connection
npm run connection-test -- groww        # check the Groww MCP connection
```

Sign in through <http://127.0.0.1:4700> even in development: the return
address after sign-in is on that port.

To check the layout at several window widths:

```sh
npm run build && npm run screenshots
```

This runs a second copy of the tracker on port 4712 against made-up data in a
temporary directory (never your own), saves a screenshot of every view at 320,
480, 768, 1280 and 1440px wide in `dist/shots/`, and fails if a page is wider
than its window, a control is under 32px tall, or the summary and first rows do
not fit one laptop screen. Give widths to check only those, for example
`npm run screenshots -- 320 480`; runs for different widths can go side by side.
It needs Chrome, Chromium, Brave or Edge installed.

The plan, design and specs for this app are in `openspec/`.
