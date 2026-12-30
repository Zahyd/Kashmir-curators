import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  AlertCircle,
  RefreshCw,
  Plus,
  Clock,
  Users,
  FileText,
  CalendarCheck,
  Search,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { LoadingSkeleton } from '@/components/dds/LoadingSkeleton';
import { EmptyState } from '@/components/dds/EmptyState';
import { TripReadinessPanel } from './TripReadinessPanel';
import type { LeadItem } from './LeadKanbanBoard';
import type { AgentSupplyHold } from '../lib/agentApi';
import type { WorkspaceDataSource, WorkspaceSyncMap } from '../hooks/useAgentWorkspaceSync';
import {
  formatInr,
  formatIstDateShort,
  formatIstTime,
  getStageConfig,
  isClosedOutcomeStage,
  normalizeLeadStage,
} from '../lib/crmStages';
import { cn } from '@/lib/utils';

interface AgentTodayDeskProps {
  leads: LeadItem[];
  activeHolds: AgentSupplyHold[];
  currentUserEmail?: string | null;
  currentUserName?: string | null;
  syncMap: WorkspaceSyncMap;
  onRetrySource: (source: WorkspaceDataSource) => void;
  onSelectLead: (lead: LeadItem) => void;
  onCreateQuote: (lead?: LeadItem) => void;
  onNavigateCrm: (stageFilter?: string) => void;
  onNavigateHolds: () => void;
  onNavigateSupply: () => void;
  onNavigateContinuity: () => void;
  quotaAlert?: { used: number; limit: number; onUpgrade: () => void } | null;
}

function urgencyRank(lead: LeadItem): { score: number; nextAction: string } {
  const stage = normalizeLeadStage(lead.leadStage);
  if (lead.isFollowUpOverdue || (lead.overdueRemindersCount || 0) > 0) return { score: -1, nextAction: 'Overdue follow-up' };
  if ((lead._count?.reminders || 0) > 0 || lead.nextFollowUpDueAt) return { score: 0, nextAction: 'Follow up due' };
  if (stage === 'PAYMENT_PENDING') return { score: 1, nextAction: 'Payment reminder' };
  if (stage === 'FOLLOW_UP') return { score: 2, nextAction: 'Call back' };
  if (stage === 'NEW_LEAD') return { score: 3, nextAction: 'Send first quote' };
  if (stage === 'CLAIMED') return { score: 4, nextAction: 'Prepare quote' };
  if (stage === 'NEGOTIATION') return { score: 5, nextAction: 'Review counter' };
  if (stage === 'QUOTE_SENT') return { score: 6, nextAction: 'Check quote reply' };
  if (stage === 'PAYMENT_RECEIVED') return { score: 7, nextAction: 'Confirm supplier' };
  if (stage === 'CONFIRMED') return { score: 8, nextAction: 'Check readiness' };
  return { score: 9, nextAction: 'Review record' };
}

