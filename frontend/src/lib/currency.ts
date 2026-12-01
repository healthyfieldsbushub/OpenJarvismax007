// South African Rand (ZAR) currency utilities used across dashboards, cost comparisons, and ledgers.

export const APP_CURRENCY = 'ZAR';
export const APP_LOCALE = 'en-ZA';
export const USD_TO_ZAR_RATE = 18.5;

export function usdToZar(amountUsd: number): number {
  return (Number.isFinite(amountUsd) ? amountUsd : 0) * USD_TO_ZAR_RATE;
}

export function formatZar(amountZar: number, options?: { minDecimals?: number; maxDecimals?: number }): string {
  const safe = Number.isFinite(amountZar) ? amountZar : 0;
  const minDecimals = options?.minDecimals ?? (Math.abs(safe) > 0 && Math.abs(safe) < 0.05 ? 4 : 2);
  const maxDecimals = options?.maxDecimals ?? Math.max(minDecimals, 2);

  try {
    return new Intl.NumberFormat(APP_LOCALE, {
      style: 'currency',
      currency: APP_CURRENCY,
      minimumFractionDigits: minDecimals,
      maximumFractionDigits: maxDecimals,
    }).format(safe);
  } catch {
    return `R ${safe.toFixed(maxDecimals)}`;
  }
}

export function formatUsdAsZar(amountUsd: number, options?: { minDecimals?: number; maxDecimals?: number }): string {
  return formatZar(usdToZar(amountUsd), options);
}
