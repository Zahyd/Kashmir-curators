import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Sprout, ArrowUpRight, Compass, Info } from 'lucide-react';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import {
  PublicMarketplaceShell,
  PageHeader,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
  BaseProductCard,
} from '@/components/dds';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { useMarketplaceCatalog } from '@/hooks/useMarketplaceHome';
import { fetchCommunityImpact } from '@/lib/marketplaceApi';
import { DestinationIntelligencePanel } from '@/modules/intelligence/DestinationIntelligencePanel';
import { cn } from '@/lib/utils';

const NORTH_KASHMIR_REGIONS = [
  { name: 'Rafiabad', note: 'Apple orchards and pastoral ridges' },
  { name: 'Watergam', note: 'Gateway to Rafiabad orchards' },
  { name: 'Sopore', note: 'Apple Town and historic trading bazaar' },
  { name: 'Wular Lake', note: 'Freshwater wetland and boatman villages' },
  { name: 'Baramulla', note: 'Jhelum riverfront and craft heritage' },
  { name: 'Kupwara', note: 'Frontier valleys and alpine meadows' },
  { name: 'Lolab', note: 'Walnut groves and timber hamlets' },
  { name: 'Bangus', note: 'High-altitude grazing meadowland' },
  { name: 'Gurez', note: 'Kishanganga valley and Dard-Shina villages' },
] as const;

const COMMUNITY_CATEGORIES = [
  { id: 'all', label: 'All local listings' },
  { id: 'orchard', label: 'Apple orchards' },
  { id: 'cuisine', label: 'Traditional cuisine' },
  { id: 'village', label: 'Village stays' },
  { id: 'craft', label: 'Handicraft workshops' },
  { id: 'nature', label: 'Guided walks & nature' },
] as const;

