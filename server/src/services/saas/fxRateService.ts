export const TRACKED_FX_CURRENCIES = ['USD', 'EUR', 'GBP', 'AED'] as const;
export type TrackedFxCurrency = (typeof TRACKED_FX_CURRENCIES)[number];

export interface FxRateView {
  currency: TrackedFxCurrency;
  rateFromInr: number;
  source: 'LIVE_API' | 'ADMIN_SET';
  fetchedAt: string;
  expiresAt: string;
  stale: boolean;
}

export function convertInrWithRate(amountInr: number, rateFromInr: number): number {
  if (!Number.isFinite(amountInr) || !Number.isFinite(rateFromInr) || rateFromInr <= 0) {
    return 0;
  }
  return Math.round(amountInr * rateFromInr * 100) / 100;
}

export function formatFxRows(rows: Array<Record<string, any>>, nowMs: number = Date.now()) {
  const rates: Record<string, FxRateView> = {};
  let latestFetchedAt: string | null = null;
  for (const r of rows || []) {
    const cur = String(r.targetCurrency || '').toUpperCase();
    const val = Number(r.rateFromInr);
    if (!Number.isFinite(val) || val <= 0) continue;
    const fetchedAt = r.fetchedAt ? new Date(r.fetchedAt).toISOString() : new Date(nowMs).toISOString();
    const expiresAt = r.expiresAt ? new Date(r.expiresAt).toISOString() : fetchedAt;
    if (!latestFetchedAt || fetchedAt > latestFetchedAt) latestFetchedAt = fetchedAt;
    rates[cur] = {
      currency: cur as TrackedFxCurrency,
      rateFromInr: val,
      source: r.source === 'ADMIN_SET' ? 'ADMIN_SET' : 'LIVE_API',
      fetchedAt,
      expiresAt,
      stale: new Date(expiresAt).getTime() < nowMs,
    };
  }
  return {
    baseCurrency: 'INR',
    available: Object.keys(rates).length > 0,
    updatedAt: latestFetchedAt,
    rates,
  };
}

/**
 * Fetches fresh INR base rates from upstream open FX API (fails honestly with null on error or in tests).
 */
export async function fetchUpstreamInrRates(): Promise<Record<TrackedFxCurrency, number> | null> {
  if (process.env.NODE_ENV === 'test' || process.env.E2E_TEST === 'true') {
    return null;
  }
  try {
    const res = await fetch('https://open.er-api.com/v6/latest/INR', {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { result?: string; rates?: Record<string, number> };
    if (json?.result !== 'success' || !json.rates) return null;

    const extracted: Partial<Record<TrackedFxCurrency, number>> = {};
    for (const cur of TRACKED_FX_CURRENCIES) {
      const val = Number(json.rates[cur]);
      if (Number.isFinite(val) && val > 0 && val < 10) {
        extracted[cur] = val;
      }
    }
    return Object.keys(extracted).length > 0 ? (extracted as Record<TrackedFxCurrency, number>) : null;
  } catch {
    return null;
  }
}
