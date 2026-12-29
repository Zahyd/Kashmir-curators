import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Clock, ChevronRight, MessageSquare } from 'lucide-react';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import {
  PublicMarketplaceShell,
  VerificationBadge,
  ReviewSummary,
  PackageCard,
  StayCard,
  ExperienceCard,
  TransportCard,
  SkeletonPreset,
  EmptyState,
  SupplierReliabilityBadge,
} from '@/components/dds';
import { useOperatorStorefront } from '@/hooks/useMarketplaceHome';
import { fetchOperatorReliability, type MarketplaceProduct } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

type StorefrontTab = 'packages' | 'hotels' | 'experiences' | 'cabs' | 'reviews';

export default function OperatorStorefrontPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data, isLoading, isError } = useOperatorStorefront(slug);
  const reliabilityQuery = useQuery({
    queryKey: ['operator-reliability', slug],
    queryFn: () => fetchOperatorReliability(String(slug || '')),
    enabled: Boolean(slug),
    staleTime: 30_000,
    retry: 1,
  });
  const [activeTab, setActiveTab] = useState<StorefrontTab>('packages');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardProduct, setWizardProduct] = useState<MarketplaceProduct | null>(null);

  const op = data?.operator;

  const openQuoteModal = (prod?: MarketplaceProduct | null) => {
    setWizardProduct(prod || null);
    setWizardOpen(true);
  };

  const tabCounts = {
    packages: data?.packages.length || 0,
    hotels: data?.hotels.length || 0,
    experiences: data?.experiences.length || 0,
    cabs: data?.cabs.length || 0,
    reviews: data?.reviews.length || 0,
  };

  const activeItems =
    activeTab === 'packages'
      ? data?.packages || []
      : activeTab === 'hotels'
        ? data?.hotels || []
        : activeTab === 'experiences'
          ? data?.experiences || []
          : activeTab === 'cabs'
            ? data?.cabs || []
            : [];

  return (
    <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar />}>
      <SeoMeta
        title={op ? `${op.name} — Verified Kashmir Operator | ${BRAND_CONFIG.name}` : 'Operator Storefront'}
        description={
          op?.branding?.tagline ||
          `Browse curated Kashmir travel offerings published directly by ${op?.name || 'our verified operator'}.`
        }
        schema={
          op
            ? {
                '@context': 'https://schema.org',
                '@type': 'TravelAgency',
                name: op.name,
                address: {
                  '@type': 'PostalAddress',
                  addressLocality: op.city || 'Srinagar',
                  addressRegion: op.state || 'Jammu & Kashmir',
                  addressCountry: 'IN',
                },
              }
            : undefined
        }
      />

      <div className="pt-24 sm:pt-28 pb-16 max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-[var(--dds-ink-muted)]">
          <Link to="/" className="hover:text-[var(--dds-brand-primary)]">
            Marketplace
          </Link>
          <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="text-[var(--dds-ink-primary)] font-semibold truncate">
            {op?.name || slug}
          </span>
        </nav>

        {isLoading ? (
          <SkeletonPreset variant="pdp" />
        ) : isError || !op ? (
          <EmptyState
            title="Operator storefront unavailable"
            description="This partner profile may still be completing compliance verification or is no longer active."
            actionLabel="Browse Marketplace"
            actionHref="/explore"
          />
        ) : (
          <>
            {/* Editorial Flagship Operator Header */}
            <section className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-3 max-w-3xl">
                <div className="flex flex-wrap items-center gap-2">
                  {op.isMarketplaceVerified && (
                    <VerificationBadge
                      variant="verified"
                      licenseNumber={op.branding?.licenseNumber}
                    />
                  )}
                  <span className="inline-flex items-center gap-1 text-xs text-[var(--dds-ink-muted)]">
                    <MapPin className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                    {op.city || 'Srinagar'}, {op.state || 'Jammu & Kashmir'}
                  </span>
                  {op.branding?.operatingSince && (
                    <span className="inline-flex items-center gap-1 text-xs text-[var(--dds-ink-muted)] font-mono">
                      <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                      Since {op.branding.operatingSince}
                    </span>
                  )}
                </div>

                <h1 className="dds-os-display text-3xl sm:text-4xl lg:text-5xl text-[var(--dds-ink-primary)]">
                  {op.branding?.agencyName || op.name}
                </h1>

                {op.branding?.tagline && (
                  <p className="text-sm sm:text-base text-[var(--dds-ink-secondary)] leading-relaxed">
                    {op.branding.tagline}
                  </p>
                )}

                {reliabilityQuery.data && (
                  <SupplierReliabilityBadge metrics={reliabilityQuery.data} className="max-w-xl" />
                )}
              </div>

              <div className="flex flex-col sm:flex-row lg:flex-col items-start sm:items-center lg:items-end gap-3 shrink-0">
                <ReviewSummary
                  compact
                  rating={op.rating || null}
                  reviewCount={op.reviewCount || 0}
                />
                <button
                  type="button"
                  onClick={() => openQuoteModal(null)}
                  className="h-11 px-5 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 dds-transition"
                >
                  <MessageSquare className="w-4 h-4 text-[#E4B169]" aria-hidden="true" />
                  <span>Direct Quote Request</span>
                </button>
              </div>
            </section>

            {/* Inventory Category Switcher */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar border-b dds-hairline pb-3">
              {(
                [
                  ['packages', `Packages (${tabCounts.packages})`],
                  ['hotels', `Stays (${tabCounts.hotels})`],
                  ['experiences', `Experiences (${tabCounts.experiences})`],
                  ['cabs', `Transport (${tabCounts.cabs})`],
                  ['reviews', `Reviews (${tabCounts.reviews})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={cn(
                    'min-h-[40px] px-4 rounded-xl text-xs font-semibold border whitespace-nowrap dds-transition dds-focus-ring',
                    activeTab === key
                      ? 'bg-[var(--dds-brand-primary)] border-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                      : 'bg-[var(--dds-bg-surface)] dds-hairline text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-subtle)]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeTab === 'reviews' ? (
              <ReviewSummary
                rating={op.rating || null}
                reviewCount={op.reviewCount || 0}
                reviews={data.reviews.map((r) => ({
                  id: r.id,
                  authorName: r.userName,
                  rating: r.rating,
                  comment: r.text,
                  verifiedBooking: true,
                }))}
              />
            ) : activeItems.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {activeItems.map((item) => {
                  const key = `${item.itemType}-${item.id}`;
                  if (activeTab === 'hotels') {
                    return <StayCard key={key} product={item} onQuickRequest={openQuoteModal} />;
                  }
                  if (activeTab === 'experiences') {
                    return <ExperienceCard key={key} product={item} onQuickRequest={openQuoteModal} />;
                  }
                  if (activeTab === 'cabs') {
                    return <TransportCard key={key} product={item} onQuickRequest={openQuoteModal} />;
                  }
                  return <PackageCard key={key} product={item} onQuickRequest={openQuoteModal} />;
                })}
              </div>
            ) : (
              <EmptyState
                title="No public offerings in this section yet"
                description={`Send a direct trip requirement to ${op.name} for custom dates and inventory.`}
                actionLabel={`Request proposal from ${op.name}`}
                onAction={() => openQuoteModal(null)}
              />
            )}
          </>
        )}
      </div>

      <TripRequestWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        prefillProduct={wizardProduct}
        prefillOperatorSlug={op?.slug || slug}
        prefillOperatorName={op?.name || null}
      />
    </PublicMarketplaceShell>
  );
}
