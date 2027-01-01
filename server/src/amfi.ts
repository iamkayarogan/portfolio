import { MalformedResponseError } from './sources/types.js';
import { addDays, isValidDate } from './time.js';

// Both files list every fund in India, so neither request says which are held.
const LATEST_URL = 'https://portal.amfiindia.com/spages/NAVAll.txt';
const HISTORY_URL = 'https://portal.amfiindia.com/DownloadNAVHistoryReport_Po.aspx';
/** How far back to look for the NAV before the latest. Covers a long holiday weekend. */
const HISTORY_DAYS = 10;

/** A fund's newest published NAV and the one published before it. */
export interface FundNav {
  nav: number;
  /** YYYY-MM-DD. */
  date: string;
  /** Both null when no earlier NAV was found. */
  previousNav: number | null;
  previousDate: string | null;
}

export interface FundNavs {
  /** By ISIN. Funds AMFI does not list are absent. */
  navs: Map<string, FundNav>;
  /** Set when previous NAVs were needed but could not be fetched. */
  historyError: string | null;
}

export type FetchFundNavs = (isins: string[], known: ReadonlyMap<string, FundNav>) => Promise<FundNavs>;

interface NavRow {
  isin: string;
  nav: number;
  date: string;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "30-Dec-2026" as "2026-12-30", or null. */
function isoDate(text: string): string | null {
  const [day = '', month = '', year = ''] = text.split('-');
  const date = `${year}-${String(MONTHS.indexOf(month) + 1).padStart(2, '0')}-${day.padStart(2, '0')}`;
  return isValidDate(date) ? date : null;
}

/** 2026-12-30 as "30-Dec-2026", the form AMFI's report address takes. */
function amfiDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}-${MONTHS[Number(month) - 1]}-${year}`;
}

/**
 * Rows for the wanted ISINs from either AMFI file. The two order their columns
 * differently, so columns are found by name.
 */
export function parseNavFile(text: string, wanted: ReadonlySet<string>): NavRow[] {
  const lines = text.split(/\r?\n/);
  const header = (lines[0] ?? '').split(';').map((c) => c.trim());
  const isinColumns = header.flatMap((name, i) => (name.startsWith('ISIN') ? [i] : []));
  const navColumn = header.indexOf('Net Asset Value');
  const dateColumn = header.indexOf('Date');
  if (isinColumns.length === 0 || navColumn < 0 || dateColumn < 0) {
    throw new MalformedResponseError('AMFI NAV file: unexpected columns');
  }

  const rows: NavRow[] = [];
  for (const line of lines.slice(1)) {
    const cells = line.split(';');
    if (cells.length !== header.length) continue; // blank lines and category headings
    const isins = isinColumns.map((i) => cells[i]!.trim()).filter((isin) => wanted.has(isin));
    if (isins.length === 0) continue;
    const nav = Number(cells[navColumn]!.trim()); // "N.A." becomes NaN
    const date = isoDate(cells[dateColumn]!.trim());
    if (!(nav > 0) || date === null) continue;
    for (const isin of isins) rows.push({ isin, nav, date });
  }
  return rows;
}

/** The newest row per ISIN, looking only at rows `accept` allows. */
function newest(rows: NavRow[], accept: (row: NavRow) => boolean = () => true): Map<string, NavRow> {
  const result = new Map<string, NavRow>();
  for (const row of rows) {
    const best = result.get(row.isin);
    if (accept(row) && (!best || row.date > best.date)) result.set(row.isin, row);
  }
  return result;
}

async function download(url: string, timeoutMs: number, fetchFn: typeof fetch): Promise<string> {
  const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`AMFI answered ${res.status}`);
  return res.text();
}

/**
 * Latest and previous NAVs from AMFI, matched by ISIN. The latest-NAV file is
 * small. The history report is several megabytes, so it is fetched only when
 * a fund has a NAV that `known` does not already pair with a previous one.
 */
export async function fetchFundNavs(
  isins: string[],
  known: ReadonlyMap<string, FundNav>,
  fetchFn: typeof fetch = fetch,
): Promise<FundNavs> {
  const wanted = new Set(isins);
  const navs = new Map<string, FundNav>();
  for (const [isin, row] of newest(parseNavFile(await download(LATEST_URL, 15_000, fetchFn), wanted))) {
    const old = known.get(isin);
    const same = old?.date === row.date;
    navs.set(isin, {
      nav: row.nav,
      date: row.date,
      previousNav: same ? old.previousNav : null,
      previousDate: same ? old.previousDate : null,
    });
  }

  const latestDate = [...navs.values()].map((n) => n.date).sort().at(-1);
  if (latestDate === undefined) return { navs, historyError: null };
  const from = addDays(latestDate, -HISTORY_DAYS);
  // A fund that stopped publishing before the window has nothing to find in it.
  const lacking = [...navs].filter(([, n]) => n.previousNav === null && n.date > from);
  if (lacking.length === 0) return { navs, historyError: null };

  try {
    const url = `${HISTORY_URL}?frmdt=${amfiDate(from)}&todt=${amfiDate(latestDate)}`;
    const rows = parseNavFile(await download(url, 45_000, fetchFn), new Set(lacking.map(([isin]) => isin)));
    for (const [isin, row] of newest(rows, (r) => r.date < navs.get(r.isin)!.date)) {
      navs.set(isin, { ...navs.get(isin)!, previousNav: row.nav, previousDate: row.date });
    }
    return { navs, historyError: null };
  } catch (err) {
    return { navs, historyError: err instanceof Error ? err.message : String(err) };
  }
}
