import { useQuery } from '@tanstack/react-query';
import {
  fetchMarketplaceHome,
  fetchMarketplaceCatalog,
  fetchOperatorStorefront,
  type MarketplaceCatalogParams,
} from '@/lib/marketplaceApi';

export function useMarketplaceHome() {
  return useQuery({
    queryKey: ['marketplace-home'],
    queryFn: fetchMarketplaceHome,
    staleTime: 1000 * 60 * 2,
    retry: 2,
  });
}

export function useMarketplaceCatalog(params: MarketplaceCatalogParams) {
  return useQuery({
    queryKey: ['marketplace-catalog', params],
    queryFn: () => fetchMarketplaceCatalog(params),
    staleTime: params.checkIn ? 0 : 1000 * 60,
    retry: 1,
  });
}

export function useOperatorStorefront(slug: string | undefined) {
  return useQuery({
    queryKey: ['operator-storefront', slug],
    queryFn: () => fetchOperatorStorefront(String(slug || '')),
    enabled: Boolean(slug),
    staleTime: 1000 * 60 * 2,
  });
}
