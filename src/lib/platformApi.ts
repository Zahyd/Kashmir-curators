import { API_BASE_URL } from '@/lib/api';
import { getPrimaryAuthToken, getTeamAuthToken } from '@/lib/authSession';

export interface FxRateEntry {
  currency: 'USD' | 'EUR' | 'GBP' | 'AED';
  rateFromInr: number;
  source: 'LIVE_API' | 'ADMIN_SET';
  fetchedAt: string;
  expiresAt: string;
  stale: boolean;
}

export interface FxRatesResponse {
  baseCurrency: 'INR';
  available: boolean;
  updatedAt: string | null;
  rates: Record<string, FxRateEntry>;
}

export interface MfaStatus {
  enabled: boolean;
  requiredForRole: boolean;
  remainingRecoveryCodes: number;
  verifiedAt: string | null;
}

export interface MfaSetupPayload {
  otpauthUri: string;
  qrDataUrl: string;
  manualKey: string;
  recoveryCodes: string[];
}

export interface SubscriptionRecord {
  id: string;
  organizationId: string;
  provider: 'RAZORPAY' | 'STRIPE';
  planId: 'STARTER' | 'PRO_DMC' | 'ENTERPRISE';
  billingCycle: 'MONTHLY' | 'ANNUAL';
  status: 'TRIALING' | 'ACTIVE' | 'PAST_DUE' | 'CANCELLED' | 'EXPIRED';
  amountInr: number | string;
  currentPeriodEnd: string;
  cancelAtPeriodEnd: boolean;
  gracePeriodEndsAt?: string | null;
}

function authHeaders(): Record<string, string> {
  const token = getTeamAuthToken() || getPrimaryAuthToken() || '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function reqJson<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...authHeaders(),
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const platformApi = {
  getFxRates: () => reqJson<FxRatesResponse>('/platform/fx/rates'),
  refreshFxRates: () => reqJson<FxRatesResponse>('/platform/fx/refresh', { method: 'POST' }),
  setFxRate: (payload: { targetCurrency: 'USD' | 'EUR' | 'GBP' | 'AED'; rateFromInr: number; ttlHours?: number }) =>
    reqJson('/platform/fx/rates', { method: 'PUT', body: JSON.stringify(payload) }),

  getMfaStatus: () => reqJson<MfaStatus>('/platform/mfa/status'),
  setupMfa: () => reqJson<MfaSetupPayload>('/platform/mfa/setup', { method: 'POST' }),
  enableMfa: (code: string) =>
    reqJson<{ success: boolean; enabled: boolean }>('/platform/mfa/enable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  disableMfa: (code: string) =>
    reqJson<{ success: boolean; enabled: boolean }>('/platform/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  listSubscriptions: () => reqJson<SubscriptionRecord[]>('/platform/subscriptions'),
  getCurrentSubscription: () => reqJson<{ subscription: SubscriptionRecord | null; planId: string; status: string }>('/platform/subscriptions/current'),
  cancelSubscriptionAtPeriodEnd: () =>
    reqJson<{ success: boolean; subscription: SubscriptionRecord }>('/platform/subscriptions/cancel-at-period-end', {
      method: 'POST',
    }),
};
