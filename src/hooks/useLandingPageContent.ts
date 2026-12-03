import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/api';
import { useOptionalLandingContext } from '@/contexts/LandingContentContext';
import {
  buildLandingContentViewModel,
  DEFAULT_DESTINATIONS,
  DEFAULT_PAGE_SECTIONS,
} from '@/lib/landingContent';

export type {
  DestinationItem,
  B2BPillar,
  AuthenticityFeature,
  PageSectionConfig,
  ActivityItem,
  CouponItem,
  LandingAdvisoryItem,
  LandingLiveSummary,
  RecentBookingFeedItem,
  WeatherPromoAlert,
} from '@/lib/landingContent';

export { DEFAULT_DESTINATIONS, DEFAULT_PAGE_SECTIONS };

export function useLandingPageContent() {
  const sharedCtx = useOptionalLandingContext();
  const queryClient = useQueryClient();

  const fallbackContentQuery = useQuery<Record<string, any>>({
    queryKey: ['cms-site-content'],
    queryFn: async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/site-content`);
        if (!res.ok) return {};
        return (await res.json()) as Record<string, any>;
      } catch {
        return {};
      }
    },
    enabled: !sharedCtx,
    staleTime: 1000 * 60 * 5,
  });

  const fallbackRefetch = useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['cms-site-content'] });
  }, [queryClient]);

  const rawContent = sharedCtx ? sharedCtx.content : (fallbackContentQuery.data ?? {});
  const liveSummary = sharedCtx ? sharedCtx.liveSummary : null;
  const viewModel = buildLandingContentViewModel(rawContent, liveSummary);

  return {
    ...viewModel,
    liveSummary,
    advisories: sharedCtx ? sharedCtx.advisories : [],
    recentBookings: sharedCtx ? sharedCtx.recentBookings : [],
    weatherAlerts: sharedCtx ? sharedCtx.weatherAlerts : [],
    isLoading: sharedCtx ? sharedCtx.isLoading : fallbackContentQuery.isLoading,
    refetch: sharedCtx ? sharedCtx.refetch : fallbackRefetch,
  };
}
