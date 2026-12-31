import React, { useEffect, useState } from 'react';
import {
  Check,
  Lock,
  MapPin,
  Search,
  RefreshCw,
  Package,
} from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { DateRangePicker } from '@/components/dds/DateRangePicker';
import { LoadingSkeleton } from '@/components/dds/LoadingSkeleton';
import { ErrorState } from '@/components/dds/ErrorState';
import { EmptyState } from '@/components/dds/EmptyState';
import { ResilientImage } from '@/components/dds/ResilientImage';
import { AvailabilityBadge, HoldCountdown } from '@/components/inventory/AvailabilityBadge';
import { TripCostCalculator } from '@/modules/calculator/TripCostCalculator';
import {
  getIstTodayIso,
  getIstTomorrowIso,
  useAgentSupplyQuery,
  useHoldRateMutation,
  useReleaseHoldMutation,
  type InventoryEntityType,
} from '@/modules/inventory';
import { type AgentSupplyItem, type AgentSupplyHold, getErrMsg } from '../lib/agentApi';
import { formatInr, formatIstTime } from '../lib/crmStages';

interface B2BInventoryBrowserProps {
  refreshTrigger?: number;
  onHoldsChanged?: (holds: AgentSupplyHold[]) => void;
  /** Only approved B2B agency accounts may query `/agents/supply` or place rate holds. */
  canManageSupply?: boolean;
}

