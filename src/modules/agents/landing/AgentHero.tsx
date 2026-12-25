import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Car,
  FileSpreadsheet,
  Lock,
  MapPin,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { Landscape } from '@/components/marketplace/ValleyScenes';
import { useCurrency } from '@/contexts/CurrencyContext';

const AGENT_SCENES = [
  {
    photo: 'gulmarg',
    widths: [640, 1280],
    place: 'Gulmarg Ski & Gondola Corridor',
    alt: 'Snow-covered mountains and alpine slopes in Gulmarg',
  },
  {
    photo: 'meadow',
    widths: [640, 1280, 1920],
    place: 'Lidder Valley, Pahalgam',
    alt: 'Green alpine meadows and pine forests along Pahalgam valley',
  },
  {
    photo: 'chinar',
    widths: [640, 1280, 1920],
    place: 'Chinar Bagh, Srinagar',
    alt: 'Autumn chinar trees beside the calm waterways of Srinagar',
  },
] as const;

interface AgentHeroProps {
  userName?: string | null;
  badgeLabel: string;
  canAccessAgentPortal: boolean;
  applicationStatus?: string | null;
  applicationRef?: string | null;
  hotelsCount?: number;
  cabsCount?: number;
  packagesCount?: number;
  approvedAgentsCount?: number;
  retailFloorInr: number;
  netWholesaleInr: number;
  marginGainInr: number;
  finalQuoteInr: number;
  markupPct: number;
  onOpenQuoteSimulator: () => void;
}

