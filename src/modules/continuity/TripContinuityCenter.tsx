import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldAlert, AlertTriangle, Clock, RefreshCw, Compass, Plus, CheckCircle2, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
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
  status: string;
  expiresAt?: string | null;
  approvedAt?: string | null;
  holdExpiresAt?: string | null;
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

interface TripContinuityCenterProps {
  mode?: 'admin' | 'traveler' | 'agent';
  token?: string | null;
  className?: string;
}

function resolveStaffToken(explicit?: string | null): string | null {
  return explicit || localStorage.getItem('teamToken') || localStorage.getItem('auth_token');
}

export const TripContinuityCenter: React.FC<TripContinuityCenterProps> = ({
  mode = 'traveler',
  token,
  className,
}) => {
  const queryClient = useQueryClient();
  const isStaffView = mode === 'admin';
  const [proposalError, setProposalError] = useState<{ message: string; isConflict?: boolean } | null>(null);
  const [drawerImpact, setDrawerImpact] = useState<DisruptionImpactRow | null>(null);
  const [propEntityType, setPropEntityType] = useState<'HOTEL' | 'CAB' | 'LISTING'>('HOTEL');
  const [propItemId, setPropItemId] = useState('');
  const [propRoomCategory, setPropRoomCategory] = useState('');
  const [propSlotStart, setPropSlotStart] = useState('');
  const [propStartDate, setPropStartDate] = useState(() => getIstTodayIso());
  const [propEndDate, setPropEndDate] = useState(() => getIstTomorrowIso());
  const [propQty, setPropQty] = useState('1');
  const [propParty, setPropParty] = useState('2');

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

  // Strictly staff-only: /api/disruptions/affected-bookings returns proposals[] for trip-wide staff
  const impactsQuery = useQuery({
    queryKey: ['continuity', 'affected-bookings'],
    queryFn: async () => {
      const authToken = resolveStaffToken(token);
      const res = await fetch(`${API_BASE_URL}/disruptions/affected-bookings`, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403 || res.status === 404) return null;
      if (!res.ok) throw new Error(`Unable to load affected bookings (${res.status})`);
      const data = await res.json();
      return (Array.isArray(data) ? data : data?.impacts || []) as DisruptionImpactRow[];
    },
    enabled: isStaffView,
    staleTime: 30_000,
    retry: 1,
  });

  const createProposalMutation = useMutation({
    mutationFn: async () => {
      if (!drawerImpact) throw new Error('No disruption impact selected.');
      if (!propItemId.trim()) throw new Error('Enter the replacement asset ID.');
      const authToken = resolveStaffToken(token);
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

      const res = await fetch(`${API_BASE_URL}/disruptions/${encodeURIComponent(drawerImpact.id)}/proposals`, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(json?.error || `Failed to create proposal (${res.status})`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return json as { proposal: RecoveryProposalView };
    },
    onSuccess: () => {
      setProposalError(null);
      setDrawerImpact(null);
      setPropItemId('');
      setPropRoomCategory('');
      setPropSlotStart('');
      toast.success('Replacement proposal saved (no units held until approved).');
      void queryClient.invalidateQueries({ queryKey: ['continuity', 'affected-bookings'] });
    },
    onError: (err: Error & { status?: number }) => {
      setProposalError({ message: err.message, isConflict: err.status === 409 });
    },
  });

  const approveMutation = useMutation({
    mutationFn: async ({ impactId, proposalId }: { impactId: string; proposalId: string }) => {
      const authToken = resolveStaffToken(token);
      const res = await fetch(
        `${API_BASE_URL}/disruptions/${encodeURIComponent(impactId)}/proposals/${encodeURIComponent(proposalId)}/approve`,
        {
          method: 'POST',
          cache: 'no-store',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify({}),
        }
      );
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(json?.error || `Approval failed (${res.status})`) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }
      return json as { proposal: RecoveryProposalView };
    },
    onSuccess: () => {
      setProposalError(null);
      toast.success('Proposal approved — temporary replacement hold acquired.');
      void queryClient.invalidateQueries({ queryKey: ['continuity', 'affected-bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory', 'allotments'] });
    },
    onError: (err: Error & { status?: number }) => {
      setProposalError({ message: err.message, isConflict: err.status === 409 });
      if (err.status === 409) {
        void queryClient.invalidateQueries({ queryKey: ['continuity', 'affected-bookings'] });
      }
    },
  });

  const advisories = advisoriesQuery.data || [];
  const impacts = impactsQuery.data;

  const isSeverityTone = (sev: string) => {
    const s = sev.toUpperCase();
    if (s.includes('CRITICAL') || s.includes('SEVERE') || s === 'CLOSED') return 'danger' as const;
    if (s.includes('WARN') || s === 'CAUTION' || s === 'RESTRICTED') return 'warning' as const;
    if (s === 'OPEN') return 'success' as const;
    return 'neutral' as const;
  };

  return (
    <div className={cn('space-y-5', className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="dds-font-display text-xl sm:text-2xl font-bold text-[var(--dds-ink-primary)] flex items-center gap-2">
            <ShieldAlert className="w-5 h-5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
            <span>Trip Continuity &amp; Disruption Advisory Center</span>
          </h2>
          <p className="text-xs text-[var(--dds-ink-muted)] mt-0.5 max-w-2xl">
            Verified road, weather, and destination advisories plus active booking impacts. Routes without a verified update are never marked safe.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            void advisoriesQuery.refetch();
            if (isStaffView) void impactsQuery.refetch();
          }}
          className="h-9 px-3 rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] text-xs font-semibold inline-flex items-center gap-1.5 dds-focus-ring hover:bg-[var(--dds-bg-subtle)]"
        >
          <RefreshCw className={cn('w-3.5 h-3.5', (advisoriesQuery.isFetching || impactsQuery.isFetching) && 'animate-spin')} aria-hidden="true" />
          <span>Refresh advisories</span>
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
            if (isStaffView) void impactsQuery.refetch();
          }}
          retryLabel="Reload impacts"
        />
      )}

      {advisoriesQuery.isLoading ? (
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
                      {new Date(stamp).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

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
                    {imp.proposals.map((prop) => (
                      <div
                        key={prop.id}
                        className="rounded-xl border dds-hairline bg-[var(--dds-bg-canvas)] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono font-semibold text-[var(--dds-ink-primary)]">
                              {prop.entityType}: {prop.itemId.slice(0, 10)}
                            </span>
                            <StatusBadge
                              status={prop.status}
                              label={prop.status === 'APPROVED' ? 'Temporary hold acquired' : prop.status}
                              tone={prop.status === 'APPROVED' ? 'warning' : prop.status === 'EXPIRED' ? 'danger' : 'info'}
                            />
                            {prop.status !== 'APPROVED' && prop.expiresAt && (
                              <HoldCountdown
                                expiresAt={prop.expiresAt}
                                prefix="Offer ends"
                                expiredLabel="Offer expired"
                              />
                            )}
                            {prop.status === 'APPROVED' && prop.holdExpiresAt && (
                              <HoldCountdown
                                expiresAt={prop.holdExpiresAt}
                                prefix="Hold left"
                                expiredLabel="Hold expired"
                              />
                            )}
                          </div>
                          <p className="text-[11px] font-mono text-[var(--dds-ink-muted)] dds-tabular">
                            {prop.startDate} – {prop.endDate} · {prop.quantity} unit(s) · {prop.partySize} pax · ₹
                            {(prop.priceSnapshot.totalPaise / 100).toLocaleString('en-IN')} ({prop.priceSnapshot.currency})
                          </p>
                        </div>

                        {prop.status === 'PENDING' && (
                          <Button
                            type="button"
                            size="sm"
                            disabled={approveMutation.isPending}
                            onClick={() => approveMutation.mutate({ impactId: imp.id, proposalId: prop.id })}
                            className="h-8 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs gap-1 shrink-0"
                          >
                            {approveMutation.isPending ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                            <span>Approve &amp; hold</span>
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {!isStaffView && (
        <div className="rounded-2xl border dds-hairline bg-[var(--dds-bg-subtle)] p-4 text-xs text-[var(--dds-ink-muted)]">
          <strong className="text-[var(--dds-ink-primary)]">Recovery proposal inbox:</strong>{' '}
          Self-service traveller/agent proposal delivery is not enabled yet. Contact operations if your booking is impacted by an active advisory.
        </div>
      )}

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
    </div>
  );
};
