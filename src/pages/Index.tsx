import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles, RefreshCw, Compass, BedDouble, Building2 } from 'lucide-react';
import heroImg from '@/assets/kashmir-hero-new.webp';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import SeoMeta from '@/components/SeoMeta';
import { UniversalSearchEngine } from '@/components/marketplace/UniversalSearchEngine';
import { MarketplaceTrustBar } from '@/components/marketplace/MarketplaceTrustBar';
import { CategoryNavigation } from '@/components/marketplace/CategoryNavigation';
import { MarketplaceProductCard } from '@/components/marketplace/MarketplaceProductCard';
import { SeasonalCollection } from '@/components/marketplace/SeasonalCollection';
import { DestinationGrid } from '@/components/marketplace/DestinationGrid';
import { OperatorStorefrontCard } from '@/components/marketplace/OperatorStorefrontCard';
import { PartnerAcquisition } from '@/components/marketplace/PartnerAcquisition';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { Skeleton } from '@/components/ui/skeleton';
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
    typeof window !== 'undefined' ? window.location.origin : 'https://kashmir-curators.vercel.app';

  return (
    <div className="min-h-screen bg-[#FAF7F2] text-[#111827] pb-20 lg:pb-0">
      <SeoMeta
        title="Kashmir Curators — The Tourism Marketplace of Kashmir"
        description="Discover, compare, and book verified Kashmir holiday packages, heritage houseboats, stays, local experiences, and 4x4 transport."
        canonical={canonicalBase}
        schema={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'WebSite',
              '@id': `${canonicalBase}/#website`,
              url: canonicalBase,
              name: 'Kashmir Curators',
              potentialAction: {
                '@type': 'SearchAction',
                target: `${canonicalBase}/explore?search={search_term_string}`,
                'query-input': 'required name=search_term_string',
              },
            },
            {
              '@type': 'Organization',
              '@id': `${canonicalBase}/#organization`,
              name: 'Kashmir Curators',
              url: canonicalBase,
            },
          ],
        }}
      />

      <Navbar />

      <main>
        {/* 1. Atmospheric Full-Bleed Hero & Embedded UniversalSearchEngine */}
        <section className="relative pt-24 pb-12 sm:pt-32 sm:pb-16 overflow-hidden">
          <img
            src={heroImg}
            alt="Dal Lake Shikara and Himalayan peaks in Kashmir"
            fetchPriority="high"
            decoding="sync"
            width={1600}
            height={900}
            className="absolute inset-0 w-full h-full object-cover object-center"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0C231B]/70 via-[#0C231B]/55 to-[#0C231B]/85" />

          <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 text-center">
            <h1 className="font-editorial text-4xl sm:text-5xl lg:text-6xl font-bold text-white tracking-tight leading-[1.1]">
              Kashmir. A World of Experiences.
            </h1>
            <p className="mt-3 sm:mt-4 text-sm sm:text-lg text-white/90 max-w-2xl mx-auto font-normal">
              Discover, compare and book extraordinary journeys from verified local tourism businesses.
            </p>

            <UniversalSearchEngine />
            <MarketplaceTrustBar variant="hero" />
          </div>
        </section>

        {/* 2. 10-Tile Category Discovery Strip */}
        <CategoryNavigation categories={data?.categories} />

        {/* Graceful Backend Wake-up / Retry Banner if API cold starts */}
        {isError && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6">
            <div className="rounded-2xl bg-white border border-[#E7E2D8] p-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs sm:text-sm text-[#374151]">
                Live marketplace catalog is connecting to our server. Retry in a moment if listings are still loading.
              </p>
              <button
                type="button"
                onClick={() => refetch()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#14362B] text-white text-xs font-bold"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Retry Sync</span>
              </button>
            </div>
          </div>
        )}

        {/* Dynamic Admin-Managed Homepage Collections (Campaign / Spotlight Blocks) */}
        {data?.collections && data.collections.length > 0 && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 space-y-3">
            {data.collections
              .filter(
                (col) =>
                  col.sectionType === 'SEASONAL_BANNER' || col.sectionType === 'FEATURED_PRODUCTS'
              )
              .slice(0, 2)
              .map((col) => (
                <div
                  key={col.id}
                  className="rounded-2xl bg-white border border-[#E7E2D8] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm"
                >
                  <div>
                    <span className="text-[10px] font-bold uppercase tracking-widest text-[#9A4D06]">
                      Curated Highlight
                    </span>
                    <h2 className="font-editorial text-xl font-bold text-[#111827]">{col.title}</h2>
                    {col.subtitle && <p className="text-xs text-[#4B5563] mt-0.5">{col.subtitle}</p>}
                  </div>
                  <Link
                    to="/explore"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#14362B] text-white text-xs font-bold shrink-0 self-start sm:self-auto"
                  >
                    <span>Explore Collection</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              ))}
          </section>
        )}

        {/* 3. Trending Packages Grid */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
            <div>
              <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-[#111827]">
                Trending Packages on Kashmir Curators
              </h2>
              <p className="text-sm text-[#4B5563] mt-1">
                Handpicked journeys published directly by verified local travel operators.
              </p>
            </div>
            <Link
              to="/packages"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#14362B] hover:text-[#D9822B] transition-colors shrink-0"
            >
              <span>View All Packages</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          {isLoading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {Array.from({ length: 4 }).map((_, idx) => (
                <div key={idx} className="bg-white rounded-2xl border border-[#E7E2D8] p-4 space-y-3">
                  <Skeleton className="w-full aspect-[16/10] rounded-xl bg-[#F3EDE2]" />
                  <Skeleton className="h-5 w-3/4 bg-[#F3EDE2]" />
                  <Skeleton className="h-4 w-1/2 bg-[#F3EDE2]" />
                </div>
              ))}
            </div>
          ) : data && data.trendingPackages.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {data.trendingPackages.slice(0, 8).map((pkg) => (
                <MarketplaceProductCard
                  key={pkg.id}
                  product={pkg}
                  onQuickRequest={openQuoteModal}
                />
              ))}
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-[#E7E2D8] p-8 text-center space-y-3">
              <Sparkles className="w-7 h-7 text-[#D9822B] mx-auto" />
              <p className="text-sm font-semibold text-[#111827]">
                Verified operator packages are awaiting inventory synchronization.
              </p>
              <button
                type="button"
                onClick={() => openQuoteModal(null)}
                className="px-4 py-2 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-bold"
              >
                Request Custom Operator Quotes
              </button>
            </div>
          )}
        </section>

        {/* 4. Explore Kashmir by Season */}
        <SeasonalCollection campaigns={data?.seasonalCampaigns} />

        {/* 5. Explore Top Destinations */}
        <DestinationGrid destinations={data?.destinations} />

        {/* 6. Unique Stays & Heritage Houseboats */}
        {data && data.stays.length > 0 && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 border-t border-[#E7E2D8]">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#14362B]">
                  <BedDouble className="w-4 h-4 text-[#D9822B]" />
                  Boutique Stays & Houseboats
                </span>
                <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-[#111827] mt-1">
                  Handpicked Heritage Stays
                </h2>
              </div>
              <Link
                to="/hotels"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#14362B] hover:text-[#D9822B]"
              >
                <span>View All Stays</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {data.stays.slice(0, 4).map((stay) => (
                <MarketplaceProductCard
                  key={`${stay.itemType}-${stay.id}`}
                  product={stay}
                  onQuickRequest={openQuoteModal}
                />
              ))}
            </div>
          </section>
        )}

        {/* 7. Curated Local Experiences */}
        {data && data.experiences.length > 0 && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 border-t border-[#E7E2D8]">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#14362B]">
                  <Compass className="w-4 h-4 text-[#D9822B]" />
                  Local Activities & Guides
                </span>
                <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-[#111827] mt-1">
                  Signature Kashmir Experiences
                </h2>
              </div>
              <Link
                to="/experiences"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#14362B] hover:text-[#D9822B]"
              >
                <span>View All Experiences</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {data.experiences.slice(0, 4).map((exp) => (
                <MarketplaceProductCard
                  key={`${exp.itemType}-${exp.id}`}
                  product={exp}
                  onQuickRequest={openQuoteModal}
                />
              ))}
            </div>
          </section>
        )}

        {/* 8. Verified Operator Storefronts */}
        {data && data.operators.length > 0 && (
          <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 border-t border-[#E7E2D8]">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-6">
              <div>
                <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#14362B]">
                  <Building2 className="w-4 h-4 text-[#D9822B]" />
                  Operator Storefronts
                </span>
                <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-[#111827] mt-1">
                  Verified Local Travel Partners
                </h2>
              </div>
              <button
                type="button"
                onClick={() => openQuoteModal(null)}
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#9A4D06] hover:underline shrink-0"
              >
                <span>Request Multi-Operator Quotes</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {data.operators.map((op) => (
                <OperatorStorefrontCard key={op.id} operator={op} />
              ))}
            </div>
          </section>
        )}

        {/* 9. Trust Layer + Partner Acquisition */}
        <PartnerAcquisition advisories={data?.advisories} />
      </main>

      <TripRequestWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        prefillProduct={wizardProduct}
      />

      <Footer />
      <MarketplaceMobileBottomBar />
    </div>
  );
};

export default Index;
