import React, { useState, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Building2,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  FileSpreadsheet,
  Car,
  Compass,
  Lock,
  Layers,
  ChevronRight,
  Check,
  SlidersHorizontal,
  Search,
  Loader2,
  Snowflake,
  Sun,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { LandingContentProvider } from '@/contexts/LandingContentContext';
import { useLandingPageContent } from '@/hooks/useLandingPageContent';
import { usePackages } from '@/hooks/useCMSData';
import { useAgentPlans } from '@/hooks/useAgentPlans';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useAuth } from '@/contexts/AuthContext';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';

const CRM_WORKBENCH_TABS = [
  { id: 'kanban', label: '8-Stage Sales Kanban', icon: Layers },
  { id: 'copilot', label: 'Live AI Copilot Demo', icon: Sparkles },
  { id: 'quotes', label: 'White-Label Quote Builder', icon: FileSpreadsheet },
  { id: 'radar', label: 'Live Road & Weather Radar', icon: Compass },
] as const;

type WorkbenchTabId = (typeof CRM_WORKBENCH_TABS)[number]['id'];

const FALLBACK_RADAR = [
  {
    id: 'r1',
    location: 'NH44 Highway',
    status: 'Open',
    severity: 'NORMAL',
    message: 'Jammu ⇄ Srinagar two-way tourist movement operating normally.',
  },
  {
    id: 'r2',
    location: 'Tangmarg – Gulmarg',
    status: 'Caution',
    severity: 'WARNING',
    message: 'Anti-skid 4x4 snow chains required above km 8 during winter snow.',
  },
  {
    id: 'r3',
    location: 'Gulmarg Gondola Ph 1 & 2',
    status: 'Open',
    severity: 'NORMAL',
    message: 'Aerial cable car operations smooth across Kongdoori & Apharwat.',
  },
  {
    id: 'r4',
    location: 'Sinthan & Zojila Pass',
    status: 'Restricted',
    severity: 'WARNING',
    message: 'Scheduled convoy timings subject to highland clearance.',
  },
];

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
    a: 'Professional DMC and Enterprise tiers strip all Kashmir Curators branding from shared proposals and PDFs—showing your agency logo, tagline, and helpline.',
  },
  {
    q: 'What happens if mountain weather closes Gulmarg road or passes?',
    a: 'Live Road Radar alerts sync to your workspace and bookings, allowing automatic 4x4 snow-chain allocation or Kashmir Flex alternate itinerary re-routing.',
  },
];

