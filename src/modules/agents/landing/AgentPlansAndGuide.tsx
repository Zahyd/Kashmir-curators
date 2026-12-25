import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Building2,
  Check,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Input } from '@/components/ui/input';
import { Landscape } from '@/components/marketplace/ValleyScenes';
import { API_BASE_URL } from '@/lib/api';
import { useCurrency } from '@/contexts/CurrencyContext';

interface AgentPlan {
  id: string;
  name: string;
  tagline: string;
  monthlyPriceInr: number;
  annualPriceInr: number;
  annualTotalInr: number;
  periodLabel: string;
  badge?: string | null;
  highlight?: boolean;
  features: string[];
}

interface ApplicationStatusResponse {
  agencyName: string;
  applicationRef: string;
  selectedPlan: string;
  location: string;
  status: string;
}

const ONBOARDING_STEPS = [
  {
    title: 'Submit agency profile',
    icon: Building2,
    photo: 'riverside',
    widths: [640, 1280, 1920],
    detail: 'Register your business contact and preferred tier with zero upfront charge.',
  },
  {
    title: 'Desk KYC verification',
    icon: BadgeCheck,
    photo: 'lounge',
    widths: [640, 1280, 1920],
    detail: 'Our Srinagar Partner Desk verifies GSTIN or J&K Tourism accreditation within 24 to 48 business hours.',
  },
  {
    title: 'Unlock wholesale net desk',
    icon: KeyRound,
    photo: 'meadow',
    widths: [640, 1280, 1920],
    detail: 'Access contracted stays, winter cab rates, live road advisories, and the AI curation engine.',
  },
  {
    title: 'Quote and dispatch under your brand',
    icon: FileSpreadsheet,
    photo: 'twilight',
    widths: [640, 1280, 1920],
    detail: 'Export branded itineraries, send secure payment links, and track confirmed arrivals.',
  },
] as const;

const AGENT_FAQS = [
  {
    q: 'Do I have to pay anything immediately when clicking Apply?',
    a: 'No. Submitting your agency profile is free with zero upfront charge. Subscription terms activate only after our Srinagar compliance desk verifies your registration.',
  },
  {
    q: 'How long does agency KYC verification take?',
    a: 'Our Srinagar Partner Desk verifies submitted GSTIN or J&K Tourism accreditation within 24 to 48 business hours and notifies you via email and WhatsApp.',
  },
  {
    q: 'Can out-of-state agencies (Delhi, Mumbai, Bengaluru, Gujarat) join?',
    a: 'Yes. Partner agencies across India and international outbound desks onboard using their business registration or state GSTIN.',
  },
  {
    q: 'How does white-label quoting keep our agency brand private?',
    a: 'Professional DMC and Enterprise tiers strip all Kashmir Curators branding from shared proposals and PDFs, showing your agency logo, tagline, and helpline.',
  },
  {
    q: 'What happens if mountain weather closes Gulmarg road or passes?',
    a: 'Live Road Radar alerts sync to your workspace and bookings, allowing automatic 4x4 snow-chain allocation or Kashmir Flex alternate itinerary re-routing.',
  },
] as const;

