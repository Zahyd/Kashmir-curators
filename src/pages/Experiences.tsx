import React, { useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Compass, Sparkles, ArrowRight } from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import SeoMeta from '@/components/SeoMeta';
import { MarketplaceProductCard } from '@/components/marketplace/MarketplaceProductCard';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import { Skeleton } from '@/components/ui/skeleton';
import { useMarketplaceCatalog } from '@/hooks/useMarketplaceHome';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

const EXPERIENCE_CHIPS = [
  { label: 'All Experiences', value: '' },
  { label: 'Shikara & Adventure', value: 'ACTIVITY' },
  { label: 'Certified Local Guides', value: 'GUIDE' },
  { label: 'Wazwan & Cafes', value: 'RESTAURANT' },
];

export default function Experiences() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeCat = searchParams.get('category') || '';
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardProduct, setWizardProduct] = useState<MarketplaceProduct | null>(null);

  const { data, isLoading } = useMarketplaceCatalog({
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
    <div className="min-h-screen bg-[#FAF7F2] text-[#111827] pb-20 lg:pb-0">
      <SeoMeta
        title="Kashmir Local Experiences, Shikara Rides, Guides & Wazwan | Kashmir Curators"
        description="Discover curated Shikara sunrise excursions, Gondola ski guides, trekking adventures, and authentic Wazwan experiences verified on Kashmir Curators."
      />
      <Navbar />

      <main className="pt-24 sm:pt-28 pb-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="rounded-3xl bg-[#14362B] text-white p-6 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#F6B668]">
              <Compass className="w-4 h-4" />
              Curated Ground Experiences
            </span>
            <h1 className="font-editorial text-3xl sm:text-4xl font-bold leading-tight">
              Experiences Across the Kashmir Valley
            </h1>
            <p className="text-sm text-white/80">
              Verified Shikara boatmen, Department of Tourism certified guides, alpine treks, and traditional Kashmiri dining.
            </p>
          </div>
          <Link
            to="/vendor"
            className="px-5 py-3 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shrink-0 self-start md:self-auto"
          >
            <span>List Your Experience</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {EXPERIENCE_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => selectCategory(chip.value)}
              className={cn(
                'px-4 py-2 rounded-full text-xs font-bold border transition-colors',
                activeCat === chip.value
                  ? 'bg-[#14362B] border-[#14362B] text-white'
                  : 'bg-white border-[#E7E2D8] text-[#374151] hover:border-[#14362B]'
              )}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-80 rounded-2xl bg-white border border-[#E7E2D8]" />
            ))}
          </div>
        ) : data && data.items.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {data.items.map((item) => (
              <MarketplaceProductCard
                key={item.id}
                product={item}
                onQuickRequest={(prod) => {
                  setWizardProduct(prod);
                  setWizardOpen(true);
                }}
              />
            ))}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-[#E7E2D8] p-10 text-center space-y-4">
            <Sparkles className="w-8 h-8 text-[#D9822B] mx-auto" />
            <h2 className="font-editorial text-xl font-bold">
              Custom Experiences Available On Request
            </h2>
            <p className="text-xs text-[#4B5563] max-w-md mx-auto">
              Tell us which activities you want included (private Nigeen shikara, Gulmarg ski coaching, Dachigam safari, or Wazwan feasts).
            </p>
            <button
              type="button"
              onClick={() => {
                setWizardProduct(null);
                setWizardOpen(true);
              }}
              className="px-5 py-2.5 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-xs font-bold"
            >
              Request Tailored Experience Quote
            </button>
          </div>
        )}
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
}
