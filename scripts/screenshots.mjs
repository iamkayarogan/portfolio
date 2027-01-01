// Layout check: runs the built tracker on a spare port against made-up data in
// a throwaway directory, screenshots every view at several window widths, and
// fails if a page is wider than its window, a control is too short, or the
// summary and first rows do not fit one laptop screen.
//
// It never touches the real data directory.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'dist', 'shots');
const SERVER = join(ROOT, 'dist', 'server', 'main.js');
const ALL_WIDTHS = [320, 480, 768, 1280, 1440];
// Widths named on the command line run on their own ports, so several runs can go side by side.
const asked = process.argv.slice(2).map(Number);
const WIDTHS = asked.length ? asked : ALL_WIDTHS;
const LANE = ALL_WIDTHS.indexOf(WIDTHS[0]);
const PORT = 4712 + LANE;
const DEBUG_PORT = 9334 + LANE;
const HEIGHT = 900;
const TABS = ['Holdings', 'Allocation', 'Fixed deposits', 'History', 'Accounts'];
const MIN_CONTROL = 32;
const BROWSERS = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (message) => {
  console.error(message);
  process.exitCode = 1;
};

function seed(dir) {
  const db = new Database(join(dir, 'tracker.db'));
  const now = new Date().toISOString();
  const holding = db.prepare('INSERT INTO holdings (source, instrument_key, name, asset_type, quantity, average_price, currency, class_hint, invested_inr) VALUES (?,?,?,?,?,?,?,?,?)');
  const quote = db.prepare(
    'INSERT INTO quotes (instrument_key, source, price, previous_close, currency, fetched_at, nav_date, previous_nav_date) VALUES (?,?,?,?,?,?,?,?)',
  );
  const iso = (offsetDays) => new Date(Date.now() + offsetDays * 864e5).toISOString().slice(0, 10);
  const rows = [
    ['kite', 'NSE:SAMPLECO', 'SAMPLECO', 'in_stock', 40, 1500, 'INR', null, 1688, 1671],
    ['kite', 'NSE:INDEXETF', 'INDEXETF', 'in_etf', 600, 240, 'INR', null, 226, 227.3],
    ['kite', 'NSE:GOLDETF', 'GOLDETF', 'in_etf', 300, 58, 'INR', 'other', 71.2, 70.6],
    ['kite', 'MF:INF000A00001', 'Sample Flexi Cap Fund - Direct Plan - Growth Option', 'mutual_fund', 210.5, 1480, 'INR', null, 1925.4, 1911],
    ['kite', 'MF:INF000A00002', 'Sample Liquid Fund - Direct Plan', 'mutual_fund', 95, 3900, 'INR', 'debt', 4102, 4101.2],
    ['indmoney', 'US:QQQ', 'Sample Nasdaq 100 ETF', 'us_etf', 6.5, 590, 'USD', null, 669.2, 674.7, 345150],
    ['indmoney', 'US:VOO', 'Sample S&P 500 ETF', 'us_etf', 4, 610, 'USD', null, 671.2, 676.9, 234240],
  ];
  for (const r of rows) {
    holding.run(...r.slice(0, 8), r[10] ?? null);
    const fund = r[3] === 'mutual_fund';
    quote.run(r[1], fund ? 'amfi' : r[0], r[8], r[9], r[6], now, fund ? iso(-1) : null, fund ? iso(-2) : null);
  }
  quote.run('FX:USDINR', 'fx', 93.57, null, 'INR', now, null, null);
  db.prepare("INSERT INTO source_status VALUES ('kite','connected',?,null)").run(now);
  db.prepare("INSERT INTO source_status VALUES ('indmoney','needs_sign_in',?,'Sign-in required')").run(now);
  const fd = db.prepare(
    'INSERT INTO fixed_deposits (bank,label,principal,rate_pct,start_date,maturity_date,interest_type) VALUES (?,?,?,?,?,?,?)',
  );
  fd.run('Sample Bank', 'Emergency fund', 300000, 7.25, iso(-345), iso(20), 'quarterly');
  fd.run('Other Bank With A Rather Long Name', null, 150000, 6.9, iso(-500), iso(600), 'payout');
  const snap = db.prepare("INSERT INTO snapshots VALUES (?,?,?,'{}')");
  let value = 1650000;
  for (let i = 75; i >= 1; i--) {
    if (i % 9 === 4 || i % 9 === 5) continue;
    value *= 1 + (Math.sin(i * 1.7) + 0.25) / 160;
    snap.run(iso(-i), Math.round(value), 1500000);
  }
  db.close();
}

// Runs in the page: what the layout rules are checked against.
const MEASURE = `(() => {
  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const short = [...document.querySelectorAll('button, a.button, a.link-action, select, input')]
    .filter(visible)
    .map((el) => ({ h: Math.round(el.getBoundingClientRect().height * 10) / 10, what: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40) }))
    .filter((c) => c.h < ${MIN_CONTROL});
  const rows = [...document.querySelectorAll('[data-testid="holding-row"]')];
  return {
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    fullHeight: document.documentElement.scrollHeight,
    short,
    netWorthBottom: document.querySelector('[data-testid="net-worth"]')?.getBoundingClientRect().bottom ?? null,
    tabsBottom: document.querySelector('[role="tablist"]')?.getBoundingClientRect().bottom ?? null,
    secondRowBottom: rows[1]?.getBoundingClientRect().bottom ?? null,
    graphicShown: !!document.querySelector('.hero-graphic') && visible(document.querySelector('.hero-graphic')),
  };
})()`;

