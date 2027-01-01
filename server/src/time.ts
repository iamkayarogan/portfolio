const DAY_MS = 86_400_000;

/** Calendar date in India, as YYYY-MM-DD. */
export function istDate(now: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

/** Whole days from one YYYY-MM-DD date to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function isValidDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function localParts(now: Date, timeZone: string): { weekday: string; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return { weekday: get('weekday'), minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

export type Market = 'IN' | 'US';

/** Regular trading hours on weekdays. Exchange holidays are not modelled. */
export function isMarketOpen(market: Market, now: Date): boolean {
  const { weekday, minutes } =
    market === 'IN' ? localParts(now, 'Asia/Kolkata') : localParts(now, 'America/New_York');
  if (weekday === 'Sat' || weekday === 'Sun') return false;
  return market === 'IN'
    ? minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30
    : minutes >= 9 * 60 + 30 && minutes <= 16 * 60;
}
