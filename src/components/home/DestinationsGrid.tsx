import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles, MapPin, Compass, Headphones } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useLeadCapture } from '@/contexts/LeadCaptureContext';
import { useCurrency } from '@/contexts/CurrencyContext';
import { usePackages } from '@/hooks/useCMSData';
import { useLandingPageContent, DEFAULT_DESTINATIONS, DestinationItem } from '@/hooks/useLandingPageContent';
import { optimizeImageUrl } from '@/lib/imageOptimizer';

const DESTINATION_ENRICHMENT: Record<string, { altitude: string; driveTime: string; startingPriceInr: number }> = {
  srinagar: { altitude: '1,585m', driveTime: '20 min from SXR', startingPriceInr: 18500 },
  gulmarg: { altitude: '2,650m', driveTime: '1.5 hrs from SXR', startingPriceInr: 26500 },
  pahalgam: { altitude: '2,130m', driveTime: '2.5 hrs from SXR', startingPriceInr: 22000 },
  sonamarg: { altitude: '2,730m', driveTime: '2.5 hrs from SXR', startingPriceInr: 23500 },
  sonmarg: { altitude: '2,730m', driveTime: '2.5 hrs from SXR', startingPriceInr: 23500 },
  doodhpathri: { altitude: '2,730m', driveTime: '1.5 hrs from SXR', startingPriceInr: 19500 },
};

