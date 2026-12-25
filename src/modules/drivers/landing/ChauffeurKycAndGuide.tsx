import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  CheckCircle2,
  Clock,
  Compass,
  FileBadge2,
  Loader2,
  Mountain,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Input } from '@/components/ui/input';
import { Landscape } from '@/components/marketplace/ValleyScenes';
import { API_BASE_URL } from '@/lib/api';

const DRIVER_STEPS = [
  {
    title: 'Submit license & vehicle dossier',
    icon: FileBadge2,
    photo: 'sunrise',
    widths: [640, 1280],
    detail: 'Share your commercial driving license number, vehicle registration plate, PSV badge, and taxi union affiliation.',
  },
  {
    title: 'Command Desk verification',
    icon: BadgeCheck,
    photo: 'riverside',
    widths: [640, 1280, 1920],
    detail: 'Our Srinagar operations team reviews commercial permits and police/union verification before granting dispatch access.',
  },
  {
    title: 'Accept live dispatches with PIN pickup',
    icon: Compass,
    photo: 'gulmarg',
    widths: [640, 1280],
    detail: 'Respond to incoming airport, Gulmarg, and Pahalgam trip requests and confirm guest pickup using the one-time PIN.',
  },
  {
    title: 'Receive UPI trip settlements',
    icon: Wallet,
    photo: 'hillside',
    widths: [640, 1280],
    detail: 'Track completed rides and snow-chain allowances with transparent settlements to your registered UPI or bank account.',
  },
] as const;

const DRIVER_FAQS = [
  {
    q: 'Can I access the Chauffeur Cockpit immediately after signing up?',
    a: 'No. Every account stays safely protected on a traveler role until the Command Desk verifies your commercial license, RC, tourist permit, and union details.',
  },
  {
    q: 'How do winter snow-chain allowances work?',
    a: 'Vehicles flagged with 4x4 winter capability and anti-skid snow chains qualify for priority winter mountain dispatches and applicable corridor allowances.',
  },
  {
    q: 'Do you accept fleet operators with multiple vehicles?',
    a: 'Yes. Multi-vehicle operators can onboard through Partner Hub under Chauffeurs & taxis to list vehicles and manage assignments centrally.',
  },
  {
    q: 'How do I sign in with a pilot key?',
    a: 'Approved chauffeurs with an issued KC-DRV access key can select Use Pilot Key (KC-DRV) to enter the cockpit directly.',
  },
] as const;

interface ChauffeurKycFormProps {
  token: string | null;
  onClose: () => void;
  onSubmitted: () => Promise<void>;
}