export default function NorthKashmirCommunity() {
  const [region, setRegion] = useState<string>('Sopore');
  const [category, setCategory] = useState<string>('all');

  const queryParams = useMemo(
    () => ({
      tab: 'all' as const,
      destination: region,
      search: category === 'all' ? undefined : category,
      page: 1,
      limit: 12,
    }),
    [region, category]
  );

  const catalogQuery = useMarketplaceCatalog(queryParams);
  const items = catalogQuery.data?.items || [];

  const impactQuery = useQuery({
    queryKey: ['community', 'impact'],
    queryFn: () => fetchCommunityImpact(NORTH_KASHMIR_REGIONS.map((r) => r.name)),
    staleTime: 60_000,
    retry: 1,
  });

  const activeRegionImpact = impactQuery.data?.regions.find(
    (r) => r.region.toLowerCase() === region.toLowerCase()
  );

  return (
    <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar />}>
      <SeoMeta
        title={`North Kashmir Community Marketplace | ${BRAND_CONFIG.name}`}
        description="Explore verified village stays, orchard visits, crafts, and local hosts across Rafiabad, Watergam, Sopore, Wular Lake, Baramulla, Kupwara, Lolab, Bangus, and Gurez."
      />

      <div className="kc-wrap py-8 sm:py-12 space-y-8">
        <PageHeader
          eyebrow="North Kashmir Community Network"
          title="Rooted in the northern valley"
          description="Discover published stays, orchard experiences, village hosts, and crafts across nine North Kashmir corridors. Listings shown here come directly from active marketplace records."
          actions={
            <Link
              to="/vendor"
              className="h-10 px-4 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center gap-1.5 dds-transition-fast"
            >
              <span>List a local experience</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          }
        />

        {/* Region selector */}
        <section aria-label="Select North Kashmir region" className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {NORTH_KASHMIR_REGIONS.map((r) => (
              <button
                key={r.name}
                type="button"
                aria-pressed={region === r.name}
                onClick={() => setRegion(r.name)}
                className={cn(
                  'min-h-[40px] px-3.5 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 dds-transition-fast dds-focus-ring',
                  region === r.name
                    ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                    : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
                )}
              >
                <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{r.name}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {COMMUNITY_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={category === c.id}
                onClick={() => setCategory(c.id)}
                className={cn(
                  'min-h-[34px] px-3 rounded-lg border text-xs font-medium dds-transition-fast dds-focus-ring',
                  category === c.id
                    ? 'bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] border-[var(--dds-accent-saffron)]/40'
                    : 'bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-muted)] dds-hairline hover:text-[var(--dds-ink-primary)]'
                )}
              >
                {c.label}
              </button>
            ))}
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-5">
            {catalogQuery.isLoading ? (
              <LoadingSkeleton variant="cards" rows={4} label={`Loading ${region} listings…`} />
            ) : catalogQuery.isError ? (
              <ErrorState
                title={`Could not load ${region} listings`}
                message="Marketplace search could not be reached right now."
                onRetry={() => void catalogQuery.refetch()}
              />
            ) : items.length === 0 ? (
              <EmptyState
                icon={<Sprout className="w-5 h-5" aria-hidden="true" />}
                title={`No published listings in ${region} yet`}
                description={
                  category === 'all'
                    ? `We only show verified, active businesses in ${region}. Local hosts can apply via the Supplier Portal.`
                    : `No active listings matched "${category}" in ${region}. Try viewing all local listings for this region.`
                }
                actionLabel={category !== 'all' ? 'Show all local listings' : 'Join as a local host'}
                onAction={category !== 'all' ? () => setCategory('all') : undefined}
                actionHref={category === 'all' ? '/vendor' : undefined}
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {items.map((product) => (
                  <BaseProductCard key={`${product.itemType}-${product.id}`} product={product} />
                ))}
              </div>
            )}
          </div>

          <aside className="lg:col-span-4 space-y-4">
            <DestinationIntelligencePanel destination={region} />

            <div className="rounded-2xl border dds-hairline bg-[var(--dds-bg-subtle)] p-4 sm:p-5 space-y-3 text-xs">
              <h3 className="text-sm font-semibold text-[var(--dds-ink-primary)] flex items-center gap-1.5">
                <Compass className="w-4 h-4 text-[var(--dds-brand-primary)]" aria-hidden="true" />
                <span>Community Impact ({region})</span>
              </h3>

              {impactQuery.isLoading ? (
                <LoadingSkeleton variant="detail" label="Loading community impact…" />
              ) : impactQuery.isError || !impactQuery.data ? (
                <p className="text-[var(--dds-ink-muted)] leading-relaxed flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>Community impact metrics could not be loaded right now. No estimated figures are shown.</span>
                </p>
              ) : (
                <div className="space-y-3">
                  <dl className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-2.5">
                      <dt className="text-[10px] uppercase text-[var(--dds-ink-muted)]">Verified hosts</dt>
                      <dd className="text-base font-bold font-mono dds-tabular text-[var(--dds-ink-primary)]">
                        {activeRegionImpact?.verifiedBusinesses ?? 0}
                      </dd>
                    </div>
                    <div className="rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-2.5">
                      <dt className="text-[10px] uppercase text-[var(--dds-ink-muted)]">Active listings</dt>
                      <dd className="text-base font-bold font-mono dds-tabular text-[var(--dds-ink-primary)]">
                        {activeRegionImpact?.activeListings ?? 0}
                      </dd>
                    </div>
                    <div className="rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-2.5">
                      <dt className="text-[10px] uppercase text-[var(--dds-ink-muted)]">Completed trips</dt>
                      <dd className="text-base font-bold font-mono dds-tabular text-[var(--dds-ink-primary)]">
                        {activeRegionImpact?.completedExperiences ?? 0}
                      </dd>
                    </div>
                    <div className="rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-2.5">
                      <dt className="text-[10px] uppercase text-[var(--dds-ink-muted)]">Supplier payouts</dt>
                      <dd className="text-sm font-bold font-mono dds-tabular text-[var(--dds-ink-primary)]">
                        {activeRegionImpact?.supplierEarningsInr != null
                          ? `₹${Math.round(activeRegionImpact.supplierEarningsInr).toLocaleString('en-IN')}`
                          : 'Withheld'}
                      </dd>
                    </div>
                  </dl>
                  <p className="text-[10px] font-mono text-[var(--dds-ink-muted)] leading-relaxed">
                    All 9 regions total: {impactQuery.data.totals.verifiedBusinesses} verified hosts ·{' '}
                    {impactQuery.data.totals.activeListings} active listings ·{' '}
                    {impactQuery.data.totals.completedExperiences} completed experiences · payouts{' '}
                    {impactQuery.data.totals.supplierEarningsInr != null
                      ? `₹${Math.round(impactQuery.data.totals.supplierEarningsInr).toLocaleString('en-IN')}`
                      : 'withheld (privacy/attribution guard)'}.
                  </p>
                </div>
              )}

              <Link to="/travel-status" className="inline-flex items-center gap-1 font-semibold text-[var(--dds-brand-primary)] hover:underline pt-1">
                <span>Check corridor advisories</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </PublicMarketplaceShell>
  );
}