async function main() {
  if (LANE < 0 || WIDTHS.some((w) => !ALL_WIDTHS.includes(w))) return fail(`Widths must be from ${ALL_WIDTHS.join(', ')}.`);
  if (!existsSync(SERVER)) return fail('Build first: npm run build');
  const browserPath = BROWSERS.find(existsSync);
  if (!browserPath) return fail('No Chromium-based browser found (looked for Chrome, Chromium, Brave, Edge).');

  const dataDir = mkdtempSync(join(tmpdir(), 'pt-shots-'));
  const real = join(homedir(), 'Library', 'Application Support', 'portfolio-tracker');
  if (!realpathSync(dataDir).startsWith(realpathSync(tmpdir())) || (existsSync(real) && realpathSync(dataDir) === realpathSync(real))) {
    return fail(`Refusing to run: ${dataDir} is not a throwaway directory.`);
  }
  const profile = mkdtempSync(join(tmpdir(), 'pt-shots-profile-'));
  mkdirSync(OUT, { recursive: true });

  const server = spawn(process.execPath, [SERVER], {
    env: { ...process.env, PORTFOLIO_TRACKER_DATA_DIR: dataDir, PORT: String(PORT) },
    stdio: 'ignore',
  });
  const browser = spawn(
    browserPath,
    ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-proxy-server', '--no-first-run',
      `--remote-debugging-port=${DEBUG_PORT}`, `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: 'ignore' },
  );

  const problems = [];
  try {
    let target;
    for (let i = 0; i < 60 && !target; i++) {
      await sleep(250);
      try {
        target = (await (await fetch(`http://127.0.0.1:${DEBUG_PORT}/json`)).json()).find((t) => t.type === 'page');
      } catch {}
    }
    if (!target) throw new Error('The browser did not start.');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    let id = 0;
    const pending = new Map();
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m.result);
        pending.delete(m.id);
      }
    };
    const send = (method, params = {}) =>
      new Promise((r) => {
        pending.set(++id, r);
        ws.send(JSON.stringify({ id, method, params }));
      });
    const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.value;
    const url = `http://127.0.0.1:${PORT}/`;

    const shoot = async (name, width, { checkFold = false } = {}) => {
      const m = await evaluate(MEASURE);
      if (m.scrollWidth > m.innerWidth) problems.push(`${name}: page is ${m.scrollWidth}px wide in a ${m.innerWidth}px window`);
      for (const c of m.short) problems.push(`${name}: control "${c.what}" is ${c.h}px tall (minimum ${MIN_CONTROL}px)`);
      if (width < 900 && m.graphicShown) problems.push(`${name}: the hero graphic is shown below 900px`);
      if (checkFold) {
        for (const [what, bottom] of [['net worth', m.netWorthBottom], ['the tabs', m.tabsBottom], ['the second holding', m.secondRowBottom]]) {
          if (bottom === null || bottom > HEIGHT) problems.push(`${name}: ${what} is not visible without scrolling (bottom at ${bottom === null ? 'n/a' : Math.round(bottom)}px of ${HEIGHT}px)`);
        }
      }
      const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height: Math.min(m.fullHeight, 4000), scale: 1 },
      });
      writeFileSync(join(OUT, `${name}.png`), Buffer.from(data, 'base64'));
    };

    // First run: nothing connected, no deposits.
    for (const width of WIDTHS) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url });
      await sleep(1500);
      await shoot(`first-run-${width}`, width);
    }

    seed(dataDir);

    for (const width of WIDTHS) {
      await send('Emulation.setDeviceMetricsOverride', { width, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
      await send('Page.navigate', { url });
      await sleep(1800);
      for (const tab of TABS) {
        const found = await evaluate(
          `(() => { const b = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.trim() === ${JSON.stringify(tab)}); b?.click(); return !!b; })()`,
        );
        if (!found) {
          problems.push(`${width}px: no "${tab}" tab found`);
          continue;
        }
        await sleep(900);
        await shoot(`${tab.toLowerCase().replace(/ /g, '-')}-${width}`, width, { checkFold: tab === 'Holdings' && width === 1440 });
      }
    }
    ws.close();
  } finally {
    browser.kill();
    server.kill();
    await sleep(500);
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(profile, { recursive: true, force: true });
  }

  if (problems.length) {
    console.error(`${problems.length} layout problem(s):`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exitCode = 1;
  } else {
    console.log(`Layout OK at ${WIDTHS.join(', ')}px. Screenshots saved in dist/shots/.`);
  }
}

main().catch((err) => fail(err instanceof Error ? err.message : String(err)));