export function ChauffeurKycForm({ token, onClose, onSubmitted }: ChauffeurKycFormProps) {
  const [licenseNumber, setLicenseNumber] = useState('');
  const [vehicleRegNo, setVehicleRegNo] = useState('');
  const [psvBadgeNumber, setPsvBadgeNumber] = useState('');
  const [unionName, setUnionName] = useState('All Kashmir Taxi Federation (AKTF)');
  const [upiId, setUpiId] = useState('');
  const [isSubmittingKyc, setIsSubmittingKyc] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) {
      toast.error('Please sign in first to submit a chauffeur KYC dossier.');
      return;
    }
    if (!licenseNumber.trim() || !vehicleRegNo.trim()) {
      toast.error('Driving license number and vehicle registration plate are required.');
      return;
    }

    setIsSubmittingKyc(true);
    try {
      const res = await fetch(`${API_BASE_URL}/driver/apply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          licenseNumber: licenseNumber.trim().toUpperCase(),
          vehicleRegNo: vehicleRegNo.trim().toUpperCase(),
          psvBadgeNumber: psvBadgeNumber.trim() || undefined,
          unionName: unionName.trim() || undefined,
          upiId: upiId.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit driver KYC application');
      }
      toast.success('Chauffeur KYC Application Submitted', {
        description: 'Command Desk verification is pending. Your role remains protected until Admin approval.',
      });
      onClose();
      await onSubmitted();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Unable to submit KYC application');
    } finally {
      setIsSubmittingKyc(false);
    }
  };

  return (
    <section className="pt-section-tight kc-wrap">
      <form
        onSubmit={handleSubmit}
        className="pt-card pt-card-pad mx-auto grid max-w-3xl gap-5 border-[var(--pt-gold-border)]"
      >
        <div className="flex items-start justify-between gap-4 border-b border-[var(--pt-border)] pb-4">
          <div className="grid gap-1">
            <p className="pt-eyebrow-plain">Fleet Verification Dossier</p>
            <h2 className="pt-h3">Submit Fleet &amp; Union KYC Dossier</h2>
            <p className="pt-muted">
              Your account remains protected until our Srinagar Operations Desk verifies your license and commercial permit.
            </p>
          </div>
          <span className="pt-milestone !mr-0">
            <FileBadge2 size={20} aria-hidden="true" />
          </span>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor="drv-license" className="text-xs font-semibold text-[var(--pt-ink)]">
              Driving License No *
            </label>
            <Input
              id="drv-license"
              value={licenseNumber}
              onChange={(e) => setLicenseNumber(e.target.value)}
              placeholder="JK01-2023-889911"
              required
              className="h-11 rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-bg)]"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="drv-plate" className="text-xs font-semibold text-[var(--pt-ink)]">
              Vehicle Plate No *
            </label>
            <Input
              id="drv-plate"
              value={vehicleRegNo}
              onChange={(e) => setVehicleRegNo(e.target.value)}
              placeholder="JK01C-4099"
              required
              className="h-11 rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-bg)]"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="drv-psv" className="text-xs font-semibold text-[var(--pt-ink)]">
              PSV / Police Verification Badge
            </label>
            <Input
              id="drv-psv"
              value={psvBadgeNumber}
              onChange={(e) => setPsvBadgeNumber(e.target.value)}
              placeholder="PSV-SXR-882"
              className="h-11 rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-bg)]"
            />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="drv-union" className="text-xs font-semibold text-[var(--pt-ink)]">
              Taxi Union / Federation
            </label>
            <Input
              id="drv-union"
              value={unionName}
              onChange={(e) => setUnionName(e.target.value)}
              placeholder="All Kashmir Taxi Federation"
              className="h-11 rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-bg)]"
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <label htmlFor="drv-upi" className="text-xs font-semibold text-[var(--pt-ink)]">
              Settlement UPI ID
            </label>
            <Input
              id="drv-upi"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="chauffeur@okaxis"
              className="h-11 rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-bg)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-[var(--pt-border)] pt-4">
          <button type="button" onClick={onClose} className="pt-btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={isSubmittingKyc} className="pt-btn-primary">
            {isSubmittingKyc ? (
              <>
                <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                <span>Submitting...</span>
              </>
            ) : (
              <span>Submit for Command Desk Review</span>
            )}
          </button>
        </div>
      </form>
    </section>
  );
}

export function ChauffeurGuideAndClose({
  isAuthenticated,
  canAccessDriverPortal,
  onOpenApplyForm,
}: {
  isAuthenticated: boolean;
  canAccessDriverPortal: boolean;
  onOpenApplyForm: () => void;
}) {
  const [activeStep, setActiveStep] = useState(0);

  return (
    <>
      {/* Safety & Compliance Pillars */}
      <section className="pt-section kc-wrap" aria-labelledby="driver-safety-title">
        <div className="pt-heading-row">
          <div className="pt-heading-copy">
            <p className="pt-eyebrow">Command Desk Safety Standard</p>
            <h2 id="driver-safety-title" className="pt-h2">
              Verified drivers, <em>trusted roads.</em>
            </h2>
          </div>
        </div>

        <div className="pt-gallery">
          {[
            {
              icon: ShieldCheck,
              title: 'Zero Unverified Drivers',
              body: 'Every Chauffeur account undergoes Driving License, Commercial RC, Tourist Permit, and Police/PSV badge inspection before cockpit dispatch unlocks.',
            },
            {
              icon: Mountain,
              title: 'Tangmarg Snow-Pass Ready',
              body: 'Flag 4x4 winter capability, ski-rack availability, and anti-skid snow chains directly on your vehicle profile for priority mountain dispatches.',
            },
            {
              icon: Clock,
              title: 'Live Bidding & PIN Pickup',
              body: 'Receive instant real-time trip offers with countdown alerts, transparent counter-offer negotiation, and OTP-secured passenger handoff.',
            },
          ].map(({ icon: Icon, title, body }) => (
            <article key={title} className="pt-card pt-card-pad grid content-start gap-4">
              <span className="pt-milestone !mr-0">
                <Icon size={20} aria-hidden="true" />
              </span>
              <h3 className="pt-h3">{title}</h3>
              <p className="pt-muted">{body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Onboarding Timeline */}
      <section className="pt-section kc-wrap" aria-labelledby="driver-timeline-title">
        <div className="pt-guide-grid">
          <div>
            <p className="pt-eyebrow">How It Works</p>
            <h2 id="driver-timeline-title" className="pt-h2 mt-3">
              From verification to <em>your first pickup.</em>
            </h2>
            <div className="pt-guide-photo" aria-hidden="true">
              <Landscape
                key={activeStep}
                name={DRIVER_STEPS[activeStep].photo}
                widths={DRIVER_STEPS[activeStep].widths}
                sizes="(max-width:1100px) 92vw, 38vw"
              />
            </div>
          </div>

          <Accordion
            type="single"
            value={String(activeStep)}
            onValueChange={(val) => {
              if (val !== '') setActiveStep(Number(val));
            }}
            className="pt-timeline"
          >
            {DRIVER_STEPS.map(({ title, detail, icon: Icon }, i) => (
              <AccordionItem key={title} value={String(i)}>
                <AccordionTrigger className="py-5 text-left text-base font-medium text-[var(--pt-ink)] hover:no-underline">
                  <span className="flex items-center">
                    <span className="pt-milestone">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <span>{title}</span>
                  </span>
                </AccordionTrigger>
                <AccordionContent className="pb-5 pl-[52px] text-sm leading-relaxed text-[var(--pt-ink-soft)]">
                  {detail}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* FAQs */}
      <section className="pt-section kc-wrap pt-faq-grid" aria-labelledby="driver-faq-title">
        <div className="grid gap-3">
          <p className="pt-eyebrow">Questions</p>
          <h2 id="driver-faq-title" className="pt-h2">
            Chauffeur <em>FAQs.</em>
          </h2>
          <Link to="/contact" className="pt-link">
            <span>Call Operations Desk</span>
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>

        <Accordion type="single" collapsible defaultValue="drv-faq-0">
          {DRIVER_FAQS.map((faq, idx) => (
            <AccordionItem key={faq.q} value={`drv-faq-${idx}`} className="border-b border-[var(--pt-border)]">
              <AccordionTrigger className="py-5 text-left text-base font-medium text-[var(--pt-ink)] hover:no-underline">
                {faq.q}
              </AccordionTrigger>
              <AccordionContent className="pb-5 text-sm leading-relaxed text-[var(--pt-ink-soft)]">
                {faq.a}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
      </section>

      {/* Closing CTA */}
      <section id="driver-close" className="pt-section pt-close">
        <Landscape name="dusk" widths={[640, 1280, 1920]} sizes="100vw" />
        <div className="kc-wrap pt-close-inner">
          <h2>
            {canAccessDriverPortal ? (
              <>
                Back to the <em>Dispatch Cockpit.</em>
              </>
            ) : (
              <>
                Ready to verify your <em>vehicle &amp; badge?</em>
              </>
            )}
          </h2>
          <p>
            Approved chauffeurs synchronize automatically across mobile and desktop dispatch cockpits as soon as Admin signs off KYC.
          </p>
          <div className="pt-hero-actions">
            {canAccessDriverPortal ? (
              <Link to="/driver" className="pt-btn-primary">
                <span>Open Chauffeur Cockpit</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : isAuthenticated ? (
              <button type="button" onClick={onOpenApplyForm} className="pt-btn-primary">
                <CheckCircle2 size={16} aria-hidden="true" />
                <span>Submit KYC Now</span>
              </button>
            ) : (
              <Link to="/driver" className="pt-btn-primary">
                <span>Apply / Pilot Login</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
