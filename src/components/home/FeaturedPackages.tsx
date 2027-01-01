import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Star,
  MapPin,
  ArrowRight,
  Sparkles,
  TrendingUp,
  Eye,
  CheckCircle2,
  ShieldCheck,
  MessageCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useFeaturedPackages, CMSPackage } from '@/hooks/useCMSData';
import { useLandingPageContent } from '@/hooks/useLandingPageContent';
import { Badge } from '@/components/ui/badge';
import { useLeadCapture } from '@/contexts/LeadCaptureContext';
import { useCurrency, SUPPORTED_CURRENCIES, CurrencyCode } from '@/contexts/CurrencyContext';
import { Sheet, SheetContent } from '@/components/ui/sheet';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import srinagarImg from '@/assets/kashmir-hero-new.webp';
import gulmargImg from '@/assets/gulmarg.webp';
import pahalgamImg from '@/assets/pahalgam.webp';

const FALLBACK_PACKAGES = [
  {
    id: 'signature-dal-gulmarg',
    name: 'Royal Dal Houseboat & Gulmarg Alpine Retreat',
    destination: 'Srinagar • Gulmarg',
    duration: '5 Nights / 6 Days',
    price: 28500,
    rating: 0,
    reviewCount: 0,
    image: srinagarImg,
    highlights: ['Heated Stay', '4x4 Chauffeur', 'Shikara Cruise'],
    inclusions: [],
    itinerary: [],
  },
  {
    id: 'alpine-powder-expedition',
    name: 'Gulmarg Gondola Phase 2 & Pine Chalet Escape',
    destination: 'Gulmarg • Doodhpathri',
    duration: '4 Nights / 5 Days',
    price: 34000,
    rating: 0,
    reviewCount: 0,
    image: gulmargImg,
    highlights: ['Gondola Priority', '4x4 Snow Chains', 'Boutique Chalet'],
    inclusions: [],
    itinerary: [],
  },
  {
    id: 'lidder-shepherd-sanctuary',
    name: 'Pahalgam Lidder Riverside & Aru Valley Circuit',
    destination: 'Pahalgam • Srinagar',
    duration: '5 Nights / 6 Days',
    price: 26500,
    rating: 0,
    reviewCount: 0,
    image: pahalgamImg,
    highlights: ['Lidder Valley', 'Betaab Excursion', 'MAP Meals'],
    inclusions: [],
    itinerary: [],
  },
  {
    id: 'grand-five-valleys',
    name: 'Grand 5-Valley Signature Kashmir Portfolio',
    destination: 'Srinagar • Gulmarg • Sonamarg • Doodhpathri',
    duration: '7 Nights / 8 Days',
    price: 46500,
    rating: 0,
    reviewCount: 0,
    image: 'https://images.unsplash.com/photo-1595932594611-6beec02f61aa?w=900',
    highlights: ['All 5 Valleys', 'Dedicated Concierge', '24/7 SOS Shield'],
    inclusions: [],
    itinerary: [],
  },
];

function parseStringList(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((x) => typeof x === 'string' && x.trim() !== '');
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.filter((x) => typeof x === 'string' && x.trim() !== '');
    } catch {
      return value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function parseItineraryList(value: unknown): Array<{ day: number; title: string; description: string }> {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return [];
    }
  }
  return [];
}