export const AgentTodayDesk: React.FC<AgentTodayDeskProps> = ({
  leads,
  activeHolds,
  currentUserEmail,
  currentUserName,
  syncMap,
  onRetrySource,
  onSelectLead,
  onCreateQuote,
  onNavigateCrm,
  onNavigateHolds,
  onNavigateSupply,
  onNavigateContinuity,
  quotaAlert,
}) => {
  const [scope, setScope] = useState<'mine' | 'team'>('team');
  const [search, setSearch] = useState('');
  const [focusedLeadId, setFocusedLeadId] = useState<string | null>(null);

  const openLeads = useMemo(
    () => leads.filter((l) => !isClosedOutcomeStage(l.leadStage)),
    [leads]
  );

  const visibleLeads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return openLeads
      .filter((lead) => {
        if (scope === 'mine' && currentUserEmail) {
          const owner = String((lead as { assignedTo?: string }).assignedTo || '').toLowerCase();
          if (owner && owner !== currentUserEmail.toLowerCase()) return false;
        }
        if (!q) return true;
        return (
          lead.customerName.toLowerCase().includes(q) ||
          lead.destination.toLowerCase().includes(q) ||
          String(lead.leadId || lead.id).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const ra = urgencyRank(a).score;
        const rb = urgencyRank(b).score;
        if (ra !== rb) return ra - rb;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [openLeads, scope, currentUserEmail, search]);

  const followUpsDue = openLeads.filter((l) => {
    const s = normalizeLeadStage(l.leadStage);
    return (
      Boolean(l.isFollowUpOverdue) ||
      (l.overdueRemindersCount || 0) > 0 ||
      Boolean(l.nextFollowUpDueAt) ||
      (l._count?.reminders || 0) > 0 ||
      s === 'FOLLOW_UP' ||
      s === 'NEW_LEAD'
    );
  }).length;

  const pendingQuotes = openLeads.filter((l) => {
    const s = normalizeLeadStage(l.leadStage);
    return s === 'CLAIMED' || s === 'QUOTE_SENT' || s === 'NEGOTIATION';
  }).length;

  const nowMs = Date.now();
  const expiringHolds = activeHolds.filter((h) => {
    const exp = new Date(h.expiresAt).getTime();
    return Number.isFinite(exp) && exp > nowMs && exp - nowMs <= 60 * 60 * 1000;
  }).length;

  const confirmedCount = leads.filter((l) => {
    const s = normalizeLeadStage(l.leadStage);
    return s === 'CONFIRMED' || s === 'PAYMENT_RECEIVED';
  }).length;

  const failedSources = (Object.keys(syncMap) as WorkspaceDataSource[]).filter((k) => syncMap[k].error);
  const focusedLead = visibleLeads.find((l) => l.id === focusedLeadId) || visibleLeads[0] || null;

  const kpis = [
    {
      label: 'Follow-up due',
      value: syncMap.leads.isLoading && leads.length === 0 ? '—' : String(followUpsDue),
      tone: followUpsDue > 0 ? 'var(--ws-gold-ink)' : 'var(--ws-ink)',
      icon: Clock,
      onClick: () => onNavigateCrm('FOLLOW_UP'),
    },
    {
      label: 'Pending quotes',
      value: syncMap.leads.isLoading && leads.length === 0 ? '—' : String(pendingQuotes),
      tone: 'var(--ws-ink)',
      icon: FileText,
      onClick: () => onNavigateCrm('QUOTE_SENT'),
    },
    {
      label: 'Hold expiring soon',
      value: syncMap.holds.isLoading && activeHolds.length === 0 ? '—' : String(expiringHolds || activeHolds.length),
      sub: expiringHolds === 0 && activeHolds.length > 0 ? 'Active holds' : 'Within 60 min',
      tone: expiringHolds > 0 ? 'var(--ws-err-ink)' : 'var(--ws-ink)',
      icon: Clock,
      onClick: onNavigateHolds,
    },
    {
      label: 'Confirmed bookings',
      value: syncMap.leads.isLoading && leads.length === 0 ? '—' : String(confirmedCount),
      tone: confirmedCount > 0 ? 'var(--ws-ok-ink)' : 'var(--ws-ink)',
      icon: CalendarCheck,
      onClick: () => onNavigateCrm('CONFIRMED'),
    },
  ];

  return (
    <div className="space-y-4">
      {/* Conditional Issue Banner Only (no always-on 120px subscription banner) */}
      {(failedSources.length > 0 || quotaAlert) && (
        <div className="space-y-2">
          {failedSources.map((src) => (
            <div
              key={src}
              role="alert"
              className="rounded-xl border border-rose-500/30 bg-[#FAE8E8] dark:bg-rose-500/15 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#8A1C1C] dark:text-[#FDB4B4]"
            >
              <span className="inline-flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="capitalize">{src}</strong> refresh failed ({syncMap[src].error}).
                  {syncMap[src].lastSyncedAt
                    ? ` Showing last good sync from ${formatIstTime(syncMap[src].lastSyncedAt)}.`
                    : ' No successful sync yet.'}
                </span>
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onRetrySource(src)}
                className="h-7 px-2.5 text-xs rounded-lg bg-white/80 dark:bg-black/30 border-rose-500/30 text-[#8A1C1C] dark:text-[#FDB4B4]"
              >
                <RefreshCw className="w-3 h-3 mr-1" aria-hidden="true" />
                Retry {src}
              </Button>
            </div>
          ))}

          {quotaAlert && (
            <div className="rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ws-badge-amber">
              <span>
                Starter quota: <strong className="ws-num">{quotaAlert.used} of {quotaAlert.limit}</strong> leads used this month.
              </span>
              <button
                type="button"
                onClick={quotaAlert.onUpgrade}
                className="font-semibold underline underline-offset-2"
              >
                Manage plan
              </button>
            </div>
          )}
        </div>
      )}

      {/* Compact 4-KPI Strip (single unified horizontal bar, ~82px height) */}
      <div className="ws-card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x" style={{ borderColor: 'var(--ws-border)' }}>
        {kpis.map((kpi, idx) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.onClick}
            className={cn(
              'p-4 text-left hover:bg-[var(--ws-surface-soft)]/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C99A54]',
              idx % 2 === 1 && 'border-l lg:border-l-0'
            )}
            style={{ borderColor: 'var(--ws-border)' }}
          >
            <span className="text-xs font-medium text-[var(--ws-ink-muted)] block">{kpi.label}</span>
            <span
              className="ws-display ws-num text-2xl sm:text-[26px] font-semibold mt-1 block leading-none"
              style={{ color: kpi.tone }}
            >
              {kpi.value}
            </span>
            {kpi.sub && (
              <span className="text-[11px] text-[var(--ws-ink-muted)] mt-1 block">{kpi.sub}</span>
            )}
          </button>
        ))}
      </div>

      {/* Prioritized Needs Attention Work Queue (visible above the fold at 1366×768) */}
      <section aria-label="Needs attention work queue" className="ws-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3 border-b flex flex-wrap items-center justify-between gap-3" style={{ borderColor: 'var(--ws-border)' }}>
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="ws-display font-semibold text-base text-[var(--ws-ink)]">Needs attention</h2>
            <span className="text-xs text-[var(--ws-ink-muted)] ws-num">
              {visibleLeads.length} open
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-44 sm:w-52">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ws-ink-muted)]" aria-hidden="true" />
              <Input
                type="search"
                aria-label="Filter tasks"
                placeholder="Filter queue…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 pl-8 text-xs rounded-lg bg-[var(--ws-bg)]"
              />
            </div>

            <div className="inline-flex rounded-lg border p-0.5 bg-[var(--ws-surface-soft)]" style={{ borderColor: 'var(--ws-border)' }} role="group" aria-label="Queue ownership filter">
              <button
                type="button"
                aria-pressed={scope === 'mine'}
                onClick={() => setScope('mine')}
                className={cn(
                  'h-7 px-2.5 rounded-md text-xs font-semibold transition-colors',
                  scope === 'mine' ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]' : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
                )}
              >
                My work
              </button>
              <button
                type="button"
                aria-pressed={scope === 'team'}
                onClick={() => setScope('team')}
                className={cn(
                  'h-7 px-2.5 rounded-md text-xs font-semibold transition-colors',
                  scope === 'team' ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]' : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
                )}
              >
                Whole team
              </button>
            </div>
          </div>
        </div>

        {syncMap.leads.isLoading && leads.length === 0 ? (
          <div className="p-4">
            <LoadingSkeleton variant="table" rows={3} label="Loading active inquiries…" />
          </div>
        ) : visibleLeads.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={<Users className="w-5 h-5" aria-hidden="true" />}
              title={search ? 'No tasks match your filter' : 'No open inquiries right now'}
              description={
                search
                  ? 'Clear the queue search to view all active agency enquiries.'
                  : 'New traveller inquiries appear here in real time, sorted by follow-up urgency.'
              }
              actionLabel="New Quotation"
              onAction={() => onCreateQuote()}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs min-w-[680px]">
              <thead className="border-b text-[10px] font-semibold uppercase tracking-[0.1em] text-[var(--ws-ink-muted)] bg-[var(--ws-surface-soft)]/55" style={{ borderColor: 'var(--ws-border)' }}>
                <tr>
                  <th className="py-2.5 px-4 sm:px-5">Trip / Reference</th>
                  <th className="py-2.5 px-3">Owner</th>
                  <th className="py-2.5 px-3">Status &amp; Next Action</th>
                  <th className="py-2.5 px-3">Schedule (IST)</th>
                  <th className="py-2.5 px-4 sm:px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--ws-border)' }}>
                {visibleLeads.slice(0, 10).map((lead, idx) => {
                  const stage = getStageConfig(lead.leadStage);
                  const urg = urgencyRank(lead);
                  const isFocused = focusedLead?.id === lead.id;
                  const ownerLabel = (lead as { assignedTo?: string }).assignedTo
                    ? String((lead as { assignedTo?: string }).assignedTo)
                        .toLowerCase() === String(currentUserEmail || '').toLowerCase()
                      ? 'Me'
                      : String((lead as { assignedTo?: string }).assignedTo).split('@')[0]
                    : currentUserName
                      ? 'Me'
                      : 'Team';

                  return (
                    <tr
                      key={lead.id}
                      data-testid="today-task-row"
                      tabIndex={0}
                      onClick={() => {
                        setFocusedLeadId(lead.id);
                        onSelectLead(lead);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setFocusedLeadId(lead.id);
                          onSelectLead(lead);
                        }
                      }}
                      className={cn(
                        'cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#C99A54]',
                        isFocused
                          ? 'bg-[var(--ws-pine-soft)]/60 hover:bg-[var(--ws-pine-soft)]'
                          : 'hover:bg-[var(--ws-surface-soft)]/65'
                      )}
                    >
                      <td className="py-3 px-4 sm:px-5">
                        <p className="font-semibold text-[13px] text-[var(--ws-ink)] leading-snug">
                          {lead.customerName} — {lead.destination}
                        </p>
                        <p className="text-[11px] text-[var(--ws-ink-muted)] mt-0.5 ws-num">
                          <span className="font-mono">{lead.leadId || lead.id.slice(0, 8)}</span>
                          {' · '}
                          {lead.travelers || 'Guests TBC'}
                          {' · '}
                          {lead.duration || 'Duration TBC'}
                          {Number(lead.netPrice || 0) > 0 && ` · ${formatInr(lead.netPrice)}`}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-[var(--ws-ink-soft)] font-medium whitespace-nowrap">
                        {ownerLabel}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span className="font-semibold text-[var(--ws-ink)]">{urg.nextAction}</span>
                          <span className={cn('text-[10px] font-semibold px-2 py-0.5 rounded-full border', stage.badge)}>
                            {stage.shortLabel}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap ws-num">
                        {lead.nextFollowUpDueAt ? (
                          <span
                            className={cn(
                              'inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-mono',
                              lead.isFollowUpOverdue
                                ? 'bg-[#FAE8E8] text-[#8A1C1C] dark:bg-rose-500/15 dark:text-[#FDB4B4]'
                                : 'bg-[#FBF1DE] text-[#73440A]'
                            )}
                          >
                            {lead.isFollowUpOverdue ? 'Overdue ' : 'Due '}
                            {formatIstDateShort(lead.nextFollowUpDueAt)}
                          </span>
                        ) : lead.travelStartDate ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--ws-surface-soft)] text-[11px] font-mono text-[var(--ws-ink-soft)]">
                            Travel {formatIstDateShort(lead.travelStartDate)}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-[var(--ws-surface-soft)] text-[11px] font-mono text-[var(--ws-ink-soft)]">
                            {formatIstDateShort(lead.createdAt)} · {formatIstTime(lead.createdAt).replace(' IST', '')}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-4 sm:px-5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setFocusedLeadId(lead.id);
                              onCreateQuote(lead);
                            }}
                            className="h-9 px-3 rounded-lg text-xs font-semibold"
                          >
                            Quote
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              setFocusedLeadId(lead.id);
                              onSelectLead(lead);
                            }}
                            className={cn(
                              'h-9 px-3 rounded-lg text-xs font-semibold gap-1',
                              idx === 0
                                ? 'bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]'
                                : 'bg-[var(--ws-surface-soft)] hover:bg-[var(--ws-surface-tint)] text-[var(--ws-ink)]'
                            )}
                          >
                            <span>Open lead</span>
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {visibleLeads.length > 10 && (
          <div className="px-4 sm:px-5 py-2.5 border-t flex items-center justify-between text-xs" style={{ borderColor: 'var(--ws-border)' }}>
            <span className="text-[var(--ws-ink-muted)] ws-num">
              Showing top 10 of {visibleLeads.length} open enquiries
            </span>
            <button
              type="button"
              onClick={() => onNavigateCrm()}
              className="font-semibold hover:underline"
              style={{ color: 'var(--ws-accent-ink)' }}
            >
              View full board →
            </button>
          </div>
        )}
      </section>

      {/* Selected Trip Readiness Panel (below queue, zero crowding of first row at 1366×768) */}
      <TripReadinessPanel
        lead={focusedLead}
        activeHolds={activeHolds}
        onOpenSupply={onNavigateSupply}
        onOpenQuote={onCreateQuote}
        onOpenContinuity={onNavigateContinuity}
      />
    </div>
  );
};
