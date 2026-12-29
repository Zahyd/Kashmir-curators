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
import { HoldCountdown } from '@/components/inventory/AvailabilityBadge';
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

interface B2BInventoryBrowserProps {
  refreshTrigger?: number;
}

export const B2BInventoryBrowser: React.FC<B2BInventoryBrowserProps> = ({ refreshTrigger = 0 }) => {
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

  const supplyQuery = useAgentSupplyQuery(
    { category: filter, search: debouncedSearch },
    token,
    true
  );

  const holdMutation = useHoldRateMutation(token);
  const releaseMutation = useReleaseHoldMutation(token);

  useEffect(() => {
    if (refreshTrigger > 0) {
      void supplyQuery.refetch();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTrigger]);

  const items: AgentSupplyItem[] = supplyQuery.data?.items || [];
  const activeHolds: AgentSupplyHold[] = supplyQuery.data?.activeHolds || [];
  const commissionPct = supplyQuery.data?.commissionPct ?? null;
  const loading = supplyQuery.isLoading;
  const refreshing = supplyQuery.isFetching && !supplyQuery.isLoading;
  const error = supplyQuery.error ? getErrMsg(supplyQuery.error, 'Failed to load wholesale database inventory') : null;

  const handleLockRate = async (item: AgentSupplyItem) => {
    setConflictBanner(null);
    setActiveItemId(item.id);
    try {
      const res = await holdMutation.mutateAsync({
        itemId: item.id,
        category: item.category,
        title: item.title,
        netRate: item.netRate,
        startDate: holdStartDate || undefined,
        endDate: holdEndDate && holdEndDate > holdStartDate ? holdEndDate : undefined,
        quantityHeld: 1,
      });
      const expiryLabel = res.hold.expiresAt
        ? `until ${new Date(res.hold.expiresAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`
        : '';
      toast.success(`B2B rate hold created (${res.hold.id})`, {
        description: `${item.title} held at ₹${item.netRate.toLocaleString('en-IN')}${expiryLabel ? ` ${expiryLabel}` : ''}.`,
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
      await releaseMutation.mutateAsync(hold.id);
      toast.success(`Rate hold ${hold.id} released.`);
    } catch (err: unknown) {
      toast.error(getErrMsg(err, 'Failed to release rate hold'));
    } finally {
      setActiveItemId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Controls */}
      <div className="flex flex-col gap-3 rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--dds-ink-muted)]" aria-hidden="true" />
            <Input
              type="search"
              placeholder="Search hotels, houseboats, cabs, packages…"
              aria-label="Search wholesale inventory"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9 h-10 rounded-xl bg-[var(--dds-bg-canvas)]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <DateRangePicker
              startDate={holdStartDate}
              endDate={holdEndDate}
              ariaLabel="Select hold travel dates"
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
              className="rounded-xl h-10 w-10 dds-hairline shrink-0"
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
              className="rounded-xl text-xs font-semibold shrink-0"
            >
              {cat === 'ALL' ? 'All Inventory' : cat === 'CAB' ? 'Fleets & Cabs' : `${cat.charAt(0)}${cat.slice(1).toLowerCase()}s`}
            </Button>
          ))}
          {activeHolds.length > 0 && (
            <span className="ml-auto text-[11px] font-mono text-[var(--dds-ink-muted)] shrink-0 pl-2">
              {activeHolds.length} active {activeHolds.length === 1 ? 'hold' : 'holds'}
            </span>
          )}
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
          retryLabel="Refresh inventory"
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
              ? `Active properties, cabs, and packages appear here at your ${commissionPct}% contract discount once published in Operations.`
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

            return (
              <Card
                key={item.id}
                className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] hover:shadow-[var(--dds-shadow-raised)] dds-transition flex flex-col justify-between"
              >
                <CardContent className="p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <Badge variant="outline" className="text-[10px] font-semibold tracking-wider uppercase">
                      {item.category}
                    </Badge>
                    {marginPct > 0 && (
                      <Badge className="bg-[var(--dds-status-success-bg)] text-[var(--dds-status-success)] border-none font-semibold text-[10px] dds-tabular">
                        +{marginPct}% margin
                      </Badge>
                    )}
                  </div>

                  <div>
                    <h4 className="font-semibold text-base text-[var(--dds-ink-primary)] line-clamp-1">{item.title}</h4>
                    <p className="text-xs text-[var(--dds-ink-muted)] flex items-center gap-1 mt-0.5">
                      <MapPin className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)] shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.location}</span>
                    </p>
                  </div>

                  <div className="p-3 bg-[var(--dds-bg-subtle)] rounded-xl space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-[var(--dds-ink-muted)] font-semibold">
                          Contract Net Rate
                        </span>
                        <p className="text-lg font-bold font-mono dds-tabular text-[var(--dds-brand-primary)]">
                          ₹{item.netRate.toLocaleString('en-IN')}
                        </p>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] uppercase tracking-wider text-[var(--dds-ink-muted)] font-semibold">
                          Retail Rack Rate
                        </span>
                        <p className="text-sm font-semibold font-mono dds-tabular line-through text-[var(--dds-ink-muted)]">
                          ₹{item.retailRate.toLocaleString('en-IN')}
                        </p>
                      </div>
                    </div>
                    <p className="text-[11px] text-[var(--dds-ink-muted)]">{item.unit}</p>
                  </div>

                  {item.features.length > 0 && (
                    <ul className="space-y-1 text-[var(--dds-ink-muted)] text-[11px]">
                      {item.features.slice(0, 4).map((f, idx) => (
                        <li key={idx} className="flex items-center gap-1.5">
                          <Check className="w-3 h-3 text-[var(--dds-status-success)] shrink-0" aria-hidden="true" />
                          <span className="truncate">{f}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  {held ? (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--dds-status-warning)]/25 bg-[var(--dds-status-warning-bg)] px-2.5 py-2">
                        <span className="text-[11px] font-mono font-semibold text-[var(--dds-status-warning)] truncate flex items-center gap-1">
                          <Lock className="w-3 h-3 shrink-0" aria-hidden="true" />
                          Held ({held.id.slice(0, 10)})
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
                      disabled={busy}
                      className="w-full rounded-xl text-xs font-semibold gap-2 min-h-[40px] bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)]"
                    >
                      <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{busy ? 'Locking rate…' : 'Lock B2B Rate'}</span>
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
