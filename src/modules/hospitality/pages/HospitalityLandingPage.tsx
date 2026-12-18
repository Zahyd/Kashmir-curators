import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BedDouble,
  Building2,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  CreditCard,
  KeyRound,
  Layers,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  ArrowRight,
  Clock,
  ChevronRight,
  Lock,
} from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Slider } from '@/components/ui/slider';
import { LandingContentProvider } from '@/contexts/LandingContentContext';
import { useLandingPageContent } from '@/hooks/useLandingPageContent';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';
import { getHospitalitySession } from '../utils/hospitalityAuth';

const CRS_MODULES = [
  {
    id: 'reception',
    label: 'Direct Reception Confirm',
    icon: ClipboardCheck,
    headline: 'Tokenized One-Tap Property Confirmation Without Email Threads',
    summary:
      'Front desk & reservation managers receive instant HMAC-signed confirmation links with availability toggles, room-hold timers, and guest voucher synchronization.',
    metrics: ['Real-time room-readiness guard', 'Zero unverified overbooking', 'Automated guest check-in vouchers'],
  },
  {
    id: 'tariffs',
    label: 'Seasonal Tariff Matrix',
    icon: Layers,
    headline: 'Dynamic Peak Winter, Tulip Bloom & Amarnath Season Rate Cards',
    summary:
      'Control net contract B2B slabs, weekend supplements, extra-bed pricing, and minimum stay windows per room category—synced straight into Sales & Agency quoting.',
    metrics: ['MAP / CP / AP meal-plan mapping', 'Instant seasonal effective dates', 'Blackout & snow-lock overrides'],
  },
  {
    id: 'housekeeping',
    label: 'Turnover & Winter Ops',
    icon: Compass,
    headline: 'Bukhari Heating Readiness & Pre-Check-In Inspection Tracking',
    summary:
      'Prevent dirty or maintenance-locked rooms from checking in. Coordinate housekeeping status, winter heating checks, and hot-water readiness before guest arrival.',
    metrics: ['Dirty / Inspecting / Clean lock', 'Audit-logged status overrides', 'Cross-property live telemetry'],
  },
  {
    id: 'settlement',
    label: 'Bank & UPI Settlements',
    icon: CreditCard,
    headline: 'Transparent 15% Partner Commission & Automated Ledger Reconciliation',
    summary:
      'Track gross tariff, platform settlement dues, J&K Bank / IFSC NEFT payouts, and tax-ready invoices from one unified Hospitality Settlement Ledger.',
    metrics: ['Weekly automated payout cycles', 'Booking-level net margin split', 'Finance-role permission isolation'],
  },
] as const;

type ModuleId = (typeof CRS_MODULES)[number]['id'];

const HOSPITALITY_FAQS = [
  {
    q: 'How does a Kashmir hotel, resort, or Nigeen/Dal Lake houseboat join the CRS?',
    a: 'Submit your property dossier through Partner Onboarding (/vendor). After physical/regulatory inspection by our Srinagar Supply Team, your Hospitality Portal Access Key (KC-HOSP-...) is issued.',
  },
  {
    q: 'Can normal travelers or unapproved accounts access the Hospitality CRS Desk?',
    a: 'No. The CRS Desk enforces strict RBAC and active Portal Access Key verification. Customer and non-hospitality accounts are routed to this public overview page.',
  },
  {
    q: 'Do reception desks need separate software licenses for each front-desk officer?',
    a: 'No. Admins can issue property-scoped Portal Access Keys (e.g., Front Desk, Finance, Night Audit) that track shift attendance and expire or revoke in real time.',
  },
];

