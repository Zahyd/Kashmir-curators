import { API_BASE_URL } from '@/lib/api';
import type { TravelerTripRequest } from '@/lib/marketplaceApi';
import type {
  CustomerBooking,
  LiveAdvisoryItem,
  SeasonalWeatherEstimate,
  TravelerActivityItem,
  TravelerLedgerResponse,
  TravelerNotification,
  TravelerRecommendation,
  TravelerRewardsResponse,
  TravelerSessionItem,
  TravelerSupportMessage,
  TravelerTrackingPayload,
  TravelerTripDetails,
  TripCompanion,
} from '../types';

export class TravelerApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'TravelerApiError';
    this.status = status;
  }
}

async function requestJson<T>(
  path: string,
  options: {
    token?: string | null;
    method?: string;
    body?: unknown;
    signal?: AbortSignal;
    requireAuth?: boolean;
  } = {}
): Promise<T> {
  if (options.requireAuth && !options.token) {
    throw new TravelerApiError('Session expired. Please sign in again.', 401);
  }
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method || 'GET',
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
    cache: 'no-store',
  });
  if (!res.ok) {
    const errPayload = await res.json().catch(() => null);
    throw new TravelerApiError(
      errPayload?.error || `Request failed (${res.status})`,
      res.status
    );
  }
  return (await res.json()) as T;
}

export function fetchMyBookings(token: string | null, signal?: AbortSignal) {
  return requestJson<CustomerBooking[]>('/bookings/my', { token, signal, requireAuth: true });
}

export function fetchMyQuotes(token: string | null, signal?: AbortSignal) {
  return requestJson<{ requests: TravelerTripRequest[] }>('/marketplace/my-requests', {
    token,
    signal,
    requireAuth: true,
  }).then((res) => (Array.isArray(res.requests) ? res.requests : []));
}

export function fetchAdvisories(signal?: AbortSignal) {
  return requestJson<LiveAdvisoryItem[]>('/advisories', { signal });
}

export function fetchWeatherEstimates(signal?: AbortSignal) {
  return requestJson<SeasonalWeatherEstimate[]>('/weather/alerts', { signal });
}

export function fetchTravelerNotifications(token: string | null, signal?: AbortSignal) {
  return requestJson<{ notifications: TravelerNotification[]; unreadCount: number }>(
    '/traveler/notifications',
    { token, signal, requireAuth: true }
  );
}

export function markNotificationRead(token: string | null, id: string) {
  return requestJson<{ notification: TravelerNotification }>(
    `/traveler/notifications/${encodeURIComponent(id)}/read`,
    { token, method: 'PATCH', requireAuth: true }
  );
}

export function markAllNotificationsRead(token: string | null) {
  return requestJson<{ success: boolean }>('/traveler/notifications/read-all', {
    token,
    method: 'POST',
    requireAuth: true,
  });
}

export function fetchTravelerRewards(token: string | null, signal?: AbortSignal) {
  return requestJson<TravelerRewardsResponse>('/traveler/rewards', {
    token,
    signal,
    requireAuth: true,
  });
}

export function claimTravelerReward(token: string | null, rewardId: string) {
  return requestJson<{ claim: { rewardId: string; code: string; claimedAt: string; expiresAt: string; status: string; serverIssued: boolean } }>(
    `/traveler/rewards/${encodeURIComponent(rewardId)}/claim`,
    { token, method: 'POST', requireAuth: true }
  );
}

export function fetchTravelerLedger(token: string | null, signal?: AbortSignal) {
  return requestJson<TravelerLedgerResponse>('/traveler/payments/ledger', {
    token,
    signal,
    requireAuth: true,
  });
}

export function fetchTravelerTripDetails(token: string | null, bookingId: string, signal?: AbortSignal) {
  return requestJson<TravelerTripDetails>(`/traveler/trips/${encodeURIComponent(bookingId)}/details`, {
    token,
    signal,
    requireAuth: true,
  });
}

export function fetchTravelerTripTracking(token: string | null, bookingId: string, signal?: AbortSignal) {
  return requestJson<TravelerTrackingPayload>(`/traveler/trips/${encodeURIComponent(bookingId)}/tracking`, {
    token,
    signal,
    requireAuth: true,
  });
}

export function saveTravelerCompanions(token: string | null, bookingId: string, companions: TripCompanion[]) {
  return requestJson<{ companions: TripCompanion[] }>(`/traveler/trips/${encodeURIComponent(bookingId)}/companions`, {
    token,
    method: 'PUT',
    body: { companions },
    requireAuth: true,
  });
}

export function submitInquiryRevision(token: string | null, inquiryId: string, feedback: string) {
  return requestJson<{ success: boolean }>(`/traveler/inquiries/${encodeURIComponent(inquiryId)}/feedback`, {
    token,
    method: 'POST',
    body: { feedback },
    requireAuth: true,
  });
}

export function fetchTravelerSupport(token: string | null, signal?: AbortSignal) {
  return requestJson<{ messages: TravelerSupportMessage[] }>('/traveler/support', {
    token,
    signal,
    requireAuth: true,
  }).then((r) => r.messages || []);
}

export function sendTravelerSupport(
  token: string | null,
  payload: { message: string; category?: TravelerSupportMessage['category']; bookingRef?: string }
) {
  return requestJson<{ message: TravelerSupportMessage }>('/traveler/support', {
    token,
    method: 'POST',
    body: payload,
    requireAuth: true,
  });
}

export function fetchTravelerSessions(token: string | null, signal?: AbortSignal) {
  return requestJson<{
    currentSessionVersion: number;
    activeBrowserAgent: string;
    sessions: TravelerSessionItem[];
  }>('/traveler/sessions', { token, signal, requireAuth: true });
}

export function revokeAllSessions(token: string | null) {
  return requestJson<{ success: boolean; message: string }>('/traveler/sessions/revoke-all', {
    token,
    method: 'POST',
    requireAuth: true,
  });
}

export function fetchTravelerActivity(token: string | null, signal?: AbortSignal) {
  return requestJson<{ activity: TravelerActivityItem[] }>('/traveler/activity', {
    token,
    signal,
    requireAuth: true,
  }).then((r) => r.activity || []);
}

export function fetchTravelerRecommendations(token: string | null, signal?: AbortSignal) {
  return requestJson<{ personalizedFor: string[]; recommendations: TravelerRecommendation[] }>(
    '/traveler/recommendations',
    { token, signal, requireAuth: true }
  );
}
