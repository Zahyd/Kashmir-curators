import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  KeyRound,
  Lock,
  MapPin,
  ShieldCheck,
  Snowflake,
  Wallet,
} from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import { Landscape } from '@/components/marketplace/ValleyScenes';

const CHAUFFEUR_SCENES = [
  {
    photo: 'gulmarg',
    widths: [640, 1280],
    place: 'Tangmarg – Gulmarg Snow Corridor',
    alt: 'Snow-covered peaks along the Gulmarg winter driving corridor',
  },
  {
    photo: 'meadow',
    widths: [640, 1280, 1920],
    place: 'Pahalgam – Betaab & Aru Route',
    alt: 'Alpine valley road corridor in Pahalgam surrounded by pine trees',
  },
  {
    photo: 'sunrise',
    widths: [640, 1280],
    place: 'Srinagar Valley Departure',
    alt: 'Early morning sunlight breaking over the mountains around Srinagar',
  },
] as const;

interface ChauffeurHeroProps {
  isAuthenticated: boolean;
  userName?: string | null;
  badgeLabel: string;
  canAccessDriverPortal: boolean;
  approvalStatus?: string | null;
  licenseNumber?: string | null;
  vehicleRegNo?: string | null;
  rejectionReason?: string | null;
  hasDriverProfile: boolean;
  onOpenApplyForm: () => void;
  onToggleApplyForm: () => void;
}

