# Portfolio Tracker

A personal dashboard that shows what your investments are worth in one place:

- Indian stocks, ETFs and mutual funds held at **Zerodha**
- US ETFs held at **Tickertape**
- Bank **fixed deposits**, entered by hand

It runs on your own Mac, for one person. It only ever reads from your
accounts: it cannot place, change or cancel an order. No AI model is involved;
the app talks to Zerodha's and Tickertape's MCP servers directly.

## Running it

Requires Node 22 or later.

```sh
npm install
npm run build
npm start
```

Then open <http://127.0.0.1:4700>. The dashboard is reachable only from this
machine and has no login of its own.

Keep the port at 4700. Each provider records the sign-in return address
`http://127.0.0.1:4700/auth/<source>/callback` when you first connect, so
changing the port (the `PORT` variable) means connecting both accounts again.

## Connecting your accounts

On first run the dashboard offers **Connect Zerodha** and **Connect
Tickertape**. Each opens that provider's own sign-in page in your browser. You
type your password there, never into the tracker. When you finish, you are
sent back to the dashboard and your holdings appear.

You can connect one, both or neither. Fixed deposits work without any account.

- **Zerodha** signs you out about once a week. The dashboard then shows
  "Needs sign-in" with a **Sign in to Zerodha** button, and keeps showing your
  last synced holdings, marked stale, until you do.
- **Tickertape** renews itself, so you normally sign in once. The tracker asks
  Tickertape only for permission to read your portfolio and market data, never
  to trade.

If a sign-in is closed or refused, nothing changes and you can try again.

**Disconnect** on an account removes its saved sign-in and its holdings from
the tracker. Your recorded net-worth history is kept.

## What you see

- **Net worth**, the day's change, and total profit or loss, in rupees
- **Net worth over time**, one point for each day the tracker ran
- **Allocation** by asset type, India versus US, and equity versus debt
- **Holdings** with price, value and profit or loss; sortable and filterable.
  For ETFs and funds you can set the class (equity, debt, other) yourself
- **Fixed deposits** with today's value, maturity date and maturity value

Prices refresh about once a minute while the dashboard is open, and stop when
you close it. **Refresh now** forces an update. Anything based on old data is
marked "Stale"; a total that leaves something out is marked "Incomplete" and
says what is missing.

US holdings are converted at the current USD/INR rate, shown at the top right.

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
npm run connection-test -- tickertape   # check the Tickertape MCP connection
```

Sign in through <http://127.0.0.1:4700> even in development: the return
address after sign-in is on that port.

The plan, design and specs for this app are in `openspec/`.
