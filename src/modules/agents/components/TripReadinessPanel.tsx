import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ShieldAlert, CheckCircle2, Clock, HelpCircle, AlertTriangle } from 'lucide-react';
import { API_BASE_URL } from '@/lib/api';
import { HoldCountdown } from '@/components/inventory/AvailabilityBadge';
import type { LeadItem } from './LeadKanbanBoard';
import type { AgentSupplyHold } from '../lib/agentApi';
import { formatInr, formatIstTime, getStageConfig } from '../lib/crmStages';
import { cn } from '@/lib/utils';

interface AdvisoryEntry {
  id: string;
  location: string;
  status: string;
  severity?: string;
  message: string;
  source?: string;
  isVerified?: boolean;
  lastUpdated?: string;
  updatedAt?: string;
}

interface TripReadinessPanelProps {
  lead: LeadItem | null;
  activeHolds: AgentSupplyHold[];
  onOpenSupply: () => void;
  onOpenQuote: (lead: LeadItem) => void;
  onOpenContinuity: () => void;
}

type ReadinessState = 'verified' | 'pending' | 'unavailable' | 'expired' | 'unknown';

const STATE_STYLE: Record<ReadinessState, { className: string; icon: React.ComponentType<{ className?: string }> }> = {
  verified: { className: 'bg-[#E5F3EB] text-[#14532D] dark:bg-emerald-500/20 dark:text-[#96F2B5]', icon: CheckCircle2 },
  pending: { className: 'ws-badge-amber', icon: Clock },
  unavailable: { className: 'bg-[#FAE8E8] text-[#8A1C1C] dark:bg-rose-500/20 dark:text-[#FDB4B4]', icon: AlertTriangle },
  expired: { className: 'bg-[#FAE8E8] text-[#8A1C1C] dark:bg-rose-500/20 dark:text-[#FDB4B4]', icon: ShieldAlert },
  unknown: { className: 'bg-[var(--ws-surface-soft)] text-[var(--ws-ink-muted)]', icon: HelpCircle },
};

