import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BedDouble,
  Building2,
  Car,
  Compass,
  Package,
  Radio,
  Sparkles,
} from 'lucide-react';
import heroImg from '@/assets/kashmir-hero-new.webp';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { CategoryNavigation } from '@/components/marketplace/CategoryNavigation';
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

const OS_MODES = [
  { code: '01', label: 'Packages', sub: 'Multi-day verified routes', href: '/explore?tab=packages', icon: Package },
  { code: '02', label: 'Stays', sub: 'Hotels & Dal houseboats', href: '/explore?tab=stays', icon: BedDouble },
  { code: '03', label: 'Experiences', sub: 'Gondola, treks & craft', href: '/explore?tab=experiences', icon: Compass },
  { code: '04', label: '4x4 Fleet', sub: 'Private mountain transit', href: '/explore?tab=transport', icon: Car },
];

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

  const primaryAdvisory = data?.advisories?.[0] ?? null;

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

      {/* 1. Asymmetric Destination OS Bento Viewport */}
      <section className="bg-[#090F0D] text-[#FAF9F6] pt-14 border-b border-white/10 dds-os-grid-bg">
        <div className="max-w-[1600px] mx-auto p-3 sm:p-4 lg:p-5 grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 min-h-[calc(100svh-3.5rem)]">
          {/* Primary Hero Stage (8 Cols) — Monumental Type + Docked Dark OS Command Strip */}
          <div className="lg:col-span-8 relative rounded-2xl overflow-hidden border border-white/15 bg-[#0D1613] flex flex-col justify-between min-h-[540px] lg:min-h-[600px]">
            <img
              src={heroImg}
              alt="Dal Lake wooden shikara drifting beneath snow-capped Zabarwan peaks in Kashmir"
              fetchPriority="high"
              decoding="sync"
              width={1920}
              height={1080}
              className="absolute inset-0 w-full h-full object-cover object-[center_42%]"
            />
            <div aria-hidden="true" className="absolute inset-0 dds-hero-scrim pointer-events-none" />

            {/* Top Precision Telemetry Strip */}
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-7 pt-4 sm:pt-6">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#090F0D]/75 border border-white/15 backdrop-blur-md text-[10px] font-mono uppercase tracking-[0.18em] text-[#E4B169]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                <span>34.0837° N · 74.7973° E</span>
              </div>
              <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-md bg-[#090F0D]/75 border border-white/15 backdrop-blur-md text-[10px] font-mono uppercase tracking-[0.18em] text-white/75">
                ELEV 1,585M · SRINAGAR SECTOR
              </span>
            </div>

            {/* Monumental Bold OS Headline */}
            <div className="relative z-10 px-4 sm:px-7 pt-14 pb-6 sm:pb-8 space-y-4">
              <h1
                className="dds-os-display text-[#FAF9F6] uppercase leading-[0.9] tracking-[-0.045em] drop-shadow-[0_6px_28px_rgba(0,0,0,0.45)]"
                style={{ fontSize: 'clamp(3rem, 6.2vw + 0.6rem, 6.25rem)' }}
              >
                Kashmir.
                <span className="block text-[#FAF9F6] mt-1">
                  Operated<span className="text-[#E4B169]">.</span>
                </span>
              </h1>
              <div className="flex items-start gap-3 max-w-xl">
                <span className="w-8 h-[2px] bg-[#C68B3C] mt-2.5 shrink-0" aria-hidden="true" />
                <p className="text-sm sm:text-[15px] text-[#FAF9F6]/90 leading-relaxed font-normal">
                  One verified operating system for heritage houseboats, alpine ski departures, mountain 4x4 fleets, and real-time valley routing.
                </p>
              </div>
            </div>

            {/* Docked Dark OS Command Strip */}
            <div className="relative z-10">
              <SearchDock variant="os" />
            </div>
          </div>

          {/* Right Live OS Stack (4 Cols) — 3 Balanced Full-Height Hairline Bento Modules */}
          <div className="lg:col-span-4 flex flex-col gap-3 sm:gap-4">
            {/* Module A: Live Valley Radar */}
            <div className="rounded-2xl border border-white/15 bg-[#101916] p-5 flex flex-col justify-between min-h-[168px]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-[10px] font-mono uppercase tracking-[0.18em] text-[#E4B169] font-semibold">
                  <Radio className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Valley Radar</span>
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 font-mono text-[10px] uppercase">
                  {primaryAdvisory ? primaryAdvisory.status : 'Live Desk'}
                </span>
              </div>

              <div className="my-3 space-y-1">
                <p className="dds-os-display text-xl text-[#FAF9F6] leading-tight">
                  {primaryAdvisory ? primaryAdvisory.location : 'Srinagar · Gulmarg · Pahalgam'}
                </p>
                <p className="text-xs text-white/65 line-clamp-2 leading-relaxed">
                  {primaryAdvisory
                    ? primaryAdvisory.message
                    : 'Direct concierge verification, highway alerts & seasonal pass guidance.'}
                </p>
              </div>

              <Link
                to="/travel-status"
                className="inline-flex items-center justify-between pt-3 border-t border-white/10 text-xs font-mono uppercase tracking-[0.12em] text-[#E4B169] hover:text-[#FAF9F6] transition-colors"
              >
                <span>Open Road Radar</span>
                <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </div>

            {/* Module B: 2x2 OS Mode Launchers (fills vertical space cleanly) */}
            <div className="flex-1 grid grid-cols-2 grid-rows-2 gap-3">
              {OS_MODES.map((mode) => {
                const Icon = mode.icon;
                return (
                  <Link
                    key={mode.code}
                    to={mode.href}
                    className="group rounded-2xl border border-white/15 bg-[#101916] hover:bg-[#16231E] hover:border-[#C68B3C]/60 p-4 flex flex-col justify-between min-h-[126px] transition-colors dds-focus-ring"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-[10px] text-white/60">{mode.code}</span>
                      <Icon className="w-4 h-4 text-[#E4B169]" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="dds-os-display text-base text-[#FAF9F6] flex items-center justify-between">
                        <span>{mode.label}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-white/60 group-hover:text-[#E4B169] transition-colors" aria-hidden="true" />
                      </p>
                      <p className="text-[11px] text-white/70 mt-0.5 leading-snug">{mode.sub}</p>
                    </div>
                  </Link>
                );
              })}
            </div>

            {/* Module C: Private Route Builder (Alpine Forest Action Tile) */}
            <div className="rounded-2xl border border-[#2A6B57]/60 bg-[#163D32] p-5 flex flex-col justify-between min-h-[154px]">
              <div className="space-y-1.5">
                <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#E4B169] font-semibold">
                  Concierge Dispatch
                </p>
                <p className="dds-os-display text-2xl text-[#FAF9F6] leading-tight">
                  Custom Valley Itinerary
                </p>
                <p className="text-xs text-[#FAF9F6]/75 leading-relaxed">
                  Compare itemized quotations from KYC-verified Srinagar operators.
                </p>
              </div>
              <div className="flex items-center gap-2 pt-4">
                <button
                  type="button"
                  onClick={() => openQuoteModal(null)}
                  className="flex-1 h-10 px-4 rounded-lg bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] text-xs font-bold inline-flex items-center justify-center gap-2 dds-transition dds-focus-ring"
                >
                  <span>Build My Route</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
                <Link
                  to="/vendor"
                  className="h-10 px-3.5 rounded-lg border border-white/25 hover:bg-white/10 text-[#FAF9F6] text-xs font-semibold inline-flex items-center whitespace-nowrap dds-transition"
                >
                  Partner Hub
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Architectural Hairline Discovery Rail */}
      <CategoryNavigation categories={data?.categories} />

      {/* 3. Graceful Cold-Start Recovery Banner */}
      {isError && (
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-6">
          <ErrorRecoveryBanner onRetry={() => refetch()} />
        </div>
      )}

      {/* 4. Admin-Managed Dynamic Collections */}
      {data?.collections && data.collections.length > 0 && (
        <section className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-3">
          {data.collections
            .filter(
              (col) =>
                col.sectionType === 'SEASONAL_BANNER' || col.sectionType === 'FEATURED_PRODUCTS'
            )
            .slice(0, 2)
            .map((col) => (
              <div
                key={col.id}
                className="rounded-xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div>
                  <p className="text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                    Curated Spotlight
                  </p>
                  <h2 className="dds-os-display text-2xl text-[var(--dds-ink-primary)] mt-0.5">
                    {col.title}
                  </h2>
                  {col.subtitle && (
                    <p className="text-xs sm:text-sm text-[var(--dds-ink-muted)] mt-1">{col.subtitle}</p>
                  )}
                </div>
                <Link
                  to="/explore"
                  className="h-10 px-4 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-bold inline-flex items-center gap-2 shrink-0 self-start sm:self-auto dds-transition"
                >
                  <span>Explore collection</span>
                  <ArrowRight className="w-3.5 h-3.5 text-[#E4B169]" aria-hidden="true" />
                </Link>
              </div>
            ))}
        </section>
      )}

      {/* 5. Trending Packages Showcase */}
      <section className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 pb-5 border-b border-[var(--dds-border-strong)]">
          <div>
            <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
              01 / Verified Departures
            </p>
            <h2 className="dds-os-display text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
              Trending Journeys Across Kashmir
            </h2>
          </div>
          <Link
            to="/packages"
            className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-[0.14em] font-semibold text-[var(--dds-brand-primary)] hover:opacity-80 dds-transition shrink-0"
          >
            <span>All packages</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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

      {/* 6. Explore Kashmir by Season (Dark Obsidian Architectural Bento) */}
      <SeasonalCollection campaigns={data?.seasonalCampaigns} />

      {/* 7. Signature Valley Corridors */}
      <DestinationGrid destinations={data?.destinations} />

      {/* 8. Heritage Houseboats & Boutique Stays */}
      {data && data.stays.length > 0 && (
        <section className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 border-t border-[var(--dds-border-strong)]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 pb-5 border-b border-[var(--dds-border-strong)]">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                <span>04 /</span>
                <BedDouble className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Stays &amp; Houseboats</span>
              </p>
              <h2 className="dds-os-display text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
                Handpicked Heritage Stays
              </h2>
            </div>
            <Link
              to="/hotels"
              className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-[0.14em] font-semibold text-[var(--dds-brand-primary)] hover:opacity-80 dds-transition"
            >
              <span>All stays</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
        <section className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 border-t border-[var(--dds-border-strong)]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 pb-5 border-b border-[var(--dds-border-strong)]">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                <span>05 /</span>
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Field Activities</span>
              </p>
              <h2 className="dds-os-display text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
                Signature Local Experiences
              </h2>
            </div>
            <Link
              to="/experiences"
              className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-[0.14em] font-semibold text-[var(--dds-brand-primary)] hover:opacity-80 dds-transition"
            >
              <span>All experiences</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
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
        <section className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 border-t border-[var(--dds-border-strong)]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8 pb-5 border-b border-[var(--dds-border-strong)]">
            <div>
              <p className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                <span>06 /</span>
                <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Operator Storefronts</span>
              </p>
              <h2 className="dds-os-display text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
                Verified Local Travel Partners
              </h2>
            </div>
            <button
              type="button"
              onClick={() => openQuoteModal(null)}
              className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-[0.14em] font-semibold text-[var(--dds-accent-saffron-ink)] hover:underline shrink-0"
            >
              <span>Multi-operator quotes</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {data.operators.map((op) => (
              <OperatorCard key={op.id} organization={op} />
            ))}
          </div>
        </section>
      )}

      {/* 11. Trust Layer & 4-Workspace Operating System Switcher */}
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
