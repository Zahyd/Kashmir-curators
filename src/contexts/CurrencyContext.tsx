import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import { API_BASE_URL } from '@/lib/api';

export type CurrencyCode = 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED';

export interface CurrencyConfig {
  code: CurrencyCode;
  symbol: string;
  label: string;
  flag: string;
  rateFromInr: number;
  locale: string;
}

// Display-only rates per INR supplied at deploy time or fetched live from /api/platform/fx/rates.
// Never quote stale example rates or use a converted amount as an order price.
const rates = import.meta.env;
const currencies: Record<CurrencyCode, CurrencyConfig> = {
  INR: {
    code: 'INR',
    symbol: '₹',
    label: 'Indian Rupee',
    flag: '🇮🇳',
    rateFromInr: 1,
    locale: 'en-IN',
  },
  USD: {
    code: 'USD',
    symbol: '$',
    label: 'US Dollar',
    flag: '🇺🇸',
    rateFromInr: Number(rates.VITE_USD_PER_INR),
    locale: 'en-US',
  },
  EUR: {
    code: 'EUR',
    symbol: '€',
    label: 'Euro',
    flag: '🇪🇺',
    rateFromInr: Number(rates.VITE_EUR_PER_INR),
    locale: 'en-IE',
  },
  GBP: {
    code: 'GBP',
    symbol: '£',
    label: 'British Pound',
    flag: '🇬🇧',
    rateFromInr: Number(rates.VITE_GBP_PER_INR),
    locale: 'en-GB',
  },
  AED: {
    code: 'AED',
    symbol: 'AED ',
    label: 'UAE Dirham',
    flag: '🇦🇪',
    rateFromInr: Number(rates.VITE_AED_PER_INR),
    locale: 'en-AE',
  },
};

export const SUPPORTED_CURRENCIES = Object.fromEntries(
  Object.entries(currencies).filter(([, value]) => Number.isFinite(value.rateFromInr) && value.rateFromInr > 0)
) as Record<CurrencyCode, CurrencyConfig>;

interface CurrencyContextValue {
  currency: CurrencyCode;
  config: CurrencyConfig;
  setCurrency: (code: CurrencyCode) => void;
  convertFromInr: (amountInInr: number) => number;
  formatPrice: (amountInInr: number, options?: { compact?: boolean; decimals?: number }) => string;
  ratesUpdatedAt: string | null;
  ratesSource: 'LIVE_API' | 'ADMIN_SET' | 'BUILD_TIME' | 'INR_ONLY';
}

const STORAGE_KEY = 'kc_preferred_currency';

const CurrencyContext = createContext<CurrencyContextValue | undefined>(undefined);

export function CurrencyProvider({ children }: { children: React.ReactNode }) {
  const [liveRates, setLiveRates] = useState<Record<string, number>>({});
  const [ratesUpdatedAt, setRatesUpdatedAt] = useState<string | null>(null);
  const [ratesSource, setRatesSource] = useState<'LIVE_API' | 'ADMIN_SET' | 'BUILD_TIME' | 'INR_ONLY'>(
    Object.keys(SUPPORTED_CURRENCIES).length > 1 ? 'BUILD_TIME' : 'INR_ONLY'
  );

  // Hydrate server-cached FX rates honestly on mount (never fabricates fallback rates)
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(`${API_BASE_URL}/platform/fx/rates`, { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          json: {
            available?: boolean;
            updatedAt?: string | null;
            rates?: Record<string, { rateFromInr?: number; source?: 'LIVE_API' | 'ADMIN_SET' }>;
          } | null
        ) => {
          if (!json?.available || !json.rates) return;
          const map: Record<string, number> = {};
          let src: 'LIVE_API' | 'ADMIN_SET' = 'LIVE_API';
          for (const [code, entry] of Object.entries(json.rates)) {
            const val = Number(entry?.rateFromInr);
            if (Number.isFinite(val) && val > 0) {
              map[code] = val;
              if (entry.source === 'ADMIN_SET') src = 'ADMIN_SET';
            }
          }
          if (Object.keys(map).length > 0) {
            setLiveRates(map);
            setRatesUpdatedAt(json.updatedAt || null);
            setRatesSource(src);
          }
        }
      )
      .catch(() => {
        // Stay on build-time or INR-only rates if FX API is unreachable
      });
    return () => ctrl.abort();
  }, []);

  const availableCurrencies = useMemo(() => {
    const merged: Partial<Record<CurrencyCode, CurrencyConfig>> = {};
    for (const [code, base] of Object.entries(currencies) as Array<[CurrencyCode, CurrencyConfig]>) {
      const effectiveRate = code === 'INR' ? 1 : (liveRates[code] ?? base.rateFromInr);
      if (Number.isFinite(effectiveRate) && effectiveRate > 0) {
        merged[code] = { ...base, rateFromInr: effectiveRate };
      }
    }
    return merged as Record<CurrencyCode, CurrencyConfig>;
  }, [liveRates]);

  const [currency, setCurrencyState] = useState<CurrencyCode>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY) as CurrencyCode | null;
      if (saved && Object.prototype.hasOwnProperty.call(SUPPORTED_CURRENCIES, saved)) {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return 'INR';
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, currency);
    } catch {
      // Ignore storage access errors
    }
  }, [currency]);

  const setCurrency = useCallback(
    (code: CurrencyCode) => {
      if (availableCurrencies[code]) {
        setCurrencyState(code);
      }
    },
    [availableCurrencies]
  );

  const config = availableCurrencies[currency] || currencies.INR;

  const convertFromInr = useCallback(
    (amountInInr: number) => {
      if (!Number.isFinite(amountInInr)) return 0;
      return amountInInr * config.rateFromInr;
    },
    [config.rateFromInr]
  );

  const formatPrice = useCallback(
    (amountInInr: number, options?: { compact?: boolean; decimals?: number }) => {
      const converted = convertFromInr(amountInInr);
      const decimals =
        options?.decimals !== undefined
          ? options.decimals
          : currency === 'INR'
          ? 0
          : converted < 10
          ? 2
          : 0;

      const formattedNumber = new Intl.NumberFormat(config.locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
        notation: options?.compact ? 'compact' : 'standard',
      }).format(decimals === 0 ? Math.round(converted) : converted);

      return `${currency === 'INR' ? '' : '≈ '}${config.symbol}${formattedNumber}`;
    },
    [config.locale, config.symbol, convertFromInr, currency]
  );

  return (
    <CurrencyContext.Provider
      value={{
        currency,
        config,
        setCurrency,
        convertFromInr,
        formatPrice,
        ratesUpdatedAt,
        ratesSource,
      }}
    >
      {children}
    </CurrencyContext.Provider>
  );
}

export function useCurrency() {
  const ctx = useContext(CurrencyContext);
  if (!ctx) {
    throw new Error('useCurrency must be used within a CurrencyProvider');
  }
  return ctx;
}
