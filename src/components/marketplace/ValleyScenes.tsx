import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, ArrowUpRight, MapPin } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { destinationHref, useLocale } from '@/lib/storefront';
import type { MarketplaceProduct, SeasonalCampaignSummary } from '@/lib/marketplaceApi';
import { SearchDock } from '@/components/dds/SearchDock';

const scenes = [
  { name: 'Winter', hi: 'सर्दी', photo: 'dal', place: 'Dal Lake, Srinagar', town: 'Srinagar', months: 'Dec – Feb', copy: 'Watch wooden boats slip across Dal Lake in the morning mist. Leave a day for the snow trails above Gulmarg.' },
  { name: 'Spring', hi: 'वसंत', photo: 'tulips', place: 'Tulip Garden, Srinagar', town: 'Srinagar', months: 'Mar – May', copy: 'Walk the terraces of the Mughal gardens and look for the first tulips at the foot of the Zabarwan hills.' },
  { name: 'Summer', hi: 'गर्मी', photo: 'meadow', place: 'Pahalgam', town: 'Pahalgam', months: 'Jun – Aug', copy: 'Follow the Lidder upstream from Pahalgam. Spend a long afternoon in the meadows with the mountains in view.' },
  { name: 'Autumn', hi: 'पतझड़', photo: 'chinar', place: 'Chinar Bagh, Srinagar', town: 'Srinagar', months: 'Sep – Nov', copy: 'Find copper leaves along the water in Chinar Bagh, then stop for saffron kahwa on the way back to the old city.' },
];
export function Landscape({ name, sizes, priority = false, onLoad, onError, alt = '', widths: availableWidths }: {
  name: string; sizes: string; priority?: boolean; onLoad?: () => void; onError?: () => void;
  alt?: string; widths?: readonly number[];
}) {
  const widths = availableWidths ?? (name === 'dal' ? [640,1280,1920,2560] : scenes.some(s => s.photo === name) ? [640,1280,1920] : [640,1280]);
  const srcSet = (ext: string) => widths.map(w => `/images/kashmir/${name}-${w}.${ext} ${w}w`).join(',');
  return <picture>
    <source type="image/avif" srcSet={srcSet('avif')} sizes={sizes}/>
    <img alt={alt} src={`/images/kashmir/${name}-1280.webp`} srcSet={srcSet('webp')} sizes={sizes}
      width={1280} height={850} fetchPriority={priority ? 'high' : 'auto'} decoding="async"
      loading={priority || onLoad ? 'eager' : 'lazy'} onLoad={onLoad} onError={onError} />
  </picture>;
}

// No autoplay: keep the scene still while a traveller enters dates. Load the
// next image on demand and leave the current one visible through decoding.
function Scene({ index, hero = false }: { index: number; hero?: boolean }) {
  const [shown, setShown] = useState(index);
  const photo = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  return <div className="kc-scene" aria-hidden="true">
    <Landscape name={scenes[shown].photo} sizes={hero ? '100vw' : '(min-width:900px) 55vw, 100vw'} priority={hero}/>
    {index !== shown && <div key={index} ref={photo} className="kc-crossfade">
      <Landscape name={scenes[index].photo} sizes={hero ? '100vw' : '(min-width:900px) 55vw, 100vw'} onLoad={async () => {
        const node = photo.current;
        if (reduced) return setShown(index);
        const { gsap } = await import('gsap');
        if (node && photo.current === node) gsap.to(node, { opacity: 1, duration: .75, ease:'power2.inOut', onComplete: () => {
          if (node === photo.current) setShown(index);
        } });
      }} />
    </div>}
  </div>;
}

