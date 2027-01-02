import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ArrowUpRight, Map as MapIcon, Plane, Star } from 'lucide-react';
import useEmblaCarousel from 'embla-carousel-react';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { PublicMarketplaceShell, MapExplorer, BaseProductCard, SkeletonPreset, ErrorRecoveryBanner } from '@/components/dds';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import { OfferComparisonSheet } from '@/components/marketplace/OfferComparisonSheet';
import { AffiliatedCustomCardItem, LiveAgentCard } from '@/components/marketplace/LiveAgentCard';
import { Landscape, Seasons, ValleyHero } from '@/components/marketplace/ValleyScenes';
import {
  CategoryQuickStrip,
  CommerceTrustBar,
  NorthKashmirSpotlightSection,
  StorefrontPlannerAndCalculatorSection,
} from '@/components/marketplace/StorefrontShowcaseSections';
import { useMarketplaceHome } from '@/hooks/useMarketplaceHome';
import { usePartnerContacts } from '@/hooks/usePartnerContacts';
import { useAuth } from '@/contexts/AuthContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import { destinationHref, modes, searchRoute, useLocale, type SearchMode } from '@/lib/storefront';

const places = [
  ['Srinagar','sunrise','Dal Lake & the old city'],
  ['Gulmarg','gulmarg','Snow trails & pine forests'],
  ['Pahalgam','meadow','The Lidder Valley'],
];

function Gallery() {
  const navigate = useNavigate();
  const [map, setMap] = useState(false);
  const {t} = useLocale();
  return <section className="kc-section kc-wrap" id="destinations">
    <div className="kc-heading">
      <h2>{t('Explore','देखें')} <em>{t('Kashmir','कश्मीर')}</em></h2>
      <button className="kc-outline" aria-pressed={map} onClick={() => setMap(!map)}>
        <MapIcon size={17}/>{map ? t('Show photos','तस्वीरें') : t('Map view','नक्शा')}
      </button>
    </div>
    {map ? <MapExplorer onSelectDestination={name => navigate(destinationHref(name))}/> :
      <div className="kc-grid kc-places">
        {places.map(([name,photo,description]) => <Link key={name} to={destinationHref(name)}>
          <Landscape name={photo} sizes="(max-width:700px) 90vw, 40vw"/>
          <div><h3>{name}</h3><p>{description}</p></div>
          <span className="kc-circle"><ArrowUpRight /></span>
        </Link>)}
      </div>}
  </section>;
}

function Rail({ title, children, href, controls }: { title:ReactNode; children:ReactNode[]; href?:string; controls?:ReactNode }) {
  const {t} = useLocale();
  const [ref, api] = useEmblaCarousel({ align:'start',containScroll:'trimSnaps', slidesToScroll:'auto' });
  const [arrows, setArrows] = useState([false,false]);
  useEffect(() => {
    if (!api) return;
    const update = () => setArrows([api.canScrollPrev(),api.canScrollNext()]);
    update();
    api.on('select',update).on('reInit',update);
    return () => { api.off('select',update).off('reInit',update); };
  },[api]);
  if (!children.length) return null;
  return <section className="kc-section kc-wrap">
    <div className="kc-heading">
      <h2>{title}</h2>
      <div className="kc-arrows">
        {href && <Link className="kc-link" to={href}>{t('View all','सभी देखें')} <ArrowUpRight size={17}/></Link>}
        {arrows.some(Boolean) && <>
          <button className="kc-circle" disabled={!arrows[0]} aria-label="Previous items" onClick={() => api?.scrollPrev()}><ArrowLeft/></button>
          <button className="kc-circle" disabled={!arrows[1]} aria-label="Next items" onClick={() => api?.scrollNext()}><ArrowRight/></button>
        </>}
      </div>
    </div>
    {controls}
    <div className="kc-rail" ref={ref}>
      <div>{children}</div>
    </div>
  </section>;
}

