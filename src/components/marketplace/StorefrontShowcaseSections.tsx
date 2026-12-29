import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpRight,
  BedDouble,
  Calculator,
  Car,
  Compass,
  FileCheck2,
  MapPin,
  Package,
  Route,
  ShieldCheck,
  Sparkles,
  Sprout,
  Waves,
  AlertTriangle,
  Info,
} from 'lucide-react';
import { useLocale } from '@/lib/storefront';
import { fetchCommunityImpact, type MarketplaceProduct } from '@/lib/marketplaceApi';
import { Landscape } from './ValleyScenes';
import { DestinationIntelligencePanel } from '@/modules/intelligence/DestinationIntelligencePanel';
import { TripCostCalculator, type CalculatorCatalogOption } from '@/modules/calculator/TripCostCalculator';
import { StatusBadge } from '@/components/dds/StatusBadge';
import { cn } from '@/lib/utils';

const NORTH_KASHMIR_CORRIDORS = [
  { name: 'Rafiabad', note: 'Apple orchards and pastoral ridges' },
  { name: 'Watergam', note: 'Gateway to Rafiabad orchards' },
  { name: 'Sopore', note: 'Apple Town and historic trading bazaar' },
  { name: 'Wular Lake', note: 'Freshwater wetland and boatman villages' },
  { name: 'Baramulla', note: 'Jhelum riverfront and craft heritage' },
  { name: 'Kupwara', note: 'Frontier valleys and alpine meadows' },
  { name: 'Lolab', note: 'Walnut groves and timber hamlets' },
  { name: 'Bangus', note: 'High-altitude grazing meadowland' },
  { name: 'Gurez', note: 'Kishanganga valley and Dard-Shina villages' },
] as const;

const COMMUNITY_THEMES = [
  { label: 'Apple orchards', hi: 'सेब के बाग़', href: '/community' },
  { label: 'Village stays', hi: 'गाँव में ठहराव', href: '/community' },
  { label: 'Kashmiri cuisine', hi: 'कश्मीरी व्यंजन', href: '/community' },
  { label: 'Handicrafts', hi: 'हस्तशिल्प', href: '/community' },
  { label: 'Guided walks', hi: 'गाइडेड सैर', href: '/community' },
] as const;