export function ValleyHero() {
  const { t, locale } = useLocale();
  const [index, setIndex] = useState(0);
  const scene = scenes[index];
  const reduced = useReducedMotion();
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    if (reduced || !window.matchMedia('(pointer:fine) and (min-width:1024px)').matches) return;
    let disposed = false;
    let cleanup: (() => void) | undefined;
    async function init() {
      const [{gsap},{ScrollTrigger},{ default: Lenis }] = await Promise.all([import('gsap'),import('gsap/ScrollTrigger'),import('lenis')]);
      if (disposed || !root.current) return;
      gsap.registerPlugin(ScrollTrigger);
      const lenis = new Lenis({
        autoRaf:true, lerp:.19, allowNestedScroll:true,
        prevent: el => el.closest('[role="dialog"],[role="menu"],[data-lenis-prevent]') !== null || document.body.hasAttribute('data-scroll-locked'),
      });
      lenis.on('scroll', ScrollTrigger.update);
      const ctx = gsap.context(() => {
        gsap.from('.kc-hero-title', { y:14, duration:.65, ease:'power2.out' });
        gsap.to('.kc-scene', { yPercent: 8, ease: 'none', scrollTrigger: { trigger:root.current, start:'top top',end:'bottom top',scrub:true } });
      },root);
      cleanup = () => { ctx.revert(); lenis.destroy(); };
    }
    void init();
    return () => { disposed = true; cleanup?.(); };
  },[reduced]);
  return <>
    <section ref={root} className="kc-hero" aria-label="Kashmir through the seasons">
      <Scene index={index} hero />
      <div className="kc-wrap kc-hero-content">
        <div className="kc-hero-title">
          <h1 lang="en">Book Kashmir. <em>Direct.</em></h1>
          <p lang={locale}>{t('Discover stays, experiences and journeys with local hosts.', 'स्थानीय मेज़बानों के साथ कश्मीर में ठहरने और घूमने की जगहें खोजें।')}</p>
        </div>
        <div className="kc-controls">
          <span aria-live="polite"><MapPin size={16} />{scene.place}</span>
          <button className="kc-circle" aria-label="Previous season" onClick={() => setIndex((index+3)%4)}><ArrowLeft/></button>
          <button className="kc-circle" aria-label="Next season" onClick={() => setIndex((index+1)%4)}><ArrowRight/></button>
        </div>
      </div>
    </section>
    <div className="kc-wrap kc-reservation"><SearchDock /></div>
  </>;
}

export function Seasons({ campaigns, products }: { campaigns: SeasonalCampaignSummary[]; products:MarketplaceProduct[] }) {
  const [index, setIndex] = useState(2);
  const { t } = useLocale();
  const scene = scenes[index];
  const campaign = campaigns.find(c => c.isActive && c.season.toLowerCase() === scene.name.toLowerCase());
  const matches = products.filter(p => p.bestSeason?.toLowerCase().includes(scene.name.toLowerCase())).slice(0,3);
  const hindi = [
    ['दिसंबर – फ़रवरी','सुबह की धुंध में डल झील पर तैरती नावें देखें। गुलमर्ग के बर्फ़ीले रास्तों के लिए एक दिन रखें।'],
    ['मार्च – मई','मुग़ल बाग़ों की सैर करें और ज़बरवान की तलहटी में खिले ट्यूलिप देखें।'],
    ['जून – अगस्त','पहलगाम में लिद्दर के किनारे टहलें और पहाड़ों के बीच हरे मैदानों में दोपहर बिताएं।'],
    ['सितंबर – नवंबर','चिनार बाग़ में तांबे जैसे पत्ते देखें और पुराने शहर में केसर का कहवा पिएं।'],
  ][index];
  return <section className="kc-season kc-section" id="seasons">
    <div className="kc-wrap kc-grid">
      <div className="kc-season-photo"><Scene index={index}/></div>
      <div className="kc-season-body">
        <h2>{t('Explore Kashmir by','कश्मीर के')} <em>{t('Season','मौसम')}</em></h2>
        <div className="kc-switch">
          {scenes.map((s,i) => <button key={s.name} aria-pressed={i === index} onClick={() => setIndex(i)}>{t(s.name,s.hi)}</button>)}
        </div>
        <div aria-live="polite">
          <p className="kc-kicker">{t(scene.months,hindi[0])} · {scene.place}</p>
          {campaign && <h3>{campaign.name}</h3>}
          <p>{campaign?.description || t(scene.copy,hindi[1])}</p>
          {matches.length > 0 && <ul className="kc-season-picks">{matches.map(p =>
            <li key={`${p.itemType}:${p.id}`}><Link to={p.detailHref}>{p.title} <ArrowUpRight size={16}/></Link></li>
          )}</ul>}
          <Link to={destinationHref(scene.town)}>{t('Explore','खोजें')} {scene.town} <ArrowUpRight size={18}/></Link>
        </div>
      </div>
    </div>
  </section>;
}
