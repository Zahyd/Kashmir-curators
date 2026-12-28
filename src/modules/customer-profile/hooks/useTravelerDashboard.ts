import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { SOCKET_URL, DEFAULT_SOCKET_OPTIONS } from '@/lib/api';
import {
  TravelerApiError,
  fetchAdvisories,
  fetchMyBookings,
  fetchMyQuotes,
  fetchTravelerActivity,
  fetchTravelerLedger,
  fetchTravelerNotifications,
  fetchTravelerRecommendations,
  fetchTravelerRewards,
  fetchTravelerSessions,
  fetchTravelerSupport,
  fetchWeatherEstimates,
} from '../services/travelerApi';

export const travelerKeys = {
  all: (userId?: string | null) => ['traveler', userId || 'anon'] as const,
  bookings: (userId?: string | null) => ['traveler', userId || 'anon', 'bookings'] as const,
  quotes: (userId?: string | null) => ['traveler', userId || 'anon', 'quotes'] as const,
  ledger: (userId?: string | null) => ['traveler', userId || 'anon', 'ledger'] as const,
  rewards: (userId?: string | null) => ['traveler', userId || 'anon', 'rewards'] as const,
  notifications: (userId?: string | null) => ['traveler', userId || 'anon', 'notifications'] as const,
  support: (userId?: string | null) => ['traveler', userId || 'anon', 'support'] as const,
  sessions: (userId?: string | null) => ['traveler', userId || 'anon', 'sessions'] as const,
  activity: (userId?: string | null) => ['traveler', userId || 'anon', 'activity'] as const,
  recommendations: (userId?: string | null) => ['traveler', userId || 'anon', 'recommendations'] as const,
  advisories: () => ['public', 'advisories'] as const,
  weather: () => ['public', 'weather-estimates'] as const,
};

function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof TravelerApiError && [400, 401, 403, 404, 409].includes(error.status)) {
    return false;
  }
  return failureCount < 1;
}

export function isUnauthorizedError(error: unknown): boolean {
  return error instanceof TravelerApiError && error.status === 401;
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);
  return isOnline;
}

export function useTravelerBookingsQuery(userId?: string | null, token?: string | null) {
  return useQuery({
    queryKey: travelerKeys.bookings(userId),
    queryFn: ({ signal }) => fetchMyBookings(token || null, signal),
    enabled: Boolean(userId && token),
    retry: shouldRetry,
    staleTime: 30_000,
  });
}

export function useTravelerQuotesQuery(userId?: string | null, token?: string | null) {
  return useQuery({
    queryKey: travelerKeys.quotes(userId),
    queryFn: ({ signal }) => fetchMyQuotes(token || null, signal),
    enabled: Boolean(userId && token),
    retry: shouldRetry,
    staleTime: 30_000,
  });
}

export function useTravelerLedgerQuery(userId?: string | null, token?: string | null, enabled = true) {
  return useQuery({
    queryKey: travelerKeys.ledger(userId),
    queryFn: ({ signal }) => fetchTravelerLedger(token || null, signal),
    enabled: Boolean(userId && token && enabled),
    retry: shouldRetry,
    staleTime: 30_000,
  });
}

export function useTravelerRewardsQuery(userId?: string | null, token?: string | null, enabled = true) {
  return useQuery({
    queryKey: travelerKeys.rewards(userId),
    queryFn: ({ signal }) => fetchTravelerRewards(token || null, signal),
    enabled: Boolean(userId && token && enabled),
    retry: shouldRetry,
    staleTime: 60_000,
  });
}

export function useTravelerNotificationsQuery(userId?: string | null, token?: string | null) {
  return useQuery({
    queryKey: travelerKeys.notifications(userId),
    queryFn: ({ signal }) => fetchTravelerNotifications(token || null, signal),
    enabled: Boolean(userId && token),
    retry: shouldRetry,
    staleTime: 30_000,
  });
}

export function useTravelerSupportQuery(userId?: string | null, token?: string | null, enabled = true) {
  return useQuery({
    queryKey: travelerKeys.support(userId),
    queryFn: ({ signal }) => fetchTravelerSupport(token || null, signal),
    enabled: Boolean(userId && token && enabled),
    retry: shouldRetry,
    staleTime: 30_000,
  });
}

