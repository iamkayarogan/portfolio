import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { fetchFundNavs, parseNavFile, type FundNav } from '../src/amfi.js';

const file = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', `${name}.txt`), 'utf8');
const LATEST = file('amfi-latest');
const HISTORY = file('amfi-history');

const GROWTH = 'INF846K01WO1';
const PAYOUT = 'INF109KC1Q07';
const REINVEST = 'INF109KC1P99'; // same scheme as PAYOUT, second ISIN column
const NOTHING = new Map<string, FundNav>();

function fakeAmfi(over: { latest?: string; history?: string | Error } = {}) {
  const urls: string[] = [];
  const fetchFn = (async (url: string) => {
    urls.push(url);
    const body = url.includes('NAVAll') ? (over.latest ?? LATEST) : (over.history ?? HISTORY);
    if (body instanceof Error) throw body;
    return new Response(body);
  }) as unknown as typeof fetch;
  return { urls, fetchFn };
}

describe('fund NAVs from AMFI', () => {
  test('gives the latest NAV and the one published before it, with dates', async () => {
    const { navs, historyError } = await fetchFundNavs([GROWTH], NOTHING, fakeAmfi().fetchFn);
    expect(historyError).toBeNull();
    expect(navs.get(GROWTH)).toEqual({ nav: 31.1766, date: '2026-12-30', previousNav: 31.3614, previousDate: '2026-12-29' });
  });

  test('the previous NAV skips days with none, such as weekends and holidays', async () => {
    const latest = LATEST.replaceAll('30-Dec-2026', '28-Dec-2026');
    const { navs } = await fetchFundNavs([GROWTH], NOTHING, fakeAmfi({ latest }).fetchFn);
    expect(navs.get(GROWTH)).toMatchObject({ date: '2026-12-28', previousNav: 31.4089, previousDate: '2026-12-24' });
  });

  test('either of a scheme\'s two ISINs finds it', async () => {
    const { navs } = await fetchFundNavs([PAYOUT, REINVEST], NOTHING, fakeAmfi().fetchFn);
    expect(navs.get(PAYOUT)!.nav).toBeGreaterThan(0);
    expect(navs.get(REINVEST)).toEqual(navs.get(PAYOUT));
  });

  test('an unlisted fund and one with a zero NAV are left out', async () => {
    const { navs } = await fetchFundNavs(['INF000A00001', 'INF789F1ARG8'], NOTHING, fakeAmfi().fetchFn);
    expect(navs.size).toBe(0);
  });

  test('the large history file is fetched only when a NAV is new, for a short window', async () => {
    const first = fakeAmfi();
    const { navs } = await fetchFundNavs([GROWTH], NOTHING, first.fetchFn);
    expect(first.urls).toHaveLength(2);
    expect(first.urls[1]).toMatch(/\?frmdt=20-Dec-2026&todt=30-Dec-2026$/);

    const second = fakeAmfi();
    expect((await fetchFundNavs([GROWTH], navs, second.fetchFn)).navs).toEqual(navs);
    expect(second.urls).toHaveLength(1);

    const older = new Map([[GROWTH, { ...navs.get(GROWTH)!, date: '2026-12-29' }]]);
    const third = fakeAmfi();
    await fetchFundNavs([GROWTH], older, third.fetchFn);
    expect(third.urls).toHaveLength(2);
  });

  test('requests never say which funds are held', async () => {
    const { urls, fetchFn } = fakeAmfi();
    await fetchFundNavs([GROWTH], NOTHING, fetchFn);
    expect(urls.join()).not.toContain(GROWTH);
  });

  test('if the history fails, the latest NAV still counts and no previous one is guessed', async () => {
    const older = new Map([[GROWTH, { nav: 31, date: '2026-12-24', previousNav: 30, previousDate: '2026-12-23' }]]);
    const result = await fetchFundNavs([GROWTH], older, fakeAmfi({ history: new Error('timeout') }).fetchFn);
    expect(result.historyError).toBe('timeout');
    expect(result.navs.get(GROWTH)).toEqual({ nav: 31.1766, date: '2026-12-30', previousNav: null, previousDate: null });
  });

  test('an error page or a changed layout is refused', () => {
    expect(() => parseNavFile('<html>Down for maintenance</html>', new Set([GROWTH]))).toThrow(/unexpected columns/);
  });
});
