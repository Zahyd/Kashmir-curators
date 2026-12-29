import React, { useMemo, useState } from 'react';
import { CalendarDays, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import {
  BulkEditDrawer,
  InventoryCalendarGrid,
  QuickUpdatePanel,
  addDaysIso,
  getIstTodayIso,
  useSaveAllotmentMutation,
  useSupplyAllotmentsQuery,
  type InventoryAllotmentRecord,
  type InventoryEntityType,
  type InventoryResourceRow,
  type SaveAllotmentPayload,
} from '@/modules/inventory';
import { cn } from '@/lib/utils';
import { ListingSeasonalRatesManager } from './ListingSeasonalRatesManager';

export interface VendorListingSummary {
  id: string;
  title: string;
  category: string;
  location: string;
  basePrice?: number;
  inventoryCount?: number;
  isActive?: boolean;
}

interface VendorInventoryWorkspaceProps {
  listings: VendorListingSummary[];
  token?: string | null;
}

function mapVendorEntityType(category: string): InventoryEntityType {
  const c = category.toUpperCase();
  if (c === 'CAB') return 'CAB';
  if (c === 'PACKAGE') return 'PACKAGE';
  return 'LISTING';
}

export const VendorInventoryWorkspace: React.FC<VendorInventoryWorkspaceProps> = ({
  listings,
  token,
}) => {
  // Default to mobile-friendly Quick Update on smaller screens for local suppliers
  const [mode, setMode] = useState<'quick' | 'calendar'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'quick' : 'calendar'
  );
  const [startDate, setStartDate] = useState(() => getIstTodayIso());
  const [dayCount, setDayCount] = useState<7 | 14 | 30>(14);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerInitial, setDrawerInitial] = useState<{
    resource?: InventoryResourceRow | null;
    date?: string | null;
    record?: InventoryAllotmentRecord | null;
  }>({});

  const windowEndExclusive = useMemo(() => addDaysIso(startDate, dayCount), [startDate, dayCount]);

  const allotmentsQuery = useSupplyAllotmentsQuery(
    { startDate, endDate: windowEndExclusive },
    { authContext: 'vendor', token, enabled: Boolean(token) }
  );

  const saveMutation = useSaveAllotmentMutation({
    authContext: 'vendor',
    token,
    scope: { startDate, endDate: windowEndExclusive },
    onConflict: (err) => {
      setConflictMessage(err.message || 'Inventory changed on another device before your edit saved.');
    },
  });

  const resources = useMemo<InventoryResourceRow[]>(() => {
    return listings.map((listing) => ({
      rowKey: `LISTING:${listing.id}`,
      entityType: mapVendorEntityType(listing.category),
      itemId: listing.id,
      title: listing.title,
      subtitle: `${listing.category} · ${listing.location}`,
      defaultTotalUnits: listing.inventoryCount ?? 1,
      defaultRate: listing.basePrice ?? null,
    }));
  }, [listings]);

  const handleSave = async (payload: SaveAllotmentPayload) => {
    setConflictMessage(null);
    await saveMutation.mutateAsync(payload);
    toast.success(`Updated availability for ${payload.startDate}${payload.endDate !== payload.startDate ? ` – ${payload.endDate}` : ''}`);
  };

  const handleRefresh = () => {
    setConflictMessage(null);
    void allotmentsQuery.refetch();
  };

  const syncedIso = allotmentsQuery.dataUpdatedAt
    ? new Date(allotmentsQuery.dataUpdatedAt).toISOString()
    : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-xl font-bold text-[var(--dds-ink-primary)]">
            Availability Calendar &amp; Quick Update
          </h3>
          <p className="text-xs text-[var(--dds-ink-muted)] mt-0.5">
            Update today and tomorrow in seconds, or manage multi-day allotments and blockouts. All counts save directly to the inventory API.
          </p>
        </div>

        <div role="tablist" aria-label="Supplier inventory mode" className="inline-flex rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-1 w-fit">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'quick'}
            onClick={() => setMode('quick')}
            className={cn(
              'min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 dds-transition-fast dds-focus-ring',
              mode === 'quick'
                ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                : 'text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]'
            )}
          >
            <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Today &amp; Tomorrow</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'calendar'}
            onClick={() => setMode('calendar')}
            className={cn(
              'min-h-[40px] px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 dds-transition-fast dds-focus-ring',
              mode === 'calendar'
                ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                : 'text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]'
            )}
          >
            <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Full Calendar</span>
          </button>
        </div>
      </div>

      {mode === 'quick' ? (
        <QuickUpdatePanel
          resources={resources}
          allotments={allotmentsQuery.data || []}
          onSave={handleSave}
          isLoading={allotmentsQuery.isLoading}
          onRefresh={handleRefresh}
        />
      ) : (
        <InventoryCalendarGrid
          resources={resources}
          allotments={allotmentsQuery.data || []}
          startDate={startDate}
          dayCount={dayCount}
          onStartDateChange={setStartDate}
          onDayCountChange={setDayCount}
          onEditCell={(resource, isoDate, record) => {
            setDrawerInitial({ resource, date: isoDate, record });
            setDrawerOpen(true);
          }}
          onOpenBulkEdit={(resource) => {
            setDrawerInitial({ resource: resource || null, date: startDate, record: null });
            setDrawerOpen(true);
          }}
          onRefresh={handleRefresh}
          isLoading={allotmentsQuery.isLoading}
          isRefreshing={allotmentsQuery.isFetching}
          error={allotmentsQuery.error instanceof Error ? allotmentsQuery.error.message : null}
          conflictMessage={conflictMessage}
          lastSyncedAt={syncedIso}
        />
      )}

      <ListingSeasonalRatesManager listings={listings} token={token} />

      <BulkEditDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        resources={resources}
        initialResource={drawerInitial.resource}
        initialDate={drawerInitial.date}
        initialRecord={drawerInitial.record}
        onSubmit={handleSave}
      />
    </div>
  );
};
