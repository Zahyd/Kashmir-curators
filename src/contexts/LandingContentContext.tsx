import React, { createContext, useContext, useEffect, useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { API_BASE_URL, SOCKET_URL, DEFAULT_SOCKET_OPTIONS } from '@/lib/api';
import {
  LandingAdvisoryItem,
  LandingLiveSummary,
  RecentBookingFeedItem,
  WeatherPromoAlert,
} from '@/lib/landingContent';

interface LandingContextValue {
  content: Record<string, any>;
  isLoading: boolean;
  liveSummary: LandingLiveSummary | null;
  advisories: LandingAdvisoryItem[];
  recentBookings: RecentBookingFeedItem[];
  weatherAlerts: WeatherPromoAlert[];
  refetch: () => Promise<void>;
}

const LandingContentContext = createContext<LandingContextValue | null>(null);

async function fetchJsonSafe<T>(url: string, fallback: T): Promise<T> {
  try {
    const res = await fetch(url);
    if (!res.ok) return fallback;
    return (await res.json()) as T;
  } catch {
    return fallback;
  }
}

export const LandingContentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const queryClient = useQueryClient();

  const { data: content = {}, isLoading: isContentLoading } = useQuery<Record<string, any>>({
    queryKey: ['cms-site-content'],
    queryFn: () => fetchJsonSafe<Record<string, any>>(`${API_BASE_URL}/site-content`, {}),
    staleTime: 1000 * 60 * 5,
  });

  const { data: liveSummary = null, isLoading: isSummaryLoading } = useQuery<LandingLiveSummary | null>({
    queryKey: ['landing-live-summary'],
    queryFn: () => fetchJsonSafe<LandingLiveSummary | null>(`${API_BASE_URL}/site-content/live-summary`, null),
    staleTime: 1000 * 60,
  });

  const { data: advisories = [] } = useQuery<LandingAdvisoryItem[]>({
    queryKey: ['public-advisories'],
    queryFn: () => fetchJsonSafe<LandingAdvisoryItem[]>(`${API_BASE_URL}/advisories`, []),
    staleTime: 1000 * 60,
  });

  const { data: recentBookings = [] } = useQuery<RecentBookingFeedItem[]>({
    queryKey: ['public-recent-bookings'],
    queryFn: () => fetchJsonSafe<RecentBookingFeedItem[]>(`${API_BASE_URL}/bookings/recent`, []),
    staleTime: 1000 * 60,
  });

  const { data: weatherAlerts = [] } = useQuery<WeatherPromoAlert[]>({
    queryKey: ['public-weather-alerts'],
    queryFn: () => fetchJsonSafe<WeatherPromoAlert[]>(`${API_BASE_URL}/weather/alerts`, []),
    staleTime: 1000 * 60 * 5,
  });

  const refetch = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['cms-site-content'] }),
      queryClient.invalidateQueries({ queryKey: ['landing-live-summary'] }),
      queryClient.invalidateQueries({ queryKey: ['public-advisories'] }),
      queryClient.invalidateQueries({ queryKey: ['public-recent-bookings'] }),
    ]);
  }, [queryClient]);

  // Single shared Socket.IO connection for the entire landing page surface
  useEffect(() => {
    const socket = io(SOCKET_URL, DEFAULT_SOCKET_OPTIONS);

    socket.on('site-content-updated', ({ sectionKey, data }: { sectionKey: string; data: any }) => {
      if (!sectionKey) return;
      queryClient.setQueryData<Record<string, any>>(['cms-site-content'], (prev = {}) => ({
        ...prev,
        [sectionKey]: data,
      }));
    });

    socket.on('page-sections-updated', (sectionsData: any) => {
      queryClient.setQueryData<Record<string, any>>(['cms-site-content'], (prev = {}) => ({
        ...prev,
        pageSectionsOrder: {
          ...prev.pageSectionsOrder,
          content: sectionsData,
        },
      }));
    });

    socket.on('advisory-created', (advisory: LandingAdvisoryItem) => {
      if (!advisory?.id) return;
      queryClient.setQueryData<LandingAdvisoryItem[]>(['public-advisories'], (prev = []) => [
        advisory,
        ...prev.filter((a) => a.id !== advisory.id),
      ]);
      queryClient.invalidateQueries({ queryKey: ['landing-live-summary'] });
    });

    socket.on('advisory-updated', (advisory: LandingAdvisoryItem) => {
      if (!advisory?.id) return;
      queryClient.setQueryData<LandingAdvisoryItem[]>(['public-advisories'], (prev = []) =>
        prev.some((a) => a.id === advisory.id)
          ? prev.map((a) => (a.id === advisory.id ? advisory : a))
          : [advisory, ...prev]
      );
      queryClient.invalidateQueries({ queryKey: ['landing-live-summary'] });
    });

    socket.on('emergency-mode-alert', () => {
      queryClient.invalidateQueries({ queryKey: ['public-advisories'] });
      queryClient.invalidateQueries({ queryKey: ['landing-live-summary'] });
    });

    socket.on('new-live-curation', (event: RecentBookingFeedItem) => {
      if (!event?.message) return;
      queryClient.setQueryData<RecentBookingFeedItem[]>(['public-recent-bookings'], (prev = []) => [
        {
          id: event.id || `live-${Date.now()}`,
          message: event.message,
          details: event.details || 'Live Curation',
          createdAt: event.createdAt || new Date().toISOString(),
        },
        ...prev.slice(0, 9),
      ]);
      queryClient.invalidateQueries({ queryKey: ['landing-live-summary'] });
    });

    const refreshFleet = () => {
      queryClient.invalidateQueries({ queryKey: ['cms-cabs'] });
      queryClient.invalidateQueries({ queryKey: ['landing-live-summary'] });
    };

    socket.on('cabs-updated', refreshFleet);
    socket.on('fleet-updated', refreshFleet);

    return () => {
      socket.disconnect();
    };
  }, [queryClient]);

  return (
    <LandingContentContext.Provider
      value={{
        content,
        isLoading: isContentLoading && isSummaryLoading,
        liveSummary,
        advisories: advisories.length > 0 ? advisories : liveSummary?.advisories || [],
        recentBookings,
        weatherAlerts,
        refetch,
      }}
    >
      {children}
    </LandingContentContext.Provider>
  );
};

export function useOptionalLandingContext() {
  return useContext(LandingContentContext);
}
