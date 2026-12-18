import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ShieldCheck,
  MapPin,
  Star,
  Clock,
  ArrowRight,
  ChevronRight,
  MessageSquare,
} from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import SeoMeta from '@/components/SeoMeta';
import { MarketplaceProductCard } from '@/components/marketplace/MarketplaceProductCard';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import { Skeleton } from '@/components/ui/skeleton';
import { useOperatorStorefront } from '@/hooks/useMarketplaceHome';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

type StorefrontTab = 'packages' | 'hotels' | 'experiences' | 'cabs' | 'reviews';

export default function OperatorStorefrontPage() {
  const { slug } = useParams<{ slug: string }>();
  const { data, isLoading, isError } = useOperatorStorefront(slug);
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
    <div className="min-h-screen bg-[#FAF7F2] text-[#111827] pb-20 lg:pb-0">
      <SeoMeta
        title={op ? `${op.name} — Verified Kashmir Operator | Kashmir Curators` : 'Operator Storefront'}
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
      <Navbar />

      <main className="pt-24 sm:pt-28 pb-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        {/* Breadcrumb */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-[#6B7280]">
          <Link to="/" className="hover:text-[#14362B]">
            Marketplace
          </Link>
          <ChevronRight className="w-3.5 h-3.5" />
          <Link to="/explore" className="hover:text-[#14362B]">
            Operators
          </Link>
          <ChevronRight className="w-3.5 h-3.5" />
          <span className="font-semibold text-[#111827]">{op?.name || slug}</span>
        </nav>

        {isLoading ? (
          <Skeleton className="h-52 w-full rounded-3xl bg-white border border-[#E7E2D8]" />
        ) : isError || !op ? (
          <div className="bg-white rounded-3xl border border-[#E7E2D8] p-10 text-center space-y-4">
            <h1 className="font-editorial text-2xl font-bold">Operator Storefront Unavailable</h1>
            <p className="text-sm text-[#4B5563]">
              We could not locate an active verified operator with slug &ldquo;{slug}&rdquo;.
            </p>
            <Link
              to="/explore"
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#14362B] text-white text-xs font-bold"
            >
              <span>Return to Marketplace</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        ) : (
          <>
            {/* Operator Header Card */}
            <section className="bg-white rounded-3xl border border-[#E7E2D8] p-6 sm:p-8 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="flex items-start gap-4">
                {op.logo ? (
                  <img
                    src={op.logo}
                    alt={op.name}
                    className="w-16 h-16 rounded-2xl object-cover border border-[#E7E2D8] shrink-0"
                  />
                ) : (
                  <span className="w-16 h-16 rounded-2xl bg-[#14362B] text-white font-bold text-xl flex items-center justify-center shrink-0">
                    {op.name.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="font-editorial text-2xl sm:text-3xl font-bold text-[#111827]">
                      {op.name}
                    </h1>
                    {op.isMarketplaceVerified && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#14362B] text-white text-[11px] font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#D9822B]" />
                        Verified Local Operator
                      </span>
                    )}
                  </div>

                  {op.branding?.tagline && (
                    <p className="text-sm text-[#4B5563] max-w-2xl">{op.branding.tagline}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#374151]">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#D9822B]" />
                      {op.city || 'Srinagar'}, {op.state || 'Jammu & Kashmir'}
                    </span>
                    {op.branding?.operatingSince && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-[#14362B]" />
                        Operating Since {op.branding.operatingSince}
                      </span>
                    )}
                    {op.branding?.licenseNumber && (
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#FAF7F2] border border-[#E7E2D8]">
                        Reg: {op.branding.licenseNumber}
                      </span>
                    )}
                    {op.rating !== null && op.reviewCount > 0 ? (
                      <span className="inline-flex items-center gap-1 font-semibold">
                        <Star className="w-3.5 h-3.5 fill-[#D9822B] text-[#D9822B]" />
                        {op.rating.toFixed(1)} ({op.reviewCount} verified reviews)
                      </span>
                    ) : (
                      <span className="text-[#6B7280]">New verified storefront</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => openQuoteModal(null)}
                  className="h-11 px-5 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Direct Quote Request</span>
                </button>
              </div>
            </section>

            {/* Inventory Tabs */}
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-[#E7E2D8] pb-3">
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
                    'px-4 py-2 rounded-full text-xs font-bold border transition-colors whitespace-nowrap',
                    activeTab === key
                      ? 'bg-[#14362B] border-[#14362B] text-white'
                      : 'bg-white border-[#E7E2D8] text-[#374151] hover:border-[#14362B]'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {activeTab === 'reviews' ? (
              data.reviews.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {data.reviews.map((rev) => (
                    <div
                      key={rev.id}
                      className="bg-white rounded-2xl border border-[#E7E2D8] p-5 space-y-2"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#111827]">{rev.userName}</span>
                        <span className="inline-flex items-center gap-1 font-semibold text-[#14362B]">
                          <Star className="w-3.5 h-3.5 fill-[#D9822B] text-[#D9822B]" />
                          {rev.rating}.0
                        </span>
                      </div>
                      <p className="text-sm text-[#374151]">{rev.text}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-[#E7E2D8] p-8 text-center text-sm text-[#4B5563]">
                  Verified booking-linked reviews will appear here as completed trips are reviewed.
                </div>
              )
            ) : activeItems.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {activeItems.map((item) => (
                  <MarketplaceProductCard
                    key={`${item.itemType}-${item.id}`}
                    product={item}
                    onQuickRequest={openQuoteModal}
                  />
                ))}
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-[#E7E2D8] p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-[#111827]">
                  No public offerings published in this tab yet.
                </p>
                <button
                  type="button"
                  onClick={() => openQuoteModal(null)}
                  className="px-4 py-2 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-bold"
                >
                  Request Custom Proposal from {op.name}
                </button>
              </div>
            )}
          </>
        )}
      </main>

      <TripRequestWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        prefillProduct={wizardProduct}
        prefillOperatorSlug={op?.slug || slug}
        prefillOperatorName={op?.name || null}
      />

      <Footer />
      <MarketplaceMobileBottomBar />
    </div>
  );
}
