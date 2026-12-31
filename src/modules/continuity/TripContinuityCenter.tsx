import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import {
  ShieldAlert,
  AlertTriangle,
  Clock,
  RefreshCw,
  Compass,
  Plus,
  CheckCircle2,
  Loader2,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE_URL, DEFAULT_SOCKET_OPTIONS, SOCKET_URL } from '@/lib/api';
import { getPrimaryAuthToken, getTeamAuthToken } from '@/lib/authSession';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DetailDrawer } from '@/components/dds/DetailDrawer';
import { DateRangePicker } from '@/components/dds/DateRangePicker';
import { StatusBadge } from '@/components/dds/StatusBadge';
import { LoadingSkeleton } from '@/components/dds/LoadingSkeleton';
import { ErrorState } from '@/components/dds/ErrorState';
import { EmptyState } from '@/components/dds/EmptyState';
import { HoldCountdown } from '@/components/inventory/AvailabilityBadge';
import { getIstTodayIso, getIstTomorrowIso } from '@/modules/inventory';
import { cn } from '@/lib/utils';

export interface VerifiedAdvisory {
  id: string;
  location: string;
  status: string;
  severity: string;
  category?: string;
  message: string;
  source?: string;
  recommendedAction?: string | null;
  isVerified?: boolean;
  lastUpdated?: string;
  updatedAt?: string;
}

export interface RecoveryAuditEntry {
  status: string;
  actorRole: string;
  at: string;
  note?: string;
}

export interface RecoveryProposalView {
  id: string;
  impactId: string;
  bookingId: string;
  entityType: 'HOTEL' | 'CAB' | 'LISTING' | string;
  itemId: string;
  startDate: string;
  endDate: string;
  quantity: number;
  partySize: number;
  roomCategory?: string | null;
  slotStart?: string | null;
  priceSnapshot: {
    currency: string;
    days: Array<{ date: string; unitPaise: number }>;
    totalPaise: number;
  };
  originalPricePaise?: number | null;
  priceDeltaPaise?: number | null;
  termsVersion?: number;
  status: 'PROPOSED' | 'APPROVED' | 'SUPPLIER_CONFIRMED' | 'RECOVERED' | 'EXPIRED' | string;
  expiresAt?: string | null;
  approvedAt?: string | null;
  supplierConfirmedAt?: string | null;
  recoveredAt?: string | null;
  recoveredReservationId?: string | null;
  expiredAt?: string | null;
  expiredReason?: string | null;
  holdExpiresAt?: string | null;
  auditHistory?: RecoveryAuditEntry[];
  advisoryLocation?: string | null;
  advisoryStatus?: string | null;
  advisorySource?: string | null;
  advisoryVerified?: boolean | null;
  advisoryUpdatedAt?: string | null;
  originalItemName?: string | null;
  originalBookingDate?: string | null;
  originalBookingStatus?: string | null;
  replacementTitle?: string | null;
}

export interface DisruptionImpactRow {
  id: string;
  affectedDestination: string;
  impactLevel: string;
  status: string;
  resolutionType?: string | null;
  bookingId?: string | null;
  inquiryId?: string | null;
  advisory?: VerifiedAdvisory | null;
  proposals?: RecoveryProposalView[];
  updatedAt?: string;
}

interface ProposalListResponse {
  proposals: RecoveryProposalView[];
  pagination: { total: number; page: number; limit: number; totalPages: number };
}

interface TripContinuityCenterProps {
  mode?: 'admin' | 'traveler' | 'agent' | 'supplier';
  token?: string | null;
  className?: string;
}

function resolveToken(mode: string, explicit?: string | null): string | null {
  if (explicit) return explicit;
  if (mode === 'admin') return getTeamAuthToken() || getPrimaryAuthToken();
  return getPrimaryAuthToken() || getTeamAuthToken();
}

function formatPaiseInr(paise?: number | null): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return 'Unavailable';
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

