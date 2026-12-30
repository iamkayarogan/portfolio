const rupees0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const rupees2 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dollars2 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const quantity = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 4 });

/** Whole rupees in Indian grouping: ₹10,00,000. */
export const inr = (value: number): string => rupees0.format(Math.round(value));
/** Rupees and paise, for unit prices. */
export const inrPrice = (value: number): string => rupees2.format(value);
export const usdPrice = (value: number): string => dollars2.format(value);
export const qty = (value: number): string => quantity.format(value);

export type Direction = 'up' | 'down' | 'flat';

export const direction = (value: number): Direction => (value > 0 ? 'up' : value < 0 ? 'down' : 'flat');

const ARROW: Record<Direction, string> = { up: '▲', down: '▼', flat: '' };
const SIGN: Record<Direction, string> = { up: '+', down: '−', flat: '' };

/** A rupee change with an arrow and a sign, so direction never rests on colour alone. */
export function signedInr(value: number): string {
  const d = direction(Math.round(value));
  return `${ARROW[d]} ${SIGN[d]}${inr(Math.abs(value))}`.trim();
}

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
/** An ISO timestamp as a local date and time. */
export const when = (iso: string | null): string => (iso ? timeFmt.format(new Date(iso)) : 'never');