export default function FeaturedPackages() {
  const navigate = useNavigate();
  const { data: cmsPackages = [], isLoading } = useFeaturedPackages();
  const { content, featuredPackagesSection } = useLandingPageContent();
  const { openLeadModal, openWhatsAppLead } = useLeadCapture();
  const { currency, setCurrency, formatPrice } = useCurrency();
  const [quickPeekPackage, setQuickPeekPackage] = useState<CMSPackage | (typeof FALLBACK_PACKAGES)[number] | null>(null);

  const meta = ((content as { featuredPackagesSection?: { badge?: string; heading?: string; description?: string } })?.featuredPackagesSection) || {};
  const badgeText = meta.badge || featuredPackagesSection?.badgeText || 'Seasonal Selections';
  const headingText = meta.heading || featuredPackagesSection?.title || 'Private Collections';
  const descriptionText =
    meta.description ||
    featuredPackagesSection?.subtitle ||
    'Exclusive itineraries engineered for transparent pricing, audited stays, and perfection across every mountain mile.';

  const featuredPackages =
    Array.isArray(cmsPackages) && cmsPackages.length > 0 ? cmsPackages : FALLBACK_PACKAGES;

  const peekHighlights = quickPeekPackage ? parseStringList(quickPeekPackage.highlights) : [];
  const peekInclusions = quickPeekPackage ? parseStringList(quickPeekPackage.inclusions) : [];
  const peekItinerary = quickPeekPackage ? parseItineraryList(quickPeekPackage.itinerary) : [];

  return (
    <section className="py-16 md:py-28 bg-[#F8F8F9] dark:bg-[#05080a] relative overflow-hidden transition-colors border-t border-[var(--dds-border-subtle)]">
      <div className="absolute top-1/2 left-0 w-[500px] h-[500px] bg-[var(--dds-accent-saffron-soft)] blur-[140px] -ml-64 -translate-y-1/2 pointer-events-none" />
      <div className="absolute top-1/2 right-0 w-[500px] h-[500px] bg-purple-400/10 blur-[140px] -mr-64 -translate-y-1/2 pointer-events-none" />

      <div className="container mx-auto px-4 sm:px-6 relative z-10 max-w-7xl">
        {/* Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-8 mb-14 animate-fade-up">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-3 px-4 py-1.5 rounded-full bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] shadow-sm mb-5">
              <TrendingUp className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" />
              <span className="text-[9px] font-bold uppercase tracking-[0.3em] text-[var(--dds-ink-primary)]">
                {badgeText}
              </span>
            </div>
            <h2 className="font-display text-3xl sm:text-5xl md:text-6xl font-bold text-[var(--dds-ink-primary)] leading-tight tracking-tight">
              {headingText.includes(' ') ? (
                <>
                  {headingText.split(' ').slice(0, -1).join(' ')}{' '}
                  <span className="bg-clip-text text-transparent bg-gradient-to-r from-amber-600 via-amber-500 to-cyan-600 dark:from-amber-400 dark:via-yellow-200 dark:to-emerald-400">
                    {headingText.split(' ').slice(-1).join(' ')}
                  </span>
                </>
              ) : (
                <span className="bg-clip-text text-transparent bg-gradient-to-r from-amber-600 via-amber-500 to-cyan-600">
                  {headingText}
                </span>
              )}
            </h2>
          </div>

          <p className="text-[#4A5568] dark:text-white/60 text-sm sm:text-base max-w-md font-medium leading-relaxed lg:text-right">
            {descriptionText}
          </p>
        </div>

        {/* Packages Grid */}
        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-7">
            {[...Array(4)].map((_, i) => (
              <div
                key={i}
                className="bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] rounded-xl p-6 space-y-4 shadow-sm"
              >
                <Skeleton className="h-60 w-full rounded-[1.5rem] bg-[var(--dds-bg-subtle)]" />
                <Skeleton className="h-7 w-3/4 bg-[var(--dds-bg-subtle)]" />
                <Skeleton className="h-4 w-1/2 bg-[var(--dds-bg-subtle)]" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-7">
            {featuredPackages.map((pkg: CMSPackage | (typeof FALLBACK_PACKAGES)[number], index: number) => {
              const displayPrice = pkg.price ? Number(pkg.price) : 24500;
              const cardHighlights = parseStringList(pkg.highlights);
              const chipItems = cardHighlights.length > 0 ? cardHighlights.slice(0, 3) : ['Heated Stay', '4x4 Chauffeur', 'Shikara Cruise'];

              return (
                <div
                  key={pkg.id}
                  className="group animate-fade-up flex flex-col justify-between h-full bg-white dark:bg-[#0a0f14] border border-slate-200/90 dark:border-white/10 rounded-xl overflow-hidden transition-all duration-500 hover:border-amber-400/50 hover:shadow-2xl hover:shadow-amber-500/5 hover:-translate-y-1 shadow-md shadow-slate-900/5"
                  style={{ animationDelay: `${index * 100}ms` }}
                >
                  {/* Image */}
                  <div
                    onClick={() => setQuickPeekPackage(pkg)}
                    className="relative h-56 sm:h-64 overflow-hidden m-3 rounded-2xl cursor-pointer"
                  >
                    <img
                      src={optimizeImageUrl(pkg.image, 640)}
                      alt={pkg.name}
                      width={480}
                      height={256}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover transition-transform duration-1000 group-hover:scale-105"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/20 to-transparent" />

                    <div className="absolute top-3.5 left-3.5 px-3 py-1 bg-black/60 backdrop-blur-md rounded-xl border border-white/10 flex items-center gap-1.5">
                      <Sparkles className="w-3 h-3 text-[#E4B169]" />
                      <span className="text-[9px] font-bold uppercase tracking-widest text-white">CURATED</span>
                    </div>

                    <div className="absolute top-3.5 right-3.5 opacity-0 group-hover:opacity-100 transition-opacity duration-300">
                      <div className="px-3 py-1 bg-[#C68B3C] text-[#090F0D] text-[10px] font-bold uppercase tracking-wider rounded-xl shadow-lg flex items-center gap-1">
                        <Eye className="w-3.5 h-3.5" />
                        <span>Quick Peek</span>
                      </div>
                    </div>

                    <div className="absolute bottom-3.5 left-3.5 right-3.5 flex justify-between items-end gap-2">
                      <div className="flex items-center gap-1.5 text-white drop-shadow-md min-w-0">
                        <MapPin className="h-3.5 w-3.5 text-[#E4B169] shrink-0" />
                        <span className="text-[10px] font-bold uppercase tracking-wider truncate">
                          {pkg.destination}
                        </span>
                      </div>
                      <Badge variant="outline" className="bg-black/60 border-white/20 text-[10px] text-white font-bold backdrop-blur-md shrink-0">
                        {pkg.duration}
                      </Badge>
                    </div>
                  </div>

                  {/* Body */}
                  <div className="p-5 pt-2 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-1 mb-2">
                        {Number(pkg.reviewCount || 0) > 0 && Number(pkg.rating || 0) > 0 ? (
                          <>
                            {[...Array(5)].map((_, i) => (
                              <Star
                                key={i}
                                className={`h-3 w-3 ${
                                  i < Math.floor(Number(pkg.rating))
                                    ? 'fill-amber-400 text-[#E4B169]'
                                    : 'text-slate-200 dark:text-white/20'
                                }`}
                              />
                            ))}
                            <span className="text-[10px] font-bold text-[var(--dds-ink-muted)] ml-1.5">
                              {Number(pkg.rating).toFixed(1)} ({pkg.reviewCount} verified {Number(pkg.reviewCount) === 1 ? 'review' : 'reviews'})
                            </span>
                          </>
                        ) : (
                          <span className="text-[10px] font-semibold text-[var(--dds-ink-muted)]">
                            New listing · No verified reviews yet
                          </span>
                        )}
                      </div>

                      <h3
                        onClick={() => setQuickPeekPackage(pkg)}
                        className="font-display text-lg font-bold text-[var(--dds-ink-primary)] mb-3 hover:text-[var(--dds-accent-saffron-ink)] cursor-pointer transition-colors line-clamp-2 leading-snug"
                      >
                        {pkg.name}
                      </h3>

                      <div className="flex flex-wrap gap-1.5 mb-4">
                        {chipItems.map((chip) => (
                          <span
                            key={chip}
                            className="text-[10px] font-semibold bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-secondary)] px-2 py-0.5 rounded-md border border-[var(--dds-border-subtle)] truncate max-w-[160px]"
                          >
                            ✦ {chip}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Footer Pricing & Actions */}
                    <div className="border-t border-[var(--dds-border-subtle)] pt-4">
                      <div className="flex items-center justify-between gap-2 mb-3">
                        <div>
                          <p className="text-[9px] font-bold uppercase tracking-[0.2em] text-[var(--dds-ink-muted)] mb-0.5">
                            Starting From
                          </p>
                          <div className="flex items-baseline gap-1">
                            <span className="text-xl font-bold text-[#111439] dark:text-[#E4B169] font-mono tabular-nums">
                              {formatPrice(displayPrice)}
                            </span>
                            <span className="text-[10px] text-[var(--dds-ink-muted)]">/ couple</span>
                          </div>
                        </div>

                        <Button
                          type="button"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            openLeadModal({
                              packageTitle: pkg.name,
                              destination: pkg.destination,
                              sourceCta: 'PACKAGE_CARD_CUSTOM',
                            });
                          }}
                          className="h-10 px-4 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-bold text-[10px] uppercase tracking-wider shadow-md hover:scale-105 active:scale-95 transition-all flex items-center gap-1.5"
                        >
                          <Sparkles className="w-3 h-3" />
                          <span>Quick Quote</span>
                        </Button>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-[var(--dds-ink-muted)] pt-1">
                        <span>MAP Meals Included</span>
                        <button
                          type="button"
                          onClick={() => setQuickPeekPackage(pkg)}
                          className="text-[var(--dds-accent-saffron-ink)] hover:underline font-bold flex items-center gap-1"
                        >
                          <span>Quick Peek</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Global CTA Strip */}
        <div className="flex flex-wrap items-center justify-center gap-4 mt-16">
          <Button
            onClick={() => openLeadModal({ sourceCta: 'FEATURED_PORTFOLIO_PLAN' })}
            size="lg"
            className="h-auto py-4 px-9 rounded-full bg-[#111439] hover:bg-[#1c225a] dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-black font-bold text-xs uppercase tracking-[0.2em] shadow-xl hover:scale-105 active:scale-95 transition-all flex items-center gap-3"
          >
            <Sparkles className="w-4 h-4 text-[#E4B169] dark:text-black" />
            <span>Plan My Kashmir Trip</span>
          </Button>

          <Link to="/packages">
            <Button
              size="lg"
              variant="outline"
              className="h-auto py-4 px-9 rounded-full border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] font-bold text-xs uppercase tracking-[0.2em] hover:bg-white dark:hover:bg-white/10 transition-all hover:scale-105 active:scale-95 group"
            >
              {featuredPackagesSection?.viewAllText || 'Explore Entire Portfolio'}
              <ArrowRight className="w-4 h-4 ml-3 transition-transform group-hover:translate-x-1.5" />
            </Button>
          </Link>
        </div>
      </div>

      {/* QUICK PEEK SLIDE-OVER DRAWER */}
      <Sheet open={!!quickPeekPackage} onOpenChange={(open) => !open && setQuickPeekPackage(null)}>
        <SheetContent side="right" className="w-full sm:max-w-xl bg-[#0a0f14] text-white border-l border-white/10 p-0 overflow-y-auto">
          {quickPeekPackage && (
            <div className="flex flex-col min-h-full">
              <div className="relative h-64 sm:h-72 w-full">
                <img
                  src={quickPeekPackage.image}
                  alt={quickPeekPackage.name}
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0a0f14] via-black/30 to-transparent" />

                <div className="absolute top-4 left-4 flex gap-2">
                  <Badge className="bg-[#C68B3C] text-[#090F0D] font-bold text-[10px] uppercase">
                    {quickPeekPackage.destination}
                  </Badge>
                  <Badge variant="outline" className="bg-black/60 border-white/20 text-white text-[10px] font-bold">
                    {quickPeekPackage.duration}
                  </Badge>
                </div>

                <div className="absolute bottom-4 left-6 right-6">
                  <div className="flex items-center gap-1 mb-1">
                    {Number(quickPeekPackage.reviewCount || 0) > 0 && Number(quickPeekPackage.rating || 0) > 0 ? (
                      <>
                        {[...Array(5)].map((_, i) => (
                          <Star
                            key={i}
                            className={`h-3.5 w-3.5 ${
                              i < Math.floor(Number(quickPeekPackage.rating))
                                ? 'fill-amber-400 text-[#E4B169]'
                                : 'text-white/25'
                            }`}
                          />
                        ))}
                        <span className="text-xs font-bold text-white/80 ml-2">
                          {Number(quickPeekPackage.rating).toFixed(1)} ({quickPeekPackage.reviewCount} verified {Number(quickPeekPackage.reviewCount) === 1 ? 'review' : 'reviews'})
                        </span>
                      </>
                    ) : (
                      <span className="text-xs font-semibold text-white/75">
                        New listing · No verified reviews yet
                      </span>
                    )}
                  </div>
                  <h3 className="font-display text-2xl md:text-3xl font-bold text-white leading-tight">
                    {quickPeekPackage.name}
                  </h3>
                </div>
              </div>

              <div className="p-6 md:p-8 space-y-6 flex-1">
                {/* Transparent Pricing Card */}
                <div className="p-5 rounded-2xl bg-white/[0.04] border border-white/10 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <span className="text-[10px] font-mono tracking-widest uppercase text-[#E4B169] block font-bold">
                      All-Inclusive Transparent Tariff ({currency})
                    </span>
                    <div className="flex items-baseline gap-2 mt-1">
                      <span className="text-3xl font-bold text-white font-mono tabular-nums">
                        {formatPrice(quickPeekPackage.price || 24500)}
                      </span>
                      <span className="text-xs text-white/50">/ couple</span>
                    </div>
                    <span className="text-[11px] text-emerald-400 block mt-1">
                      ✓ Heated Stay, Shikara &amp; 4x4 Chauffeur Included
                    </span>
                  </div>

                  <div className="flex flex-col items-end gap-2">
                    <Badge className="bg-emerald-500/20 text-emerald-400 border-emerald-500/30 text-xs py-1 px-3">
                      Instant Lock
                    </Badge>
                    <div className="flex items-center gap-1">
                      {(Object.keys(SUPPORTED_CURRENCIES) as CurrencyCode[]).map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setCurrency(c)}
                          className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold ${
                            currency === c ? 'bg-[#C68B3C] text-[#090F0D]' : 'bg-white/10 text-white/60 hover:text-white'
                          }`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Live Highlights & Inclusions */}
                <div>
                  <h4 className="text-xs font-mono font-bold uppercase tracking-widest text-white/50 mb-3">
                    Verified Inclusions &amp; Protocol
                  </h4>
                  <div className="space-y-2.5">
                    {(peekInclusions.length > 0
                      ? peekInclusions.slice(0, 5)
                      : peekHighlights.length > 0
                        ? peekHighlights.slice(0, 4)
                        : [
                            'Dedicated commercial 4x4 vehicle with snow chains and police-verified chauffeur.',
                            'Private heated heritage houseboat or alpine suite accommodation (MAP meals).',
                            'Sunset Shikara glide with Kashmiri saffron Kahwa welcome.',
                          ]
                    ).map((inc, idx) => (
                      <div key={idx} className="flex items-start gap-3 text-xs text-white/80">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{inc}</span>
                      </div>
                    ))}
                    <div className="flex items-start gap-3 text-xs text-white/80">
                      <ShieldCheck className="w-4 h-4 text-[#E4B169] shrink-0 mt-0.5" />
                      <span>24/7 Kashmir Flex Disruption Shield — guaranteed alternative rerouting if weather closes passes.</span>
                    </div>
                  </div>
                </div>

                {/* Day-by-Day DB Itinerary */}
                <div>
                  <h4 className="text-xs font-mono font-bold uppercase tracking-widest text-white/50 mb-3">
                    Itinerary Route Preview
                  </h4>
                  <div className="p-4 rounded-2xl bg-black/40 border border-white/5 space-y-3 text-xs">
                    {(peekItinerary.length > 0
                      ? peekItinerary.slice(0, 5)
                      : [
                          { day: 1, title: `Arrival at Srinagar & Heritage Stay Check-in` },
                          { day: 2, title: `${quickPeekPackage.destination} Scenic Excursion & Sightseeing` },
                          { day: 3, title: 'Alpine Valley Trails & Guided Local Discovery' },
                        ]
                    ).map((dayItem, idx) => (
                      <div key={idx} className="flex items-start gap-3">
                        <Badge className="bg-white/10 text-white font-mono text-[10px] shrink-0">
                          Day {dayItem.day || idx + 1}
                        </Badge>
                        <span className="text-white/85 font-medium leading-relaxed">{dayItem.title}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Drawer Footer Actions */}
              <div className="p-6 bg-black/70 border-t border-white/10 space-y-3 sticky bottom-0 backdrop-blur-xl">
                <Button
                  onClick={() => {
                    const selected = quickPeekPackage;
                    setQuickPeekPackage(null);
                    openLeadModal({
                      packageTitle: selected.name,
                      destination: selected.destination,
                      sourceCta: 'QUICK_PEEK_CUSTOMIZE',
                    });
                  }}
                  className="w-full h-12 bg-amber-400 hover:bg-amber-300 text-black font-bold uppercase text-xs rounded-xl shadow-lg shadow-amber-400/20"
                >
                  <Sparkles className="w-4 h-4 mr-2" />
                  <span>Personalize This Itinerary (Free Quote)</span>
                </Button>

                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    onClick={() => {
                      const selected = quickPeekPackage;
                      setQuickPeekPackage(null);
                      openWhatsAppLead({
                        packageTitle: selected.name,
                        destination: selected.destination,
                      });
                    }}
                    className="flex-1 h-11 border-white/20 text-white hover:bg-white/10 text-xs rounded-xl"
                  >
                    <MessageCircle className="w-4 h-4 mr-1.5 text-emerald-400" />
                    <span>WhatsApp Curator</span>
                  </Button>

                  <Button
                    variant="ghost"
                    onClick={() => {
                      const targetId = quickPeekPackage.id;
                      setQuickPeekPackage(null);
                      navigate(`/packages/${targetId}`);
                    }}
                    className="flex-1 h-11 text-white/70 hover:text-white text-xs rounded-xl"
                  >
                    <span>Full Details</span>
                    <ArrowRight className="w-3.5 h-3.5 ml-1" />
                  </Button>
                </div>
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </section>
  );
}
