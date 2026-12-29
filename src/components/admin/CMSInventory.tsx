import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, Smartphone, Layers, Lock, Ban, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { MetricCard } from '@/components/dds/MetricCard';
import { PageHeader } from '@/components/dds/PageHeader';
import { FilterToolbar } from '@/components/dds/FilterToolbar';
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
  type InventoryEntityType,
  type InventoryResourceRow,
  type SaveAllotmentPayload,
} from '@/modules/inventory';
import { cn } from '@/lib/utils';

type AdminInventoryFilter = 'ALL' | 'HOTEL' | 'CAB' | 'PACKAGE' | 'LISTING';

function getStaffToken(): string | null {
  return localStorage.getItem('teamToken') || localStorage.getItem('auth_token');
}

async function fetchAdminJson<T>(path: string): Promise<T> {
  const token = getStaffToken();
  const res = await fetch(`${API_BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Failed to fetch ${path} (${res.status})`);
  return (await res.json()) as T;
}

export const CMSInventory: React.FC = () => {
  const token = getStaffToken();
  const [entityFilter, setEntityFilter] = useState<AdminInventoryFilter>('HOTEL');
  const [search, setSearch] = useState('');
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

  const windowEndExclusive = useMemo(() => addDaysIso(startDate, dayCount), [startDate, dayCount]);

  const hotelsQuery = useQuery({
    queryKey: ['admin', 'inventory', 'hotels'],
    queryFn: () => fetchAdminJson<Array<{ id: string; name: string; location: string; pricePerNight: number }>>('/hotels?all=true'),
    enabled: entityFilter === 'ALL' || entityFilter === 'HOTEL',
    staleTime: 60_000,
  });

  const cabsQuery = useQuery({
    queryKey: ['admin', 'inventory', 'cabs'],
    queryFn: () => fetchAdminJson<Array<{ id: string; name: string; type: string; capacity: number; basePrice: number }>>('/cabs'),
    enabled: entityFilter === 'ALL' || entityFilter === 'CAB',
    staleTime: 60_000,
  });

  const packagesQuery = useQuery({
    queryKey: ['admin', 'inventory', 'packages'],
    queryFn: () => fetchAdminJson<Array<{ id: string; name: string; destination: string; price: number }>>('/packages'),
    enabled: entityFilter === 'ALL' || entityFilter === 'PACKAGE',
    staleTime: 60_000,
  });

  const listingsQuery = useQuery({
    queryKey: ['admin', 'inventory', 'listings'],
    queryFn: () =>
      fetchAdminJson<Array<{ id: string; title: string; category: string; location: string; basePrice: number; inventoryCount: number }>>(
        '/vendors/listings'
      ),
    enabled: entityFilter === 'ALL' || entityFilter === 'LISTING',
    staleTime: 60_000,
  });

  const allotmentParams = useMemo(
    () => ({
      entityType: entityFilter === 'ALL' ? undefined : entityFilter,
      startDate,
      endDate: windowEndExclusive,
    }),
    [entityFilter, startDate, windowEndExclusive]
  );

  const allotmentsQuery = useSupplyAllotmentsQuery(allotmentParams, {
    authContext: 'vendor',
    token,
    enabled: Boolean(token),
  });

  const saveMutation = useSaveAllotmentMutation({
    authContext: 'vendor',
    token,
    scope: allotmentParams,
    onConflict: (err) => {
      setConflictMessage(err.message || 'Inventory changed elsewhere before this update saved.');
    },
  });

  const resources = useMemo<InventoryResourceRow[]>(() => {
    const list: InventoryResourceRow[] = [];
    if (entityFilter === 'ALL' || entityFilter === 'HOTEL') {
      for (const h of Array.isArray(hotelsQuery.data) ? hotelsQuery.data : []) {
        list.push({
          rowKey: `HOTEL:${h.id}:STANDARD`,
          entityType: 'HOTEL',
          itemId: h.id,
          roomCategory: 'Standard',
          title: h.name,
          subtitle: `Hotel · ${h.location}`,
          defaultRate: h.pricePerNight,
        });
      }
    }
    if (entityFilter === 'ALL' || entityFilter === 'CAB') {
      for (const c of Array.isArray(cabsQuery.data) ? cabsQuery.data : []) {
        list.push({
          rowKey: `CAB:${c.id}`,
          entityType: 'CAB',
          itemId: c.id,
          title: c.name,
          subtitle: `${c.type} · ${c.capacity} seats`,
          defaultTotalUnits: 1,
          defaultRate: c.basePrice,
          maxOccupancy: c.capacity,
        });
      }
    }
    if (entityFilter === 'ALL' || entityFilter === 'PACKAGE') {
      for (const p of Array.isArray(packagesQuery.data) ? packagesQuery.data : []) {
        list.push({
          rowKey: `PACKAGE:${p.id}`,
          entityType: 'PACKAGE',
          itemId: p.id,
          title: p.name,
          subtitle: `Package · ${p.destination}`,
          defaultTotalUnits: 1,
          defaultRate: p.price,
        });
      }
    }
    if (entityFilter === 'ALL' || entityFilter === 'LISTING') {
      for (const l of Array.isArray(listingsQuery.data) ? listingsQuery.data : []) {
        list.push({
          rowKey: `LISTING:${l.id}`,
          entityType: 'LISTING' as InventoryEntityType,
          itemId: l.id,
          title: l.title,
          subtitle: `${l.category} · ${l.location}`,
          defaultTotalUnits: l.inventoryCount ?? 1,
          defaultRate: l.basePrice,
        });
      }
    }
    const q = search.trim().toLowerCase();
    return q ? list.filter((r) => r.title.toLowerCase().includes(q) || (r.subtitle || '').toLowerCase().includes(q)) : list;
  }, [entityFilter, hotelsQuery.data, cabsQuery.data, packagesQuery.data, listingsQuery.data, search]);

  const allotments = useMemo(() => allotmentsQuery.data || [], [allotmentsQuery.data]);
  const dates = useMemo(() => buildDateWindow(startDate, dayCount), [startDate, dayCount]);

  const summary = useMemo(() => {
    const dateSet = new Set(dates);
    const inWindow = allotments.filter((a) => dateSet.has(normalizeDateKey(a.allotmentDate)));
    return {
      configured: inWindow.length,
      blocked: inWindow.filter((a) => a.isBlocked).length,
      held: inWindow.reduce((sum, a) => sum + Math.max(0, Number(a.heldUnits || 0)), 0),
      booked: inWindow.reduce((sum, a) => sum + Math.max(0, Number(a.bookedUnits || 0)), 0),
    };
  }, [allotments, dates]);

  const handleSave = async (payload: SaveAllotmentPayload) => {
    setConflictMessage(null);
    await saveMutation.mutateAsync(payload);
    toast.success(`Saved allotment for ${payload.startDate}${payload.endDate !== payload.startDate ? ` – ${payload.endDate}` : ''}`);
  };

  const handleRefresh = () => {
    setConflictMessage(null);
    void allotmentsQuery.refetch();
    void hotelsQuery.refetch();
    void cabsQuery.refetch();
    void packagesQuery.refetch();
    void listingsQuery.refetch();
  };

  const catalogLoading =
    (entityFilter === 'HOTEL' && hotelsQuery.isLoading) ||
    (entityFilter === 'CAB' && cabsQuery.isLoading) ||
    (entityFilter === 'PACKAGE' && packagesQuery.isLoading) ||
    (entityFilter === 'LISTING' && listingsQuery.isLoading) ||
    (entityFilter === 'ALL' && (hotelsQuery.isLoading || cabsQuery.isLoading || packagesQuery.isLoading || listingsQuery.isLoading));

  const syncedIso = allotmentsQuery.dataUpdatedAt
    ? new Date(allotmentsQuery.dataUpdatedAt).toISOString()
    : null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Operations & Radar"
        title="Live Inventory Exchange"
        description="Centralized availability matrix across hotels, cabs, packages, and verified partner listings. Counts reflect PostgreSQL allotments with 409 conflict protection."
        actions={
          <div role="tablist" aria-label="Inventory view mode" className="inline-flex rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-1">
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
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <MetricCard
          label="Tracked assets"
          value={resources.length}
          subtitle={entityFilter === 'ALL' ? 'All supply classes' : entityFilter}
          icon={Layers}
          tone="brand"
          loading={catalogLoading}
        />
        <MetricCard
          label="Allotment days set"
          value={summary.configured}
          subtitle={`Within ${dayCount}-day window`}
          icon={CheckCircle2}
          tone="success"
          loading={allotmentsQuery.isLoading}
        />
        <MetricCard
          label="Held / booked units"
          value={`${summary.held} / ${summary.booked}`}
          subtitle="Active commitments"
          icon={Lock}
          tone="warning"
          loading={allotmentsQuery.isLoading}
        />
        <MetricCard
          label="Blocked days"
          value={summary.blocked}
          subtitle="Closed in current window"
          icon={Ban}
          tone={summary.blocked > 0 ? 'danger' : 'default'}
          loading={allotmentsQuery.isLoading}
        />
      </div>

      <FilterToolbar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Filter properties, vehicles, or listings…"
        filters={
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by entity type">
            {(['HOTEL', 'CAB', 'PACKAGE', 'LISTING', 'ALL'] as const).map((t) => (
              <button
                key={t}
                type="button"
                aria-pressed={entityFilter === t}
                onClick={() => setEntityFilter(t)}
                className={cn(
                  'h-9 px-3 rounded-xl border text-xs font-semibold dds-transition-fast dds-focus-ring',
                  entityFilter === t
                    ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                    : 'bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
                )}
              >
                {t === 'ALL' ? 'All Types' : t === 'HOTEL' ? 'Stays' : t === 'CAB' ? 'Fleet' : t === 'PACKAGE' ? 'Packages' : 'Listings'}
              </button>
            ))}
          </div>
        }
      />

      {viewMode === 'quick' ? (
        <QuickUpdatePanel
          resources={resources}
          allotments={allotments}
          onSave={handleSave}
          isLoading={catalogLoading || allotmentsQuery.isLoading}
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
          isLoading={catalogLoading || allotmentsQuery.isLoading}
          isRefreshing={allotmentsQuery.isFetching}
          error={allotmentsQuery.error instanceof Error ? allotmentsQuery.error.message : null}
          conflictMessage={conflictMessage}
          lastSyncedAt={syncedIso}
        />
      )}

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

export default CMSInventory;