export function CategoryQuickStrip() {
  const { t } = useLocale();
  const categories = [
    { label: t('Stays', 'ठहराव'), sub: t('Hotels & resorts', 'होटल और रिसॉर्ट'), href: '/explore?tab=stays', icon: BedDouble },
    { label: t('Houseboats', 'हाउसबोट'), sub: t('Dal & Nigeen', 'डल और निगीन'), href: '/explore?tab=stays&category=houseboat', icon: Waves },
    { label: t('Packages', 'पैकेज'), sub: t('Curated routes', 'चुने हुए रूट'), href: '/explore?tab=packages', icon: Package },
    { label: t('Transport', 'परिवहन'), sub: t('4x4 & chauffeurs', '4x4 और ड्राइवर'), href: '/explore?tab=transport', icon: Car },
    { label: t('Experiences', 'अनुभव'), sub: t('Local hosts', 'स्थानीय मेज़बान'), href: '/explore?tab=experiences', icon: Sparkles },
    { label: t('North Kashmir', 'उत्तरी कश्मीर'), sub: t('9 community valleys', '9 सामुदायिक घाटियाँ'), href: '/community', icon: Sprout, featured: true },
    { label: t('Trip Planner', 'ट्रिप प्लानर'), sub: t('Build day-by-day', 'दिन-वार योजना'), href: '/planner', icon: Route },
    { label: t('Road Radar', 'सड़क स्थिति'), sub: t('Verified advisories', 'सत्यापित सूचनाएं'), href: '/travel-status', icon: AlertTriangle },
  ];

  return (
    <section aria-label={t('Browse categories', 'श्रेणियां देखें')} className="kc-wrap kc-quick-strip-wrap">
      <div className="kc-quick-strip" role="list">
        {categories.map((cat) => {
          const Icon = cat.icon;
          return (
            <Link
              key={cat.href}
              to={cat.href}
              role="listitem"
              className={cn('kc-quick-card', cat.featured && 'kc-quick-card-featured')}
            >
              <span className="kc-quick-icon" aria-hidden="true">
                <Icon size={18} />
              </span>
              <span className="kc-quick-text">
                <strong>{cat.label}</strong>
                <small>{cat.sub}</small>
              </span>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export function NorthKashmirSpotlightSection() {
  const { t } = useLocale();
  const [activeRegion, setActiveRegion] = useState<string>('Sopore');
  const impactQuery = useQuery({
    queryKey: ['community', 'impact', 'home'],
    queryFn: () => fetchCommunityImpact(NORTH_KASHMIR_CORRIDORS.map((r) => r.name)),
    staleTime: 60_000,
    retry: 1,
  });

  const activeInfo = NORTH_KASHMIR_CORRIDORS.find((r) => r.name === activeRegion) || NORTH_KASHMIR_CORRIDORS[0];
  const totals = impactQuery.data?.totals;

  return (
    <section className="kc-north kc-section" id="north-kashmir" aria-labelledby="north-kashmir-heading">
      <div className="kc-wrap kc-north-grid">
        <div className="kc-north-media">
          <div className="kc-north-photo-main">
            <Landscape
              name="hillside"
              sizes="(min-width:1024px) 40vw, 100vw"
              alt="Green hillside pastures and timber homes in northern Kashmir"
            />
          </div>
          <div className="kc-north-photo-row">
            <div className="kc-north-photo-sub">
              <Landscape
                name="riverside"
                sizes="(min-width:1024px) 20vw, 48vw"
                alt="Riverfront valley corridor in Kashmir"
              />
            </div>
            <div className="kc-north-photo-sub">
              <Landscape
                name="cottage"
                sizes="(min-width:1024px) 20vw, 48vw"
                alt="Traditional wooden Kashmir village cottage"
              />
            </div>
          </div>
        </div>

        <div className="kc-north-body">
          <p className="kc-kicker">
            <Sprout size={14} aria-hidden="true" />
            <span>{t('North Kashmir Community Marketplace', 'उत्तरी कश्मीर सामुदायिक बाज़ार')}</span>
          </p>
          <h2 id="north-kashmir-heading">
            {t('Beyond the classic', 'पारंपरिक रास्तों से')} <em>{t('valley loop', 'परे')}</em>
          </h2>
          <p className="kc-north-copy">
            {t(
              'Explore nine northern corridors directly with local families, orchard keepers, boatmen, and craft hosts. Listings and host totals reflect active verified records only.',
              'स्थानीय परिवारों, बाग़बानों और कारीगरों के साथ नौ उत्तरी घाटियों की यात्रा करें। यहाँ केवल सत्यापित और सक्रिय सूचीबद्ध अनुभव दिखते हैं।'
            )}
          </p>

          <div className="kc-north-regions" role="group" aria-label={t('North Kashmir corridors', 'उत्तरी कश्मीर के क्षेत्र')}>
            {NORTH_KASHMIR_CORRIDORS.map((corridor) => (
              <button
                key={corridor.name}
                type="button"
                aria-pressed={activeRegion === corridor.name}
                onClick={() => setActiveRegion(corridor.name)}
                className={cn('kc-north-pill', activeRegion === corridor.name && 'is-active')}
              >
                <MapPin size={13} aria-hidden="true" />
                <span>{corridor.name}</span>
              </button>
            ))}
          </div>

          <p className="kc-north-note" aria-live="polite">
            <strong>{activeInfo.name}:</strong> {activeInfo.note}
          </p>

          <div className="kc-north-themes">
            {COMMUNITY_THEMES.map((theme) => (
              <Link key={theme.label} to={theme.href} className="kc-theme-chip">
                {t(theme.label, theme.hi)}
              </Link>
            ))}
          </div>

          {totals ? (
            <dl className="kc-north-stats" aria-label={t('Verified community totals', 'सत्यापित सामुदायिक आंकड़े')}>
              <div>
                <dt>{t('Verified hosts', 'सत्यापित मेज़बान')}</dt>
                <dd>{totals.verifiedBusinesses}</dd>
              </div>
              <div>
                <dt>{t('Active listings', 'सक्रिय लिस्टिंग')}</dt>
                <dd>{totals.activeListings}</dd>
              </div>
              <div>
                <dt>{t('Completed trips', 'पूर्ण यात्राएं')}</dt>
                <dd>{totals.completedExperiences}</dd>
              </div>
              <div>
                <dt>{t('Supplier payouts', 'मेज़बान भुगतान')}</dt>
                <dd>
                  {totals.supplierEarningsInr != null
                    ? `₹${Math.round(totals.supplierEarningsInr).toLocaleString('en-IN')}`
                    : t('Withheld', 'गोपनीय')}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="kc-north-fallback">
              <Info size={14} aria-hidden="true" />
              <span>
                {impactQuery.isLoading
                  ? t('Checking verified community totals…', 'सत्यापित आंकड़े जांचे जा रहे हैं…')
                  : t('Live community totals are unavailable right now. No estimated counts are shown.', 'सामुदायिक आंकड़े अभी उपलब्ध नहीं हैं। कोई अनुमानित संख्या नहीं दिखाई जाती।')}
              </span>
            </p>
          )}

          <div className="kc-north-actions">
            <Link to="/community" className="kc-pill kc-north-cta">
              <span>{t('Explore North Kashmir', 'उत्तरी कश्मीर देखें')}</span>
              <ArrowUpRight size={17} aria-hidden="true" />
            </Link>
            <Link to="/vendor" className="kc-link kc-north-link">
              {t('List a local experience', 'अपना अनुभव जोड़ें')} <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

interface AdvisoryPreview {
  id: string;
  location: string;
  status: string;
  message?: string;
}

export function StorefrontPlannerAndCalculatorSection({
  products,
  advisories,
  isAuthenticated,
}: {
  products: MarketplaceProduct[];
  advisories: AdvisoryPreview[];
  isAuthenticated: boolean;
}) {
  const { t } = useLocale();
  const [focusTown, setFocusTown] = useState<'Srinagar' | 'Gulmarg' | 'Pahalgam'>('Srinagar');

  const calculatorOptions: CalculatorCatalogOption[] = products
    .filter((p) => p.itemType === 'HOTEL' || p.itemType === 'CAB' || p.itemType === 'LISTING')
    .slice(0, 12)
    .map((p) => ({
      entityType: p.itemType as 'HOTEL' | 'CAB' | 'LISTING',
      itemId: p.id,
      title: `${p.title} (${p.destination})`,
    }));

  const statusTone = (status: string) => {
    const s = status.toUpperCase();
    if (s.includes('CLOSED') || s.includes('SEVERE')) return 'danger' as const;
    if (s.includes('CAUTION') || s.includes('RESTRICTED')) return 'warning' as const;
    if (s === 'OPEN') return 'success' as const;
    return 'neutral' as const;
  };

  return (
    <section className="kc-wrap kc-section" id="trip-planner" aria-labelledby="trip-intelligence-heading">
      <div className="kc-heading">
        <div>
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold mb-2">
            {t('Plan with live data', 'सत्यापित जानकारी से योजना')}
          </p>
          <h2 id="trip-intelligence-heading">
            {t('Conditions, costs &', 'मौसम, खर्च और')} <em>{t('routing', 'रूट')}</em>
          </h2>
        </div>
        <Link className="kc-link" to="/travel-status">
          {t('Open Road Radar', 'रोड रडार देखें')} <ArrowUpRight size={17} aria-hidden="true" />
        </Link>
      </div>

      <div className="kc-intel-grid">
        {/* Left: Live Weather & Corridor Advisories */}
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('Select town conditions', 'शहर का मौसम चुनें')}>
            {(['Srinagar', 'Gulmarg', 'Pahalgam'] as const).map((town) => (
              <button
                key={town}
                type="button"
                aria-pressed={focusTown === town}
                onClick={() => setFocusTown(town)}
                className={cn(
                  'min-h-[38px] px-3.5 rounded-full border text-xs font-semibold transition-colors',
                  focusTown === town
                    ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                    : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] border-[var(--dds-border-subtle)] hover:bg-[var(--dds-bg-subtle)]'
                )}
              >
                {town}
              </button>
            ))}
          </div>

          <DestinationIntelligencePanel destination={focusTown} />

          <div className="rounded-2xl border border-[var(--dds-border-subtle)] bg-[var(--dds-bg-surface)] p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="!text-sm font-semibold text-[var(--dds-ink-primary)] flex items-center gap-1.5">
                <Compass className="w-4 h-4 text-[var(--dds-brand-primary)]" aria-hidden="true" />
                <span>{t('Corridor advisories', 'मार्ग सलाह')}</span>
              </h3>
              <Link to="/travel-status" className="text-xs font-semibold text-[var(--dds-brand-primary)] hover:underline">
                {t('All advisories', 'सभी सलाह')}
              </Link>
            </div>
            {advisories.length > 0 ? (
              <ul className="divide-y divide-[var(--dds-border-subtle)]">
                {advisories.slice(0, 3).map((adv) => (
                  <li key={adv.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--dds-ink-primary)]">{adv.location}</p>
                      {adv.message && <p className="text-[var(--dds-ink-muted)] mt-0.5 line-clamp-2">{adv.message}</p>}
                    </div>
                    <StatusBadge status={adv.status} tone={statusTone(adv.status)} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed">
                {t(
                  'No active route advisories returned by the homepage feed. Confirm mountain passes directly on Road Radar before departure.',
                  'मुख्य पृष्ठ फ़ीड में कोई सक्रिय मार्ग चेतावनी नहीं मिली। यात्रा से पहले रोड रडार पर स्थिति जांचें।'
                )}
              </p>
            )}
          </div>
        </div>

        {/* Right: Server-Authoritative Trip Cost Calculator (authenticated) or Honest CTA */}
        <div>
          {isAuthenticated && calculatorOptions.length > 0 ? (
            <TripCostCalculator options={calculatorOptions} />
          ) : (
            <div className="h-full rounded-2xl border border-[var(--dds-border-subtle)] bg-[var(--dds-bg-surface)] p-6 sm:p-8 flex flex-col justify-between gap-6">
              <div className="space-y-3">
                <span className="inline-flex items-center justify-center w-11 h-11 rounded-2xl bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)]">
                  <Calculator className="w-5 h-5" aria-hidden="true" />
                </span>
                <h3 className="text-xl sm:text-2xl font-semibold text-[var(--dds-ink-primary)]">
                  {t('Server-calculated trip estimator', 'सत्यापित यात्रा खर्च कैलकुलेटर')}
                </h3>
                <p className="text-sm text-[var(--dds-ink-muted)] leading-relaxed">
                  {isAuthenticated
                    ? t(
                        'Live published stay, cab, or activity rates will appear here once operators publish inventory. Build a custom day-by-day route anytime.',
                        'ऑपरेटरों द्वारा लाइव रेट प्रकाशित होते ही वे यहाँ दिखाई देंगे। आप अभी कस्टम यात्रा योजना बना सकते हैं।'
                      )
                    : t(
                        'We never show made-up nightly rates or hardcoded estimates. Sign in to calculate authoritative server pricing for live stays, cabs, and activities — or start a custom itinerary free.',
                        'हम कभी अनुमानित या नकली दरें नहीं दिखाते। लाइव कीमतें जानने के लिए साइन इन करें या नि:शुल्क अपनी यात्रा योजना बनाएं।'
                      )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Link to="/planner" className="kc-pill">
                  <span>{t('Plan My Trip', 'यात्रा बनाएं')}</span>
                  <ArrowUpRight size={17} aria-hidden="true" />
                </Link>
                {!isAuthenticated && (
                  <Link to="/auth?redirect=/#trip-planner" className="kc-outline">
                    {t('Sign in for live rates', 'लाइव रेट के लिए साइन इन')}
                  </Link>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function CommerceTrustBar() {
  const { t } = useLocale();
  const pillars = [
    {
      icon: ShieldCheck,
      title: t('Verified local hosts', 'सत्यापित स्थानीय मेज़बान'),
      copy: t('Partner applications and documents are reviewed before listings appear.', 'लिस्टिंग दिखाने से पहले साझेदारों के दस्तावेज़ जांचे जाते हैं।'),
    },
    {
      icon: BedDouble,
      title: t('Real capacity & holds', 'असली उपलब्धता और होल्ड'),
      copy: t('Inventory counts and temporary checkout holds are checked server-side.', 'उपलब्धता और अस्थायी होल्ड सर्वर पर सत्यापित होते हैं।'),
    },
    {
      icon: FileCheck2,
      title: t('Receipt-backed payments', 'रसीद-आधारित भुगतान'),
      copy: t('Bookings stay pending until verified payment capture and host confirmation.', 'भुगतान और मेज़बान पुष्टि के बाद ही बुकिंग पक्की होती है।'),
    },
    {
      icon: Route,
      title: t('Continuity desk', 'मार्ग सहायता डेस्क'),
      copy: t('Verified advisories stay linked to affected trips for rescheduling support.', 'प्रभावित यात्राओं को सत्यापित सड़क सलाह से जोड़ा जाता है।'),
    },
  ];

  return (
    <section aria-label={t('Platform standards', 'प्लेटफ़ॉर्म मानक')} className="kc-wrap kc-section">
      <div className="kc-trust-grid">
        {pillars.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="kc-trust-card">
              <span className="kc-trust-icon" aria-hidden="true">
                <Icon size={19} />
              </span>
              <h3>{item.title}</h3>
              <p>{item.copy}</p>
            </div>
          );
        })}
      </div>
    </section>
  );
}
