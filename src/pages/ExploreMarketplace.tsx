import React, { useState, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Search,
  Map as MapIcon,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import { OfferComparisonSheet } from '@/components/marketplace/OfferComparisonSheet';
import {
  PublicMarketplaceShell,
  SearchDock,
  FilterPanel,
  MapExplorer,
  PackageCard,
  StayCard,
  ExperienceCard,
  TransportCard,
  SkeletonPreset,
  EmptyState,
  ErrorRecoveryBanner,
  type MarketplaceFiltersState,
} from '@/components/dds';
import { useMarketplaceCatalog } from '@/hooks/useMarketplaceHome';
import { usePartnerContacts } from '@/hooks/usePartnerContacts';
import type { MarketplaceProduct, MarketplaceTab } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

export default function ExploreMarketplace() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [showMap, setShowMap] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardProduct, setWizardProduct] = useState<MarketplaceProduct | null>(null);
  const [compareProduct, setCompareProduct] = useState<MarketplaceProduct | null>(null);

  const tab = (searchParams.get('tab') as MarketplaceTab) || 'all';
  const category = searchParams.get('category') || '';
  const destination = searchParams.get('destination') || '';
  const search = searchParams.get('search') || '';
  const operatorSlug = searchParams.get('operatorSlug') || '';
  const duration = searchParams.get('duration') || '';
  const difficulty = searchParams.get('difficulty') || '';
  const pickup = searchParams.get('pickup') || '';
  const drop = searchParams.get('drop') || '';
  const checkIn = searchParams.get('checkIn') || '';
  const checkOut = searchParams.get('checkOut') || '';
  const rooms = searchParams.get('rooms') ? Number(searchParams.get('rooms')) : undefined;
  const adults = searchParams.get('adults') ? Number(searchParams.get('adults')) : undefined;
  const children = searchParams.get('children') ? Number(searchParams.get('children')) : undefined;
  const scheduleTime = searchParams.get('scheduleTime') || '';
  const diningTime = searchParams.get('diningTime') || '';
  const verifiedOnly = searchParams.get('verifiedOnly') === 'true';
  const maxPriceParam = searchParams.get('maxPrice') ? Number(searchParams.get('maxPrice')) : undefined;
  const sort =
    (searchParams.get('sort') as 'recommended' | 'price_asc' | 'price_desc' | 'rating') ||
    'recommended';
  const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);

  const [searchInput, setSearchInput] = useState(search);

  const queryParams = useMemo(
    () => ({
      tab,
      category: category || undefined,
      destination: destination || undefined,
      search: search || undefined,
      operatorSlug:operatorSlug || undefined,
      duration: duration || undefined,
      difficulty: difficulty || undefined,
      pickup: pickup || undefined,
      drop: drop || undefined,
      checkIn: checkIn || undefined,
      checkOut: checkOut || undefined,
      rooms,
      adults,
      children,
      scheduleTime: scheduleTime || undefined,
      diningTime: diningTime || undefined,
      verifiedOnly: verifiedOnly || undefined,
      maxPrice: maxPriceParam,
      sort,
      page,
      limit: 12,
    }),
    [tab, category, destination, search, operatorSlug, duration, difficulty, pickup, drop, checkIn, checkOut, rooms, adults, children, scheduleTime, diningTime, verifiedOnly, maxPriceParam, sort, page]
  );

  const { data, isLoading, isError, refetch } = useMarketplaceCatalog(queryParams);
  const orgIds = useMemo(
    () =>
      (data?.items || []).flatMap((item) => [
        item.organization?.id,
        ...(item.offers || []).map((o) => o.organizationId),
      ]),
    [data]
  );
  const { contactsByOrgId } = usePartnerContacts(orgIds);

  const updateParams = (patch: Partial<MarketplaceFiltersState> & { search?: string; page?: string }) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => {
      if (v === undefined || v === '' || v === false) {
        next.delete(k);
      } else {
        next.set(k, String(v));
      }
    });
    if (!('page' in patch)) {
      next.delete('page');
    }
    setSearchParams(next);
  };

  const resetAllFilters = () => {
    setSearchInput('');
    setSearchParams(tab !== 'all' ? { tab } : {});
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateParams({ search: searchInput.trim() || '' });
  };

  const openQuoteFor = (product?: MarketplaceProduct | null) => {
    setWizardProduct(product || null);
    setWizardOpen(true);
  };

  const filterState: MarketplaceFiltersState = {
    tab,
    destination,
    category,
    maxPrice: maxPriceParam ? String(maxPriceParam) : '',
    sort: sort === 'recommended' ? 'featured' : sort,
    verifiedOnly,
  };

  const renderProductCard = (item: MarketplaceProduct) => {
    const key = `${item.itemType}-${item.id}`;
    const contact = item.organization?.id ? contactsByOrgId[item.organization.id] : null;
    if (item.itemType === 'HOTEL') {
      return (
        <StayCard
          key={key}
          product={item}
          contact={contact}
          onQuickRequest={openQuoteFor}
          onCompareOffers={(p) => setCompareProduct(p)}
        />
      );
    }
    if (item.itemType === 'CAB') {
      return <TransportCard key={key} product={item} contact={contact} onQuickRequest={openQuoteFor} />;
    }
    if (item.itemType === 'LISTING') {
      return <ExperienceCard key={key} product={item} contact={contact} onQuickRequest={openQuoteFor} />;
    }
    return <PackageCard key={key} product={item} contact={contact} onQuickRequest={openQuoteFor} />;
  };

  return (
    <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar />}>
      <SeoMeta
        title={`Explore Kashmir Marketplace | ${BRAND_CONFIG.name}`}
        description="Search verified Kashmir holiday packages, heritage houseboats, hotels, local experiences, and 4x4 transport."
      />

      <div className="pt-4 sm:pt-6 pb-16">
        {/* Top Discovery Bar */}
        <section className="py-6">
          <div className="kc-wrap space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                  Kashmir Curators
                </p>
                <h1 className="kc-title">
                  {destination || 'Explore Kashmir'}
                </h1>
                <Link
                  to="/community"
                  className="inline-flex items-center gap-1.5 mt-2 text-xs font-semibold text-[var(--dds-brand-primary)] hover:underline"
                >
                  <span>Explore North Kashmir Community (Sopore, Wular, Lolab, Gurez) →</span>
                </Link>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
                <form onSubmit={handleSearchSubmit} className="relative flex-1 sm:w-72">
                  <Search
                    className="w-4 h-4 text-[var(--dds-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search valleys, houseboats, skiing…"
                    aria-label="Search Kashmir listings"
                    className="w-full h-11 pl-9 pr-3 rounded-xl border dds-hairline bg-[var(--dds-bg-canvas)] text-sm text-[var(--dds-ink-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--dds-border-focus)]"
                  />
                </form>

                <button
                  type="button"
                  onClick={() => setShowMap((s) => !s)}
                  aria-pressed={showMap}
                  className={cn(
                    'h-11 px-4 rounded-xl border text-xs font-semibold inline-flex items-center gap-2 dds-transition dds-focus-ring shrink-0',
                    showMap
                      ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                      : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-primary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
                  )}
                >
                  {showMap ? (
                    <>
                      <LayoutGrid className="w-4 h-4" aria-hidden="true" />
                      <span>Hide Valley Map</span>
                    </>
                  ) : (
                    <>
                      <MapIcon className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                      <span>Valley Map</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            <SearchDock onSearchSubmit={qs => {setSearchInput(new URLSearchParams(qs).get('search') || '');setSearchParams(qs);}} />
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <button className="kc-link" onClick={() => {setSearchInput(''); setSearchParams({});}}>All listings</button>
              {(tab === 'transport' || tab === 'dining') && <p className="text-sm">The partner will confirm your {tab === 'transport' ? 'route and pickup time' : 'table and time'}.</p>}

              {data && (
                <p className="font-mono text-xs text-[var(--dds-ink-muted)]">
                  {data.total} {data.total === 1 ? 'listing' : 'listings'}
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Main Content Workspace */}
        <div className="kc-wrap space-y-6">
          {showMap && (
            <MapExplorer
              selectedDestination={destination}
              onSelectDestination={(dest) => updateParams({ destination: dest })}
            />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="min-w-0 lg:col-span-3">
              <FilterPanel
                filters={filterState}
                categories={data?.facets?.styles || []}
                destinations={data?.facets?.destinations}
                resultCount={data?.total}
                onReset={resetAllFilters}
                onChange={(patch) => {
                  const mapped: Record<string, string | boolean | undefined> = { ...patch };
                  if (patch.sort === 'featured') mapped.sort = '';
                  updateParams(mapped);
                }}
              />
            </div>

            <div className="min-w-0 lg:col-span-9 space-y-6">
              {isLoading ? (
                <SkeletonPreset variant="card" count={6} />
              ) : isError ? (
                <ErrorRecoveryBanner onRetry={() => refetch()} />
              ) : data && data.items.length > 0 ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                    {data.items.map(renderProductCard)}
                  </div>

                  {data.totalPages > 1 && (
                    <div className="flex items-center justify-center gap-3 pt-4">
                      <button
                        type="button"
                        disabled={data.page <= 1}
                        onClick={() => updateParams({ page: String(data.page - 1) })}
                        className="h-10 px-3.5 rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1"
                      >
                        <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                        <span>Previous</span>
                      </button>
                      <span className="font-mono text-xs text-[var(--dds-ink-muted)]">
                        Page {data.page} of {data.totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={data.page >= data.totalPages}
                        onClick={() => updateParams({ page: String(data.page + 1) })}
                        className="h-10 px-3.5 rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1"
                      >
                        <span>Next</span>
                        <ChevronRight className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <EmptyState
                  icon={<Sparkles className="w-5 h-5" />}
                  title="No listings match these filters"
                  description="Try other dates or destinations, or ask a local partner for a quote."
                  actionLabel="Clear all filters"
                  onAction={resetAllFilters}
                  secondaryLabel="Request custom quotes"
                  onSecondaryAction={() => openQuoteFor(null)}
                />
              )}
            </div>
          </div>
        </div>
      </div>

      <OfferComparisonSheet
        open={Boolean(compareProduct)}
        onOpenChange={(open) => !open && setCompareProduct(null)}
        product={compareProduct}
        contactsByOrgId={contactsByOrgId}
        onRefreshOffers={() => void refetch()}
      />

      <TripRequestWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        prefillProduct={wizardProduct}
      />
    </PublicMarketplaceShell>
  );
}
