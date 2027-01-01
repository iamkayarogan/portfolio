const rupees0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const rupees2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dollars2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 });

/** Whole rupees in Indian grouping: ₹10,00,000. */
export const inr = (value: number): string => rupees0.format(Math.round(value));
export const usdPrice = (value: number): string => dollars2.format(value);
export const qty = (value: number): string => quantity.format(value);

/** A rupee amount split so the paise can be set smaller than the whole part. */
export function inrParts(value: number): { whole: string; decimals: string } {
  const text = rupees2.format(Math.abs(value));
  const at = text.lastIndexOf('.');
  return { whole: text.slice(0, at), decimals: text.slice(at + 1) };
}

const plain2 = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** A rupee amount without the rupee sign, for table columns: 2,998.78. */
export const amount = (value: number): string => plain2.format(value);
/** As `amount`, always signed: +82.07 or −17.08. */
export const signedAmount = (value: number): string => `${SIGN[direction(Math.round(value * 100))]}${plain2.format(Math.abs(value))}`;

export type Direction = 'up' | 'down' | 'flat';

export const direction = (value: number): Direction => (value > 0 ? 'up' : value < 0 ? 'down' : 'flat');

export const ARROW: Record<Direction, string> = { up: '▲', down: '▼', flat: '' };
export const SIGN: Record<Direction, string> = { up: '+', down: '−', flat: '' };

export function signedPct(value: number | null): string {
  if (value === null) return '';
  const d = direction(Number(value.toFixed(2)));
  return `${SIGN[d]}${Math.abs(value).toFixed(2)}%`;
}

export const pct = (value: number): string => `${value.toFixed(1)}%`;

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const timeFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** A YYYY-MM-DD date as "1 Jan 2026". */
export const day = (date: string): string => dateFmt.format(new Date(`${date}T00:00:00Z`));
const dayShortFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** A YYYY-MM-DD date as "1 Jan", for tight spaces. */
export const dayShort = (date: string): string => dayShortFmt.format(new Date(`${date}T00:00:00Z`));
/** An ISO timestamp as a local date and time. */
export const when = (iso: string | null): string => (iso ? timeFmt.format(new Date(iso)) : 'never');

/** How long ago an ISO timestamp was, in words. Older than a day falls back to the date and time. */
export function ago(iso: string, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  return when(iso);
}