export const TripReadinessPanel: React.FC<TripReadinessPanelProps> = ({
  lead,
  activeHolds,
  onOpenSupply,
  onOpenQuote,
  onOpenContinuity,
}) => {
  const advisoriesQuery = useQuery({
    queryKey: ['continuity', 'advisories'],
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/advisories`, { cache: 'no-store' });
      if (!res.ok) throw new Error('Advisory feed unavailable');
      const json = await res.json();
      return (Array.isArray(json) ? json : json?.advisories || []) as AdvisoryEntry[];
    },
    staleTime: 60_000,
    retry: 1,
  });

  if (!lead) return null;

  const stage = getStageConfig(lead.leadStage);
  const destinationTokens = String(lead.destination || '')
    .toLowerCase()
    .split(/[,/&]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3);

  const matchedAdvisory = (advisoriesQuery.data || []).find((adv) => {
    const loc = String(adv.location || '').toLowerCase();
    return destinationTokens.some((tok) => loc.includes(tok) || tok.includes(loc));
  });

  const leadPrice = Number(lead.netPrice || 0);
  const tariffState: ReadinessState =
    lead.quoteData || leadPrice > 0 ? 'pending' : 'unavailable';
  const tariffLabel =
    lead.quoteData
      ? 'Quote drafted · confirm validity'
      : leadPrice > 0
        ? `Estimate ${formatInr(leadPrice)}`
        : 'Rate missing';

  const nowMs = Date.now();
  const soonestHold = [...activeHolds]
    .sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime())[0];
  const holdExpired = soonestHold ? new Date(soonestHold.expiresAt).getTime() <= nowMs : false;
  const holdState: ReadinessState = !soonestHold ? 'unknown' : holdExpired ? 'expired' : 'pending';

  let advisoryState: ReadinessState = 'unknown';
  let advisoryLabel = 'Unknown — check Road Radar';
  if (advisoriesQuery.isError) {
    advisoryState = 'unknown';
    advisoryLabel = 'Advisory feed unavailable';
  } else if (matchedAdvisory) {
    const sev = String(matchedAdvisory.status || matchedAdvisory.severity || '').toUpperCase();
    const stamp = formatIstTime(matchedAdvisory.lastUpdated || matchedAdvisory.updatedAt);
    if (matchedAdvisory.isVerified === false) {
      advisoryState = 'unknown';
      advisoryLabel = `Unverified · ${matchedAdvisory.location}`;
    } else if (sev.includes('CLOSED') || sev.includes('SEVERE')) {
      advisoryState = 'unavailable';
      advisoryLabel = `${matchedAdvisory.status} · ${stamp}`;
    } else if (sev.includes('CAUTION') || sev.includes('RESTRICTED') || sev.includes('WARN')) {
      advisoryState = 'pending';
      advisoryLabel = `${matchedAdvisory.status} · ${stamp}`;
    } else if (sev === 'OPEN') {
      advisoryState = 'verified';
      advisoryLabel = `Open · verified ${stamp}`;
    }
  } else if (!advisoriesQuery.isLoading) {
    advisoryState = 'unknown';
    advisoryLabel = 'No advisory published for route';
  }

  const rows: Array<{
    key: string;
    service: string;
    detail: string;
    state: ReadinessState;
    pill: React.ReactNode;
    actionLabel: string;
    onAction: () => void;
  }> = [
    {
      key: 'hold',
      service: 'Inventory holds',
      detail: soonestHold ? `${soonestHold.title}` : 'No room or vehicle held yet',
      state: holdState,
      pill: soonestHold ? (
        <span className="inline-flex items-center gap-1.5">
          <span>{holdExpired ? 'Expired' : `Until ${formatIstTime(soonestHold.expiresAt)}`}</span>
          {!holdExpired && <HoldCountdown expiresAt={soonestHold.expiresAt} prefix="" />}
        </span>
      ) : (
        'No active hold'
      ),
      actionLabel: soonestHold ? 'Recheck supply' : 'Hold rooms',
      onAction: onOpenSupply,
    },
    {
      key: 'tariff',
      service: 'Tariff & quotation',
      detail: `${lead.destination || 'Kashmir'} · ${lead.travelers || 'Guests TBC'}`,
      state: tariffState,
      pill: tariffLabel,
      actionLabel: leadPrice > 0 || lead.quoteData ? 'Review quote' : 'Build quote',
      onAction: () => onOpenQuote(lead),
    },
    {
      key: 'advisory',
      service: 'Route advisory',
      detail: matchedAdvisory?.location || lead.destination || 'Kashmir corridors',
      state: advisoryState,
      pill: advisoriesQuery.isLoading ? 'Checking…' : advisoryLabel,
      actionLabel: 'View advisories',
      onAction: onOpenContinuity,
    },
    {
      key: 'comfort',
      service: 'Heating & transport check',
      detail: lead.accommodation || 'Confirm bukhari/central heating & 4x4 chains with supplier',
      state: 'unknown',
      pill: 'Confirm with supplier',
      actionLabel: 'Check B2B fleet',
      onAction: onOpenSupply,
    },
  ];

  return (
    <section
      aria-label="Kashmir Trip Readiness"
      className="ws-card overflow-hidden"
    >
      <div className="px-4 sm:px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2" style={{ borderColor: 'var(--ws-border)' }}>
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <h3 className="ws-display font-semibold text-sm sm:text-[15px]" style={{ color: 'var(--ws-ink)' }}>
            Kashmir Trip Readiness
          </h3>
          <span className="text-xs font-mono" style={{ color: 'var(--ws-ink-muted)' }}>
            {lead.leadId || lead.id.slice(0, 8)} / {lead.customerName}
          </span>
        </div>
        <span className={cn('text-[11px] font-semibold px-2 py-0.5 rounded-full border', stage.badge)}>
          {leadPrice > 0 || lead.quoteData ? 'Estimate only' : 'Needs pricing'}
        </span>
      </div>

      <div className="divide-y" style={{ borderColor: 'var(--ws-border)' }}>
        {rows.map((row) => {
          const st = STATE_STYLE[row.state];
          const Icon = st.icon;
          return (
            <div
              key={row.key}
              className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
            >
              <div className="min-w-0 sm:w-[40%]">
                <p className="font-semibold text-[var(--ws-ink)]">{row.service}</p>
                <p className="text-[11px] text-[var(--ws-ink-muted)] truncate">{row.detail}</p>
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-3 flex-1 min-w-0">
                <span className={cn('inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold', st.className)}>
                  <Icon className="w-3 h-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{row.pill}</span>
                </span>
                <button
                  type="button"
                  onClick={row.onAction}
                  className="inline-flex items-center gap-1 text-xs font-semibold shrink-0 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C99A54] rounded px-1 py-0.5"
                  style={{ color: 'var(--ws-accent-ink)' }}
                >
                  <span>{row.actionLabel}</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