function ChauffeurScenes() {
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
    setRequested((i) => (i + delta + CHAUFFEUR_SCENES.length) % CHAUFFEUR_SCENES.length);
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
    <div className="pt-photos" role="region" aria-label="Kashmir driving corridor photography" aria-roledescription="carousel">
      <div className="pt-photo-layer" ref={layerRef}>
        <div key={shown}>
          <Landscape
            name={CHAUFFEUR_SCENES[shown].photo}
            widths={CHAUFFEUR_SCENES[shown].widths}
            sizes={sizes}
            alt={CHAUFFEUR_SCENES[shown].alt}
            priority
          />
        </div>
        {requested !== shown && (
          <div key={requested} ref={incomingRef} className="pt-photo-incoming" aria-hidden="true">
            <Landscape
              name={CHAUFFEUR_SCENES[requested].photo}
              widths={CHAUFFEUR_SCENES[requested].widths}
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
        <span>{failed ? 'Photo unavailable' : CHAUFFEUR_SCENES[shown].place}</span>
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

function DispatchPreviewCard() {
  const [state, setState] = useState<'offer' | 'accepted'>('offer');
  return (
    <div className="pt-float-card" role="region" aria-label="Example trip dispatch card">
      <div className="pt-float-head">
        <span className="pt-float-head-title">
          <CheckCircle2 size={16} className="text-[var(--pt-ok-ink)]" aria-hidden="true" />
          SXR Airport → Gulmarg Gondola
        </span>
        <span className={state === 'accepted' ? 'pt-badge pt-badge-ok' : 'pt-badge pt-badge-accent'}>
          {state === 'accepted' ? 'PIN 4829 ready' : 'Demo offer'}
        </span>
      </div>

      <div className="pt-float-metrics">
        <div className="pt-float-metric">
          <span>Base fare</span>
          <strong>₹3,950</strong>
        </div>
        <div className="pt-float-metric">
          <span>Snow chains</span>
          <strong>+₹650</strong>
        </div>
        <div className="pt-float-metric pt-float-metric-accent">
          <span>Sample trip</span>
          <strong>₹4,600</strong>
        </div>
      </div>

      <div className="pt-float-foot">
        <span>4x4 Innova Crysta · Passenger PIN handoff</span>
        <button
          type="button"
          className="pt-link !min-h-0"
          onClick={() => setState((prev) => (prev === 'offer' ? 'accepted' : 'offer'))}
        >
          <span>{state === 'accepted' ? 'Reset demo offer' : 'Preview accept'}</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export function ChauffeurHero({
  isAuthenticated,
  userName,
  badgeLabel,
  canAccessDriverPortal,
  approvalStatus,
  licenseNumber,
  vehicleRegNo,
  rejectionReason,
  hasDriverProfile,
  onOpenApplyForm,
  onToggleApplyForm,
}: ChauffeurHeroProps) {
  const isRejected = approvalStatus === 'REJECTED' || approvalStatus === 'SUSPENDED';

  return (
    <section className="pt-hero kc-wrap kc-grid" aria-labelledby="driver-hero-title">
      {isAuthenticated && !canAccessDriverPortal && (
        <div className="pt-hero-banner">
          <div
            data-testid="driver-landing-status-banner"
            className={isRejected ? 'pt-status-banner pt-status-banner-danger' : 'pt-status-banner'}
          >
            <div className="pt-status-banner-inner">
              {isRejected ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--pt-accent)]" aria-hidden="true" />
              )}
              <span>
                {approvalStatus === 'PENDING_APPROVAL' ? (
                  <>
                    <strong className="text-[var(--pt-ink)]">Chauffeur KYC Under Review:</strong> License{' '}
                    <code className="font-mono text-[var(--pt-accent)]">{licenseNumber}</code> ({vehicleRegNo}) is
                    awaiting Command Desk approval.
                  </>
                ) : isRejected ? (
                  <>
                    <strong>Chauffeur Application {approvalStatus}:</strong>{' '}
                    {rejectionReason || 'Verification rejected. Update your compliance details and resubmit.'}
                  </>
                ) : (
                  <>
                    Signed in as <strong className="text-[var(--pt-ink)]">{userName}</strong> ({badgeLabel}). The
                    Chauffeur Dispatch Cockpit unlocks exclusively after J&amp;K Police/PSV &amp; Taxi Union verification.
                  </>
                )}
              </span>
            </div>

            <button type="button" onClick={onToggleApplyForm} className="pt-btn-primary shrink-0">
              <span>{hasDriverProfile ? 'Update KYC Dossier' : 'Apply as Chauffeur'}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      <div className="pt-hero-copy">
        <p className="pt-eyebrow">Fleet Dispatch · 4x4 &amp; Snow Chains</p>
        <h1 id="driver-hero-title" className="pt-display">
          Precision Dispatch.
          <br />
          <em>For Verified Chauffeurs.</em>
        </h1>
        <p className="pt-lead">
          Receive live SXR Airport, Gulmarg Gondola, and Pahalgam trip dispatches with PIN-verified pickup, transparent snow-chain allowances, and direct UPI settlement.
        </p>

        <div id="driver-hero-actions" className="pt-hero-actions">
          {canAccessDriverPortal ? (
            <Link to="/driver" className="pt-btn-primary">
              <span>Launch Chauffeur Cockpit</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          ) : isAuthenticated ? (
            <>
              <button type="button" onClick={onOpenApplyForm} className="pt-btn-primary">
                <span>Apply for Fleet KYC Verification</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              <Link to="/vendor" className="pt-btn-secondary">
                <span>Fleet Operator Onboarding</span>
              </Link>
            </>
          ) : (
            <>
              <Link to="/driver" className="pt-btn-primary">
                <span>Apply / Sign In to Cockpit</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link to="/driver" className="pt-btn-secondary">
                <KeyRound size={16} aria-hidden="true" />
                <span>Use Pilot Key (KC-DRV)</span>
              </Link>
            </>
          )}
        </div>

        <div className="pt-hero-trust">
          <span>
            <ShieldCheck size={15} aria-hidden="true" />
            AKTF / JK Union Verified
          </span>
          <span>
            <Snowflake size={15} aria-hidden="true" />
            4x4 + Snow Pass Tier
          </span>
          <span>
            <Wallet size={15} aria-hidden="true" />
            Direct UPI Settlement
          </span>
        </div>
      </div>

      <div className="pt-hero-art">
        <ChauffeurScenes />
        <DispatchPreviewCard />
      </div>
    </section>
  );
}
