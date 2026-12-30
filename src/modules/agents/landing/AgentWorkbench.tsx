import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Compass,
  FileSpreadsheet,
  Layers,
  Loader2,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sun,
} from 'lucide-react';
import { toast } from 'sonner';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { API_BASE_URL } from '@/lib/api';
import { useCurrency } from '@/contexts/CurrencyContext';

const CRM_WORKBENCH_TABS = [
  { id: 'kanban', label: 'Sales Pipeline Preview', icon: Layers },
  { id: 'copilot', label: 'Live AI Copilot Demo', icon: Sparkles },
  { id: 'quotes', label: 'White-Label Quote Builder', icon: FileSpreadsheet },
  { id: 'radar', label: 'Live Road & Weather Radar', icon: Compass },
] as const;

export type WorkbenchTabId = (typeof CRM_WORKBENCH_TABS)[number]['id'];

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

interface PackageSummary {
  id: string;
  name: string;
  destination?: string;
  duration?: string;
  price?: number | string;
}

interface RadarItem {
  id: string;
  location: string;
  status?: string;
  severity?: string;
  message: string;
  lastUpdated?: string;
}

interface WeatherItem {
  destination: string;
  temperature: number;
  isSnowing?: boolean;
}

interface AiDraftResult {
  packageName?: string;
  estimatedPrice?: number;
  days?: Array<{ day: number; title: string; stayRecommendation?: string }>;
}

interface AgentWorkbenchProps {
  activeTab: WorkbenchTabId;
  onChangeTab: (tab: WorkbenchTabId) => void;
  packages: PackageSummary[];
  activePackage: PackageSummary | null;
  selectedPkgId: string;
  onSelectPkgId: (id: string) => void;
  agencyBrandName: string;
  onChangeAgencyBrandName: (name: string) => void;
  markupPct: number;
  onChangeMarkupPct: (pct: number) => void;
  retailFloorInr: number;
  netWholesaleInr: number;
  marginGainInr: number;
  finalQuoteInr: number;
  advisories: RadarItem[];
  weatherAlerts: WeatherItem[];
  sampleBoardCols: {
    totalPipeline: number;
    columns: Array<{
      stage: string;
      dot: string;
      title: string;
      meta: string;
      value: number;
      badge: string;
      tone: 'ok' | 'warn' | 'accent' | 'neutral';
    }>;
  };
}