export function AgentPlansAndGuide({ plans, canAccessAgentPortal }: { plans: AgentPlan[]; canAccessAgentPortal: boolean }) {
  const { formatPrice } = useCurrency();
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [activeStep, setActiveStep] = useState(0);
  const [statusQuery, setStatusQuery] = useState('');
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusResult, setStatusResult] = useState<ApplicationStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const handleCheckApplicationStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!statusQuery.trim()) {
      setStatusError('Enter your Application Reference or registered email.');
      toast.error('Enter your Application Reference or registered email');
      return;
    }
    setStatusError(null);
    setStatusLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/agents/application-status/${encodeURIComponent(statusQuery.trim())}`);
      if (!res.ok) {
        setStatusResult(null);
        const msg =
          res.status === 404
            ? 'No application matching that reference or email.'
            : 'Status lookup failed. Please try again.';
        setStatusError(msg);
        toast.error(msg);
        return;
      }
      const data = (await res.json()) as ApplicationStatusResponse;
      setStatusResult(data);
    } catch {
      setStatusError('Network error while checking status.');
      toast.error('Network error while checking status');
    } finally {
      setStatusLoading(false);
    }
  };

  return (
    <>
      {/* Plans */}
      <section id="plans" className="pt-band" aria-labelledby="agent-plans-title">
        <div className="kc-wrap">
          <div className="pt-heading-row">
            <div className="pt-heading-copy">
              <p className="pt-eyebrow">Membership Plans</p>
              <h2 id="agent-plans-title" className="pt-h2">
                Transparent agency <em>technology plans.</em>
              </h2>
              <p className="pt-lead">
                Start free while our desk verifies your agency. Switch between monthly and annual billing anytime.
              </p>
            </div>

            <div className="pt-choice-group" role="group" aria-label="Billing cycle">
              <button
                type="button"
                aria-pressed={billingCycle === 'MONTHLY'}
                onClick={() => setBillingCycle('MONTHLY')}
              >
                Monthly
              </button>
              <button
                type="button"
                aria-pressed={billingCycle === 'ANNUAL'}
                onClick={() => setBillingCycle('ANNUAL')}
              >
                Annual · Save 20%
              </button>
            </div>
          </div>

          <div className="pt-pricing-grid">
            {plans.map((p) => {
              const displayInr = billingCycle === 'ANNUAL' ? p.annualPriceInr : p.monthlyPriceInr;
              return (
                <article
                  key={p.id}
                  className={p.highlight ? 'pt-plan-card pt-plan-card-featured' : 'pt-plan-card'}
                >
                  {p.badge && <span className="pt-plan-badge">{p.badge}</span>}
                  <div className="grid gap-5">
                    <div>
                      <h3 className="pt-h3">{p.name}</h3>
                      <p className="mt-1 pt-muted">{p.tagline}</p>
                    </div>

                    <div className="border-y border-[var(--pt-border)] py-5">
                      <span className="font-display text-4xl font-semibold tracking-tight text-[var(--pt-ink)] tabular-nums">
                        {formatPrice(displayInr)}
                      </span>
                      <span className="ml-1.5 text-xs font-medium text-[var(--pt-ink-muted)]">
                        {p.periodLabel}
                      </span>
                      {billingCycle === 'ANNUAL' && p.annualTotalInr > 0 && (
                        <p className="mt-1.5 text-xs font-semibold text-[var(--pt-ok-ink)] tabular-nums">
                          {formatPrice(p.annualTotalInr)} / year (save 20%)
                        </p>
                      )}
                    </div>

                    <ul className="grid gap-2.5 text-sm text-[var(--pt-ink-soft)]">
                      {p.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2.5">
                          <Check size={16} className="mt-0.5 shrink-0 text-[var(--pt-ok-ink)]" aria-hidden="true" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    to={`/agent/apply?plan=${p.id}`}
                    className={p.highlight ? 'pt-btn-primary w-full' : 'pt-btn-secondary w-full'}
                  >
                    <span>Apply with {p.name.split(' ')[0]}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </article>
              );
            })}
          </div>

          <div className="mt-8 flex justify-center">
            <Link to="/agent/pricing" className="pt-link">
              <span>View full plan feature comparison</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Inline Application Status Tracker */}
      <section id="status-tracker" className="pt-section kc-wrap" aria-labelledby="agent-tracker-title">
        <div className="pt-card pt-card-pad grid gap-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="grid gap-1.5">
              <p className="pt-eyebrow">Real-Time Onboarding Tracker</p>
              <h2 id="agent-tracker-title" className="pt-h3">
                Already applied? Check your agency application status.
              </h2>
            </div>
            <Link to="/agent/status" className="pt-link !min-h-0">
              <span>Open full tracker page</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>

          <form onSubmit={handleCheckApplicationStatus} className="flex flex-col gap-3 sm:flex-row">
            <div className="relative flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--pt-ink-muted)]"
                aria-hidden="true"
              />
              <Input
                aria-label="Application reference ID or registered email"
                value={statusQuery}
                onChange={(e) => {
                  setStatusQuery(e.target.value);
                  if (statusError) setStatusError(null);
                }}
                placeholder="Enter Reference ID (e.g. KCB2B-2026-...) or registered email"
                className="h-12 rounded-full border-[var(--pt-border-strong)] bg-[var(--pt-bg)] pl-10 pr-4 text-sm text-[var(--pt-ink)]"
              />
            </div>
            <button type="submit" disabled={statusLoading} className="pt-btn-primary shrink-0">
              {statusLoading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : null}
              <span>Track Application</span>
            </button>
          </form>

          {statusError && (
            <div role="alert" className="rounded-xl border border-[var(--pt-danger-ink)]/30 bg-[var(--pt-danger-bg)] px-4 py-3 text-sm text-[var(--pt-danger-ink)]">
              {statusError}
            </div>
          )}

          {statusResult && (
            <div className="pt-subpanel flex flex-wrap items-center justify-between gap-4">
              <div className="grid gap-0.5">
                <p className="text-sm font-semibold text-[var(--pt-ink)]">
                  {statusResult.agencyName} ({statusResult.applicationRef})
                </p>
                <p className="text-xs text-[var(--pt-ink-muted)]">
                  Plan: {statusResult.selectedPlan} · {statusResult.location}
                </p>
              </div>
              <span className="pt-badge pt-badge-accent">{statusResult.status}</span>
            </div>
          )}
        </div>
      </section>

      {/* Onboarding Timeline */}
      <section className="pt-section kc-wrap" aria-labelledby="agent-timeline-title">
        <div className="pt-guide-grid">
          <div>
            <p className="pt-eyebrow">Onboarding Journey</p>
            <h2 id="agent-timeline-title" className="pt-h2 mt-3">
              From application to <em>your first departure.</em>
            </h2>
            <div className="pt-guide-photo" aria-hidden="true">
              <Landscape
                key={activeStep}
                name={ONBOARDING_STEPS[activeStep].photo}
                widths={ONBOARDING_STEPS[activeStep].widths}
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
            {ONBOARDING_STEPS.map(({ title, detail, icon: Icon }, i) => (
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

      {/* Regulatory Compliance & FAQs */}
      <section className="pt-section kc-wrap grid gap-12" aria-labelledby="agent-faq-title">
        <div className="pt-subpanel flex flex-col items-start gap-5 border-[var(--pt-gold-border)] md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-4">
            <span className="pt-milestone !mr-0">
              <ShieldCheck size={20} aria-hidden="true" />
            </span>
            <div className="grid gap-1">
              <h3 className="text-base font-semibold text-[var(--pt-ink)]">
                Official J&amp;K Tourism Regulatory Compliance
              </h3>
              <p className="max-w-2xl text-sm text-[var(--pt-ink-soft)]">
                All B2B partners operate under the Jammu &amp; Kashmir Registration of Tourist Trade Act. Unlicensed entities submit credentials within 30 days.
              </p>
            </div>
          </div>
          <Link to="/agent/apply" className="pt-btn-primary shrink-0">
            <span>Apply Now</span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>

        <div className="pt-faq-grid">
          <div className="grid gap-3">
            <p className="pt-eyebrow">Questions</p>
            <h2 id="agent-faq-title" className="pt-h2">
              Agency <em>FAQs.</em>
            </h2>
            <Link to="/contact" className="pt-link">
              <span>Speak to the partner desk</span>
              <ArrowUpRight size={15} aria-hidden="true" />
            </Link>
          </div>

          <Accordion type="single" collapsible defaultValue="faq-0">
            {AGENT_FAQS.map((faq, idx) => (
              <AccordionItem key={faq.q} value={`faq-${idx}`} className="border-b border-[var(--pt-border)]">
                <AccordionTrigger className="py-5 text-left text-base font-medium text-[var(--pt-ink)] hover:no-underline">
                  {faq.q}
                </AccordionTrigger>
                <AccordionContent className="pb-5 text-sm leading-relaxed text-[var(--pt-ink-soft)]">
                  {faq.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* Closing Full-Bleed CTA */}
      <section id="agent-close" className="pt-section pt-close">
        <Landscape name="dusk" widths={[640, 1280, 1920]} sizes="100vw" />
        <div className="kc-wrap pt-close-inner">
          <h2>
            {canAccessAgentPortal ? (
              <>
                Back to the <em>Agency Desk.</em>
              </>
            ) : (
              <>
                Quote Kashmir <em>under your own brand.</em>
              </>
            )}
          </h2>
          <p>
            Submit your agency profile once, pass local desk verification, and build complete itineraries from direct ground inventory.
          </p>
          <div className="pt-hero-actions">
            <Link to={canAccessAgentPortal ? '/agent' : '/agent/apply'} className="pt-btn-primary">
              <span>{canAccessAgentPortal ? 'Open Agent Desk' : 'Apply for B2B Access'}</span>
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