export default function Index() {
  const {data,isLoading,isError,refetch} = useMarketplaceHome();
  const {isAuthenticated} = useAuth();
  const {wishlist,analyticsConsent} = useMarketplace();
  const {t,locale} = useLocale();
  const navigate = useNavigate();
  const [quote,setQuote] = useState<{product?: MarketplaceProduct; slug?:string; name?:string} | null>(null);
  const [compare,setCompare] = useState<MarketplaceProduct | null>(null);
  const [activity,setActivity] = useState<SearchMode>('experiences');
  const agents = data?.agents?.length ? data.agents : data?.operators || [];
  const groups = useMemo(() => ({
    stays: (data?.stays || []).filter(p => p.category !== 'Houseboats'),
    houseboats: data?.houseboats ?? (data?.stays || []).filter(p => p.category === 'Houseboats'),
    packages: data?.trendingPackages || [], transport: data?.transport || [],
    experiences: data?.experiences || [], adventures: data?.adventures || [], dining: data?.dining || [],
  }),[data]);
  const activities = (['experiences','adventures','dining'] as const).filter(key => groups[key].length);
  const active = groups[activity].length ? activity : activities[0];
  const pool = useMemo(() => Array.from(new Map(Object.values(groups).flat().map(p => [`${p.itemType}:${p.id}`,p])).values()),[groups]);
  const orgIds = useMemo(() => [
    ...pool.flatMap(p => [p.organization?.id, ...(p.offers || []).map(o => o.organizationId)]),
    ...(data?.agents || []).map(a => a.id), ...(data?.operators || []).map(a => a.id),
    ...(data?.affiliatedCustomCards || []).map(c => c.organizationId),
  ],[data,pool]);
  const {contactsByOrgId} = usePartnerContacts(orgIds);
  const picks = useMemo(() => {
    if (!isAuthenticated || analyticsConsent !== true || !wishlist.length) return [];
    const saved = new Set(wishlist.map(w => `${w.itemType}:${w.itemId}`));
    const towns = new Set(pool.filter(p => saved.has(`${p.itemType}:${p.id}`)).map(p => p.destination));
    return pool.filter(p => !saved.has(`${p.itemType}:${p.id}`) && (towns.has(p.destination) || wishlist.some(w => w.itemType === p.itemType))).slice(0,4);
  },[analyticsConsent,isAuthenticated,wishlist,pool]);
  const cards = (items: MarketplaceProduct[]) => items.map(p =>
    <BaseProductCard product={p} key={`${p.itemType}:${p.id}`} variant="compact" aspectClassName="aspect-[4/3]"
      contact={p.organization?.id ? contactsByOrgId[p.organization.id] : null}
      onQuickRequest={product => setQuote({product})} onCompareOffers={setCompare}/>);
  const base = BRAND_CONFIG.domainUrl.replace(/\/$/,'');
  const guides = data?.guides || [];
  const featured = data?.collections?.find(c => c.sectionType === 'FEATURED_PRODUCTS');
  const ids = featured?.configJson?.productIds;
  const selected = Array.isArray(ids) ? pool.filter(p => ids.includes(p.id)) : [];
  return <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar/>} className="kc-home">
    <SeoMeta title="Kashvoya. Rooted in Kashmir. Made for the world." description="Plan a journey through Kashmir. Find local stays, heritage houseboats, guides, drivers and holiday packages." canonical={`${base}/`} image={`${base}/images/kashmir/share.jpg`}
      schema={{'@context':'https://schema.org','@type':'WebSite','@id':`${base}/#website`,url:base,name:BRAND_CONFIG.name,
        potentialAction:{ '@type':'SearchAction', target:`${base}/explore?search={search_term_string}`, 'query-input':'required name=search_term_string' }}} />
    <ValleyHero />
    <Gallery/>
    <CategoryQuickStrip />
    {isError && <div className="kc-wrap kc-section"><ErrorRecoveryBanner onRetry={() => refetch()}/></div>}
    {isLoading && <div className="kc-wrap kc-section"><SkeletonPreset variant="card" count={3}/></div>}
    {!isLoading && !isError && !pool.length && <p className="kc-wrap kc-section">No listings are published right now. <Link className="underline" to="/planner">Plan a custom trip</Link></p>}
    <Rail title={t('Inspired by your saves','आपके लिए')} href="/wishlist">{cards(picks)}</Rail>
    <Rail title={featured?.title}>{cards(selected)}</Rail>
    <Rail title={<>{t('Places to','ठहरने की')} <em>{t('stay','जगहें')}</em></>} href="/explore?tab=stays">{cards(groups.stays)}</Rail>
    <NorthKashmirSpotlightSection />
    <Seasons campaigns={data?.seasonalCampaigns || []} products={pool}/>
    {active && <Rail title={<>{t('Things to','स्थानीय')} <em>{t('do','अनुभव')}</em></>} href={`/explore?${searchRoute(active)}`}
      controls={activities.length > 1 && <div className="kc-switch">{activities.map(key =>
        <button key={key} aria-pressed={active === key} onClick={() => setActivity(key)}>{t(...modes[key])}</button>)}</div>}>
      {cards(groups[active])}
    </Rail>}
    <Rail title={<>{t('Nights on the','झील के')} <em>{t('lake','किनारे')}</em></>} href={`/explore?${searchRoute('houseboats')}`}>
      {cards(groups.houseboats)}
    </Rail>
    <Rail title={t('Curated journeys','चुनी हुई यात्राएं')} href="/explore?tab=packages">{cards(groups.packages)}</Rail>
    {agents.length > 0 || (data?.affiliatedCustomCards || []).length > 0 ? (
      <Rail title={<>{t('Verified travel','सत्यापित ट्रैवल')} <em>{t('agents','ऑपरेटर')}</em></>} href="/explore?tab=packages">{[
        ...agents.map(a => <LiveAgentCard key={a.id} agent={a} contact={contactsByOrgId[a.id]} onRequestQuote={(slug,name) => setQuote({slug,name})}/>),
        ...(data?.affiliatedCustomCards || []).map(c => <AffiliatedCustomCardItem key={c.id} card={c} contact={c.organizationId ? contactsByOrgId[c.organizationId] : null}/>),
      ]}</Rail>
    ) : !isLoading ? (
      <section className="kc-section kc-wrap" aria-label="Verified travel agents">
        <div className="rounded-2xl border border-[var(--dds-border-subtle)] bg-[var(--dds-bg-surface)] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <h2 className="text-xl sm:text-2xl font-semibold text-[var(--dds-ink-primary)]">
              {t('Verified Kashmir travel agents','सत्यापित कश्मीर ट्रैवल एजेंट')}
            </h2>
            <p className="text-xs sm:text-sm text-[var(--dds-ink-muted)]">
              {t('Licensed local agencies can publish moderated packages and respond directly to traveller enquiries for competitive pricing.','पंजीकृत स्थानीय एजेंसियां अपने पैकेज सूचीबद्ध करके यात्रियों को सीधे बेहतर कोटेशन भेज सकती हैं।')}
            </p>
          </div>
          <Link to="/agent/landing" className="kc-pill shrink-0">
            <span>{t('List your agency','अपनी एजेंसी जोड़ें')}</span>
            <ArrowUpRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </section>
    ) : null}
    <StorefrontPlannerAndCalculatorSection
      products={pool}
      advisories={data?.advisories || []}
      isAuthenticated={isAuthenticated}
    />
    <div className="kc-section kc-wrap kc-journey">
      <Landscape name="houseboats" sizes="(min-width:800px) 50vw,100vw"/>
      <div>
        <h2>{t('A trip of your','आपकी अपनी')} <em>{t('own','यात्रा')}</em></h2>
        <p>{t('Choose your stops, add a night on the lake and send your itinerary to a local planner.','अपनी मंज़िलें चुनें और यात्रा की योजना स्थानीय विशेषज्ञ को भेजें।')}</p>
        <Link className="kc-pill" to="/planner">{t('Plan My Trip','यात्रा बनाएं')} <ArrowUpRight size={18}/></Link>
        <button className="kc-link ml-6" onClick={() => navigate('/planner?flights=true')}><Plane size={17}/> {t('Flights','उड़ानें')}</button>
      </div>
    </div>
    <Rail title={t('Getting around','परिवहन')} href="/explore?tab=transport">{cards(groups.transport)}</Rail>
    <Rail title={t('Verified guest reviews','यात्रियों की समीक्षाएं')}>{(data?.reviews || []).map(r =>
      <figure key={r.id}>
        <span className="inline-flex gap-2 items-center"><Star size={17}/>{r.rating} / 5 · {t('Verified booking','सत्यापित बुकिंग')}</span>
        <blockquote>“{r.text}”</blockquote>
        <figcaption>{r.userName} · {new Date(r.date).toLocaleDateString(locale,{month:'short',year:'numeric'})}</figcaption>
        <Link className="kc-link" to={`/packages/${r.packageId}`}>{t('View trip','यात्रा देखें')} <ArrowUpRight size={16}/></Link>
      </figure>)}</Rail>
    <Rail title={t('Travel guides','यात्रा गाइड')} href="/blog">{guides.map(g =>
      <Link key={g.id} to={`/blog/${g.slug}`}>
        {g.imageUrl && <img className="w-full object-cover rounded-2xl aspect-[3/2] mb-4" alt="" loading="lazy" src={optimizeImageUrl(g.imageUrl,720,82)}/>}
        <h3>{g.title}</h3><p>{g.excerpt}</p>
      </Link>)}</Rail>
    <CommerceTrustBar />
    <section className="kc-wrap kc-section kc-assist">
      <div>
        <h2>{t('Ask a local','स्थानीय मदद')}</h2>
        <button className="kc-link" onClick={() => setQuote({})}>{t('Request a tailored quote','कोटेशन मांगें')} <ArrowUpRight size={17}/></button>
        <Link className="kc-link" to="/profile?tab=proposals">{t('Track requests','अनुरोध देखें')} <ArrowRight size={17}/></Link>
        <Link className="kc-link" to="/travel-status">{t('Travel updates','यात्रा की जानकारी')} {data?.advisories?.[0] && `· ${data.advisories[0].location}: ${data.advisories[0].status}`}</Link>
      </div>
      <div>
        <h2>{t('Partner with us','हमसे जुड़ें')}</h2>
        <Link className="kc-link" to="/hospitality/landing">{t('List a property','अपना होटल जोड़ें')} <ArrowUpRight size={17}/></Link>
        <Link className="kc-link" to="/driver/landing">{t('Drive with us','हमारे साथ गाड़ी चलाएं')} <ArrowUpRight size={17}/></Link>
        <Link className="kc-link" to="/agent/landing">{t('Join as a travel operator','ट्रैवल ऑपरेटर बनें')} <ArrowUpRight size={17}/></Link>
        <Link className="kc-link" to="/vendor">{t('List a restaurant or experience','रेस्तरां या अनुभव जोड़ें')} <ArrowUpRight size={17}/></Link>
      </div>
    </section>
    <OfferComparisonSheet open={!!compare} onOpenChange={open => !open && setCompare(null)} product={compare} contactsByOrgId={contactsByOrgId} onRefreshOffers={() => void refetch()}/>
    <TripRequestWizard open={!!quote} onOpenChange={open => !open && setQuote(null)} prefillProduct={quote?.product} prefillOperatorSlug={quote?.slug} prefillOperatorName={quote?.name}/>
  </PublicMarketplaceShell>;
}
