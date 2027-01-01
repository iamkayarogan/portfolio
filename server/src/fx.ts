const PUBLIC_RATE_URL = 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=INR';

export const isPlausibleUsdInr = (rate: unknown): rate is number =>
  typeof rate === 'number' && Number.isFinite(rate) && rate >= 50 && rate <= 200;

/** Daily USD/INR reference rate from a free public service. Null if unavailable. */
export async function fetchPublicUsdInr(fetchFn: typeof fetch = fetch): Promise<number | null> {
  try {
    const res = await fetchFn(PUBLIC_RATE_URL, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return null;
    const body = (await res.json()) as { rates?: { INR?: unknown } };
    return isPlausibleUsdInr(body.rates?.INR) ? body.rates.INR : null;
  } catch {
    return null;
  }
}
