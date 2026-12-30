import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, List, Plus, RefreshCw, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations } from '@/lib/rbac';
import { SectionErrorBanner, SectionFreshness, HospStatusPill } from './shared/OperationalPrimitives';
import { ReservationCalendarBoard } from './reservations/ReservationCalendarBoard';
import { MultiStepBookingModal } from './reservations/MultiStepBookingModal';
import { ReservationDetailDrawer } from './reservations/ReservationDetailDrawer';
import { formatIstDate, getIstTodayIso } from '../utils/istDate';
import { formatInr, getConfirmationStageLabel, getReservationStatusTone } from '../utils/hospitalityFormatters';
import type { HotelRecord, HotelRoomRecord, ReservationRecord } from '../types/hospitality';

export interface ReservationsWorkspaceProps {
  selectedHotelId: string;
  hotels: HotelRecord[];
  activeRole?: string | null;
  operationalDate?: string;
  refreshSignal?: number;
  onRefreshParent?: () => void;
  onNavigateTab?: (tab: string) => void;
}

export const ReservationsWorkspace: React.FC<ReservationsWorkspaceProps> = ({
  selectedHotelId,
  hotels,
  activeRole,
  operationalDate,
  refreshSignal = 0,
  onRefreshParent,
  onNavigateTab,
}) => {
  const canMutate = canManageHospitalityOperations(activeRole);
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [rooms, setRooms] = useState<HotelRoomRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [createOpen, setCreateOpen] = useState(false);
  const [selectedReservation, setSelectedReservation] = useState<ReservationRecord | null>(null);
  const [calendarStart, setCalendarStart] = useState(operationalDate || getIstTodayIso());
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (operationalDate) setCalendarStart(operationalDate);
  }, [operationalDate]);

  const loadData = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++requestSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      const [resList, roomList] = await Promise.all([
        hospitalityApi.getReservations({ hotelId: selectedHotelId }, controller.signal),
        hospitalityApi.getRooms(selectedHotelId, controller.signal),
      ]);
      if (seq !== requestSeqRef.current) return;
      setReservations(Array.isArray(resList) ? resList : []);
      setRooms(Array.isArray(roomList) ? roomList : []);
      setSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== requestSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Unable to load reservations.');
    } finally {
      if (seq === requestSeqRef.current) setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadData();
    return () => abortRef.current?.abort();
  }, [loadData, refreshSignal]);

  const filteredList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return reservations.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (!q) return true;
      return [r.guestName, r.bookingReference, r.hotelConfirmationNumber, r.roomType, r.guestPhone, r.hotel?.name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [reservations, search, statusFilter]);

  return (
    <div className="space-y-5">
      {error && (
        <SectionErrorBanner
          message={error}
          onRetry={loadData}
          preservedData={reservations.length > 0}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="ws-display text-xl font-semibold tracking-tight text-[var(--ws-ink)]">
            Reservations &amp; Room Timeline
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs sm:text-sm text-[var(--ws-ink-muted)]">
              Multi-day room assignments, hold expiry tracking, and multi-step booking creation.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Reservations view" className="inline-flex rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-0.5">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'calendar'}
              onClick={() => setViewMode('calendar')}
              className={cn(
                'h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors',
                viewMode === 'calendar'
                  ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]'
                  : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
              )}
            >
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /> Calendar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'list'}
              onClick={() => setViewMode('list')}
              className={cn(
                'h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors',
                viewMode === 'list'
                  ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]'
                  : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
              )}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" /> List ({reservations.length})
            </button>
          </div>

          <Button size="sm" variant="outline" onClick={loadData} className="h-9 rounded-xl gap-1.5 text-xs">
            <RefreshCw className={cn('h-3.5 w-3.5', isLoading && 'animate-spin')} aria-hidden="true" /> Sync
          </Button>

          {canMutate && (
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              className="h-9 rounded-xl gap-1.5 text-xs font-semibold bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> New Reservation
            </Button>
          )}
        </div>
      </div>

      {viewMode === 'calendar' ? (
        <ReservationCalendarBoard
          rooms={rooms}
          reservations={reservations}
          canMutate={canMutate}
          startDate={calendarStart}
          onStartDateChange={setCalendarStart}
          onSelectReservation={(res) => setSelectedReservation(res)}
          onOpenInventoryCalendar={() => onNavigateTab?.('inventory')}
          onReassigned={async () => {
            await loadData();
            onRefreshParent?.();
          }}
        />
      ) : (
        <div className="space-y-3">
          <div className="hosp-panel p-3.5 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ws-ink-muted)]" aria-hidden="true" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search guest, reference, CRS #, room category…"
                className="pl-8 h-9 rounded-xl text-xs"
              />
            </div>
            <select
              aria-label="Filter reservations by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 text-xs"
            >
              <option value="ALL">All Statuses</option>
              <option value="Pending">Pending</option>
              <option value="Sent">Sent</option>
              <option value="Hold">Hold</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Checked-In">Checked-In</option>
              <option value="Checked-Out">Checked-Out</option>
              <option value="Cancelled">Cancelled</option>
              <option value="Rejected">Rejected</option>
            </select>
          </div>

          <div className="hosp-panel overflow-hidden">
            <div className="overflow-x-auto hosp-scroll-thin">
              <table className="w-full text-xs text-left hosp-table">
                <thead>
                  <tr>
                    <th className="py-3 px-4">Guest &amp; Reference</th>
                    <th className="py-3 px-4">Property &amp; Room</th>
                    <th className="py-3 px-4">Stay (IST)</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Gross / Dues</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)]">
                  {filteredList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-[var(--ws-ink-muted)]">
                        {isLoading ? 'Loading reservations…' : 'No reservations match your filter.'}
                      </td>
                    </tr>
                  ) : (
                    filteredList.map((res) => (
                      <tr
                        key={res.id}
                        onClick={() => setSelectedReservation(res)}
                        className="cursor-pointer"
                      >
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[var(--ws-ink)]">{res.guestName}</p>
                          <p className="font-mono text-[11px] text-[var(--ws-ink-muted)]">
                            {res.bookingReference || res.id.slice(0, 8)}
                          </p>
                        </td>
                        <td className="py-3 px-4">
                          <p className="font-medium text-[var(--ws-ink)]">{res.hotel?.name || 'Property'}</p>
                          <p className="text-[11px] text-[var(--ws-ink-muted)]">
                            {res.roomsCount} × {res.roomType}{res.assignedRoomNumber ? ` · Rm #${res.assignedRoomNumber}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-4 ws-num">
                          <p>{formatIstDate(res.checkIn)}</p>
                          <p className="text-[11px] text-[var(--ws-ink-muted)]">to {formatIstDate(res.checkOut)}</p>
                        </td>
                        <td className="py-3 px-4 space-y-1">
                          <HospStatusPill label={res.status} tone={getReservationStatusTone(res.status)} />
                          <p className="text-[10px] text-[var(--ws-ink-muted)]">
                            {getConfirmationStageLabel(res.confirmationStage)}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-right ws-num">
                          <p className="font-semibold text-[var(--ws-ink)]">{formatInr(res.totalAmount)}</p>
                          <p className="text-[11px] text-[var(--ws-ink-muted)]">Dues {formatInr(res.hotelDues)}</p>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <MultiStepBookingModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        hotels={hotels}
        initialHotelId={selectedHotelId}
        onCreated={async () => {
          await loadData();
          onRefreshParent?.();
        }}
      />

      <ReservationDetailDrawer
        reservation={selectedReservation}
        rooms={rooms}
        open={Boolean(selectedReservation)}
        onOpenChange={(o) => !o && setSelectedReservation(null)}
        canMutate={canMutate}
        onNavigateTab={onNavigateTab}
      />
    </div>
  );
};

export default ReservationsWorkspace;
