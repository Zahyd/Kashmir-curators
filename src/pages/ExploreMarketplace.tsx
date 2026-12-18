import React, { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Search,
  SlidersHorizontal,
  ShieldCheck,
  X,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  Sparkles,
} from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import SeoMeta from '@/components/SeoMeta';
import { MarketplaceProductCard } from '@/components/marketplace/MarketplaceProductCard';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import { Skeleton } from '@/components/ui/skeleton';
import { useMarketplaceCatalog } from '@/hooks/useMarketplaceHome';
import type { MarketplaceProduct, MarketplaceTab } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

const TABS: Array<{ id: MarketplaceTab; label: string }> = [
  { id: 'all', label: 'All Listings' },
  { id: 'packages', label: 'Packages' },
  { id: 'stays', label: 'Stays' },
  { id: 'experiences', label: 'Experiences' },
  { id: 'transport', label: 'Transport' },
];

const DURATIONS = [
  { label: 'Any duration', value: '' },
  { label: '2–3 Days', value: '2-3' },
  { label: '4–5 Days', value: '4-5' },
  { label: '6–7 Days', value: '6-7' },
  { label: '8+ Days', value: '8+' },
];

export default function ExploreMarketplace() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardProduct, setWizardProduct] = useState<MarketplaceProduct | null>(null);

  const tab = (searchParams.get('tab') as MarketplaceTab) || 'all';
  const category = searchParams.get('category') || '';
  const destination = searchParams.get('destination') || '';
  const search = searchParams.get('search') || '';
  const duration = searchParams.get('duration') || '';
  const verifiedOnly = searchParams.get('verifiedOnly') === 'true';
  const maxPriceParam = searchParams.get('maxPrice') ? Number(searchParams.get('maxPrice')) : undefined;
  const sort = (searchParams.get('sort') as 'recommended' | 'price_asc' | 'price_desc' | 'rating') || 'recommended';
  const page = Math.max(1, Number(searchParams.get('page') || 1) || 1);

  const [searchInput, setSearchInput] = useState(search);

  const queryParams = useMemo(
    () => ({
      tab,
      category: category || undefined,
      destination: destination || undefined,
      search: search || undefined,
      duration: duration || undefined,
      verifiedOnly: verifiedOnly || undefined,
      maxPrice: maxPriceParam,
      sort,
      page,
      limit: 12,
    }),
    [tab, category, destination, search, duration, verifiedOnly, maxPriceParam, sort, page]
  );

  const { data, isLoading, isError, refetch } = useMarketplaceCatalog(queryParams);

  const updateParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(searchParams);
    if (!value) next.delete(key);
    else next.set(key, value);
    if (key !== 'page') next.delete('page');
    setSearchParams(next);
  };

  const resetAllFilters = () => {
    setSearchInput('');
    setSearchParams(tab !== 'all' ? { tab } : {});
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateParam('search', searchInput.trim() || undefined);
  };

  const openQuoteFor = (product?: MarketplaceProduct | null) => {
    setWizardProduct(product || null);
    setWizardOpen(true);
  };

  const renderFilterControls = () => (
    <div className="space-y-6 text-sm">
      <div className="flex items-center justify-between pb-3 border-b border-[#E7E2D8]">
        <h2 className="font-editorial text-lg font-bold text-[#111827]">Filters</h2>
        <button
          type="button"
          onClick={resetAllFilters}
          className="text-xs font-semibold text-[#9A4D06] hover:underline inline-flex items-center gap-1"
        >
          <RotateCcw className="w-3 h-3" />
          Reset
        </button>
      </div>

      {/* Verified Only */}
      <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#FAF7F2] border border-[#E7E2D8] cursor-pointer">
        <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#111827]">
          <ShieldCheck className="w-4 h-4 text-[#14362B]" />
          Verified Operators Only
        </span>
        <input
          type="checkbox"
          checked={verifiedOnly}
          onChange={(e) => updateParam('verifiedOnly', e.target.checked ? 'true' : undefined)}
          className="w-4 h-4 accent-[#14362B]"
        />
      </label>

      {/* Destinations */}
      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280] mb-2">
          Destination
        </h3>
        <div className="space-y-1.5">
          {['', 'Srinagar', 'Gulmarg', 'Pahalgam', 'Sonamarg', 'Yusmarg', 'Doodhpathri'].map((dest) => {
            const active = destination.toLowerCase() === dest.toLowerCase();
            return (
              <button
                key={dest || 'all'}
                type="button"
                onClick={() => updateParam('destination', dest || undefined)}
                className={cn(
                  'w-full text-left px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                  active
                    ? 'bg-[#14362B] text-white font-semibold'
                    : 'hover:bg-[#FAF7F2] text-[#374151]'
                )}
              >
                {dest || 'All Destinations'}
              </button>
            );
          })}
        </div>
      </div>

      {/* Budget Ceiling */}
      <div>
        <label
          htmlFor="explore-budget-select"
          className="block text-xs font-bold uppercase tracking-wider text-[#6B7280] mb-2"
        >
          Max Budget
        </label>
        <select
          id="explore-budget-select"
          value={maxPriceParam ? String(maxPriceParam) : ''}
          onChange={(e) => updateParam('maxPrice', e.target.value || undefined)}
          className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-xs font-semibold text-[#111827]"
        >
          <option value="">Any Budget</option>
          <option value="15000">Up to ₹15,000</option>
          <option value="25000">Up to ₹25,000</option>
          <option value="50000">Up to ₹50,000</option>
          <option value="100000">Up to ₹1,00,000</option>
        </select>
      </div>

      {/* Duration */}
      <div>
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280] mb-2">
          Duration
        </h3>
        <div className="flex flex-wrap gap-1.5">
          {DURATIONS.map((d) => (
            <button
              key={d.value || 'any'}
              type="button"
              onClick={() => updateParam('duration', d.value || undefined)}
              className={cn(
                'px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors',
                duration === d.value
                  ? 'bg-[#14362B] border-[#14362B] text-white'
                  : 'bg-white border-[#E7E2D8] text-[#374151] hover:border-[#14362B]'
              )}
            >
              {d.label}
            </button>
          ))}
        </div>
      </div>

      {/* Need custom itinerary */}
      <div className="p-4 rounded-xl bg-[#14362B] text-white space-y-2">
        <p className="text-xs font-bold text-[#F6B668] uppercase tracking-wider">Custom Brief</p>
        <p className="text-xs text-white/85">
          Want competing quotes from multiple verified Kashmir operators?
        </p>
        <button
          type="button"
          onClick={() => openQuoteFor(null)}
          className="w-full h-9 rounded-lg bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-bold"
        >
          Request Custom Quotes
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#111827] pb-20 lg:pb-0">
      <SeoMeta
        title="Explore Kashmir Marketplace | Packages, Stays, Experiences & Transport"
        description="Search and compare verified Kashmir holiday packages, heritage houseboats, hotels, local experiences, and 4x4 transport."
      />
      <Navbar />

      <main className="pt-24 sm:pt-28 pb-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        {/* Top Marketplace Search & Tabs Header */}
        <div className="space-y-4 pb-6 border-b border-[#E7E2D8]">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <h1 className="font-editorial text-3xl sm:text-4xl font-bold text-[#111827]">
                Explore the Kashmir Marketplace
              </h1>
              <p className="text-sm text-[#4B5563] mt-1">
                Compare moderated journeys, heritage stays, activities, and 4x4 transport from verified operators.
              </p>
            </div>

            <form onSubmit={handleSearchSubmit} className="flex w-full md:w-96 gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search Gulmarg, houseboat, trekking..."
                  aria-label="Search marketplace"
                  className="w-full h-11 pl-9 pr-3 rounded-xl bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                />
              </div>
              <button
                type="submit"
                className="h-11 px-4 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-sm font-bold shrink-0"
              >
                Search
              </button>
            </form>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => updateParam('tab', t.id === 'all' ? undefined : t.id)}
                  className={cn(
                    'px-4 py-2 rounded-full text-xs font-bold border transition-colors whitespace-nowrap',
                    tab === t.id
                      ? 'bg-[#14362B] border-[#14362B] text-white'
                      : 'bg-white border-[#E7E2D8] text-[#374151] hover:border-[#14362B]'
                  )}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(true)}
                className="lg:hidden h-10 px-3 rounded-xl bg-white border border-[#E7E2D8] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                Filters
              </button>

              <select
                aria-label="Sort marketplace results"
                value={sort}
                onChange={(e) => updateParam('sort', e.target.value)}
                className="h-10 px-3 rounded-xl bg-white border border-[#E7E2D8] text-xs font-semibold text-[#111827]"
              >
                <option value="recommended">Recommended</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="rating">Highest Reviewed</option>
              </select>
            </div>
          </div>
        </div>

        {/* Main 2-Column Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 pt-6">
          {/* Desktop Sidebar */}
          <aside className="hidden lg:block lg:col-span-3">
            <div className="sticky top-24 bg-white rounded-2xl border border-[#E7E2D8] p-5 shadow-sm">
              {renderFilterControls()}
            </div>
          </aside>

          {/* Catalog Grid */}
          <div className="lg:col-span-9 space-y-6">
            {/* Active Result Summary */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#4B5563]">
              <span>
                {data
                  ? `Showing ${data.items.length} of ${data.total} verified ${data.total === 1 ? 'listing' : 'listings'}`
                  : 'Loading marketplace listings...'}
              </span>
              {category && (
                <button
                  type="button"
                  onClick={() => updateParam('category', undefined)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white border border-[#E7E2D8] text-[#14362B] font-semibold"
                >
                  <span>Category: {category}</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {isLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="bg-white rounded-2xl border border-[#E7E2D8] p-4 space-y-3">
                    <Skeleton className="w-full aspect-[16/10] rounded-xl bg-[#F3EDE2]" />
                    <Skeleton className="h-5 w-3/4 bg-[#F3EDE2]" />
                    <Skeleton className="h-4 w-1/2 bg-[#F3EDE2]" />
                  </div>
                ))}
              </div>
            ) : isError ? (
              <div className="bg-white rounded-2xl border border-[#E7E2D8] p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-[#111827]">
                  Marketplace catalog is warming up.
                </p>
                <p className="text-xs text-[#4B5563]">
                  Our backend server may be resuming from sleep. Click retry to load live verified listings.
                </p>
                <button
                  type="button"
                  onClick={() => refetch()}
                  className="px-4 py-2 rounded-xl bg-[#14362B] text-white text-xs font-bold"
                >
                  Retry Search
                </button>
              </div>
            ) : data && data.items.length > 0 ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
                  {data.items.map((item) => (
                    <MarketplaceProductCard
                      key={`${item.itemType}-${item.id}`}
                      product={item}
                      onQuickRequest={openQuoteFor}
                    />
                  ))}
                </div>

                {/* Pagination */}
                {data.totalPages > 1 && (
                  <div className="flex items-center justify-center gap-2 pt-4">
                    <button
                      type="button"
                      disabled={data.page <= 1}
                      onClick={() => updateParam('page', String(data.page - 1))}
                      className="h-10 px-3 rounded-xl bg-white border border-[#E7E2D8] text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      Prev
                    </button>
                    <span className="text-xs font-semibold text-[#374151] px-2">
                      Page {data.page} of {data.totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={data.page >= data.totalPages}
                      onClick={() => updateParam('page', String(data.page + 1))}
                      className="h-10 px-3 rounded-xl bg-white border border-[#E7E2D8] text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1"
                    >
                      Next
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="bg-white rounded-2xl border border-[#E7E2D8] p-10 text-center space-y-4">
                <Sparkles className="w-8 h-8 text-[#D9822B] mx-auto" />
                <div>
                  <h3 className="font-editorial text-xl font-bold text-[#111827]">
                    No verified listings match these filters
                  </h3>
                  <p className="text-xs text-[#4B5563] mt-1 max-w-md mx-auto">
                    Try clearing one of your filters or submit a custom trip brief so our verified operators can prepare tailored quotes.
                  </p>
                </div>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="px-4 py-2.5 rounded-xl border border-[#14362B] text-[#14362B] text-xs font-bold"
                  >
                    Clear All Filters
                  </button>
                  <button
                    type="button"
                    onClick={() => openQuoteFor(null)}
                    className="px-4 py-2.5 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-bold"
                  >
                    Request Custom Quotes
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Mobile Filter Drawer */}
      {mobileFiltersOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-black/40 flex justify-end">
          <div className="w-80 max-w-full bg-white h-full p-5 overflow-y-auto shadow-2xl">
            <div className="flex justify-end mb-2">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen(false)}
                aria-label="Close filters"
                className="p-2 rounded-lg border border-[#E7E2D8]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {renderFilterControls()}
          </div>
        </div>
      )}

      <TripRequestWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        prefillProduct={wizardProduct}
      />

      <Footer />
      <MarketplaceMobileBottomBar />
    </div>
  );
}