function proposalStatusMeta(status: string): {
  label: string;
  tone: 'info' | 'warning' | 'success' | 'danger' | 'neutral';
} {
  switch (status) {
    case 'PROPOSED':
      return { label: 'Awaiting approval', tone: 'info' };
    case 'APPROVED':
      return { label: 'Temporary hold acquired — awaiting supplier', tone: 'warning' };
    case 'SUPPLIER_CONFIRMED':
      return { label: 'Supplier confirmed', tone: 'info' };
    case 'RECOVERED':
      return { label: 'Recovered', tone: 'success' };
    case 'EXPIRED':
      return { label: 'Expired', tone: 'danger' };
    default:
      return { label: status, tone: 'neutral' };
  }
}

export const TripContinuityCenter: React.FC<TripContinuityCenterProps> = ({
  mode = 'traveler',
  token,
  className,
}) => {
  const queryClient = useQueryClient();
  const isStaffView = mode === 'admin';
  const isSupplierView = mode === 'supplier';
  const canSeeProposalsInbox = mode === 'traveler' || mode === 'agent' || mode === 'supplier';
  const activeToken = resolveToken(mode, token);

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const [expandedTimelineId, setExpandedTimelineId] = useState<string | null>(null);
  const [proposalError, setProposalError] = useState<{ message: string; isConflict?: boolean } | null>(null);
  const [drawerImpact, setDrawerImpact] = useState<DisruptionImpactRow | null>(null);
  const [completeTarget, setCompleteTarget] = useState<RecoveryProposalView | null>(null);
  const [pickupInput, setPickupInput] = useState('');
  const [dropInput, setDropInput] = useState('');

  const [propEntityType, setPropEntityType] = useState<'HOTEL' | 'CAB' | 'LISTING'>('HOTEL');
  const [propItemId, setPropItemId] = useState('');
  const [propRoomCategory, setPropRoomCategory] = useState('');
  const [propSlotStart, setPropSlotStart] = useState('');
  const [propStartDate, setPropStartDate] = useState(() => getIstTodayIso());
  const [propEndDate, setPropEndDate] = useState(() => getIstTomorrowIso());
  const [propQty, setPropQty] = useState('1');
  const [propParty, setPropParty] = useState('2');

  const proposalEndpoint =
    mode === 'agent'
      ? '/disruptions/agent-proposals'
      : mode === 'supplier'
        ? '/disruptions/supplier-proposals'
        : '/disruptions/my-proposals';

  const inboxQueryKey = ['continuity', 'proposals', mode, statusFilter, page] as const;

  const advisoriesQuery = useQuery({
    queryKey: ['continuity', 'advisories'],
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/advisories`, { cache: 'no-store' });
      if (!res.ok) throw new Error(`Unable to fetch advisories (${res.status})`);
      const data = await res.json();
      return (Array.isArray(data) ? data : data?.advisories || []) as VerifiedAdvisory[];
    },
    staleTime: 60_000,
    retry: 1,
  });

  // Strictly staff-only: /api/disruptions/affected-bookings
  const impactsQuery = useQuery({
    queryKey: ['continuity', 'affected-bookings'],
    queryFn: async () => {
      const res = await fetch(`${API_BASE_URL}/disruptions/affected-bookings`, {
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) return null;
      if (!res.ok) throw new Error(`Unable to load affected bookings (${res.status})`);
      const data = await res.json();
      return (Array.isArray(data) ? data : data?.impacts || []) as DisruptionImpactRow[];
    },
    enabled: isStaffView && Boolean(activeToken),
    staleTime: 30_000,
  });

  const proposalsQuery = useQuery({
    queryKey: inboxQueryKey,
    queryFn: async () => {
      const qs = new URLSearchParams({ page: String(page), limit: '10' });
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      const res = await fetch(`${API_BASE_URL}${proposalEndpoint}?${qs.toString()}`, {
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        const err = new Error('Recovery inbox requires an authorized session.') as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      if (!res.ok) throw new Error(`Unable to load recovery proposals (${res.status})`);
      return (await res.json()) as ProposalListResponse;
    },
    enabled: canSeeProposalsInbox && Boolean(activeToken),
    staleTime: 20_000,
  });

  // Scoped real-time invalidation for recovery lifecycle updates (cleaned up cleanly on unmount)
  useEffect(() => {
    if (!activeToken) return;
    const socket = io(SOCKET_URL, {
      ...DEFAULT_SOCKET_OPTIONS,
      auth: { token: activeToken },
    });
    const onRecoveryUpdated = () => {
      void queryClient.invalidateQueries({ queryKey: ['continuity', 'proposals'] });
      if (isStaffView) {
        void queryClient.invalidateQueries({ queryKey: ['continuity', 'affected-bookings'] });
      }
    };
    socket.on('recovery:updated', onRecoveryUpdated);
    return () => {
      socket.off('recovery:updated', onRecoveryUpdated);
      socket.disconnect();
    };
  }, [activeToken, isStaffView, queryClient]);

  const invalidateAllRecovery = () => {
    void queryClient.invalidateQueries({ queryKey: ['continuity', 'proposals'] });
    void queryClient.invalidateQueries({ queryKey: ['continuity', 'affected-bookings'] });
    void queryClient.invalidateQueries({ queryKey: ['inventory', 'allotments'] });
  };

  const runTransition = async (path: string, body: Record<string, unknown> = {}) => {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method: 'POST',
      cache: 'no-store',
      headers: {
        'Content-Type': 'application/json',
        ...(activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json?.error || `Action failed (${res.status})`) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    return json as { proposal: RecoveryProposalView };
  };

  const createProposalMutation = useMutation({
    mutationFn: async () => {
      if (!drawerImpact) throw new Error('No disruption impact selected.');
      if (!propItemId.trim()) throw new Error('Enter the replacement asset ID.');
      const body: Record<string, unknown> = {
        entityType: propEntityType,
        itemId: propItemId.trim(),
        startDate: propStartDate,
        endDate: propEndDate,
        quantity: Math.max(1, Number(propQty) || 1),
        partySize: Math.max(1, Number(propParty) || 1),
      };
      if (propEntityType === 'HOTEL' && propRoomCategory.trim()) body.roomCategory = propRoomCategory.trim();
      if (propEntityType === 'LISTING' && propSlotStart.trim()) body.slotStart = propSlotStart.trim();
      return runTransition(`/disruptions/${encodeURIComponent(drawerImpact.id)}/proposals`, body);
    },
    onSuccess: () => {
      setProposalError(null);
      setDrawerImpact(null);
      setPropItemId('');
      setPropRoomCategory('');
      setPropSlotStart('');
      toast.success('Replacement proposal saved (no units held until approved).');
      invalidateAllRecovery();
    },
    onError: (err: Error & { status?: number }) => {
      setProposalError({ message: err.message, isConflict: err.status === 409 });
    },
  });

  const approveMutation = useMutation({
    mutationFn: ({ impactId, proposalId }: { impactId: string; proposalId: string }) =>
      runTransition(`/disruptions/${encodeURIComponent(impactId)}/proposals/${encodeURIComponent(proposalId)}/approve`),
    onSuccess: () => {
      setProposalError(null);
      toast.success('Proposal approved — temporary replacement hold acquired.');
      invalidateAllRecovery();
    },
    onError: (err: Error & { status?: number }) => {
      setProposalError({ message: err.message, isConflict: err.status === 409 });
      if (err.status === 409) invalidateAllRecovery();
    },
  });

  const confirmMutation = useMutation({
    mutationFn: ({ impactId, proposalId }: { impactId: string; proposalId: string }) =>
      runTransition(`/disruptions/${encodeURIComponent(impactId)}/proposals/${encodeURIComponent(proposalId)}/confirm`),
    onSuccess: () => {
      setProposalError(null);
      toast.success('Supplier confirmation recorded.');
      invalidateAllRecovery();
    },
    onError: (err: Error & { status?: number }) => {
      setProposalError({ message: err.message, isConflict: err.status === 409 });
      if (err.status === 409) invalidateAllRecovery();
    },
  });

  const completeMutation = useMutation({
    mutationFn: ({ impactId, proposalId, pickup, drop }: { impactId: string; proposalId: string; pickup?: string; drop?: string }) =>
      runTransition(
        `/disruptions/${encodeURIComponent(impactId)}/proposals/${encodeURIComponent(proposalId)}/complete`,
        pickup || drop ? { pickup, drop } : {}
      ),
    onSuccess: () => {
      setProposalError(null);
      setCompleteTarget(null);
      setPickupInput('');
      setDropInput('');
      toast.success('Trip recovery completed — original booking history preserved.');
      invalidateAllRecovery();
    },
    onError: (err: Error & { status?: number }) => {
      setProposalError({ message: err.message, isConflict: err.status === 409 });
      if (err.status === 409) invalidateAllRecovery();
    },
  });

  const expireMutation = useMutation({
    mutationFn: ({ impactId, proposalId }: { impactId: string; proposalId: string }) =>
      runTransition(`/disruptions/${encodeURIComponent(impactId)}/proposals/${encodeURIComponent(proposalId)}/expire`),
    onSuccess: () => {
      setProposalError(null);
      toast.success('Proposal marked expired and slot unlocked.');
      invalidateAllRecovery();
    },
    onError: (err: Error & { status?: number }) => {
      setProposalError({ message: err.message, isConflict: err.status === 409 });
      if (err.status === 409) invalidateAllRecovery();
    },
  });

  const advisories = advisoriesQuery.data || [];
  const impacts = impactsQuery.data;
  const inboxProposals = proposalsQuery.data?.proposals || [];
  const pagination = proposalsQuery.data?.pagination;

  const isSeverityTone = (sev: string) => {
    const s = sev.toUpperCase();
    if (s.includes('CRITICAL') || s.includes('SEVERE') || s === 'CLOSED') return 'danger' as const;
    if (s.includes('WARN') || s === 'CAUTION' || s === 'RESTRICTED') return 'warning' as const;
    if (s === 'OPEN') return 'success' as const;
    return 'neutral' as const;
  };

  const renderProposalCard = (prop: RecoveryProposalView) => {
    const meta = proposalStatusMeta(prop.status);
    const delta = prop.priceDeltaPaise;
    const isTimelineOpen = expandedTimelineId === prop.id;
    const busy =
      approveMutation.isPending ||
      confirmMutation.isPending ||
      completeMutation.isPending ||
      expireMutation.isPending;

    return (
      <article
        key={prop.id}
        data-testid="recovery-proposal-card"
        className="rounded-2xl border dds-hairline bg-[var(--dds-bg-canvas)] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-semibold text-[var(--dds-ink-primary)]">
                {prop.replacementTitle || `${prop.entityType}: ${prop.itemId.slice(0, 10)}`}
              </span>
              <StatusBadge status={prop.status} label={meta.label} tone={meta.tone} />
              {prop.advisoryVerified && (
                <StatusBadge status="VERIFIED" label="Verified advisory" tone="success" />
              )}
            </div>
            <p className="text-[11px] font-mono text-[var(--dds-ink-muted)] dds-tabular">
              {prop.entityType} · {prop.startDate} – {prop.endDate} · {prop.quantity} unit(s) · {prop.partySize} pax
              {prop.roomCategory ? ` · ${prop.roomCategory}` : ''}
              {prop.slotStart ? ` · ${prop.slotStart} IST` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {prop.status === 'PROPOSED' && prop.expiresAt && (
              <HoldCountdown expiresAt={prop.expiresAt} prefix="Offer ends" expiredLabel="Offer expired" />
            )}
            {(prop.status === 'APPROVED' || prop.status === 'SUPPLIER_CONFIRMED') && prop.holdExpiresAt && (
              <HoldCountdown expiresAt={prop.holdExpiresAt} prefix="Hold left" expiredLabel="Hold expired" />
            )}
          </div>
        </div>

        {/* Original vs Replacement comparison strip */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-2.5 items-center rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-3 text-xs">
          <div className="space-y-0.5 min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">Original booking</p>
            <p className="font-medium text-[var(--dds-ink-primary)] truncate">
              {prop.originalItemName || `Booking ${prop.bookingId.slice(0, 10)}`}
            </p>
            <p className="text-[11px] font-mono text-[var(--dds-ink-muted)] dds-tabular">
              {prop.originalPricePaise != null ? formatPaiseInr(prop.originalPricePaise) : 'Comparable price unavailable'}
            </p>
          </div>

          <ArrowRight className="w-4 h-4 text-[var(--dds-ink-muted)] hidden md:block shrink-0" aria-hidden="true" />

          <div className="space-y-0.5 min-w-0">
            <p className="text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">Replacement offer</p>
            <p className="font-medium text-[var(--dds-ink-primary)] truncate">
              {prop.replacementTitle || prop.entityType}
            </p>
            <p className="text-[11px] font-mono text-[var(--dds-ink-primary)] dds-tabular flex flex-wrap items-center gap-1.5">
              <span>{formatPaiseInr(prop.priceSnapshot?.totalPaise)} ({prop.priceSnapshot?.currency || 'INR'})</span>
              {delta !== null && delta !== undefined && (
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded text-[10px] font-semibold',
                    delta > 0
                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      : delta < 0
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                  )}
                >
                  {delta === 0 ? 'Same price' : `${delta > 0 ? '+' : '−'}${formatPaiseInr(Math.abs(delta))}`}
                </span>
              )}
            </p>
          </div>
        </div>

        <p className="text-[11px] text-[var(--dds-ink-muted)]">
          No payment or refund is charged automatically. Changes to commercial terms require renewed consent.
          {prop.recoveredReservationId ? ` Replacement ref: ${prop.recoveredReservationId}.` : ''}
          {prop.expiredReason ? ` Reason: ${prop.expiredReason.replace(/_/g, ' ')}.` : ''}
        </p>

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <button
            type="button"
            onClick={() => setExpandedTimelineId(isTimelineOpen ? null : prop.id)}
            className="min-h-[44px] sm:min-h-[34px] px-2 text-xs font-medium text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)] inline-flex items-center gap-1"
          >
            {isTimelineOpen ? <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" /> : <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />}
            <span>History ({prop.auditHistory?.length || 0})</span>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {prop.status === 'PROPOSED' && (mode === 'traveler' || mode === 'agent' || isStaffView) && (
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => approveMutation.mutate({ impactId: prop.impactId, proposalId: prop.id })}
                className="min-h-[44px] sm:min-h-[34px] rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs gap-1.5"
              >
                {approveMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>Approve &amp; hold</span>
              </Button>
            )}

            {prop.status === 'APPROVED' && (isSupplierView || isStaffView) && (
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => confirmMutation.mutate({ impactId: prop.impactId, proposalId: prop.id })}
                className="min-h-[44px] sm:min-h-[34px] rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs gap-1.5"
              >
                {confirmMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>Confirm availability</span>
              </Button>
            )}

            {prop.status === 'SUPPLIER_CONFIRMED' && isStaffView && (
              <Button
                type="button"
                size="sm"
                disabled={busy}
                onClick={() => {
                  if (prop.entityType === 'CAB') {
                    setCompleteTarget(prop);
                  } else {
                    completeMutation.mutate({ impactId: prop.impactId, proposalId: prop.id });
                  }
                }}
                className="min-h-[44px] sm:min-h-[34px] rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs gap-1.5"
              >
                {completeMutation.isPending ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                <span>Complete recovery</span>
              </Button>
            )}

            {isStaffView && (prop.status === 'PROPOSED' || prop.status === 'APPROVED' || prop.status === 'SUPPLIER_CONFIRMED') && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => expireMutation.mutate({ impactId: prop.impactId, proposalId: prop.id })}
                className="min-h-[44px] sm:min-h-[34px] rounded-lg dds-hairline text-xs gap-1.5"
              >
                <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Expire</span>
              </Button>
            )}
          </div>
        </div>

        {isTimelineOpen && (
          <ol className="pt-2 border-t dds-hairline space-y-1.5 text-[11px] font-mono text-[var(--dds-ink-muted)]">
            {(prop.auditHistory || []).length === 0 ? (
              <li>No transition history recorded.</li>
            ) : (
              (prop.auditHistory || []).map((entry, idx) => (
                <li key={`${entry.at}-${idx}`} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <strong className="text-[var(--dds-ink-primary)]">{entry.status}</strong> · {entry.actorRole}
                    {entry.note ? ` · ${entry.note}` : ''}
                  </span>
                  <span>
                    {new Date(entry.at).toLocaleString('en-IN', {
                      timeZone: 'Asia/Kolkata',
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}{' '}
                    IST
                  </span>
                </li>
              ))
            )}
          </ol>
        )}
      </article>
    );
  };

  return (
    <div className={cn('space-y-5', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="dds-font-display text-xl sm:text-2xl font-bold text-[var(--dds-ink-primary)] flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
            <span>
              {isSupplierView
                ? 'Recovery Confirmations'
                : 'Trip Continuity & Disruption Advisory Center'}
            </span>
          </h2>
          <p className="text-xs text-[var(--dds-ink-muted)] mt-0.5 max-w-2xl">
            {isSupplierView
              ? 'Confirm or track replacement holds assigned to your verified inventory.'
              : 'Verified road, weather, and destination advisories plus active booking recovery proposals. Routes without a verified update are never marked safe.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void advisoriesQuery.refetch();
            if (isStaffView) void impactsQuery.refetch();
            if (canSeeProposalsInbox) void proposalsQuery.refetch();
          }}
          className="min-h-[44px] sm:min-h-[36px] px-3 rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] text-xs font-semibold inline-flex items-center gap-1.5 dds-focus-ring hover:bg-[var(--dds-bg-subtle)]"
        >
          <RefreshCw
            className={cn('w-3.5 h-3.5', (advisoriesQuery.isFetching || impactsQuery.isFetching || proposalsQuery.isFetching) && 'animate-spin')}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {proposalError && (
        <ErrorState
          kind={proposalError.isConflict ? 'conflict' : 'error'}
          compact
          title={proposalError.isConflict ? 'Replacement terms or availability changed' : 'Recovery action failed'}
          message={proposalError.message}
          onRetry={() => {
            setProposalError(null);
            invalidateAllRecovery();
          }}
          retryLabel="Reload proposals"
        />
      )}

      {/* Scoped Recovery Proposal Inbox (Traveller / Agent / Supplier) */}
      {canSeeProposalsInbox && (
        <section aria-label="Recovery proposals inbox" className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--dds-ink-primary)]">
              {isSupplierView ? 'Pending supplier confirmations' : 'Your recovery proposals'}
            </h3>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter proposals by status">
              {(['ALL', 'PROPOSED', 'APPROVED', 'SUPPLIER_CONFIRMED', 'RECOVERED', 'EXPIRED'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={statusFilter === s}
                  onClick={() => {
                    setStatusFilter(s);
                    setPage(1);
                  }}
                  className={cn(
                    'min-h-[32px] px-2.5 rounded-lg text-[11px] font-semibold border transition-colors',
                    statusFilter === s
                      ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-transparent'
                      : 'border-[var(--dds-border-subtle)] text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]'
                  )}
                >
                  {s === 'ALL' ? 'All' : proposalStatusMeta(s).label}
                </button>
              ))}
            </div>
          </div>

          {proposalsQuery.isLoading ? (
            <LoadingSkeleton variant="cards" rows={2} label="Loading recovery proposals…" />
          ) : proposalsQuery.isError ? (
            <ErrorState
              compact
              title="Could not load recovery proposals"
              message={proposalsQuery.error instanceof Error ? proposalsQuery.error.message : 'Please try again.'}
              onRetry={() => void proposalsQuery.refetch()}
            />
          ) : inboxProposals.length === 0 ? (
            <EmptyState
              icon={<ShieldAlert className="w-5 h-5" aria-hidden="true" />}
              title="No recovery proposals found"
              description={
                isSupplierView
                  ? 'No disruption recovery holds currently require confirmation from your inventory.'
                  : 'When operations proposes a replacement for a disrupted booking, it will appear here for review.'
              }
            />
          ) : (
            <div className="space-y-3">
              {inboxProposals.map(renderProposalCard)}
              {pagination && pagination.totalPages > 1 && (
                <div className="flex items-center justify-between pt-2 text-xs text-[var(--dds-ink-muted)]">
                  <span>Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)</span>
                  <div className="flex gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                      Previous
                    </Button>
                    <Button type="button" size="sm" variant="outline" disabled={page >= pagination.totalPages} onClick={() => setPage((p) => p + 1)}>
                      Next
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Advisories */}
      {!isSupplierView && (
        advisoriesQuery.isLoading ? (
          <LoadingSkeleton variant="cards" rows={3} label="Loading verified advisories…" />
        ) : advisoriesQuery.isError ? (
          <ErrorState
            title="Could not verify current route advisories"
            message="Treat route conditions as unknown until verified advisories load. Do not assume unverified roads are open."
            onRetry={() => void advisoriesQuery.refetch()}
          />
        ) : advisories.length === 0 ? (
          <EmptyState
            icon={<Compass className="w-5 h-5" aria-hidden="true" />}
            title="No published disruption advisories"
            description="No active advisories were returned by the operations feed. Always confirm mountain-pass conditions before departure."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {advisories.map((adv) => {
              const stamp = adv.lastUpdated || adv.updatedAt;
              return (
                <article
                  key={adv.id}
                  className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 space-y-2.5 flex flex-col justify-between"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[var(--dds-ink-primary)]">{adv.location}</h3>
                      <StatusBadge
                        status={adv.isVerified === false ? 'UNKNOWN' : adv.status}
                        label={adv.isVerified === false ? 'Unverified' : adv.status}
                        tone={adv.isVerified === false ? 'neutral' : isSeverityTone(adv.severity || adv.status)}
                      />
                    </div>
                    <p className="text-xs text-[var(--dds-ink-secondary)] leading-relaxed">{adv.message}</p>
                    {adv.recommendedAction && (
                      <p className="text-xs text-[var(--dds-ink-muted)] bg-[var(--dds-bg-subtle)] rounded-xl p-2.5">
                        <strong className="text-[var(--dds-ink-primary)]">Guidance:</strong> {adv.recommendedAction}
                      </p>
                    )}
                  </div>
                  <div className="pt-2 border-t dds-hairline flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[var(--dds-ink-muted)]">
                    <span>{adv.source || 'Source not listed'}</span>
                    {stamp && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" />
                        {new Date(stamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )
      )}

      {/* Admin / Operations Affected Bookings */}
      {isStaffView && impacts && impacts.length > 0 && (
        <section className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] overflow-hidden">
          <div className="px-4 py-3 border-b dds-hairline bg-[var(--dds-bg-subtle)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[var(--dds-status-warning)]" aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[var(--dds-ink-primary)]">
              Affected bookings &amp; recovery proposals ({impacts.length})
            </h3>
          </div>
          <ul className="divide-y divide-[var(--dds-border-subtle)]">
            {impacts.map((imp) => (
              <li key={imp.id} className="p-4 space-y-3 text-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[var(--dds-ink-primary)]">{imp.affectedDestination}</p>
                    <p className="text-[var(--dds-ink-muted)] font-mono">
                      {imp.bookingId ? `Booking ${imp.bookingId.slice(0, 10)}` : imp.inquiryId ? `Inquiry ${imp.inquiryId.slice(0, 10)}` : 'Unlinked'}
                      {imp.resolutionType ? ` · ${imp.resolutionType}` : ''}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={imp.impactLevel} label={`Impact: ${imp.impactLevel}`} tone={isSeverityTone(imp.impactLevel)} />
                    <StatusBadge status={imp.status} />
                    {imp.bookingId && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setProposalError(null);
                          setDrawerImpact(imp);
                        }}
                        className="h-8 rounded-lg dds-hairline gap-1 text-xs"
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Propose replacement</span>
                      </Button>
                    )}
                  </div>
                </div>

                {imp.proposals && imp.proposals.length > 0 && (
                  <div className="space-y-2 pl-3 border-l-2 border-[var(--dds-border-strong)]">
                    {imp.proposals.map(renderProposalCard)}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Admin: Propose Replacement Drawer */}
      <DetailDrawer
        open={Boolean(drawerImpact)}
        onOpenChange={(open) => !open && setDrawerImpact(null)}
        title="Propose replacement service"
        subtitle="Creates a 30-minute offer snapshot without consuming inventory until approved. Pricing comes strictly from the server."
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button type="button" variant="outline" onClick={() => setDrawerImpact(null)} className="rounded-xl dds-hairline">
              Cancel
            </Button>
            <Button
              type="submit"
              form="recovery-proposal-form"
              disabled={createProposalMutation.isPending}
              className="rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] gap-1.5"
            >
              {createProposalMutation.isPending && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>Create proposal</span>
            </Button>
          </div>
        }
      >
        <form
          id="recovery-proposal-form"
          onSubmit={(e) => {
            e.preventDefault();
            createProposalMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="rec-type">Service type</Label>
            <Select value={propEntityType} onValueChange={(v) => setPropEntityType(v as 'HOTEL' | 'CAB' | 'LISTING')}>
              <SelectTrigger id="rec-type" className="rounded-xl">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="HOTEL">Hotel / Houseboat</SelectItem>
                <SelectItem value="CAB">Cab</SelectItem>
                <SelectItem value="LISTING">Verified Listing</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="rec-item">Replacement resource ID</Label>
            <Input
              id="rec-item"
              value={propItemId}
              onChange={(e) => setPropItemId(e.target.value)}
              placeholder="Existing verified ID in booking org"
              className="rounded-xl font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label>Replacement dates (exclusive end, IST)</Label>
            <DateRangePicker
              startDate={propStartDate}
              endDate={propEndDate}
              onChange={({ startDate: s, endDate: e }) => {
                setPropStartDate(s);
                setPropEndDate(e);
              }}
              className="w-full"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="rec-qty">Quantity</Label>
              <Input id="rec-qty" type="number" min={1} value={propQty} onChange={(e) => setPropQty(e.target.value)} className="rounded-xl font-mono" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rec-pax">Party size</Label>
              <Input id="rec-pax" type="number" min={1} value={propParty} onChange={(e) => setPropParty(e.target.value)} className="rounded-xl font-mono" />
            </div>
          </div>

          {propEntityType === 'HOTEL' && (
            <div className="space-y-1.5">
              <Label htmlFor="rec-room">Room category (optional)</Label>
              <Input id="rec-room" value={propRoomCategory} onChange={(e) => setPropRoomCategory(e.target.value)} placeholder="e.g. Standard" className="rounded-xl" />
            </div>
          )}

          {propEntityType === 'LISTING' && (
            <div className="space-y-1.5">
              <Label htmlFor="rec-slot">Slot start (optional, single-day HH:mm)</Label>
              <Input id="rec-slot" type="time" value={propSlotStart} onChange={(e) => setPropSlotStart(e.target.value)} className="rounded-xl font-mono" />
            </div>
          )}
        </form>
      </DetailDrawer>

      {/* Admin: Complete CAB Recovery Drawer */}
      <DetailDrawer
        open={Boolean(completeTarget)}
        onOpenChange={(open) => !open && setCompleteTarget(null)}
        title="Complete cab recovery"
        subtitle="Provide confirmed pickup and drop points to dispatch the replacement vehicle."
        footer={
          <div className="flex items-center justify-end gap-2 w-full">
            <Button type="button" variant="outline" onClick={() => setCompleteTarget(null)}>Cancel</Button>
            <Button
              type="submit"
              form="complete-cab-recovery-form"
              disabled={completeMutation.isPending}
              className="bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]"
            >
              {completeMutation.isPending && <Loader2 className="w-4 h-4 animate-spin mr-1.5" aria-hidden="true" />}
              Complete recovery
            </Button>
          </div>
        }
      >
        <form
          id="complete-cab-recovery-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!completeTarget) return;
            completeMutation.mutate({
              impactId: completeTarget.impactId,
              proposalId: completeTarget.id,
              pickup: pickupInput.trim() || undefined,
              drop: dropInput.trim() || undefined,
            });
          }}
          className="space-y-4"
        >
          <div className="space-y-1.5">
            <Label htmlFor="rec-pickup">Pickup location</Label>
            <Input id="rec-pickup" value={pickupInput} onChange={(e) => setPickupInput(e.target.value)} placeholder="e.g. Srinagar International Airport" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rec-drop">Drop location</Label>
            <Input id="rec-drop" value={dropInput} onChange={(e) => setDropInput(e.target.value)} placeholder="e.g. Dal Lake Boulevard" required />
          </div>
        </form>
      </DetailDrawer>
    </div>
  );
};
