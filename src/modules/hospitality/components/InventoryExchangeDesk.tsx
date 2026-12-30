import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Smartphone, Ban, Lock, Layers, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { hospitalityApi } from '@/lib/hospitalityApi';
import { isHospitalityReadOnly } from '@/lib/rbac';
import { MetricCard } from '@/components/dds/MetricCard';
import {
  BulkEditDrawer,
  InventoryCalendarGrid,
  QuickUpdatePanel,
  addDaysIso,
  buildDateWindow,
  getIstTodayIso,
  normalizeDateKey,
  useSaveAllotmentMutation,
  useSupplyAllotmentsQuery,
  type InventoryAllotmentRecord,
  type InventoryResourceRow,
  type SaveAllotmentPayload,
} from '@/modules/inventory';
import type { HotelRecord, RoomCategoryRecord } from '../types/hospitality';
import { cn } from '@/lib/utils';

interface InventoryExchangeDeskProps {
  selectedHotelId?: string;
  hotels?: HotelRecord[];
  activeRole?: string | null;
  connectionStatus?: 'connected' | 'reconnecting' | 'disconnected';
  lastEventAt?: string | null;
}

export const InventoryExchangeDesk: React.FC<InventoryExchangeDeskProps> = ({
  selectedHotelId = 'ALL',
  hotels = [],
  activeRole,
  connectionStatus = 'disconnected',
  lastEventAt = null,
}) => {
  const readOnly = isHospitalityReadOnly(activeRole);
  const [viewMode, setViewMode] = useState<'calendar' | 'quick'>('calendar');
  const [startDate, setStartDate] = useState(() => getIstTodayIso());
  const [dayCount, setDayCount] = useState<7 | 14 | 30>(14);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerInitial, setDrawerInitial] = useState<{
    resource?: InventoryResourceRow | null;
    date?: string | null;
    record?: InventoryAllotmentRecord | null;
  }>({});

  const scopeHotelId = selectedHotelId && selectedHotelId !== 'ALL' ? selectedHotelId : undefined;
  const hotelMap = useMemo(() => new Map(hotels.map((h) => [h.id, h])), [hotels]);
  const windowEndExclusive = useMemo(() => addDaysIso(startDate, dayCount), [startDate, dayCount]);

  const categoriesQuery = useQuery({
    queryKey: ['hospitality', 'categories', selectedHotelId || 'ALL'],
    queryFn: () => hospitalityApi.getCategories(selectedHotelId || 'ALL'),
    staleTime: 60_000,
  });

  const allotmentsQuery = useSupplyAllotmentsQuery(
    { entityType: 'HOTEL', itemId: scopeHotelId, startDate, endDate: windowEndExclusive },
    { authContext: 'hospitality' }
  );

  const saveMutation = useSaveAllotmentMutation({
    authContext: 'hospitality',
    scope: { entityType: 'HOTEL', itemId: scopeHotelId, startDate, endDate: windowEndExclusive },
    onConflict: (err) => {
      setConflictMessage(err.message || 'Another user modified this inventory before your change saved.');
    },
  });

  const resources = useMemo<InventoryResourceRow[]>(() => {
    const cats: RoomCategoryRecord[] = Array.isArray(categoriesQuery.data) ? categoriesQuery.data : [];
    if (cats.length > 0) {
      return cats.map((cat) => {
        const hotel = hotelMap.get(cat.hotelId);
        return {
          rowKey: `HOTEL:${cat.hotelId}:${cat.name}`,
          entityType: 'HOTEL' as const,
          itemId: cat.hotelId,
          roomCategory: cat.name,
          title: cat.name,
          subtitle: hotel ? `${hotel.name} · ${hotel.location}` : cat.hotelId,
          defaultRate: cat.basePrice,
          maxOccupancy: cat.maxOccupancy ?? cat.capacity ?? null,
        };
      });
    }
    // Fallback strictly to real properties in the directory if no room categories exist yet
    const filteredHotels = scopeHotelId ? hotels.filter((h) => h.id === scopeHotelId) : hotels;
    return filteredHotels.map((h) => ({
      rowKey: `HOTEL:${h.id}:STANDARD`,
      entityType: 'HOTEL' as const,
      itemId: h.id,
      roomCategory: 'Standard',
      title: h.name,
      subtitle: h.location,
      defaultRate: h.pricePerNight,
    }));
  }, [categoriesQuery.data, hotelMap, hotels, scopeHotelId]);

  const allotments = useMemo(() => allotmentsQuery.data || [], [allotmentsQuery.data]);
  const dates = useMemo(() => buildDateWindow(startDate, dayCount), [startDate, dayCount]);

  const summary = useMemo(() => {
    const dateSet = new Set(dates);
    const inWindow = allotments.filter((a) => dateSet.has(normalizeDateKey(a.allotmentDate)));
    return {
      configuredCells: inWindow.length,
      blockedCells: inWindow.filter((a) => a.isBlocked).length,
      totalHeld: inWindow.reduce((acc, a) => acc + Math.max(0, Number(a.heldUnits || 0)), 0),
      totalBooked: inWindow.reduce((acc, a) => acc + Math.max(0, Number(a.bookedUnits || 0)), 0),
    };
  }, [allotments, dates]);

  const handleSavePayload = async (payload: SaveAllotmentPayload) => {
    setConflictMessage(null);
    await saveMutation.mutateAsync(payload);
    toast.success(`Saved allotment for ${payload.startDate}${payload.endDate !== payload.startDate ? ` – ${payload.endDate}` : ''}`);
  };

  const handleRefresh = () => {
    setConflictMessage(null);
    void categoriesQuery.refetch();
    void allotmentsQuery.refetch();
  };

  const syncedIso = allotmentsQuery.dataUpdatedAt
    ? new Date(allotmentsQuery.dataUpdatedAt).toISOString()
    : lastEventAt;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl sm:text-2xl font-semibold text-[var(--dds-ink-primary)]">
            Inventory Exchange &amp; Availability Matrix
          </h2>
          <p className="text-xs text-[var(--dds-ink-muted)] mt-0.5">
            <strong>Date-scoped allotment inventory</strong> (independent of physical room status) — editable allotments, net/retail rates, occupancy limits, blockouts &amp; 409 conflict recovery.{' '}
            {connectionStatus === 'connected'
              ? 'Realtime updates active.'
              : connectionStatus === 'reconnecting'
                ? 'Reconnecting to live stream — manual refresh available.'
                : 'Live stream disconnected — use Refresh to verify latest counts.'}
          </p>
        </div>

        {!readOnly && (
          <div role="tablist" aria-label="Inventory view mode" className="inline-flex rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-1 w-fit">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'calendar'}
              onClick={() => setViewMode('calendar')}
              className={cn(
                'min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 dds-transition-fast dds-focus-ring',
                viewMode === 'calendar'
                  ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                  : 'text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]'
              )}
            >
              <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Calendar</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'quick'}
              onClick={() => setViewMode('quick')}
              className={cn(
                'min-h-[36px] px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 dds-transition-fast dds-focus-ring',
                viewMode === 'quick'
                  ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                  : 'text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]'
              )}
            >
              <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Quick Update</span>
            </button>
          </div>
        )}
      </div>

      {/* Real server-derived KPIs (zero fabricated numbers) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          label="Tracked categories"
          value={resources.length}
          subtitle={scopeHotelId ? 'Selected property' : 'Across portfolio'}
          icon={Layers}
          tone="brand"
          loading={categoriesQuery.isLoading}
        />
        <MetricCard
          label="Allotment days set"
          value={summary.configuredCells}
          subtitle={`Within ${dayCount}-day window`}
          icon={CheckCircle2}
          tone="success"
          loading={allotmentsQuery.isLoading}
        />
        <MetricCard
          label="Units held / booked"
          value={`${summary.totalHeld} / ${summary.totalBooked}`}
          subtitle="Active holds vs confirmed"
          icon={Lock}
          tone="warning"
          loading={allotmentsQuery.isLoading}
        />
        <MetricCard
          label="Blocked days"
          value={summary.blockedCells}
          subtitle="Closed in current window"
          icon={Ban}
          tone={summary.blockedCells > 0 ? 'danger' : 'default'}
          loading={allotmentsQuery.isLoading}
        />
      </div>

      {viewMode === 'quick' && !readOnly ? (
        <QuickUpdatePanel
          resources={resources}
          allotments={allotments}
          onSave={handleSavePayload}
          isLoading={categoriesQuery.isLoading || allotmentsQuery.isLoading}
          onRefresh={handleRefresh}
        />
      ) : (
        <InventoryCalendarGrid
          resources={resources}
          allotments={allotments}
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
          isLoading={categoriesQuery.isLoading || allotmentsQuery.isLoading}
          isRefreshing={allotmentsQuery.isFetching || categoriesQuery.isFetching}
          error={
            allotmentsQuery.error instanceof Error
              ? allotmentsQuery.error.message
              : categoriesQuery.error instanceof Error
                ? categoriesQuery.error.message
                : null
          }
          conflictMessage={conflictMessage}
          lastSyncedAt={syncedIso}
          readOnly={readOnly}
        />
      )}

      <BulkEditDrawer
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        resources={resources}
        initialResource={drawerInitial.resource}
        initialDate={drawerInitial.date}
        initialRecord={drawerInitial.record}
        onSubmit={handleSavePayload}
      />
    </div>
  );
};
