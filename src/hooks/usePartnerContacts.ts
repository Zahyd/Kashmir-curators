import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/contexts/AuthContext';
import {
  fetchAuthenticatedPartnerContacts,
  type PartnerContactCard,
} from '@/lib/marketplaceApi';

/**
 * Single batched authenticated contact fetch for all visible commerce cards.
 * Guests trigger zero network requests; signed-in tourists receive direct verified
 * partner phone, WhatsApp, and email stripped of any private financial fields.
 */
export function usePartnerContacts(orgIds: Array<string | null | undefined>) {
  const { isAuthenticated, user } = useAuth();
  const normalizedIds = useMemo(
    () =>
      Array.from(
        new Set(orgIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0))
      )
        .sort()
        .slice(0, 40),
    [orgIds]
  );

  const query = useQuery<Record<string, PartnerContactCard>>({
    queryKey: ['marketplace-partner-contacts', user?.id || 'guest', normalizedIds.join(',')],
    queryFn: () => fetchAuthenticatedPartnerContacts(normalizedIds),
    enabled: Boolean(isAuthenticated && user?.id && normalizedIds.length > 0),
    staleTime: 60_000,
    retry: 1,
  });

  return {
    contactsByOrgId: query.data || {},
    isLoadingContacts: query.isLoading,
    isAuthenticated,
  };
}