export default function DestinationsGrid() {
  const { openLeadModal, openCallbackModal } = useLeadCapture();
  const { formatPrice } = useCurrency();
  const { data: cmsPackages = [] } = usePackages();
  const { destinations: cmsDestinations } = useLandingPageContent();

  const items: DestinationItem[] = useMemo(() => {
    const rawItems: DestinationItem[] =
      cmsDestinations?.items && cmsDestinations.items.length > 0
        ? cmsDestinations.items.filter((d: DestinationItem) => d.isActive !== false)
        : DEFAULT_DESTINATIONS;

    const names = new Set(rawItems.map((d) => d.name.toLowerCase()));
    const supplemented = [...rawItems];
    DEFAULT_DESTINATIONS.forEach((def) => {
      if (!names.has(def.name.toLowerCase()) && !(def.name === 'Sonamarg' && names.has('sonmarg'))) {
        supplemented.push(def);
      }
    });

    return supplemented.map((item) => {
      const lower = item.name.toLowerCase();
      const meta = DESTINATION_ENRICHMENT[lower];

      // Derive live floor tariff from PostgreSQL packages mentioning this valley when present
      const matchingPrices = (Array.isArray(cmsPackages) ? cmsPackages : [])
        .filter((p) => p.destination?.toLowerCase().includes(lower) && p.price > 0)
        .map((p) => Number(p.price));

      const minDbPrice = matchingPrices.length > 0 ? Math.min(...matchingPrices) : null;

      return {
        ...item,
        altitude: item.altitude || meta?.altitude || '2,100m',
        driveTime: item.driveTime || meta?.driveTime || '2 hrs from SXR',
        startingPriceInr: minDbPrice ?? item.startingPriceInr ?? meta?.startingPriceInr ?? 22000,
      };
    });
  }, [cmsDestinations?.items, cmsPackages]);

  const badgeText = cmsDestinations?.badgeText || 'Curated Geography';
  const title = cmsDestinations?.title || 'Signature Locations';
  const subtitle =
    cmsDestinations?.subtitle ||
    'Five distinct micro-climates — from mirror-still Dal waters to Gulmarg’s high-altitude slopes and Doodhpathri’s alpine meadows.';

  const getBentoGridSpan = (index: number, total: number) => {
    if (total === 5) {
      if (index === 0) return 'md:col-span-3 md:row-span-2 min-h-[340px] md:min-h-[540px]';
      if (index === 1 || index === 2) return 'md:col-span-3 md:row-span-1 min-h-[260px]';
      return 'md:col-span-3 md:row-span-1 min-h-[280px]';
    }
    if (index === 0) return 'md:col-span-3 md:row-span-2 min-h-[340px]';
    return 'md:col-span-3 md:row-span-1 min-h-[260px]';
  };

  return (
    <section className="py-16 md:py-28 bg-[#F8F8F9] dark:bg-[#05080a] relative overflow-hidden transition-colors">
      <div className="absolute top-0 right-0 w-[500px] h-[500px] bg-[var(--dds-accent-saffron-soft)] blur-[140px] -mr-64 -mt-64 pointer-events-none" />
      <div className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-blue-400/10 blur-[140px] -ml-64 -mb-64 pointer-events-none" />

      <div className="container mx-auto px-4 sm:px-6 relative z-10 max-w-7xl">
        {/* Clean Editorial Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-8 mb-14 animate-fade-up">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-3 px-4 py-1.5 rounded-full bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] shadow-sm mb-5">
              <Sparkles className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" />
              <span className="text-[9px] font-bold uppercase tracking-[0.3em] text-[var(--dds-ink-primary)]">
                {badgeText}
              </span>
            </div>
            <h2 className="font-display text-3xl sm:text-5xl md:text-6xl font-bold text-[var(--dds-ink-primary)] leading-tight tracking-tight">
              {title.includes(' ') ? (
                <>
                  {title.split(' ').slice(0, -1).join(' ')}{' '}
                  <span className="bg-clip-text text-transparent bg-gradient-to-r from-amber-600 via-amber-500 to-cyan-600 dark:from-amber-400 dark:via-yellow-200 dark:to-emerald-400">
                    {title.split(' ').slice(-1)[0]}
                  </span>
                </>
              ) : (
                <span className="bg-clip-text text-transparent bg-gradient-to-r from-amber-600 via-amber-500 to-cyan-600">
                  {title}
                </span>
              )}
            </h2>
          </div>
          <p className="text-[#4A5568] dark:text-white/60 text-sm sm:text-base max-w-md font-medium leading-relaxed">
            {subtitle}
          </p>
        </div>

        {/* Clean 5-Valley Bento Grid (Zero Duplicate Selector Strip) */}
        <div className="grid grid-cols-1 md:grid-cols-6 gap-5">
          {items.map((dest, index) => (
            <Link
              key={dest.name || dest.id}
              to={`/packages?destination=${encodeURIComponent(dest.name)}`}
              className={`group relative overflow-hidden rounded-xl border border-slate-200/90 dark:border-white/10 shadow-xl shadow-slate-900/5 bg-[#0a0f12] ${getBentoGridSpan(
                index,
                items.length
              )} animate-fade-up transition-all duration-700 hover:border-amber-400/60 hover:shadow-2xl hover:scale-[1.008]`}
              style={{ animationDelay: `${index * 80}ms` }}
            >
              <img
                src={optimizeImageUrl(dest.image, index === 0 ? 960 : 640)}
                alt={`${dest.name} — ${dest.tagline}`}
                width={index === 0 ? 960 : 640}
                height={index === 0 ? 540 : 320}
                loading={index < 2 ? 'eager' : 'lazy'}
                decoding="async"
                className="absolute inset-0 w-full h-full object-cover transition-transform duration-1000 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/35 to-black/10 opacity-85 transition-opacity duration-500 group-hover:opacity-95" />

              {/* Compact Top Metadata Pills */}
              <div className="absolute top-5 left-5 right-5 flex items-center justify-between gap-2">
                <div className="px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center gap-2 text-[10px] font-mono font-bold text-white">
                  <span>{dest.altitude}</span>
                  <span className="text-white/30">•</span>
                  <span className="text-amber-300">{dest.driveTime}</span>
                </div>
                <div className="px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-white/15 text-[10px] font-mono font-bold text-emerald-300 tabular-nums">
                  From {formatPrice(dest.startingPriceInr || 22000)}
                </div>
              </div>

              {/* Bottom Overlay Content */}
              <div className="absolute inset-x-0 bottom-0 p-6 sm:p-8 flex flex-col justify-end">
                <div className="flex items-center gap-2 mb-2">
                  <MapPin className="w-3.5 h-3.5 text-[#E4B169]" />
                  <span className="text-[10px] font-bold uppercase tracking-[0.25em] text-[#E4B169]">
                    {dest.tagline}
                  </span>
                </div>

                <h3 className="font-display text-2xl sm:text-3xl md:text-4xl font-bold text-white mb-2">
                  {dest.name}
                </h3>

                <p className="text-white/75 text-xs sm:text-sm font-medium mb-4 max-w-md line-clamp-2">
                  {dest.desc}
                </p>

                <div className="flex items-center gap-3 text-[10px] font-bold uppercase tracking-[0.2em] text-white/70 group-hover:text-amber-300 transition-colors duration-300">
                  <span>Explore {dest.name} Collection</span>
                  <div className="w-8 h-[1px] bg-white/30 group-hover:w-12 group-hover:bg-amber-400 transition-all duration-500" />
                  <ArrowRight className="w-4 h-4 text-[#E4B169] transition-transform duration-300 group-hover:translate-x-1" />
                </div>
              </div>
            </Link>
          ))}
        </div>

        {/* Offbeat Destinations Lead Capture Banner */}
        <div className="mt-12 p-7 md:p-9 rounded-xl bg-[var(--dds-bg-surface)] border border-slate-200/90 dark:border-white/10 shadow-sm flex flex-col md:flex-row items-center justify-between gap-6 animate-fade-up">
          <div className="space-y-1.5 text-center md:text-left">
            <div className="inline-flex items-center gap-2 text-[var(--dds-accent-saffron-ink)] text-[10px] font-bold uppercase tracking-widest">
              <Compass className="w-3.5 h-3.5" /> Untouched Borderlands &amp; Permit Circuits
            </div>
            <h3 className="text-xl md:text-2xl font-bold uppercase text-[var(--dds-ink-primary)] tracking-tight">
              Craving Offbeat Kashmir?{' '}
              <span className="text-[var(--dds-accent-saffron-ink)]">Gurez, Bangus &amp; Warwan</span>
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-white/55 max-w-xl">
              Beyond the classic five valleys, our native guides secure frontier permits, satellite-backed logistics, and boutique wooden homestays.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 shrink-0">
            <Button
              onClick={() =>
                openLeadModal({
                  sourceCta: 'DESTINATIONS_OFFBEAT',
                  intent: 'North Kashmir Offbeat Places (Gurez & Bangus)',
                })
              }
              className="h-12 px-7 rounded-full bg-[#111439] hover:bg-[#1c225a] dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-black font-bold text-xs uppercase tracking-widest shadow-md hover:scale-105 active:scale-95 transition-all flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-[#E4B169] dark:text-black" />
              <span>Plan My Kashmir Trip</span>
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                openCallbackModal({
                  sourceCta: 'DESTINATIONS_CALLBACK',
                  intent: 'Offbeat Kashmir Inquiry',
                })
              }
              className="h-12 px-6 rounded-full border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] font-bold text-xs uppercase tracking-widest hover:scale-105 active:scale-95 transition-all flex items-center gap-2"
            >
              <Headphones className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
              <span>Talk to Specialist</span>
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}
