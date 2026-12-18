import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, BedDouble, Building2, Compass, Sparkles } from 'lucide-react';
import heroImg from '@/assets/kashmir-hero-new.webp';
import gulmargImg from '@/assets/gulmarg.webp';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { CategoryNavigation } from '@/components/marketplace/CategoryNavigation';
import { MarketplaceTrustBar } from '@/components/marketplace/MarketplaceTrustBar';
import { SeasonalCollection } from '@/components/marketplace/SeasonalCollection';
import { DestinationGrid } from '@/components/marketplace/DestinationGrid';
import { PartnerAcquisition } from '@/components/marketplace/PartnerAcquisition';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import {
  PublicMarketplaceShell,
  SearchDock,
  PackageCard,
  StayCard,
  ExperienceCard,
  OperatorCard,
  SkeletonPreset,
  ErrorRecoveryBanner,
  EmptyState,
} from '@/components/dds';
import { useMarketplaceHome } from '@/hooks/useMarketplaceHome';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';

const Index = () => {
  const { data, isLoading, isError, refetch } = useMarketplaceHome();
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardProduct, setWizardProduct] = useState<MarketplaceProduct | null>(null);

  const openQuoteModal = (product?: MarketplaceProduct | null) => {
    setWizardProduct(product || null);
    setWizardOpen(true);
  };

  const canonicalBase =
    typeof window !== 'undefined' ? window.location.origin : BRAND_CONFIG.domainUrl;

  return (
    <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar />}>
      <SeoMeta
        title={`${BRAND_CONFIG.name} — ${BRAND_CONFIG.marketplaceSubtitle}`}
        description="Discover, compare, and book verified Kashmir holiday packages, heritage houseboats, stays, local experiences, and 4x4 transport."
        canonical={canonicalBase}
        schema={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'WebSite',
              '@id': `${canonicalBase}/#website`,
              url: canonicalBase,
              name: BRAND_CONFIG.name,
              potentialAction: {
                '@type': 'SearchAction',
                target: `${canonicalBase}/explore?search={search_term_string}`,
                'query-input': 'required name=search_term_string',
              },
            },
            {
              '@type': 'Organization',
              '@id': `${canonicalBase}/#organization`,
              name: BRAND_CONFIG.name,
              url: canonicalBase,
            },
          ],
        }}
      />

      {/* 1. Asymmetric Luxury Editorial Hero + Multimodal SearchDock */}
      <section className="relative pt-24 pb-10 sm:pt-28 sm:pb-14 border-b dds-hairline bg-[var(--dds-bg-canvas)] overflow-hidden">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
            {/* Editorial Copy Column */}
            <div className="lg:col-span-7 space-y-5">
              <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                <span className="w-6 h-px bg-[#C68B3C]" aria-hidden="true" />
                <span>{BRAND_CONFIG.marketplaceSubtitle}</span>
              </div>

              <h1
                className="dds-editorial-title text-[var(--dds-ink-primary)] tracking-tight leading-[1.03]"
                style={{ fontSize: 'var(--dds-text-hero)' }}
              >
                Kashmir. A World of Experiences.
              </h1>

              <p className="text-sm sm:text-base lg:text-lg text-[var(--dds-ink-secondary)] max-w-2xl leading-relaxed">
                Discover, compare, and book extraordinary journeys directly with KYC-verified Srinagar operators, Nigeen heritage houseboats, and mountain 4x4 fleets.
              </p>

              <MarketplaceTrustBar variant="hero" />
            </div>

            {/* Asymmetric Visual Frame */}
            <div className="lg:col-span-5 relative">
              <div className="grid grid-cols-12 gap-3 items-end">
                <div className="col-span-8 rounded-2xl overflow-hidden border dds-hairline aspect-[4/3] bg-[var(--dds-bg-subtle)] shadow-[var(--dds-shadow-raised)]">
                  <img
                    src={heroImg}
                    alt="Dal Lake wooden shikara and Himalayan ridgeline in Kashmir"
                    fetchPriority="high"
                    decoding="sync"
                    width={960}
                    height={720}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="col-span-4 rounded-2xl overflow-hidden border dds-hairline aspect-[3/4] bg-[var(--dds-bg-subtle)] shadow-[var(--dds-shadow-raised)]">
                  <img
                    src={gulmargImg}
                    alt="Gulmarg snow slopes and alpine gondola corridor"
                    loading="eager"
                    decoding="async"
                    width={480}
                    height={640}
                    className="w-full h-full object-cover"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Integrated Multimodal SearchDock */}
          <div className="mt-8 sm:mt-10">
            <SearchDock />
          </div>
        </div>
      </section>

      {/* 2. Warm Ivory Curated Discovery Rail */}
      <CategoryNavigation categories={data?.categories} />

      {/* 3. Graceful Cold-Start Recovery Banner */}
      {isError && (
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-6">
          <ErrorRecoveryBanner onRetry={() => refetch()} />
        </div>
      )}

      {/* 4. Admin-Managed Dynamic Collections */}
      {data?.collections && data.collections.length > 0 && (
        <section className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-3">
          {data.collections
            .filter(
              (col) =>
                col.sectionType === 'SEASONAL_BANNER' || col.sectionType === 'FEATURED_PRODUCTS'
            )
            .slice(0, 2)
            .map((col) => (
              <div
                key={col.id}
                className="rounded-2xl bg-[var(--dds-bg-surface)] border dds-hairline p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                    Curated Spotlight
                  </p>
                  <h2 className="dds-editorial-title text-2xl text-[var(--dds-ink-primary)] mt-0.5">
                    {col.title}
                  </h2>
                  {col.subtitle && (
                    <p className="text-xs sm:text-sm text-[var(--dds-ink-muted)] mt-1">{col.subtitle}</p>
                  )}
                </div>
                <Link
                  to="/explore"
                  className="h-10 px-4 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center gap-2 shrink-0 self-start sm:self-auto dds-transition"
                >
                  <span>Explore collection</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#E4B169]" aria-hidden="true" />
                </Link>
              </div>
            ))}
        </section>
      )}

      {/* 5. Trending Packages Showcase */}
      <section className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
              Verified Departures
            </p>
            <h2 className="dds-editorial-title text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
              Trending Journeys Across Kashmir
            </h2>
          </div>
          <Link
            to="/packages"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dds-brand-primary)] hover:opacity-80 dds-transition shrink-0"
          >
            <span>View all packages</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        {isLoading ? (
          <SkeletonPreset variant="card" count={3} />
        ) : data && data.trendingPackages.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {data.trendingPackages.slice(0, 8).map((pkg) => (
              <PackageCard key={pkg.id} product={pkg} onQuickRequest={openQuoteModal} />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<Sparkles className="w-5 h-5" />}
            title="Verified operator packages are syncing"
            description="Request custom quotations from verified Srinagar & Gulmarg operators while catalog records complete synchronization."
            actionLabel="Request Custom Operator Quotes"
            onAction={() => openQuoteModal(null)}
          />
        )}
      </section>

      {/* 6. Explore Kashmir by Season (Asymmetric Bento) */}
      <SeasonalCollection campaigns={data?.seasonalCampaigns} />

      {/* 7. Signature Valley Corridors */}
      <DestinationGrid destinations={data?.destinations} />

      {/* 8. Heritage Houseboats & Boutique Stays */}
      {data && data.stays.length > 0 && (
        <section className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 border-t dds-hairline">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                <BedDouble className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Boutique Stays & Houseboats</span>
              </p>
              <h2 className="dds-editorial-title text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
                Handpicked Heritage Stays
              </h2>
            </div>
            <Link
              to="/hotels"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dds-brand-primary)] hover:opacity-80 dds-transition"
            >
              <span>View all stays</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {data.stays.slice(0, 4).map((stay) => (
              <StayCard key={`${stay.itemType}-${stay.id}`} product={stay} onQuickRequest={openQuoteModal} />
            ))}
          </div>
        </section>
      )}

      {/* 9. Signature Kashmir Experiences */}
      {data && data.experiences.length > 0 && (
        <section className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 border-t dds-hairline">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Curated Field Activities</span>
              </p>
              <h2 className="dds-editorial-title text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
                Signature Local Experiences
              </h2>
            </div>
            <Link
              to="/experiences"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dds-brand-primary)] hover:opacity-80 dds-transition"
            >
              <span>View all experiences</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {data.experiences.slice(0, 4).map((exp) => (
              <ExperienceCard
                key={`${exp.itemType}-${exp.id}`}
                product={exp}
                onQuickRequest={openQuoteModal}
              />
            ))}
          </div>
        </section>
      )}

      {/* 10. Verified Local Operator Storefronts */}
      {data && data.operators.length > 0 && (
        <section className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 border-t dds-hairline">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Operator Storefronts</span>
              </p>
              <h2 className="dds-editorial-title text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
                Verified Local Travel Partners
              </h2>
            </div>
            <button
              type="button"
              onClick={() => openQuoteModal(null)}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dds-accent-saffron-ink)] hover:underline shrink-0"
            >
              <span>Request multi-operator quotes</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.operators.map((op) => (
              <OperatorCard key={op.id} organization={op} />
            ))}
          </div>
        </section>
      )}

      {/* 11. Trust Layer & Partner Ecosystem */}
      <PartnerAcquisition advisories={data?.advisories} />

      <TripRequestWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        prefillProduct={wizardProduct}
      />
    </PublicMarketplaceShell>
  );
};

export default Index;