const AgentLandingContent: React.FC = () => {
  const [activeProductTab, setActiveProductTab] = useState<WorkbenchTabId>('kanban');
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'ANNUAL'>('MONTHLY');
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  // Live Interactive Quote Simulator states
  const [selectedPkgId, setSelectedPkgId] = useState<string>('');
  const [agencyBrandName, setAgencyBrandName] = useState<string>('Your Travel Agency');
  const [markupPct, setMarkupPct] = useState<number>(20);

  // Live AI Copilot Demo states (calling real POST /api/ai/curate)
  const [aiQuery, setAiQuery] = useState<string>(
    '5 nights couple honeymoon in Dec with Gulmarg snow & heated houseboat'
  );
  const [aiTheme, setAiTheme] = useState<string>('HONEYMOON');
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [aiResult, setAiResult] = useState<any>(null);

  // Inline Application Status Tracker states (calling real GET /api/agents/application-status/:query)
  const [statusQuery, setStatusQuery] = useState<string>('');
  const [statusLoading, setStatusLoading] = useState<boolean>(false);
  const [statusResult, setStatusResult] = useState<any>(null);

  const { liveSummary, advisories, weatherAlerts } = useLandingPageContent();
  const { data: packages = [] } = usePackages();
  const { data: plans = [] } = useAgentPlans();
  const { formatPrice } = useCurrency();
  const { user, portalAccess } = useAuth();
  const agentRouting = resolvePortalRouting({ authUser: user, portalAccess });
  const agentPortalResolution = agentRouting.resolvePortal('agent');
  const agentProfile = portalAccess?.partnerProfiles?.agent || null;

  const activePackage = useMemo(() => {
    if (!Array.isArray(packages) || packages.length === 0) return null;
    return packages.find((p) => p.id === selectedPkgId) || packages[0];
  }, [packages, selectedPkgId]);

  const retailFloorInr = activePackage?.price ? Number(activePackage.price) : liveSummary?.minPackagePrice || 38500;
  const netWholesaleInr = Math.round(retailFloorInr * 0.85);
  const marginGainInr = Math.round((netWholesaleInr * markupPct) / 100);
  const finalQuoteInr = netWholesaleInr + marginGainInr;

  const radarItems =
    Array.isArray(advisories) && advisories.length > 0 ? advisories.slice(0, 4) : FALLBACK_RADAR;

  const runLiveAiCopilotDemo = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/ai/curate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          duration: '5 Days / 4 Nights',
          travelers: '2 Guests',
          theme: aiTheme,
          budgetTier: 'PREMIUM',
          customNotes: aiQuery,
        }),
      });
      if (!res.ok) throw new Error('Failed to generate AI itinerary');
      const data = await res.json();
      setAiResult(data);
      toast.success('Live AI Copilot proposal drafted');
    } catch {
      toast.error('Unable to reach AI Copilot engine right now');
    } finally {
      setAiLoading(false);
    }
  };

  const handleCheckApplicationStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!statusQuery.trim()) {
      toast.error('Enter your Application Reference or registered email');
      return;
    }
    setStatusLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/agents/application-status/${encodeURIComponent(statusQuery.trim())}`);
      if (!res.ok) {
        setStatusResult(null);
        toast.error(res.status === 404 ? 'No application matching that reference or email.' : 'Status lookup failed');
        return;
      }
      const data = await res.json();
      setStatusResult(data);
    } catch {
      toast.error('Network error while checking status');
    } finally {
      setStatusLoading(false);
    }
  };

  const sampleBoardCols = useMemo(() => {
    const p1 = packages[0]?.price || liveSummary?.minPackagePrice || 28500;
    const p2 = packages[1]?.price || Math.round(p1 * 1.35);
    const p3 = packages[2]?.price || Math.round(p1 * 1.6);
    const totalPipeline = p1 + p2 + p3;

    return {
      totalPipeline,
      columns: [
        {
          stage: 'Fresh Inquiries',
          dot: 'bg-blue-500',
          title: packages[0]?.name || 'Dal Houseboat & Gulmarg 5N',
          meta: packages[0]?.destination || 'Srinagar • Gulmarg',
          value: p1,
          badge: 'New Lead',
          badgeClass: 'bg-blue-500/15 text-blue-600 dark:text-blue-400',
        },
        {
          stage: 'Quote Sent',
          dot: 'bg-purple-500',
          title: packages[1]?.name || 'Pahalgam & Gondola Private 6N',
          meta: packages[1]?.destination || 'Pahalgam • Gulmarg',
          value: p2,
          badge: 'PDF Viewed',
          badgeClass: 'bg-purple-500/15 text-purple-600 dark:text-purple-400',
        },
        {
          stage: 'Negotiation',
          dot: 'bg-amber-500',
          title: 'Corporate Offsite Suite Hold',
          meta: '12 Guests • Cedar Houseboats',
          value: p3,
          badge: 'Rate Hold 24h',
          badgeClass: 'bg-[#C68B3C]/15 text-[var(--dds-accent-saffron-ink)]',
        },
        {
          stage: 'Confirmed',
          dot: 'bg-emerald-500',
          title: packages[2]?.name || 'Grand 5-Valley Luxury Circuit',
          meta: 'Chauffeur + Vouchers Synced',
          value: Math.round(p3 * 1.15),
          badge: '50% Escrow',
          badgeClass: 'bg-emerald-500 text-white',
        },
      ],
    };
  }, [packages, liveSummary?.minPackagePrice]);

  return (
    <div className="min-h-screen bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] flex flex-col dds-transition">
      <Navbar />

      <main>
      {/* 1. Hero Section — Asymmetric 12-Col Destination OS Exchange */}
      <section className="relative pt-14 bg-[#090F0D] dds-os-grid-bg text-white border-b border-white/10 overflow-hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 lg:py-16 relative z-10">
          {user && !agentPortalResolution.allowed && (
            <div
              data-testid="agent-landing-status-banner"
              className="mb-6 rounded-xl border border-[#C68B3C]/50 bg-[#C68B3C]/15 px-4 py-3 text-left flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-2.5 text-xs text-white/90">
                <Lock className="w-4 h-4 text-[#E4B169] shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  Signed in as <strong className="text-white">{user.name}</strong> ({agentRouting.badgeLabel}).{' '}
                  {agentProfile?.status && agentProfile.status !== 'NONE'
                    ? `Your agency application status is ${agentProfile.status}${agentProfile.applicationRef ? ` (${agentProfile.applicationRef})` : ''}.`
                    : 'Submit an agency application for J&K Tourism / GSTIN verification to unlock wholesale net B2B rates.'}
                </span>
              </div>
              <Link to="/agent/apply" className="shrink-0">
                <Button size="sm" className="h-9 rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold text-xs">
                  {agentProfile?.status && agentProfile.status !== 'NONE' ? 'Update Application' : 'Apply Now'}
                </Button>
              </Link>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
            {/* Left 8 Cols: Command Masthead */}
            <div className="lg:col-span-8 flex flex-col justify-between rounded-xl border border-white/10 bg-[#0D1613] p-6 sm:p-8 lg:p-10">
              <div>
                <div className="flex flex-wrap items-center gap-3 mb-5">
                  <span className="inline-flex items-center gap-2 rounded-md border border-[#E4B169]/40 bg-[#C68B3C]/15 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#E4B169]">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    01 / B2B Commerce Exchange · J&amp;K
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" />
                    Live Wholesale Inventory
                  </span>
                </div>

                <h1 className="dds-os-display text-4xl sm:text-5xl lg:text-6xl uppercase tracking-[-0.03em] text-white leading-[0.98] min-h-[150px] sm:min-h-[118px] lg:min-h-[128px]">
                  Direct Kashmir Net Tariffs{' '}
                  <span className="text-[#E4B169]">&amp; AI Agency CRM</span>
                </h1>

                <p className="text-sm sm:text-base text-white/75 max-w-2xl mt-4 leading-relaxed min-h-[84px] sm:min-h-[52px]">
                  Connect directly to{' '}
                  <strong className="text-white tabular-nums">{liveSummary?.hotelsCount || 'verified'} audited estates</strong>,{' '}
                  <strong className="text-white tabular-nums">{liveSummary?.cabsCount || 'commercial'} 4x4 fleet units</strong>, and{' '}
                  <strong className="text-white tabular-nums">{liveSummary?.packagesCount || 'curated'} tour collections</strong>. Quote clients in 60 seconds with your own agency branding.
                </p>

                <div className="flex flex-col sm:flex-row sm:items-center gap-3 mt-7">
                  <Button
                    asChild
                    size="lg"
                    className="w-full sm:w-auto h-11 px-6 text-xs sm:text-sm font-bold bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] rounded-lg group"
                  >
                    <Link to="/agent/apply">
                      <span>Apply for B2B Access</span>
                      <ArrowRight className="w-4 h-4 ml-2 group-hover:translate-x-1 dds-transition" />
                    </Link>
                  </Button>

                  <Button
                    asChild
                    variant="outline"
                    size="lg"
                    className="w-full sm:w-auto h-11 px-5 text-xs sm:text-sm font-semibold border-white/25 bg-white/5 hover:bg-white/10 text-white rounded-lg"
                  >
                    <Link to="/auth?mode=login&redirect=/agent">
                      <span>Partner Agent Sign In</span>
                    </Link>
                  </Button>

                  <a
                    href="#status-tracker"
                    className="px-3 py-2 text-xs font-mono font-semibold text-[#E4B169] hover:text-white dds-transition"
                  >
                    Track Application Status →
                  </a>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mt-8 pt-6 border-t border-white/10 text-white/80 text-xs font-medium">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>J&amp;K Tourism Compliant</span>
                </div>
                <div className="flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-[#E4B169] shrink-0" />
                  <span>60s White-Label PDFs</span>
                </div>
                <div className="flex items-center gap-2">
                  <Car className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="tabular-nums">{liveSummary?.cabsCount || '4x4'} Snow Cabs</span>
                </div>
                <div className="flex items-center gap-2">
                  <Lock className="w-4 h-4 text-[#E4B169] shrink-0" />
                  <span className="tabular-nums">{liveSummary?.approvedAgentsCount || 0} Active Agencies</span>
                </div>
              </div>
            </div>

            {/* Right 4 Cols: Live Wholesale Margin Snapshot */}
            <div className="lg:col-span-4 flex flex-col gap-4">
              <div className="flex-1 rounded-xl border border-white/15 bg-[#101916] p-5 sm:p-6 flex flex-col justify-between">
                <div className="space-y-4">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3">
                    <div>
                      <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#E4B169]">
                        Wholesale Ledger
                      </p>
                      <h2 className="dds-os-display text-lg text-white mt-0.5">
                        Live Margin Snapshot
                      </h2>
                    </div>
                    <SlidersHorizontal className="w-4 h-4 text-emerald-400 shrink-0" />
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
                      <span className="text-white/70">Active Retail Floor</span>
                      <span className="font-mono font-bold text-white tabular-nums">
                        {formatPrice(retailFloorInr)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-3 py-2.5">
                      <span className="text-white/70">Agency Net Wholesale (-15%)</span>
                      <span className="font-mono font-bold text-emerald-300 tabular-nums">
                        {formatPrice(netWholesaleInr)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg border border-[#C68B3C]/40 bg-[#C68B3C]/10 px-3 py-2.5">
                      <span className="text-[#E4B169]">Your Markup ({markupPct}%)</span>
                      <span className="font-mono font-bold text-[#E4B169] tabular-nums">
                        +{formatPrice(marginGainInr)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-4 border-t border-white/10 space-y-3">
                  <div className="flex items-baseline justify-between">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-white/70">
                      Client Quote Total
                    </span>
                    <span className="dds-os-display text-2xl text-white tabular-nums">
                      {formatPrice(finalQuoteInr)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveProductTab('quotes');
                      document.getElementById('crm-workbench')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className="w-full h-10 rounded-lg border border-white/20 bg-white/10 hover:bg-white/15 text-white font-mono text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-2 dds-transition"
                  >
                    <span>Open Quote Simulator</span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#E4B169]" />
                  </button>
                </div>
              </div>

              <div className="rounded-xl border border-[#163D32] bg-[#163D32] p-4 flex items-center justify-between gap-3">
                <div>
                  <p className="font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#E4B169]">
                    Live Registry
                  </p>
                  <p className="text-sm font-semibold text-white mt-0.5 tabular-nums">
                    {liveSummary?.packagesCount || '—'} Packages · {liveSummary?.hotelsCount || '—'} Stays
                  </p>
                </div>
                <Building2 className="w-5 h-5 text-[#E4B169] shrink-0" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Interactive CRM Workbench (Real Data + Live AI Copilot + Live Advisories — Replaces Duplicate Sections) */}
      <section id="crm-workbench" className="py-16 md:py-24 bg-[var(--dds-bg-canvas)] border-b dds-hairline">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-10">
            <Badge variant="outline" className="rounded-md text-[var(--dds-accent-saffron-ink)] border-[#C68B3C]/40 font-mono uppercase tracking-widest text-[11px] font-bold px-3 py-1">
              Live Operating System Workbench
            </Badge>
            <h2 className="dds-os-display text-2xl sm:text-4xl text-[var(--dds-ink-primary)] mt-3 tracking-tight">
              Run Every Kashmir Departure From One Workspace
            </h2>
            <p className="text-sm sm:text-base text-muted-foreground mt-2">
              Test live AI itinerary generation, simulate wholesale margins against active PostgreSQL packages, and inspect live highway telemetry below.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-2.5 mb-8">
            {CRM_WORKBENCH_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeProductTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveProductTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs sm:text-sm font-semibold border transition-all ${
                    isActive
                      ? 'bg-[#090F0D] text-white border-[#090F0D] dark:bg-[#C68B3C] dark:text-[#090F0D] dark:border-[#C68B3C]'
                      : 'bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-secondary)] hover:text-[var(--dds-ink-primary)] hover:bg-[var(--dds-bg-subtle)]'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${isActive ? 'text-[#E4B169] dark:text-[#090F0D]' : ''}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-[var(--dds-border-strong)] bg-[var(--dds-bg-surface)] shadow-sm p-6 sm:p-8 min-h-[410px]">
            {activeProductTab === 'kanban' && (
              <div className="space-y-6 animate-fade-in">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-border/70">
                  <div>
                    <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
                      <span>8-Stage Sales Pipeline Preview</span>
                      <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] uppercase font-bold">
                        Catalog Valuations
                      </Badge>
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      Sample pipeline board priced dynamically using active PostgreSQL tour collections. Sign in to manage real leads.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono text-muted-foreground">
                    <span>Sample Pipeline:</span>
                    <strong className="text-foreground text-sm font-bold tabular-nums">
                      {formatPrice(sampleBoardCols.totalPipeline)}
                    </strong>
                    <Button asChild size="sm" variant="outline" className="h-8 text-xs font-bold">
                      <Link to="/agent">Open Live Desk</Link>
                    </Button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  {sampleBoardCols.columns.map((col) => (
                    <div key={col.stage} className="bg-muted/40 p-4 rounded-2xl border border-border/80 space-y-3">
                      <div className="flex items-center justify-between text-xs font-bold text-foreground">
                        <span className="flex items-center gap-1.5">
                          <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                          {col.stage}
                        </span>
                      </div>
                      <div className="p-3.5 rounded-xl bg-card border border-border shadow-sm space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-xs text-foreground line-clamp-1">{col.title}</span>
                          <Badge className={`${col.badgeClass} text-[9px] font-bold uppercase shrink-0`}>
                            {col.badge}
                          </Badge>
                        </div>
                        <p className="text-[11px] text-muted-foreground">{col.meta}</p>
                        <div className="flex items-center justify-between pt-2 border-t border-border/50 text-[11px]">
                          <span className="font-bold font-mono text-[var(--dds-accent-saffron-ink)] tabular-nums">
                            {formatPrice(col.value)}
                          </span>
                          <span className="text-[10px] text-muted-foreground">B2B Linked</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {activeProductTab === 'copilot' && (
              <div className="space-y-6 animate-fade-in">
                <div className="flex items-center justify-between pb-4 border-b border-border/70">
                  <div>
                    <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
                      <span>Live AI Itinerary &amp; Copilot Test Drive</span>
                      <Badge className="bg-[#C68B3C]/15 text-[var(--dds-accent-saffron-ink)] text-[10px] uppercase font-bold">
                        Connected to /api/ai/curate
                      </Badge>
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      Paste any WhatsApp client brief below to run the real backend AI curation engine live.
                    </p>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-6 items-start">
                  <form onSubmit={runLiveAiCopilotDemo} className="p-5 rounded-2xl bg-muted/40 border border-border/80 space-y-4">
                    <div>
                      <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-2">
                        Trip Theme
                      </label>
                      <Select value={aiTheme} onValueChange={setAiTheme}>
                        <SelectTrigger className="bg-card border-border rounded-xl h-10 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="HONEYMOON">Honeymoon &amp; Houseboats</SelectItem>
                          <SelectItem value="FAMILY">Family Luxury Circuit</SelectItem>
                          <SelectItem value="ADVENTURE">Snow &amp; Ski Adventure</SelectItem>
                          <SelectItem value="OFFBEAT">Offbeat Gurez &amp; Doodhpathri</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block mb-2">
                        Client WhatsApp Request Brief
                      </label>
                      <textarea
                        rows={3}
                        value={aiQuery}
                        onChange={(e) => setAiQuery(e.target.value)}
                        className="w-full rounded-xl bg-card border border-border p-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={aiLoading}
                      className="w-full h-11 rounded-xl bg-[#111439] hover:bg-[#1a205a] dark:bg-amber-500 dark:hover:bg-amber-400 text-white dark:text-black font-bold text-xs uppercase tracking-wider"
                    >
                      {aiLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Sparkles className="w-4 h-4 mr-2" />}
                      <span>Generate Real AI Draft</span>
                    </Button>
                  </form>

                  <div className="p-5 rounded-2xl bg-amber-500/5 dark:bg-[var(--dds-accent-saffron-soft)] border border-[#C68B3C]/30 space-y-3">
                    {aiResult ? (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[var(--dds-accent-saffron-ink)] uppercase tracking-wider">
                            {aiResult.packageName || 'Curated Kashmir Proposal'}
                          </span>
                          <Badge variant="outline" className="text-[10px] font-mono">
                            Est. {formatPrice(aiResult.estimatedPrice || retailFloorInr)}
                          </Badge>
                        </div>
                        <div className="space-y-2 text-xs max-h-56 overflow-y-auto pr-1">
                          {(aiResult.days || []).slice(0, 4).map((d: any) => (
                            <div key={d.day} className="p-2.5 rounded-xl bg-card border border-border">
                              <strong>Day {d.day}:</strong> {d.title}
                              {d.stayRecommendation && (
                                <span className="block text-[11px] text-muted-foreground mt-0.5">
                                  Stay: {d.stayRecommendation}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="py-10 text-center space-y-2">
                        <Sparkles className="w-7 h-7 text-[var(--dds-accent-saffron-ink)] mx-auto" />
                        <p className="text-sm font-bold text-foreground">Ready to Draft Live</p>
                        <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                          Click &ldquo;Generate Real AI Draft&rdquo; to invoke the backend curation engine and inspect structured day plans with pricing.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeProductTab === 'quotes' && (
              <div className="space-y-6 animate-fade-in">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/70">
                  <div>
                    <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
                      <span>Interactive White-Label Quote Simulator</span>
                      <Badge className="bg-blue-500/15 text-blue-700 dark:text-blue-400 text-[10px] uppercase font-bold">
                        Zero Watermark
                      </Badge>
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      Preview how your agency name, package selection, and profit margin populate exported client proposals.
                    </p>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-6 items-start">
                  <div className="p-5 rounded-2xl bg-muted/40 border border-border space-y-4">
                    <div>
                      <label className="text-xs font-bold text-muted-foreground uppercase block mb-1.5">
                        Agency Brand Name on Proposal
                      </label>
                      <Input
                        value={agencyBrandName}
                        onChange={(e) => setAgencyBrandName(e.target.value)}
                        placeholder="Enter your travel agency name"
                        className="bg-card h-10 text-xs rounded-xl"
                      />
                    </div>
                    {packages.length > 0 && (
                      <div>
                        <label className="text-xs font-bold text-muted-foreground uppercase block mb-1.5">
                          Live Catalog Package
                        </label>
                        <Select value={activePackage?.id || ''} onValueChange={setSelectedPkgId}>
                          <SelectTrigger className="bg-card h-10 text-xs rounded-xl">
                            <SelectValue placeholder="Choose package" />
                          </SelectTrigger>
                          <SelectContent>
                            {packages.map((p) => (
                              <SelectItem key={p.id} value={p.id} className="text-xs">
                                {p.name} ({p.duration})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="flex items-center gap-1.5">
                          <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" />
                          Agency Markup
                        </span>
                        <Badge variant="outline" className="font-mono">+{markupPct}% (Earn {formatPrice(marginGainInr)})</Badge>
                      </div>
                      <Slider
                        value={[markupPct]}
                        min={10}
                        max={35}
                        step={1}
                        onValueChange={(vals) => setMarkupPct(vals[0] ?? 20)}
                      />
                    </div>
                  </div>

                  {/* Branded Document Live Preview */}
                  <div className="p-6 rounded-2xl bg-card border-2 border-[#C68B3C]/40 shadow-xl space-y-4">
                    <div className="flex items-center justify-between border-b border-border/60 pb-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-amber-500 flex items-center justify-center text-slate-950 font-bold text-xs uppercase">
                          {(agencyBrandName || 'KC').slice(0, 2)}
                        </div>
                        <div>
                          <p className="font-bold text-sm text-foreground">{agencyBrandName || 'Your Travel Agency'}</p>
                          <p className="text-[10px] text-muted-foreground">White-Label Proposal Preview</p>
                        </div>
                      </div>
                      <Badge variant="outline" className="text-[9px] uppercase">Client Ready</Badge>
                    </div>

                    <div>
                      <p className="font-bold text-sm text-foreground">
                        {activePackage?.name || 'Kashmir Alpine & Houseboat Sanctuary'}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {activePackage?.destination || 'Srinagar • Gulmarg'} • {activePackage?.duration || '5 Nights / 6 Days'}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-border/60">
                      <div>
                        <span className="text-muted-foreground block text-[10px]">Wholesale Net Est.</span>
                        <span className="font-mono font-bold text-foreground">{formatPrice(netWholesaleInr)}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-muted-foreground block text-[10px]">Quoted Client Total</span>
                        <span className="font-mono font-bold text-[var(--dds-status-success)] text-base">
                          {formatPrice(finalQuoteInr)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeProductTab === 'radar' && (
              <div className="space-y-6 animate-fade-in">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/70">
                  <div>
                    <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
                      <span>Live Kashmir Corridor &amp; Weather Radar</span>
                      <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] uppercase font-bold">
                        Real-Time Feed
                      </Badge>
                    </h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      Synced directly with backend travel advisories and regional weather alerts.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {weatherAlerts.slice(0, 3).map((w) => (
                      <Badge key={w.destination} variant="outline" className="text-[11px] gap-1">
                        {w.isSnowing ? <Snowflake className="w-3 h-3 text-sky-500" /> : <Sun className="w-3 h-3 text-[var(--dds-accent-saffron-ink)]" />}
                        {w.destination}: {w.temperature}°C
                      </Badge>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {radarItems.map((adv: any) => {
                    const isWarn = adv.severity === 'WARNING' || adv.status === 'Caution';
                    const isEmergency = adv.severity === 'CRITICAL_EMERGENCY' || adv.status === 'Closed';
                    return (
                      <div key={adv.id} className="p-4 rounded-2xl bg-muted/40 border border-border space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-foreground truncate">{adv.location}</span>
                          <Badge
                            className={`text-[9px] font-bold uppercase ${
                              isEmergency
                                ? 'bg-rose-500 text-white'
                                : isWarn
                                ? 'bg-[#C68B3C] text-[#090F0D]'
                                : 'bg-emerald-500 text-white'
                            }`}
                          >
                            {adv.status || 'Open'}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">{adv.message}</p>
                        {adv.lastUpdated && (
                          <p className="text-[10px] font-mono text-muted-foreground/70">
                            Synced: {new Date(adv.lastUpdated).toLocaleDateString()}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 3. Single Unified Supply Showcase (Replaces Both Duplicate 4-Pillar Grid AND 3-Card Supply Section) */}
      <section className="py-16 md:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 w-full">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <Badge variant="outline" className="text-[var(--dds-accent-saffron-ink)] border-[#C68B3C]/40 uppercase tracking-widest text-[11px] font-bold px-3 py-1">
            Direct Kashmir Ground Supply
          </Badge>
          <h2 className="text-2xl sm:text-4xl font-display font-bold text-[var(--dds-ink-primary)] mt-3 tracking-tight">
            Contracted Allocations &amp; 4-Step Agency Activation
          </h2>
        </div>

        <div className="grid md:grid-cols-3 gap-6 mb-12">
          <div className="rounded-3xl bg-card border border-border/80 overflow-hidden shadow-lg group hover:border-[#C68B3C]/60 transition-all">
            <div className="h-44 bg-slate-800 relative overflow-hidden">
              <img
                src="/images/hotels/hotel_1.png"
                alt="Audited Kashmir Estates"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                onError={(e) => { (e.target as HTMLImageElement).src = '/images/planner_hero.png'; }}
              />
              <Badge className="absolute top-3 left-3 bg-slate-950/80 text-white text-[10px] uppercase font-bold">
                {liveSummary?.hotelsCount || 0} Properties Indexed
              </Badge>
            </div>
            <div className="p-6 space-y-2">
              <h3 className="font-bold text-lg text-foreground">Ski Chalets &amp; Heritage Houseboats</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Contracted seasonal blocks across Gulmarg, Nigeen Lake, and Pahalgam with direct reception CRS confirmation.
              </p>
            </div>
          </div>

          <div className="rounded-3xl bg-card border border-border/80 overflow-hidden shadow-lg group hover:border-[#C68B3C]/60 transition-all">
            <div className="h-44 bg-slate-800 relative overflow-hidden">
              <img
                src="/images/hotels/hotel_2.png"
                alt="Curated Tour Collections"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                onError={(e) => { (e.target as HTMLImageElement).src = '/images/planner_hero.png'; }}
              />
              <Badge className="absolute top-3 left-3 bg-slate-950/80 text-white text-[10px] uppercase font-bold">
                {liveSummary?.packagesCount || 0} Active Packages
              </Badge>
            </div>
            <div className="p-6 space-y-2">
              <h3 className="font-bold text-lg text-foreground">Ready-to-Quote Tour Circuits</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Instant net tariff baselines starting from {formatPrice(liveSummary?.minPackagePrice || 24500)} with customizable white-label margins.
              </p>
            </div>
          </div>

          <div className="rounded-3xl bg-card border border-border/80 overflow-hidden shadow-lg group hover:border-[#C68B3C]/60 transition-all">
            <div className="h-44 bg-slate-800 relative overflow-hidden">
              <img
                src="/images/cabs/cab_innova.png"
                alt="Commercial 4x4 Fleet"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                onError={(e) => { (e.target as HTMLImageElement).src = '/images/planner_hero.png'; }}
              />
              <Badge className="absolute top-3 left-3 bg-slate-950/80 text-white text-[10px] uppercase font-bold">
                {liveSummary?.cabsCount || 0} Commercial Cabs
              </Badge>
            </div>
            <div className="p-6 space-y-2">
              <h3 className="font-bold text-lg text-foreground">Verified 4x4 &amp; Winter Snow Fleet</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Commercial permit Crystas, Fortuners, and Urbanias with verified chauffeurs and anti-skid snow chain dispatch.
              </p>
            </div>
          </div>
        </div>

        {/* Compact 4-Step Flow Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { n: '1', title: 'Submit Profile', desc: 'Register business contact & plan free with zero immediate payment.' },
            { n: '2', title: 'Desk Verification', desc: 'GSTIN or J&K Tourism credential audit completed within 24–48h.' },
            { n: '3', title: 'Unlock Wholesale', desc: 'Access contracted ground rates, white-label CRM & AI Copilot.' },
            { n: '4', title: 'Quote & Dispatch', desc: 'Export branded itineraries, send payment links & track ground SOS.' },
          ].map((step) => (
            <div key={step.n} className="p-5 rounded-2xl bg-card border border-border/80 flex items-start gap-3.5 shadow-sm">
              <span className="w-8 h-8 rounded-xl bg-[#111439] dark:bg-amber-500 text-white dark:text-slate-950 font-bold flex items-center justify-center text-sm shrink-0">
                {step.n}
              </span>
              <div>
                <h4 className="font-bold text-sm text-foreground">{step.title}</h4>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{step.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Canonical B2B Membership Plans (Synced with GET /api/agents/plans) */}
      <section className="py-16 md:py-24 bg-white dark:bg-[#070b0f] border-y border-border/50 w-full">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-12">
            <Badge variant="outline" className="text-[var(--dds-accent-saffron-ink)] border-[#C68B3C]/40 uppercase tracking-widest text-[11px] font-bold px-3 py-1">
              Membership Plans
            </Badge>
            <h2 className="text-2xl sm:text-4xl font-display font-bold text-[var(--dds-ink-primary)] mt-3 tracking-tight">
              Transparent Travel Technology Plans
            </h2>

            <div className="mt-7 inline-flex items-center p-1.5 rounded-2xl bg-muted/70 border border-border/80 shadow-inner">
              <button
                type="button"
                onClick={() => setBillingCycle('MONTHLY')}
                className={`px-5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all ${
                  billingCycle === 'MONTHLY' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Monthly Billing
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('ANNUAL')}
                className={`px-5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all flex items-center gap-2 ${
                  billingCycle === 'ANNUAL' ? 'bg-[#C68B3C] text-[#090F0D] font-bold shadow-md' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>Annual Billing</span>
                <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-md bg-slate-950 text-white dark:bg-white dark:text-slate-950">
                  Save 20%
                </span>
              </button>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-8 items-stretch mb-8">
            {plans.map((p) => {
              const displayInr = billingCycle === 'ANNUAL' ? p.annualPriceInr : p.monthlyPriceInr;
              return (
                <div
                  key={p.id}
                  className={`rounded-3xl p-8 flex flex-col justify-between space-y-6 relative ${
                    p.highlight
                      ? 'border-2 border-amber-500 bg-card shadow-2xl shadow-amber-500/10 md:scale-105 z-10'
                      : 'border border-border/80 bg-card/70 shadow-lg'
                  }`}
                >
                  {p.badge && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-[#C68B3C] text-[#090F0D] text-[10px] font-bold uppercase tracking-wider shadow-md">
                      {p.badge}
                    </div>
                  )}
                  <div>
                    <h3 className="text-2xl font-display font-extrabold text-foreground">{p.name}</h3>
                    <p className="text-xs text-muted-foreground mt-1">{p.tagline}</p>
                    <div className="mt-6 pb-6 border-b border-border/60">
                      <span className="text-4xl font-mono font-bold text-foreground">
                        {displayInr === 0 ? formatPrice(0) : formatPrice(displayInr)}
                      </span>
                      <span className="text-xs font-semibold text-muted-foreground ml-1">{p.periodLabel}</span>
                      {billingCycle === 'ANNUAL' && p.annualTotalInr > 0 && (
                        <p className="text-[11px] font-semibold text-[var(--dds-status-success)] mt-1">
                          {formatPrice(p.annualTotalInr)} / year (save 20%)
                        </p>
                      )}
                    </div>
                    <ul className="mt-6 space-y-2.5 text-xs text-foreground">
                      {p.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <Button
                    asChild
                    variant={p.highlight ? 'default' : 'outline'}
                    className={`w-full h-12 rounded-xl font-bold text-xs ${
                      p.highlight ? 'bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] shadow-md ' : 'border-border'
                    }`}
                  >
                    <Link to={`/agent/apply?plan=${p.id}`}>Apply with {p.name.split(' ')[0]}</Link>
                  </Button>
                </div>
              );
            })}
          </div>

          <div className="text-center">
            <Link to="/agent/pricing" className="inline-flex items-center gap-2 text-xs font-bold text-[var(--dds-accent-saffron-ink)] hover:underline">
              <span>View full plan feature comparison</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* 5. Inline Application Status Tracker + Compliance & FAQ */}
      <section id="status-tracker" className="py-16 max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 w-full space-y-12">
        {/* Inline Status Check */}
        <div className="p-7 sm:p-9 rounded-3xl bg-card border border-border shadow-lg space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest text-[var(--dds-accent-saffron-ink)]">
                Real-Time Onboarding Tracker
              </span>
              <h3 className="text-xl font-bold text-foreground mt-1">
                Already Applied? Check Agency Application Status
              </h3>
            </div>
            <Link to="/agent/status" className="text-xs font-bold text-[var(--dds-accent-saffron-ink)] hover:underline">
              Open Full Tracker Page →
            </Link>
          </div>

          <form onSubmit={handleCheckApplicationStatus} className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                value={statusQuery}
                onChange={(e) => setStatusQuery(e.target.value)}
                placeholder="Enter Reference ID (e.g. KCB2B-2026-...) or registered email"
                className="pl-10 h-11 rounded-xl text-sm"
              />
            </div>
            <Button
              type="submit"
              disabled={statusLoading}
              className="h-11 px-6 rounded-xl bg-[#111439] dark:bg-amber-500 text-white dark:text-slate-950 font-bold text-xs uppercase"
            >
              {statusLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Track Application'}
            </Button>
          </form>

          {statusResult && (
            <div className="p-4 rounded-2xl bg-muted/50 border border-border flex flex-wrap items-center justify-between gap-4 animate-fade-in">
              <div>
                <p className="text-sm font-bold text-foreground">
                  {statusResult.agencyName} ({statusResult.applicationRef})
                </p>
                <p className="text-xs text-muted-foreground">
                  Plan: {statusResult.selectedPlan} • {statusResult.location}
                </p>
              </div>
              <Badge className="bg-[#C68B3C]/20 text-amber-700 dark:text-amber-300 border-[#C68B3C]/40 font-mono text-xs">
                {statusResult.status}
              </Badge>
            </div>
          )}
        </div>

        {/* J&K Tourism Regulatory Callout */}
        <div className="p-8 sm:p-10 rounded-3xl border border-[#C68B3C]/30 bg-[var(--dds-accent-saffron-soft)] dark:bg-amber-500/5 flex flex-col md:flex-row items-center gap-6">
          <div className="w-14 h-14 rounded-2xl bg-[#C68B3C]/20 border border-[#C68B3C]/40 flex items-center justify-center shrink-0 text-[var(--dds-accent-saffron-ink)]">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 text-center md:text-left flex-1">
            <h3 className="text-lg font-bold text-foreground">Official J&amp;K Tourism Regulatory Compliance</h3>
            <p className="text-xs sm:text-sm text-muted-foreground leading-relaxed">
              All B2B partners on Kashmir Curators operate under the Jammu &amp; Kashmir Registration of Tourist Trade Act. Unlicensed entities submit credentials within 30 days.
            </p>
          </div>
          <Button asChild className="bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] font-bold px-6 h-11 rounded-xl shrink-0">
            <Link to="/agent/apply">Apply Now</Link>
          </Button>
        </div>

        {/* FAQ Accordion */}
        <div>
          <h2 className="text-2xl sm:text-3xl font-display font-bold text-center text-foreground mb-8">
            B2B Partner Questions
          </h2>
          <div className="space-y-3">
            {AGENT_FAQS.map((faq, idx) => (
              <div key={idx} className="rounded-2xl border border-border bg-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full p-5 text-left font-bold text-sm text-foreground flex items-center justify-between hover:bg-muted/30 transition-colors"
                >
                  <span>{faq.q}</span>
                  <ChevronRight className={`w-4 h-4 text-muted-foreground transition-transform duration-200 ${openFaq === idx ? 'rotate-90' : ''}`} />
                </button>
                {openFaq === idx && (
                  <div className="px-5 pb-5 pt-1 text-xs sm:text-sm text-muted-foreground leading-relaxed border-t border-border/40">
                    {faq.a}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
      </main>

      <Footer />
    </div>
  );
};

export const AgentLandingPage: React.FC = () => (
  <LandingContentProvider>
    <AgentLandingContent />
  </LandingContentProvider>
);

export default AgentLandingPage;