function AgentPhotoCarousel() {
  const [shown, setShown] = useState(0);
  const [requested, setRequested] = useState(0);
  const [failed, setFailed] = useState(false);
  const layerRef = useRef<HTMLDivElement>(null);
  const incomingRef = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (reduced || !window.matchMedia('(pointer:fine) and (min-width:1024px)').matches) return;
    let disposed = false;
    let revert: (() => void) | undefined;
    async function mountParallax() {
      const [{ gsap }, { ScrollTrigger }] = await Promise.all([
        import('gsap'),
        import('gsap/ScrollTrigger'),
      ]);
      const el = layerRef.current;
      if (disposed || !el) return;
      gsap.registerPlugin(ScrollTrigger);
      const ctx = gsap.context(() => {
        gsap.to(el, {
          yPercent: 5,
          ease: 'none',
          scrollTrigger: {
            trigger: el.parentElement,
            start: 'top top',
            end: 'bottom top',
            scrub: true,
          },
        });
      });
      revert = () => ctx.revert();
    }
    void mountParallax().catch(() => { /* Static photograph remains usable. */ });
    return () => {
      disposed = true;
      revert?.();
    };
  }, [reduced]);

  const step = (delta: number) => {
    setFailed(false);
    setRequested((i) => (i + delta + AGENT_SCENES.length) % AGENT_SCENES.length);
  };

  const reveal = async () => {
    const node = incomingRef.current;
    if (!node) return;
    if (!reduced && node.animate) {
      await node
        .animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out', fill: 'forwards' })
        .finished.catch(() => undefined);
    }
    if (node === incomingRef.current) {
      setShown(requested);
    }
  };

  const sizes = '(max-width: 1100px) 94vw, 52vw';

  return (
    <div className="pt-photos" role="region" aria-label="Kashmir destination supply photography" aria-roledescription="carousel">
      <div className="pt-photo-layer" ref={layerRef}>
        <div key={shown}>
          <Landscape
            name={AGENT_SCENES[shown].photo}
            widths={AGENT_SCENES[shown].widths}
            sizes={sizes}
            alt={AGENT_SCENES[shown].alt}
            priority
          />
        </div>
        {requested !== shown && (
          <div key={requested} ref={incomingRef} className="pt-photo-incoming" aria-hidden="true">
            <Landscape
              name={AGENT_SCENES[requested].photo}
              widths={AGENT_SCENES[requested].widths}
              sizes={sizes}
              onLoad={reveal}
              onError={() => {
                setFailed(true);
                setRequested(shown);
              }}
            />
          </div>
        )}
      </div>

      <div className="pt-photo-caption" aria-live="polite">
        <MapPin size={14} aria-hidden="true" />
        <span>{failed ? 'Photo unavailable' : AGENT_SCENES[shown].place}</span>
      </div>

      <div className="pt-photo-controls">
        <button type="button" className="kc-circle" aria-label="Previous corridor photo" onClick={() => step(-1)}>
          <ArrowLeft size={16} aria-hidden="true" />
        </button>
        <button type="button" className="kc-circle" aria-label="Next corridor photo" onClick={() => step(1)}>
          <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function AgentHero({
  userName,
  badgeLabel,
  canAccessAgentPortal,
  applicationStatus,
  applicationRef,
  hotelsCount,
  cabsCount,
  packagesCount,
  approvedAgentsCount,
  retailFloorInr,
  netWholesaleInr,
  marginGainInr,
  finalQuoteInr,
  markupPct,
  onOpenQuoteSimulator,
}: AgentHeroProps) {
  const { formatPrice } = useCurrency();
  const hasAppStatus = Boolean(applicationStatus && applicationStatus !== 'NONE');

  return (
    <section className="pt-hero kc-wrap kc-grid" aria-labelledby="agent-hero-title">
      {userName && !canAccessAgentPortal && (
        <div className="pt-hero-banner">
          <div className="pt-status-banner" data-testid="agent-landing-status-banner">
            <div className="pt-status-banner-inner">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--pt-accent)]" aria-hidden="true" />
              <span>
                Signed in as <strong className="text-[var(--pt-ink)]">{userName}</strong> ({badgeLabel}).{' '}
                {hasAppStatus
                  ? `Your agency application status is ${applicationStatus}${applicationRef ? ` (${applicationRef})` : ''}.`
                  : 'Submit an agency application for J&K Tourism or GSTIN verification to unlock wholesale net B2B rates.'}
              </span>
            </div>
            <Link to="/agent/apply" className="pt-btn-primary shrink-0">
              <span>{hasAppStatus ? 'Update Application' : 'Apply Now'}</span>
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      <div className="pt-hero-copy">
        <p className="pt-eyebrow">Travel Agency OS · B2B CRM</p>
        <h1 id="agent-hero-title" className="pt-display">
          Direct Kashmir Net Tariffs.
          <br />
          <em>AI Agency CRM.</em>
        </h1>
        <p className="pt-lead">
          Quote verified stays, heated houseboats, and 4x4 snow fleets in seconds. Manage inquiries from fresh lead to confirmed voucher under your own agency brand.
        </p>

        <div id="agent-hero-actions" className="pt-hero-actions">
          {canAccessAgentPortal ? (
            <Link to="/agent" className="pt-btn-primary">
              <span>Open Agent Desk</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ) : (
            <Link to="/agent/apply" className="pt-btn-primary">
              <span>Apply for B2B Access</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          )}
          <Link to="/auth?mode=login&redirect=/agent" className="pt-btn-secondary">
            <span>Partner Agent Sign In</span>
          </Link>
          <a href="#status-tracker" className="pt-link">
            <span>Track Application Status</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        </div>

        <div className="pt-hero-trust">
          <span>
            <ShieldCheck size={15} aria-hidden="true" />
            J&amp;K Tourism Compliant
          </span>
          <span>
            <FileSpreadsheet size={15} aria-hidden="true" />
            White-Label Proposals
          </span>
          <span>
            <Car size={15} aria-hidden="true" />
            {cabsCount ? `${cabsCount} Commercial Cabs` : '4x4 Snow Fleet'}
          </span>
          {(hotelsCount || packagesCount || approvedAgentsCount) ? (
            <span>
              {[
                hotelsCount ? `${hotelsCount} stays` : null,
                packagesCount ? `${packagesCount} packages` : null,
                approvedAgentsCount ? `${approvedAgentsCount} agencies` : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          ) : null}
        </div>
      </div>

      <div className="pt-hero-art">
        <AgentPhotoCarousel />

        <div className="pt-float-card" role="region" aria-label="Sample wholesale margin snapshot">
          <div className="pt-float-head">
            <span className="pt-float-head-title">
              <SlidersHorizontal size={16} className="text-[var(--pt-accent)]" aria-hidden="true" />
              Wholesale Margin Snapshot
            </span>
            <span className="pt-badge pt-badge-accent">+{markupPct}% markup</span>
          </div>

          <div className="pt-float-metrics">
            <div className="pt-float-metric">
              <span>Retail floor</span>
              <strong>{formatPrice(retailFloorInr)}</strong>
            </div>
            <div className="pt-float-metric pt-float-metric-accent">
              <span>Net wholesale</span>
              <strong>{formatPrice(netWholesaleInr)}</strong>
            </div>
            <div className="pt-float-metric">
              <span>Your margin</span>
              <strong>+{formatPrice(marginGainInr)}</strong>
            </div>
          </div>

          <div className="pt-float-foot">
            <span>
              Client quote total: <strong className="text-[var(--pt-ink)] tabular-nums">{formatPrice(finalQuoteInr)}</strong>
            </span>
            <button type="button" onClick={onOpenQuoteSimulator} className="pt-link !min-h-0">
              <span>Open Quote Simulator</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