const HospitalityLandingContent: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ModuleId>('reception');
  const [roomsCount, setRoomsCount] = useState<number>(12);
  const [nightlyTariff, setNightlyTariff] = useState<number>(8500);
  const [occupancyPct, setOccupancyPct] = useState<number>(68);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const { liveSummary } = useLandingPageContent();
  const { formatPrice } = useCurrency();
  const { user, portalAccess } = useAuth();
  const { teamUser } = useTeamAuth();
  const hospSession = getHospitalitySession();

  const routing = resolvePortalRouting({
    authUser: user,
    teamUser,
    portalAccess,
    hasHospitalitySession: Boolean(hospSession?.accessKey),
    hospitalitySessionRole: hospSession?.role,
  });
  const hospPermission = routing.resolvePortal('hospitality');

  const activeModule = CRS_MODULES.find((m) => m.id === activeTab) || CRS_MODULES[0];
  const projectedMonthlyGross = Math.round(roomsCount * 30 * (occupancyPct / 100) * nightlyTariff);
  const projectedNetPayout = Math.round(projectedMonthlyGross * 0.85);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] dds-transition">
      <Navbar />

      <main className="flex-1 pt-14 pb-20">
        {/* Hero Section — Asymmetric 12-Col Destination OS CRS Desk */}
        <section className="relative overflow-hidden border-b border-white/10 bg-[#090F0D] dds-os-grid-bg text-white py-10 sm:py-14 lg:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
            {user && !hospPermission.allowed && (
              <div
                data-testid="hospitality-landing-status-banner"
                className="mb-6 rounded-xl border border-[#C68B3C]/50 bg-[#C68B3C]/15 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start sm:items-center gap-3">
                  <Lock className="w-4 h-4 text-[#E4B169] shrink-0 mt-0.5 sm:mt-0" />
                  <p className="text-xs sm:text-sm text-white/90">
                    Signed in as <span className="font-semibold text-white">{user.name}</span> ({routing.badgeLabel}). The Hospitality CRS Desk requires an approved hotelier partner key or hospitality staff role—apply below or enter your property key.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Link to="/vendor">
                    <Button size="sm" className="h-9 rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold text-xs">
                      Register Property
                    </Button>
                  </Link>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-white/10 bg-[#0D1613] p-6 sm:p-8 lg:p-10 space-y-6">
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4B169]/40 bg-[#C68B3C]/15 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#E4B169]">
                      <BedDouble className="w-3.5 h-3.5 shrink-0" />
                      02 / Hospitality CRS · Valley Stays
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      85% Direct Payout
                    </span>
                  </div>

                  <h1 className="dds-os-display text-4xl sm:text-5xl lg:text-6xl uppercase tracking-[-0.03em] text-white leading-[0.98]">
                    Direct Hospitality CRS Desk{' '}
                    <span className="text-[#E4B169]">For Valley Stays</span>
                  </h1>

                  <p className="text-sm sm:text-base text-white/75 max-w-2xl leading-relaxed">
                    Unify reception confirmations, live room turnover locks, winter heating readiness, seasonal net tariffs, and weekly bank payouts—without messy spreadsheets or channel-manager delays.
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {hospPermission.allowed ? (
                      <Link to="/hospitality">
                        <Button className="h-11 px-6 rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold text-sm gap-2">
                          Open Live CRS Workspace <ArrowRight className="w-4 h-4" />
                        </Button>
                      </Link>
                    ) : (
                      <>
                        <Link to="/vendor">
                          <Button className="h-11 px-6 rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold text-sm gap-2">
                            Register Property / Apply <ArrowRight className="w-4 h-4" />
                          </Button>
                        </Link>
                        {!user && (
                          <Link to="/hospitality">
                            <Button
                              variant="outline"
                              className="h-11 px-5 rounded-lg border-white/25 bg-white/5 hover:bg-white/10 text-white font-semibold text-sm gap-2"
                            >
                              <KeyRound className="w-4 h-4 text-[#E4B169]" />
                              Enter Portal Key (KC-HOSP)
                            </Button>
                          </Link>
                        )}
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 pt-6 border-t border-white/10">
                  <div>
                    <p className="dds-os-display text-2xl sm:text-3xl text-white tabular-nums">
                      {liveSummary?.hotelsCount || 24}+
                    </p>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-white/70 mt-1">
                      Partner Properties
                    </p>
                  </div>
                  <div>
                    <p className="dds-os-display text-2xl sm:text-3xl text-emerald-300 tabular-nums">85%</p>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-white/70 mt-1">
                      Net Partner Payout
                    </p>
                  </div>
                  <div>
                    <p className="dds-os-display text-2xl sm:text-3xl text-[#E4B169] tabular-nums">&lt; 90s</p>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-white/70 mt-1">
                      Voucher SLA
                    </p>
                  </div>
                </div>
              </div>

              {/* Right Column: Interactive Property Yield Simulator */}
              <div className="lg:col-span-5 flex flex-col">
                <div className="flex-1 rounded-xl bg-[#101916] border border-white/15 p-6 sm:p-7 flex flex-col justify-between space-y-5">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#E4B169] font-bold">
                        Live Revenue Estimator
                      </p>
                      <h2 className="dds-os-display text-lg text-white mt-0.5">
                        Kashmir Property CRS Projection
                      </h2>
                    </div>
                    <TrendingUp className="w-5 h-5 text-emerald-400 shrink-0" />
                  </div>

                  <div className="space-y-4">
                    <div>
                      <div className="flex justify-between text-xs font-semibold mb-2">
                        <span className="text-white/75">Active Keys / Rooms Listed</span>
                        <span className="font-mono text-white tabular-nums">{roomsCount} Rooms</span>
                      </div>
                      <Slider
                        aria-label="Active Keys / Rooms Listed"
                        value={[roomsCount]}
                        min={2}
                        max={60}
                        step={1}
                        onValueChange={([v]) => setRoomsCount(v)}
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-xs font-semibold mb-2">
                        <span className="text-white/75">Average Nightly ADR (INR)</span>
                        <span className="font-mono text-white tabular-nums">{formatPrice(nightlyTariff)}</span>
                      </div>
                      <Slider
                        aria-label="Average Nightly ADR (INR)"
                        value={[nightlyTariff]}
                        min={2500}
                        max={45000}
                        step={500}
                        onValueChange={([v]) => setNightlyTariff(v)}
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-xs font-semibold mb-2">
                        <span className="text-white/75">Target Occupancy Rate</span>
                        <span className="font-mono text-white tabular-nums">{occupancyPct}%</span>
                      </div>
                      <Slider
                        aria-label="Target Occupancy Rate"
                        value={[occupancyPct]}
                        min={20}
                        max={95}
                        step={1}
                        onValueChange={([v]) => setOccupancyPct(v)}
                      />
                    </div>
                  </div>

                  <div className="rounded-lg bg-white/5 border border-white/10 p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-white/70">Est. Monthly Gross Booking Value</span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        {formatPrice(projectedMonthlyGross)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-white/10">
                      <span className="text-xs font-bold text-emerald-300">
                        Net Property Settlement (85%)
                      </span>
                      <span className="dds-os-display text-2xl text-emerald-300 tabular-nums">
                        {formatPrice(projectedNetPayout)}
                      </span>
                    </div>
                  </div>

                  <Link to="/vendor" className="block">
                    <Button className="w-full h-11 rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold text-xs uppercase tracking-wider">
                      Onboard Your Hotel or Houseboat
                    </Button>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive CRS Capability Workbench */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-8">
          <div className="text-center max-w-2xl mx-auto space-y-2">
            <p className="text-xs font-mono font-bold uppercase tracking-widest text-[var(--dds-accent-saffron-ink)]">
              CRS Desk Architecture
            </p>
            <h2 className="dds-os-display text-3xl text-[var(--dds-ink-primary)]">
              Built for Srinagar Boutique Hotels, Gulmarg Ski Resorts &amp; Houseboats
            </h2>
          </div>

          <div className="flex flex-wrap justify-center gap-2">
            {CRS_MODULES.map((mod) => {
              const Icon = mod.icon;
              const selected = mod.id === activeTab;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => setActiveTab(mod.id)}
                  className={`px-4 py-2.5 rounded-lg text-xs font-bold flex items-center gap-2 transition-all border ${
                    selected
                      ? 'bg-[#090F0D] text-white border-[#090F0D] dark:bg-[#C68B3C] dark:text-[#090F0D] dark:border-[#C68B3C]'
                      : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] border-[var(--dds-border-strong)] hover:text-[var(--dds-ink-primary)] hover:bg-[var(--dds-bg-subtle)]'
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${selected ? 'text-[#E4B169] dark:text-[#090F0D]' : ''}`} />
                  <span>{mod.label}</span>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center shadow-sm">
            <div className="lg:col-span-7 space-y-4">
              <Badge variant="outline" className="border-emerald-500/40 text-[var(--dds-status-success)]">
                <Sparkles className="w-3 h-3 mr-1" /> Role-Segmented Module
              </Badge>
              <h3 className="text-2xl font-display font-bold">{activeModule.headline}</h3>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                {activeModule.summary}
              </p>
              <ul className="space-y-2 pt-2">
                {activeModule.metrics.map((m) => (
                  <li key={m} className="flex items-center gap-2.5 text-sm font-medium text-slate-700 dark:text-slate-200">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    <span>{m}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-5 rounded-xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-strong)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-[var(--dds-ink-muted)] uppercase tracking-wider">Verification Workflow</span>
                <ShieldCheck className="w-4 h-4 text-[var(--dds-status-success)]" />
              </div>
              <div className="space-y-2.5 text-xs">
                {[
                  { step: '1', title: 'Property Dossier & GST/Tourism License', icon: Building2 },
                  { step: '2', title: 'Admin Physical / Desk Verification', icon: CalendarCheck },
                  { step: '3', title: 'Portal Key (KC-HOSP-*) Issuance & Sync', icon: Clock },
                ].map((item) => {
                  const StepIcon = item.icon;
                  return (
                    <div
                      key={item.step}
                      className="p-3 rounded-lg bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] flex items-center gap-3"
                    >
                      <span className="w-6 h-6 rounded-md bg-[#C68B3C]/15 text-[var(--dds-accent-saffron-ink)] font-mono font-bold flex items-center justify-center shrink-0">
                        {item.step}
                      </span>
                      <span className="font-semibold flex-1 text-[var(--dds-ink-primary)]">{item.title}</span>
                      <StepIcon className="w-4 h-4 text-[var(--dds-ink-muted)] shrink-0" />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Partner FAQs */}
        <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-4">
          <h2 className="dds-os-display text-2xl text-[var(--dds-ink-primary)] text-center mb-6">Hospitality Onboarding FAQs</h2>
          {HOSPITALITY_FAQS.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={faq.q}
                className="rounded-xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-bold text-sm text-[var(--dds-ink-primary)]"
                >
                  <span>{faq.q}</span>
                  <ChevronRight className={`w-4 h-4 transition-transform shrink-0 ${isOpen ? 'rotate-90 text-[var(--dds-accent-saffron-ink)]' : ''}`} />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-xs sm:text-sm text-[var(--dds-ink-muted)] leading-relaxed">
                    {faq.a}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default function HospitalityLandingPage() {
  return (
    <LandingContentProvider>
      <HospitalityLandingContent />
    </LandingContentProvider>
  );
}