export function AgentWorkbench({
  activeTab,
  onChangeTab,
  packages,
  activePackage,
  onSelectPkgId,
  agencyBrandName,
  onChangeAgencyBrandName,
  markupPct,
  onChangeMarkupPct,
  retailFloorInr,
  netWholesaleInr,
  marginGainInr,
  finalQuoteInr,
  advisories,
  weatherAlerts,
  sampleBoardCols,
}: AgentWorkbenchProps) {
  const { formatPrice } = useCurrency();
  const [aiQuery, setAiQuery] = useState(
    '5 nights couple honeymoon in Dec with Gulmarg snow & heated houseboat'
  );
  const [aiTheme, setAiTheme] = useState('HONEYMOON');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AiDraftResult | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const radarItems =
    Array.isArray(advisories) && advisories.length > 0 ? advisories.slice(0, 4) : FALLBACK_RADAR;

  const runLiveAiCopilotDemo = async (e: FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    setAiError(null);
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
      const data = (await res.json()) as AiDraftResult;
      setAiResult(data);
      toast.success('Live AI Copilot proposal drafted');
    } catch {
      setAiError('Unable to reach the AI Copilot engine right now. Please try again in a moment.');
      toast.error('Unable to reach AI Copilot engine right now');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <section id="crm-workbench" className="pt-band" aria-labelledby="agent-workbench-title">
      <div className="kc-wrap">
        <div className="pt-heading-row">
          <div className="pt-heading-copy">
            <p className="pt-eyebrow">Interactive CRM Workspace</p>
            <h2 id="agent-workbench-title" className="pt-h2">
              One desk. <em>Every departure.</em>
            </h2>
            <p className="pt-lead">
              Simulate wholesale margins on active catalog packages, invoke the live AI itinerary engine, and monitor live mountain corridor advisories.
            </p>
          </div>
          <Link to="/agent" className="pt-link">
            <span>Open live desk</span>
            <ArrowRight size={15} aria-hidden="true" />
          </Link>
        </div>

        <div className="pt-workbench-grid">
          {/* Keep button role (aria-pressed) so existing accessibility/E2E selectors work cleanly */}
          <div className="pt-tablist" role="group" aria-label="CRM workbench views">
            {CRM_WORKBENCH_TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={isActive}
                  aria-controls="agent-workbench-panel"
                  onClick={() => onChangeTab(tab.id)}
                  className="pt-tab-trigger"
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div id="agent-workbench-panel" className="pt-tab-panel" aria-live="polite">
            {activeTab === 'kanban' && (
              <div className="grid gap-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--pt-border)] pb-4">
                  <div className="grid gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="pt-h3">11-Stage Sales Pipeline (Simplified Preview)</h3>
                      <span className="pt-badge pt-badge-ok">Catalog valuations</span>
                    </div>
                    <p className="pt-muted">
                      Demonstration board priced from active catalog tour packages. Sign in to manage live client leads.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <span className="text-[var(--pt-ink-muted)]">Sample pipeline</span>
                    <strong className="font-semibold text-[var(--pt-ink)] tabular-nums">
                      {formatPrice(sampleBoardCols.totalPipeline)}
                    </strong>
                  </div>
                </div>

                <div className="pt-kanban-grid">
                  {sampleBoardCols.columns.map((col) => {
                    const badgeClass =
                      col.tone === 'ok'
                        ? 'pt-badge pt-badge-ok'
                        : col.tone === 'warn'
                          ? 'pt-badge pt-badge-warn'
                          : col.tone === 'accent'
                            ? 'pt-badge pt-badge-accent'
                            : 'pt-badge';
                    return (
                      <div key={col.stage} className="pt-subpanel flex flex-col gap-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-[var(--pt-ink)]">
                          <span className={`h-2 w-2 rounded-full ${col.dot}`} aria-hidden="true" />
                          <span>{col.stage}</span>
                        </div>
                        <div className="grid gap-2.5 rounded-xl border border-[var(--pt-border)] bg-[var(--pt-surface)] p-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span className="text-xs font-semibold text-[var(--pt-ink)]">{col.title}</span>
                          </div>
                          <p className="text-xs text-[var(--pt-ink-muted)]">{col.meta}</p>
                          <div className="flex items-center justify-between gap-2 border-t border-[var(--pt-border)] pt-2">
                            <span className="text-xs font-semibold text-[var(--pt-accent)] tabular-nums">
                              {formatPrice(col.value)}
                            </span>
                            <span className={badgeClass}>{col.badge}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'copilot' && (
              <div className="grid gap-6">
                <div className="grid gap-1 border-b border-[var(--pt-border)] pb-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="pt-h3">Live AI Itinerary &amp; Copilot Test Drive</h3>
                    <span className="pt-badge pt-badge-accent">Connected to /api/ai/curate</span>
                  </div>
                  <p className="pt-muted">
                    Enter a client WhatsApp brief below to run the real backend itinerary curation service.
                  </p>
                </div>

                <div className="grid gap-6 md:grid-cols-2">
                  <form onSubmit={runLiveAiCopilotDemo} className="pt-subpanel grid gap-4">
                    <div className="grid gap-1.5">
                      <label htmlFor="agent-ai-theme" className="text-xs font-semibold uppercase tracking-wider text-[var(--pt-ink-muted)]">
                        Trip Theme
                      </label>
                      <Select value={aiTheme} onValueChange={setAiTheme}>
                        <SelectTrigger id="agent-ai-theme" className="h-11 rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-surface)] text-sm text-[var(--pt-ink)]">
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

                    <div className="grid gap-1.5">
                      <label htmlFor="agent-ai-brief" className="text-xs font-semibold uppercase tracking-wider text-[var(--pt-ink-muted)]">
                        Client WhatsApp Request Brief
                      </label>
                      <textarea
                        id="agent-ai-brief"
                        rows={4}
                        value={aiQuery}
                        onChange={(e) => setAiQuery(e.target.value)}
                        className="w-full rounded-xl border border-[var(--pt-border-strong)] bg-[var(--pt-surface)] p-3 text-sm text-[var(--pt-ink)] focus-visible:outline-2 focus-visible:outline-[var(--pt-pine-ink)]"
                      />
                    </div>

                    <button type="submit" disabled={aiLoading} className="pt-btn-primary w-full">
                      {aiLoading ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
                      <span>Generate Real AI Draft</span>
                    </button>
                  </form>

                  <div className="pt-subpanel grid content-start gap-3">
                    {aiError && (
                      <div role="alert" className="rounded-xl border border-[var(--pt-danger-ink)]/30 bg-[var(--pt-danger-bg)] p-3 text-xs text-[var(--pt-danger-ink)]">
                        {aiError}
                      </div>
                    )}
                    {aiResult ? (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--pt-border)] pb-3">
                          <span className="text-sm font-semibold text-[var(--pt-ink)]">
                            {aiResult.packageName || 'Curated Kashmir Proposal'}
                          </span>
                          <span className="pt-badge pt-badge-ok tabular-nums">
                            Est. {formatPrice(aiResult.estimatedPrice || retailFloorInr)}
                          </span>
                        </div>
                        <div className="grid max-h-60 gap-2.5 overflow-y-auto pr-1 text-xs">
                          {(aiResult.days || []).slice(0, 5).map((d) => (
                            <div key={d.day} className="rounded-xl border border-[var(--pt-border)] bg-[var(--pt-surface)] p-3">
                              <strong className="text-[var(--pt-ink)]">Day {d.day}:</strong>{' '}
                              <span className="text-[var(--pt-ink-soft)]">{d.title}</span>
                              {d.stayRecommendation && (
                                <span className="mt-1 block text-[11px] text-[var(--pt-ink-muted)]">
                                  Stay: {d.stayRecommendation}
                                </span>
                              )}
                            </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="grid justify-items-center gap-2 py-10 text-center">
                        <span className="pt-milestone !mr-0">
                          <Sparkles size={20} aria-hidden="true" />
                        </span>
                        <p className="text-sm font-semibold text-[var(--pt-ink)]">Ready to draft live</p>
                        <p className="max-w-xs text-xs leading-relaxed text-[var(--pt-ink-muted)]">
                          Select Generate Real AI Draft to run the backend curation engine and inspect day-by-day plans.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'quotes' && (
              <div className="grid gap-6">
                <div className="grid gap-1 border-b border-[var(--pt-border)] pb-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="pt-h3">Interactive White-Label Quote Simulator</h3>
                    <span className="pt-badge pt-badge-accent">Zero watermark</span>
                  </div>
                  <p className="pt-muted">
                    Preview how your agency name, catalog package, and markup appear inside client proposals.
                  </p>
                </div>

                <div className="grid items-start gap-6 md:grid-cols-2">
                  <div className="pt-subpanel grid gap-4">
                    <div className="grid gap-1.5">
                      <label htmlFor="agent-brand-name" className="text-xs font-semibold uppercase tracking-wider text-[var(--pt-ink-muted)]">
                        Agency Brand Name on Proposal
                      </label>
                      <Input
                        id="agent-brand-name"
                        value={agencyBrandName}
                        onChange={(e) => onChangeAgencyBrandName(e.target.value)}
                        placeholder="Enter your travel agency name"
                        className="h-11 rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-surface)] text-sm text-[var(--pt-ink)]"
                      />
                    </div>

                    {packages.length > 0 && (
                      <div className="grid gap-1.5">
                        <label htmlFor="agent-quote-pkg" className="text-xs font-semibold uppercase tracking-wider text-[var(--pt-ink-muted)]">
                          Live Catalog Package
                        </label>
                        <Select value={activePackage?.id || ''} onValueChange={onSelectPkgId}>
                          <SelectTrigger id="agent-quote-pkg" className="h-11 rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-surface)] text-sm text-[var(--pt-ink)]">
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

                    <div className="grid gap-2.5 pt-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                        <span className="inline-flex items-center gap-1.5 text-[var(--pt-ink)]">
                          <SlidersHorizontal size={14} className="text-[var(--pt-accent)]" aria-hidden="true" />
                          Agency Markup
                        </span>
                        <span className="pt-badge pt-badge-accent tabular-nums">
                          +{markupPct}% (Earn {formatPrice(marginGainInr)})
                        </span>
                      </div>
                      <Slider
                        aria-label="Agency markup percentage"
                        value={[markupPct]}
                        min={10}
                        max={35}
                        step={1}
                        onValueChange={(vals) => onChangeMarkupPct(vals[0] ?? 20)}
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 rounded-2xl border-2 border-[var(--pt-gold-border)] bg-[var(--pt-surface)] p-6 shadow-sm">
                    <div className="flex items-center justify-between gap-3 border-b border-[var(--pt-border)] pb-4">
                      <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0b3028] text-xs font-semibold uppercase text-[#efd59f]">
                          {(agencyBrandName || 'KC').slice(0, 2)}
                        </div>
                        <div>
                          <p className="text-sm font-semibold text-[var(--pt-ink)]">{agencyBrandName || 'Your Travel Agency'}</p>
                          <p className="text-xs text-[var(--pt-ink-muted)]">White-Label Proposal Preview</p>
                        </div>
                      </div>
                      <span className="pt-badge pt-badge-ok">Client ready</span>
                    </div>

                    <div className="grid gap-1">
                      <p className="text-base font-semibold text-[var(--pt-ink)]">
                        {activePackage?.name || 'Kashmir Alpine & Houseboat Sanctuary'}
                      </p>
                      <p className="text-xs text-[var(--pt-ink-muted)]">
                        {activePackage?.destination || 'Srinagar • Gulmarg'} · {activePackage?.duration || '5 Nights / 6 Days'}
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 border-t border-[var(--pt-border)] pt-4 text-xs">
                      <div className="grid gap-0.5">
                        <span className="text-[var(--pt-ink-muted)]">Net wholesale estimate (-15%)</span>
                        <strong className="text-sm font-semibold text-[var(--pt-ink)] tabular-nums">
                          {formatPrice(netWholesaleInr)}
                        </strong>
                      </div>
                      <div className="grid gap-0.5 text-right">
                        <span className="text-[var(--pt-ink-muted)]">Quoted client total</span>
                        <strong className="text-lg font-semibold text-[var(--pt-ok-ink)] tabular-nums">
                          {formatPrice(finalQuoteInr)}
                        </strong>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'radar' && (
              <div className="grid gap-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--pt-border)] pb-4">
                  <div className="grid gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="pt-h3">Live Kashmir Corridor &amp; Weather Radar</h3>
                      <span className="pt-badge pt-badge-ok">Real-time feed</span>
                    </div>
                    <p className="pt-muted">
                      Synced directly with backend travel advisories and valley weather alerts.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {weatherAlerts.slice(0, 3).map((w) => (
                      <span key={w.destination} className="pt-badge">
                        {w.isSnowing ? (
                          <Snowflake size={13} aria-hidden="true" />
                        ) : (
                          <Sun size={13} aria-hidden="true" />
                        )}
                        <span>
                          {w.destination}: {w.temperature}°C
                        </span>
                      </span>
                    ))}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  {radarItems.map((adv) => {
                    const isWarn = adv.severity === 'WARNING' || adv.status === 'Caution';
                    const isEmergency = adv.severity === 'CRITICAL_EMERGENCY' || adv.status === 'Closed';
                    const tone = isEmergency
                      ? 'pt-badge pt-badge-danger'
                      : isWarn
                        ? 'pt-badge pt-badge-warn'
                        : 'pt-badge pt-badge-ok';
                    return (
                      <div key={adv.id} className="pt-subpanel grid gap-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[var(--pt-ink)]">{adv.location}</span>
                          <span className={tone}>{adv.status || 'Open'}</span>
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--pt-ink-soft)]">{adv.message}</p>
                        {adv.lastUpdated && (
                          <p className="text-[11px] text-[var(--pt-ink-muted)]">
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
      </div>
    </section>
  );
}