export const B2BInventoryBrowser: React.FC<B2BInventoryBrowserProps> = ({
  refreshTrigger = 0,
  onHoldsChanged,
  canManageSupply = true,
}) => {
  const { token } = useAuth();
  const [filter, setFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [holdStartDate, setHoldStartDate] = useState(() => getIstTodayIso());
  const [holdEndDate, setHoldEndDate] = useState(() => getIstTomorrowIso());
  const [conflictBanner, setConflictBanner] = useState<string | null>(null);
  const [activeItemId, setActiveItemId] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 200);
    return () => window.clearTimeout(t);
  }, [search]);

  const validDateRange = Boolean(holdStartDate && holdEndDate && holdEndDate > holdStartDate);

  const supplyQuery = useAgentSupplyQuery(
    {
      category: filter,
      search: debouncedSearch,
      startDate: validDateRange ? holdStartDate : undefined,
      endDate: validDateRange ? holdEndDate : undefined,
      quantityHeld: 1,
    },
    token,
    canManageSupply
  );

  const holdMutation = useHoldRateMutation(token);
  const releaseMutation = useReleaseHoldMutation(token);

  useEffect(() => {
    if (canManageSupply && refreshTrigger > 0) {
      void supplyQuery.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTrigger, canManageSupply]);

  if (!canManageSupply) {
    return (
      <div className="ws-card p-6">
        <EmptyState
          icon={<Lock className="w-5 h-5" aria-hidden="true" />}
          title="Approved agency workspace required"
          description="Live wholesale net rates and inventory holds are scoped to approved B2B travel agencies. Staff accounts can inspect CRM leads, stats, and storefront packages without placing agency holds."
        />
      </div>
    );
  }

  const items: AgentSupplyItem[] = supplyQuery.data?.items || [];
  const activeHolds: AgentSupplyHold[] = supplyQuery.data?.activeHolds || [];
  const commissionPct = supplyQuery.data?.commissionPct ?? null;
  const checkedAt = supplyQuery.data?.checkedAt || null;
  const loading = supplyQuery.isLoading;
  const refreshing = supplyQuery.isFetching && !supplyQuery.isLoading;
  const error = supplyQuery.error ? getErrMsg(supplyQuery.error, 'Failed to load wholesale database inventory') : null;

  const handleLockRate = async (item: AgentSupplyItem) => {
    setConflictBanner(null);
    setActiveItemId(item.id);
    const requestKey = `hold-${item.id}-${holdStartDate || 'flex'}-${holdEndDate || 'flex'}-${Date.now().toString(36)}`;
    try {
      const res = await holdMutation.mutateAsync({
        itemId: item.id,
        category: item.category,
        title: item.title,
        netRate: item.netRate,
        startDate: holdStartDate || undefined,
        endDate: validDateRange ? holdEndDate : undefined,
        quantityHeld: 1,
        requestKey,
      });
      if (Array.isArray(res?.activeHolds)) onHoldsChanged?.(res.activeHolds);
      const expiryLabel = res.hold.expiresAt ? `until ${formatIstTime(res.hold.expiresAt)}` : '';
      toast.success(`B2B rate hold created (${res.hold.id})`, {
        description: `${item.title} held at ${formatInr(item.netRate)}${expiryLabel ? ` ${expiryLabel}` : ''}.`,
      });
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      const msg = getErrMsg(err, 'Failed to hold B2B rate');
      if (status === 409) {
        setConflictBanner(`${item.title}: ${msg} Showing refreshed availability.`);
      }
      toast.error(msg);
    } finally {
      setActiveItemId(null);
    }
  };

  const handleReleaseHold = async (hold: AgentSupplyHold) => {
    setConflictBanner(null);
    setActiveItemId(hold.itemId);
    try {
      const res = await releaseMutation.mutateAsync(hold.id);
      if (Array.isArray(res?.activeHolds)) onHoldsChanged?.(res.activeHolds);
      toast.success(`Rate hold ${hold.id} released.`);
    } catch (err: unknown) {
      toast.error(getErrMsg(err, 'Failed to release rate hold'));
    } finally {
      setActiveItemId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="ws-card p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ws-ink-muted)]" aria-hidden="true" />
            <Input
              type="search"
              placeholder="Search hotels, houseboats, cabs, packages…"
              aria-label="Search wholesale inventory"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-10 rounded-xl bg-[var(--ws-bg)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <DateRangePicker
              startDate={holdStartDate}
              endDate={holdEndDate}
              ariaLabel="Select travel dates for availability"
              onChange={({ startDate, endDate }) => {
                setHoldStartDate(startDate);
                setHoldEndDate(endDate);
              }}
            />
            <Button
              size="icon"
              variant="outline"
              aria-label="Refresh wholesale inventory"
              onClick={() => void supplyQuery.refetch()}
              disabled={refreshing}
              className="rounded-xl h-10 w-10 shrink-0"
            >
              <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Filter by inventory category">
          {['ALL', 'HOTEL', 'HOUSEBOAT', 'CAB', 'PACKAGE'].map((cat) => (
            <Button
              key={cat}
              size="sm"
              aria-pressed={filter === cat}
              variant={filter === cat ? 'default' : 'outline'}
              onClick={() => setFilter(cat)}
              className="rounded-lg text-xs font-semibold shrink-0 h-8"
            >
              {cat === 'ALL' ? 'All Inventory' : cat === 'CAB' ? 'Fleets & Cabs' : `${cat.charAt(0)}${cat.slice(1).toLowerCase()}s`}
            </Button>
          ))}
          <span className="ml-auto text-[11px] font-mono text-[var(--ws-ink-muted)] shrink-0 pl-2">
            {checkedAt ? `Checked ${formatIstTime(checkedAt)}` : 'Select dates for live capacity'}
          </span>
        </div>
      </div>

      {conflictBanner && (
        <ErrorState
          kind="conflict"
          compact
          title="Inventory changed during hold request"
          message={conflictBanner}
          onRetry={() => {
            setConflictBanner(null);
            void supplyQuery.refetch();
          }}
          retryLabel="Refresh availability"
        />
      )}

      {error && (
        <ErrorState
          compact
          title="Could not load wholesale inventory"
          message={error}
          onRetry={() => void supplyQuery.refetch()}
          retrying={refreshing}
        />
      )}

      {loading ? (
        <LoadingSkeleton variant="cards" rows={6} label="Loading wholesale inventory…" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<Package className="w-5 h-5" aria-hidden="true" />}
          title="No matching wholesale inventory"
          description={
            commissionPct !== null
              ? `Active properties, cabs, and packages appear here at your ${commissionPct}% contract terms once published in Operations.`
              : 'Active properties, cabs, and packages appear here once published in Operations.'
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((item) => {
            const margin = Math.max(0, item.retailRate - item.netRate);
            const marginPct = item.netRate > 0 ? Math.round((margin / item.netRate) * 100) : 0;
            const held = activeHolds.find((h) => h.itemId === item.id);
            const busy = activeItemId === item.id;
            const unavailableForDates =
              validDateRange &&
              (item.availabilityStatus === 'SOLD_OUT' || item.availabilityStatus === 'BLOCKED');

            return (
              <Card
                key={item.id}
                className="rounded-2xl border dds-hairline bg-[var(--ws-surface)] overflow-hidden hover:shadow-[var(--ws-shadow-card)] transition-all duration-150 flex flex-col justify-between"
              >
                <div className="relative aspect-[4/3] bg-[var(--ws-surface-soft)]">
                  <ResilientImage
                    src={item.image || ''}
                    alt={item.title}
                    category={item.category}
                    optimizeWidth={640}
                    placeholderLabel={item.category}
                  />
                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                    <Badge className="bg-[#0B332B]/85 text-[#FAF9F6] border-none text-[10px] font-semibold uppercase tracking-wider">
                      {item.category}
                    </Badge>
                  </div>
                  <div className="absolute top-2.5 right-2.5">
                    <AvailabilityBadge
                      status={item.availabilityStatus || 'ON_REQUEST'}
                      availableUnits={item.availableUnits ?? null}
                      hasSelectedDates={validDateRange}
                      updatedAt={item.lastVerifiedAt ?? null}
                      compact
                    />
                  </div>
                </div>

                <CardContent className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-2.5">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-semibold text-[15px] text-[var(--ws-ink)] line-clamp-1">{item.title}</h4>
                        {marginPct > 0 && (
                          <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#E5F3EB] text-[#14532D] shrink-0 ws-num">
                            +{marginPct}%
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--ws-ink-muted)] flex items-center gap-1 mt-0.5">
                        <MapPin className="w-3.5 h-3.5 text-[var(--ws-gold-ink)] shrink-0" aria-hidden="true" />
                        <span className="truncate">{item.location}</span>
                      </p>
                    </div>

                    <div className="p-3 bg-[var(--ws-surface-soft)] rounded-xl space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <div>
                          <span className="text-[10px] uppercase tracking-wider text-[var(--ws-ink-muted)] font-semibold">
                            Agent Net
                          </span>
                          <p className="text-lg font-semibold font-mono ws-num text-[var(--ws-accent-ink)]">
                            {formatInr(item.netRate, { unpricedLabel: 'Rate missing' })}
                          </p>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] uppercase tracking-wider text-[var(--ws-ink-muted)] font-semibold">
                            Retail Ref
                          </span>
                          <p className="text-xs font-medium font-mono ws-num text-[var(--ws-ink-muted)]">
                            {formatInr(item.retailRate, { unpricedLabel: 'Unpriced' })}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)] pt-0.5 gap-2">
                        <span>
                          {item.pricingSource === 'RETAIL_FALLBACK'
                            ? 'Retail ref (no net tariff)'
                            : item.unit}
                        </span>
                        <span className="shrink-0">
                          {item.lastVerifiedAt ? `Verified ${formatIstTime(item.lastVerifiedAt)}` : 'Unverified rate'}
                        </span>
                      </div>
                    </div>

                    {item.features.length > 0 && (
                      <ul className="space-y-1 text-[var(--ws-ink-muted)] text-[11px]">
                        {item.features.slice(0, 3).map((f, idx) => (
                          <li key={idx} className="flex items-center gap-1.5">
                            <Check className="w-3 h-3 text-[var(--ws-ok-ink)] shrink-0" aria-hidden="true" />
                            <span className="truncate">{f}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {held ? (
                    <div className="space-y-2 pt-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-2.5 py-2 ws-badge-amber">
                        <span className="text-[11px] font-mono font-semibold truncate flex items-center gap-1">
                          <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                          Held ({held.id.slice(0, 12)})
                        </span>
                        <HoldCountdown
                          expiresAt={held.expiresAt}
                          prefix="Left:"
                          onExpire={() => void supplyQuery.refetch()}
                        />
                      </div>
                      <Button
                        type="button"
                        onClick={() => void handleReleaseHold(held)}
                        disabled={busy}
                        variant="outline"
                        className="w-full rounded-xl text-xs font-semibold min-h-[40px]"
                      >
                        {busy ? 'Releasing…' : 'Release Hold'}
                      </Button>
                    </div>
                  ) : (
                    <Button
                      type="button"
                      onClick={() => void handleLockRate(item)}
                      disabled={busy || unavailableForDates}
                      className="w-full mt-2 rounded-xl text-xs font-semibold gap-2 min-h-[40px] bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] disabled:opacity-50"
                    >
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>
                        {busy
                          ? 'Locking rate…'
                          : unavailableForDates
                            ? item.availabilityStatus === 'BLOCKED'
                              ? 'Blocked for dates'
                              : 'Sold out for dates'
                            : 'Lock B2B Rate'}
                      </span>
                    </Button>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {items.length > 0 && (
        <TripCostCalculator
          authContext="agent"
          token={token}
          options={items.map((item) => ({
            entityType: (item.sourceType === 'HOTEL' || item.sourceType === 'CAB' || item.sourceType === 'PACKAGE'
              ? item.sourceType
              : 'LISTING') as InventoryEntityType,
            itemId: item.id,
            title: item.title,
          }))}
        />
      )}
    </div>
  );
};

export default B2BInventoryBrowser;
