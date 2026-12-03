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
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-white transition-colors">
      <Navbar />

      <main className="flex-1 pt-24 pb-20">
        {/* Contextual Status Strip for Authenticated Customers / Non-CRS Roles */}
        {user && !hospPermission.allowed && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-6">
            <div
              data-testid="hospitality-landing-status-banner"
              className="rounded-2xl border border-amber-500/30 bg-amber-50/90 dark:bg-amber-950/25 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-3">
                <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                <p className="text-xs sm:text-sm text-slate-800 dark:text-slate-200">
                  Signed in as <span className="font-bold">{user.name}</span> ({routing.badgeLabel}). The Hospitality CRS Desk requires an approved hotelier partner key or hospitality staff role—apply below or enter your property key.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Link to="/vendor">
                  <Button size="sm" className="h-8 rounded-full bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs">
                    Register Property
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-slate-200/80 dark:border-white/10 pb-16">
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute top-0 right-1/4 w-[480px] h-[480px] rounded-full bg-emerald-500/10 blur-[120px]" />
            <div className="absolute bottom-0 left-1/4 w-[420px] h-[420px] rounded-full bg-amber-500/10 blur-[120px]" />
          </div>

          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 pt-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-7 space-y-6">
                <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 rounded-full px-3.5 py-1 text-[11px] font-bold tracking-wider uppercase">
                  <BedDouble className="w-3.5 h-3.5 mr-1.5 inline" />
                  Kashmir Hoteliers & Houseboat CRS
                </Badge>

                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-display font-bold tracking-tight leading-[1.08]">
                  Direct Hospitality CRS Desk for <span className="text-amber-600 dark:text-amber-400">Valley Stays</span>
                </h1>

                <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
                  Unify reception confirmations, live room turnover locks, winter heating readiness, seasonal net tariffs, and weekly bank payouts—without messy spreadsheets or channel-manager delays.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  {hospPermission.allowed ? (
                    <Link to="/hospitality">
                      <Button className="h-12 px-7 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm gap-2 shadow-lg shadow-emerald-600/20">
                        Open Live CRS Workspace <ArrowRight className="w-4 h-4" />
                      </Button>
                    </Link>
                  ) : (
                    <>
                      <Link to="/vendor">
                        <Button className="h-12 px-7 rounded-full bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-sm gap-2 shadow-lg shadow-amber-500/20">
                          Register Property / Apply <ArrowRight className="w-4 h-4" />
                        </Button>
                      </Link>
                      {!user && (
                        <Link to="/hospitality">
                          <Button
                            variant="outline"
                            className="h-12 px-6 rounded-full border-slate-300 dark:border-white/20 text-slate-800 dark:text-white font-bold text-sm gap-2"
                          >
                            <KeyRound className="w-4 h-4 text-emerald-500" />
                            Enter Portal Key (KC-HOSP)
                          </Button>
                        </Link>
                      )}
                    </>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-200 dark:border-white/10 max-w-xl">
                  <div>
                    <p className="text-2xl font-display font-bold text-slate-900 dark:text-white">
                      {liveSummary?.hotelsCount || 24}+
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Partner Properties</p>
                  </div>
                  <div>
                    <p className="text-2xl font-display font-bold text-emerald-600 dark:text-emerald-400">85%</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Net Partner Payout</p>
                  </div>
                  <div>
                    <p className="text-2xl font-display font-bold text-amber-600 dark:text-amber-400">&lt; 90s</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Voucher Dispatch SLA</p>
                  </div>
                </div>
              </div>

              {/* Right Column: Interactive Property Yield Simulator */}
              <div className="lg:col-span-5">
                <div className="rounded-3xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-white/10 p-6 sm:p-7 shadow-2xl space-y-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-widest text-emerald-600 dark:text-emerald-400 font-bold">
                        Live Revenue Estimator
                      </p>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                        Kashmir Property CRS Projection
                      </h2>
                    </div>
                    <TrendingUp className="w-5 h-5 text-emerald-500" />
                  </div>

                  <div className="space-y-4">
                    <div>
                      <div className="flex justify-between text-xs font-semibold mb-2">
                        <span className="text-slate-600 dark:text-slate-300">Active Keys / Rooms Listed</span>
                        <span className="font-mono text-slate-900 dark:text-white">{roomsCount} Rooms</span>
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
                        <span className="text-slate-600 dark:text-slate-300">Average Nightly ADR (INR)</span>
                        <span className="font-mono text-slate-900 dark:text-white">{formatPrice(nightlyTariff)}</span>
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
                        <span className="text-slate-600 dark:text-slate-300">Target Occupancy Rate</span>
                        <span className="font-mono text-slate-900 dark:text-white">{occupancyPct}%</span>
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

                  <div className="rounded-2xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-500 dark:text-slate-400">Est. Monthly Gross Booking Value</span>
                      <span className="font-mono font-bold text-slate-700 dark:text-slate-200">
                        {formatPrice(projectedMonthlyGross)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/10">
                      <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        Net Property Settlement (85%)
                      </span>
                      <span className="text-xl font-display font-bold text-emerald-600 dark:text-emerald-400">
                        {formatPrice(projectedNetPayout)}
                      </span>
                    </div>
                  </div>

                  <Link to="/vendor" className="block">
                    <Button className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-amber-500 dark:hover:bg-amber-400 dark:text-black text-white font-bold text-xs uppercase tracking-wider">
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
            <p className="text-xs font-mono font-bold uppercase tracking-widest text-amber-600 dark:text-amber-400">
              CRS Desk Architecture
            </p>
            <h2 className="text-3xl font-display font-bold">
              Built for Srinagar Boutique Hotels, Gulmarg Ski Resorts & Houseboats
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
                  className={`px-4 py-2.5 rounded-full text-xs font-bold flex items-center gap-2 transition-all border ${
                    selected
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-md'
                      : 'bg-white dark:bg-white/5 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-emerald-500/40'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{mod.label}</span>
                </button>
              );
            })}
          </div>

          <div className="rounded-3xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-white/10 p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center shadow-lg">
            <div className="lg:col-span-7 space-y-4">
              <Badge variant="outline" className="border-emerald-500/40 text-emerald-600 dark:text-emerald-400">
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

            <div className="lg:col-span-5 rounded-2xl bg-slate-50 dark:bg-black/30 border border-slate-200 dark:border-white/10 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">Verification Workflow</span>
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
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
                      className="p-3 rounded-xl bg-white dark:bg-white/5 border border-slate-200/80 dark:border-white/10 flex items-center gap-3"
                    >
                      <span className="w-6 h-6 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold flex items-center justify-center shrink-0">
                        {item.step}
                      </span>
                      <span className="font-semibold flex-1">{item.title}</span>
                      <StepIcon className="w-4 h-4 text-slate-400 shrink-0" />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Partner FAQs */}
        <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-4">
          <h2 className="text-2xl font-display font-bold text-center mb-6">Hospitality Onboarding FAQs</h2>
          {HOSPITALITY_FAQS.map((faq, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div
                key={faq.q}
                className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-white/10 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-bold text-sm"
                >
                  <span>{faq.q}</span>
                  <ChevronRight className={`w-4 h-4 transition-transform shrink-0 ${isOpen ? 'rotate-90 text-amber-500' : ''}`} />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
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
