import { useEffect, useRef, useState } from 'react';
import { ArrowDownRight, ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, MapPin } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { Landscape } from '@/components/marketplace/ValleyScenes';
import { PartnerLink, PartnerSignIn, type PartnerAccess } from './PartnerNavigation';

const views = [
  { photo: 'twilight', place: 'Dal Lake, Srinagar', alt: 'Houseboats and their lights reflected in Dal Lake at twilight' },
  { photo: 'riverside', place: 'Lidder River, Pahalgam', alt: 'A timber hotel among pines across the Lidder River' },
  { photo: 'lounge', place: 'Srinagar', alt: 'Warm wooden arches framing the lounge of a Srinagar resort' },
];

function PropertyScenes() {
  const [shown, setShown] = useState(0);
  const [requested, setRequested] = useState(0);
  const [failed, setFailed] = useState(false);
  const [fallback, setFallback] = useState(false);
  const layer = useRef<HTMLDivElement>(null);
  const incoming = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced || !window.matchMedia('(pointer:fine) and (min-width:1024px)').matches) return;
    let disposed = false;
    let revert: (() => void) | undefined;
    async function setup() {
      const [{ gsap }, { ScrollTrigger }] = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]);
      const photo = layer.current;
      if (disposed || !photo) return;
      gsap.registerPlugin(ScrollTrigger);
      const context = gsap.context(() => {
        gsap.to(photo, {
          yPercent: 5, ease: 'none',
          scrollTrigger: { trigger: photo.parentElement, start: 'top top', end: 'bottom top', scrub: true },
        });
      });
      revert = () => context.revert();
    }
    void setup().catch(() => { /* The static photograph remains usable. */ });
    return () => { disposed = true; revert?.(); };
  }, [reduced]);

  const change = (step: number) => {
    setFailed(false);
    setRequested(i => (i + step + views.length) % views.length);
  };
  const reveal = async () => {
    const node = incoming.current;
    if (!node) return;
    if (!reduced && node.animate) {
      await node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 340, easing: 'ease-out', fill: 'forwards' })
        .finished.catch(() => undefined);
    }
    if (node === incoming.current) {
      setShown(requested);
      setFallback(false);
    }
  };
  const sizes = '(max-width: 900px) 96vw, (min-width: 1750px) 830px, 51vw';
  return <div className="crs-photos" role="region" aria-label="Kashmir property photography" aria-roledescription="carousel">
    <div className="crs-photo-layer" ref={layer}>
      <div key={shown}>
        {fallback ? <Landscape name="dal" sizes={sizes} alt="Dal Lake below snowy mountains"/> :
          <Landscape name={views[shown].photo} alt={views[shown].alt} widths={[640,1280,1920]}
            sizes={sizes} priority onError={() => setFallback(true)}/>}
      </div>
      {requested !== shown && <div key={requested} ref={incoming} className="crs-incoming" aria-hidden="true">
        <Landscape name={views[requested].photo} widths={[640,1280,1920]} sizes={sizes} onLoad={reveal}
          onError={() => { setFailed(true); setRequested(shown); }}/>
      </div>}
    </div>
    <div className="crs-caption" aria-live="polite">
      <MapPin size={15} aria-hidden="true"/>
      {failed ? 'Photo unavailable' : fallback ? 'Dal Lake, Srinagar' : views[shown].place}
    </div>
    <div className="crs-photo-controls">
      <button className="kc-circle" aria-label="Previous property photo" onClick={() => change(-1)}><ArrowLeft/></button>
      <button className="kc-circle" aria-label="Next property photo" onClick={() => change(1)}><ArrowRight/></button>
    </div>
  </div>;
}

// A fixed sample week keeps the calendar independent of guest and tenant data.
const week = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const bookedRooms = [6, 8, 7, 9, 10, 12, 8];

function CalendarPreview() {
  const [day, setDay] = useState(3);
  const available = 12 - bookedRooms[day];
  const occupancy = Math.round(bookedRooms[day] / 12 * 100);
  return <section className="crs-week" aria-label="Example reservation calendar">
    <div className="crs-week-title">
      <CalendarDays size={19} aria-hidden="true"/> January 2027
      <span className="crs-demo-tag">Demo</span>
      <a href="#platform" aria-label="Explore the CRS demo"><ArrowDownRight size={19}/></a>
    </div>
    <div className="crs-days" role="group" aria-label="Choose a night">
      {week.map((name, i) => <button key={name} aria-pressed={day === i} onClick={() => setDay(i)}>
        <span>{name}</span>{' '}{11+i}
        <span className="sr-only"> January, {12-bookedRooms[i]} rooms available</span>
        <i aria-hidden="true" style={{ width: `${bookedRooms[i] / 12 * 64}%` }}/>
      </button>)}
    </div>
    <div className="crs-week-summary" aria-live="polite" aria-atomic="true">
      <svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" fill="none" strokeWidth="4">
        <circle cx="18" cy="18" r="15" stroke="var(--crs-ring-track)"/>
        <circle cx="18" cy="18" r="15" pathLength="100" stroke="currentColor" strokeLinecap="round"
          transform="rotate(-90 18 18)" strokeDasharray="100" strokeDashoffset={100-occupancy}/>
      </svg>
      <p><strong>{occupancy}%</strong> occupancy</p>
      <span>{available ? `${available} ${available === 1 ? 'room' : 'rooms'} open` : 'Fully booked'}</span>
    </div>
    <div className="crs-week-meta">
      <span className="crs-week-confirm"><CheckCircle2 size={14} aria-hidden="true"/> Demo 104 · Confirmed</span>
      <span className="crs-week-payout">Sample net <strong>₹31,680</strong></span>
    </div>
  </section>;
}

export function PropertyHero({ access }: { access: PartnerAccess }) {
  return <section className="crs-hero kc-wrap kc-grid" aria-labelledby="hospitality-title">
    <div className="crs-hero-copy">
      <p className="crs-eyebrow">Hospitality CRS</p>
      <h1 id="hospitality-title">Your Property.<br/><em>Our Marketplace.</em></h1>
      <p className="crs-intro">Welcome direct reservations and work with affiliated travel agents. Manage rooms, seasonal rates and guest arrivals from one desk.</p>
      <div id="crs-actions">
        <PartnerLink access={access}/>
        <PartnerSignIn access={access}/>
      </div>
      {!access.loading && access.notice && <p className="crs-notice" data-testid="hospitality-landing-status-banner">{access.notice}</p>}
    </div>
    <div className="crs-hero-art">
      <PropertyScenes/>
      <CalendarPreview/>
    </div>
  </section>;
}
