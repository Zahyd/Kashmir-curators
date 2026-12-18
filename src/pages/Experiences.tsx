import React, { useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Compass, Sparkles, ArrowRight } from 'lucide-react';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import {
  PublicMarketplaceShell,
  ExperienceCard,
  SkeletonPreset,
  EmptyState,
  ErrorRecoveryBanner,
} from '@/components/dds';
import { useMarketplaceCatalog } from '@/hooks/useMarketplaceHome';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

const EXPERIENCE_CHIPS = [
  { label: 'All Experiences', value: '' },
  { label: 'Shikara & Alpine Adventure', value: 'ACTIVITY' },
  { label: 'DoT Certified Guides', value: 'GUIDE' },
  { label: 'Wazwan & Heritage Dining', value: 'RESTAURANT' },
];

export default function Experiences() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeCat = searchParams.get('category') || '';
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardProduct, setWizardProduct] = useState<MarketplaceProduct | null>(null);

  const { data, isLoading, isError, refetch } = useMarketplaceCatalog({
    tab: 'experiences',
    category: activeCat || undefined,
    page: 1,
    limit: 24,
  });

  const selectCategory = (val: string) => {
    const next = new URLSearchParams(searchParams);
    if (!val) next.delete('category');
    else next.set('category', val);
    setSearchParams(next);
  };

  return (
    <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar />}>
      <SeoMeta
        title={`Kashmir Local Experiences, Shikara Rides & Certified Guides | ${BRAND_CONFIG.name}`}
        description="Discover curated Shikara sunrise excursions, Gondola ski guides, alpine treks, and authentic Wazwan experiences verified on Kashmir Curators."
      />

      <div className="pt-24 sm:pt-28 pb-16 max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="rounded-2xl bg-[#101714] text-[#FAF9F6] p-6 sm:p-10 border border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <p className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-[#E4B169] font-semibold">
              <Compass className="w-4 h-4" aria-hidden="true" />
              <span>Curated Valley Experiences</span>
            </p>
            <h1 className="dds-editorial-title text-3xl sm:text-4xl lg:text-5xl leading-tight">
              Experiences Across the Kashmir Valley
            </h1>
            <p className="text-sm text-white/75 leading-relaxed">
              Verified Shikara boatmen, Department of Tourism certified guides, alpine treks, and authentic Kashmiri culinary rooms.
            </p>
          </div>
          <Link
            to="/vendor"
            className="h-11 px-5 rounded-xl bg-[#C68B3C] hover:bg-[#B47A2E] text-[#101714] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 shrink-0 self-start md:self-auto dds-transition"
          >
            <span>List Your Experience</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {EXPERIENCE_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => selectCategory(chip.value)}
              className={cn(
                'min-h-[40px] px-4 rounded-xl text-xs font-semibold border dds-transition dds-focus-ring',
                activeCat === chip.value
                  ? 'bg-[var(--dds-brand-primary)] border-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                  : 'bg-[var(--dds-bg-surface)] dds-hairline text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-subtle)]'
              )}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <SkeletonPreset variant="card" count={6} />
        ) : isError ? (
          <ErrorRecoveryBanner onRetry={() => refetch()} />
        ) : data && data.items.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {data.items.map((item) => (
              <ExperienceCard
                key={`${item.itemType}-${item.id}`}
                product={item}
                onQuickRequest={(prod) => {
                  setWizardProduct(prod);
                  setWizardOpen(true);
                }}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Sparkles className="w-5 h-5" />}
            title="No experiences published in this category yet"
            description="Request custom quotes for verified Dal Lake, Gulmarg, or Pahalgam field experiences."
            actionLabel="Request Custom Experiences"
            onAction={() => {
              setWizardProduct(null);
              setWizardOpen(true);
            }}
          />
        )}
      </div>

      <TripRequestWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        prefillProduct={wizardProduct}
      />
    </PublicMarketplaceShell>
  );
}