export function useTravelerSessionsQuery(userId?: string | null, token?: string | null, enabled = true) {
  return useQuery({
    queryKey: travelerKeys.sessions(userId),
    queryFn: ({ signal }) => fetchTravelerSessions(token || null, signal),
    enabled: Boolean(userId && token && enabled),
    retry: shouldRetry,
    staleTime: 60_000,
  });
}

export function useTravelerActivityQuery(userId?: string | null, token?: string | null, enabled = true) {
  return useQuery({
    queryKey: travelerKeys.activity(userId),
    queryFn: ({ signal }) => fetchTravelerActivity(token || null, signal),
    enabled: Boolean(userId && token && enabled),
    retry: shouldRetry,
    staleTime: 60_000,
  });
}

export function useTravelerRecommendationsQuery(userId?: string | null, token?: string | null, enabled = true) {
  return useQuery({
    queryKey: travelerKeys.recommendations(userId),
    queryFn: ({ signal }) => fetchTravelerRecommendations(token || null, signal),
    enabled: Boolean(userId && token && enabled),
    retry: shouldRetry,
    staleTime: 120_000,
  });
}

export function useAdvisoriesQuery() {
  return useQuery({
    queryKey: travelerKeys.advisories(),
    queryFn: ({ signal }) => fetchAdvisories(signal),
    retry: shouldRetry,
    staleTime: 60_000,
  });
}

export function useWeatherEstimatesQuery() {
  return useQuery({
    queryKey: travelerKeys.weather(),
    queryFn: ({ signal }) => fetchWeatherEstimates(signal),
    retry: shouldRetry,
    staleTime: 300_000,
  });
}

/**
 * Real-time Socket.IO cache reconciliation scoped to the authenticated traveler.
 * Automatically invalidates affected TanStack Query caches on supplier/driver/advisory updates.
 */
export function useTravelerRealtime(userId?: string | null, token?: string | null) {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!userId || !token) return;
    const socket = io(SOCKET_URL, {
      ...DEFAULT_SOCKET_OPTIONS,
      auth: { token },
    });

    socket.on('connect', () => {
      socket.emit('join-user', userId);
    });

    const invalidateTripData = () => {
      void queryClient.invalidateQueries({ queryKey: travelerKeys.bookings(userId) });
      void queryClient.invalidateQueries({ queryKey: travelerKeys.ledger(userId) });
      void queryClient.invalidateQueries({ queryKey: travelerKeys.rewards(userId) });
      void queryClient.invalidateQueries({ queryKey: travelerKeys.notifications(userId) });
    };

    const invalidateQuotes = () => {
      void queryClient.invalidateQueries({ queryKey: travelerKeys.quotes(userId) });
      void queryClient.invalidateQueries({ queryKey: travelerKeys.notifications(userId) });
    };

    const invalidateAdvisories = () => {
      void queryClient.invalidateQueries({ queryKey: travelerKeys.advisories() });
    };

    socket.on('booking-updated', invalidateTripData);
    socket.on('cab-reservation-updated', invalidateTripData);
    socket.on('trip-transitioned', invalidateTripData);
    socket.on('driver-offer-accepted', invalidateTripData);
    socket.on('trip-accepted', invalidateTripData);
    socket.on('reservation-updated', invalidateTripData);
    socket.on('new-system-event', (payload: { booking?: { entityType?: string }; type?: string }) => {
      if (payload?.booking?.entityType === 'inquiry' || payload?.type === 'REVISION_REQUESTED') {
        invalidateQuotes();
      } else {
        void queryClient.invalidateQueries({ queryKey: travelerKeys.notifications(userId) });
      }
    });
    socket.on('advisory-created', invalidateAdvisories);
    socket.on('advisory-updated', invalidateAdvisories);
    socket.on('advisory-deleted', invalidateAdvisories);
    socket.on('emergency-mode-alert', invalidateAdvisories);
    socket.on('emergency-mode-toggled', invalidateAdvisories);

    return () => {
      socket.disconnect();
    };
  }, [userId, token, queryClient]);
}
