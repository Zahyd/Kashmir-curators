import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  Info,
  Search,
  CalendarRange,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { hospitalityApi } from '@/lib/hospitalityApi';
import {
  addIstDaysIso,
  buildIstDateWindow,
  formatDayHeaderParts,
  formatExpiryRelative,
  formatIstDate,
  getIstTodayIso,
  toIstDateKey,
} from '../../utils/istDate';
import { evaluateRoomEligibility } from '../../utils/hospitalityFormatters';
import type { HotelRoomRecord, ReservationRecord } from '../../types/hospitality';

export interface ReservationCalendarBoardProps {
  rooms: HotelRoomRecord[];
  reservations: ReservationRecord[];
  canMutate?: boolean;
  onSelectReservation: (res: ReservationRecord) => void;
  onOpenInventoryCalendar?: () => void;
  onReassigned?: () => Promise<void> | void;
  startDate?: string;
  onStartDateChange?: (iso: string) => void;
}

const BAR_STYLES: Record<string, string> = {
  Confirmed: 'bg-[#0B4137] text-[#F8F9F6] border-[#0B4137]',
  'Checked-In': 'bg-[#166534] text-white border-[#14532D]',
  Hold: 'bg-[#FDF4E3] text-[#7A4F0F] border-[#D4A052]',
  Pending: 'bg-[#E7F1F8] text-[#164869] border-[#93C5FD]',
  Sent: 'bg-[#E7F1F8] text-[#164869] border-[#93C5FD]',
  'Checked-Out': 'bg-[var(--ws-surface-tint)] text-[var(--ws-ink-muted)] border-[var(--ws-border-strong)]',
};

/**
 * Interactive PMS room tape chart.
 * Clearly separates physical room assignments from date-scoped allotment inventory.
 * Uses controlled server-validated room reassignment dialog (no speculative date drags).
 */
export const ReservationCalendarBoard: React.FC<ReservationCalendarBoardProps> = ({
  rooms,
  reservations,
  canMutate = false,
  onSelectReservation,
  onOpenInventoryCalendar,
  onReassigned,
  startDate: controlledStart,
  onStartDateChange,
}) => {
  const todayIso = getIstTodayIso();
  const [internalStart, setInternalStart] = useState(todayIso);
  const startDate = controlledStart || internalStart;
  const setStartDate = onStartDateChange || setInternalStart;

  const [dayCount, setDayCount] = useState<7 | 14 | 30>(14);
  const [categoryQuery, setCategoryQuery] = useState('');
  const [reassignTarget, setReassignTarget] = useState<ReservationRecord | null>(null);
  const [reassignRoomNumber, setReassignRoomNumber] = useState('');
  const [reassignError, setReassignError] = useState<string | null>(null);
  const [savingReassign, setSavingReassign] = useState(false);

  const dates = useMemo(() => buildIstDateWindow(startDate, dayCount), [startDate, dayCount]);
  const windowStart = dates[0];
  const windowEndExclusive = addIstDaysIso(dates[dates.length - 1], 1);

  const filteredRooms = useMemo(() => {
    const q = categoryQuery.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter(
      (r) =>
        r.roomNumber.toLowerCase().includes(q) ||
        (r.category?.name || '').toLowerCase().includes(q) ||
        (r.floor || '').toLowerCase().includes(q) ||
        (r.hotel?.name || '').toLowerCase().includes(q)
    );
  }, [rooms, categoryQuery]);

  const activeReservations = useMemo(
    () =>
      reservations.filter((res) => {
        if (['Cancelled', 'Rejected'].includes(res.status)) return false;
        const inKey = toIstDateKey(res.checkIn);
        const outKey = toIstDateKey(res.checkOut);
        if (!inKey || !outKey) return false;
        return inKey < windowEndExclusive && outKey > windowStart;
      }),
    [reservations, windowStart, windowEndExclusive]
  );

  // Map room -> overlapping reservations assigned to it
  const roomBookingsMap = useMemo(() => {
    const map = new Map<string, ReservationRecord[]>();
    for (const room of rooms) {
      const assigned = activeReservations.filter(
        (res) =>
          res.hotelId === room.hotelId &&
          (res.assignedRoomId === room.id ||
            (res.assignedRoomNumber && res.assignedRoomNumber === room.roomNumber) ||
            room.currentReservationId === res.id)
      );
      map.set(room.id, assigned);
    }
    return map;
  }, [rooms, activeReservations]);

  const unassignedReservations = useMemo(
    () =>
      activeReservations.filter(
        (res) => !res.assignedRoomNumber && !rooms.some((r) => r.currentReservationId === res.id)
      ),
    [activeReservations, rooms]
  );

  const openReassign = (res: ReservationRecord) => {
    setReassignTarget(res);
    setReassignRoomNumber(res.assignedRoomNumber || '');
    setReassignError(null);
  };

  const handleConfirmReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reassignTarget || !reassignRoomNumber) return;
    setSavingReassign(true);
    setReassignError(null);
    try {
      await hospitalityApi.reassignRooms(reassignTarget.id, {
        roomNumbers: [reassignRoomNumber],
        ...(reassignTarget.updatedAt ? { expectedUpdatedAt: reassignTarget.updatedAt } : {}),
      });
      toast.success(`Reassigned ${reassignTarget.guestName} to Room ${reassignRoomNumber}.`);
      setReassignTarget(null);
      await onReassigned?.();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Server rejected room reassignment.';
      setReassignError(msg);
      toast.error(msg);
      // Refresh matrix on 409 conflicts so operator sees up-to-date occupancy & timestamps
      if (/conflict|changed|maintenance|occupied|not clean/i.test(msg)) {
        await onReassigned?.();
      }
    } finally {
      setSavingReassign(false);
    }
  };

  const candidateRooms = useMemo(() => {
    if (!reassignTarget) return [];
    return rooms
      .filter((r) => r.hotelId === reassignTarget.hotelId)
      .map((room) => ({
        room,
        ...evaluateRoomEligibility(room, reassignTarget, reassignTarget.status === 'Checked-In'),
      }));
  }, [rooms, reassignTarget]);

  const dayWidthPx = dayCount === 30 ? 58 : dayCount === 14 ? 76 : 112;

  return (
    <div className="space-y-3">
      {/* Explicit Separation Notice: Physical Room Matrix vs Date-Scoped Allotments */}
      <div className="rounded-xl border border-[var(--ws-info-ink)]/20 bg-[var(--ws-info-bg)]/55 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ws-info-ink)]">
        <span className="inline-flex items-center gap-2">
          <Info className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Physical Room Tape Chart</strong> — displays assigned reservations across suites. For future sellable allotment capacity, use the Inventory Calendar.
          </span>
        </span>
        {onOpenInventoryCalendar && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onOpenInventoryCalendar}
            className="h-7 text-xs gap-1 bg-[var(--ws-surface)] border-[var(--ws-info-ink)]/25"
          >
            <CalendarRange className="h-3 w-3" aria-hidden="true" />
            Inventory Calendar
          </Button>
        )}
      </div>

      {/* Calendar Controls */}
      <div className="hosp-panel overflow-hidden">
        <div className="p-3.5 border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/55 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Previous period"
                onClick={() => setStartDate(addIstDaysIso(startDate, -dayCount))}
                className="h-8 w-8 rounded-lg"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setStartDate(todayIso)}
                className="h-8 px-2.5 text-xs font-semibold rounded-lg"
              >
                Today
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Next period"
                onClick={() => setStartDate(addIstDaysIso(startDate, dayCount))}
                className="h-8 w-8 rounded-lg"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>

            <div role="group" aria-label="Reservation calendar range" className="inline-flex rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-0.5">
              {([7, 14, 30] as const).map((days) => (
                <button
                  key={days}
                  type="button"
                  aria-pressed={dayCount === days}
                  onClick={() => setDayCount(days)}
                  className={cn(
                    'px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors',
                    dayCount === days
                      ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]'
                      : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
                  )}
                >
                  {days}d
                </button>
              ))}
            </div>

            <span className="text-xs font-mono text-[var(--ws-ink-muted)] ws-num">
              {formatIstDate(windowStart, { day: '2-digit', month: 'short' })} –{' '}
              {formatIstDate(dates[dates.length - 1])} (IST)
            </span>
          </div>

          <div className="relative w-full lg:w-64">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ws-ink-muted)]" aria-hidden="true" />
            <Input
              value={categoryQuery}
              onChange={(e) => setCategoryQuery(e.target.value)}
              placeholder="Filter room #, category, floor…"
              className="h-8 pl-8 text-xs rounded-lg bg-[var(--ws-surface)]"
            />
          </div>
        </div>

        {/* Status Legend */}
        <div className="px-4 py-2 border-b border-[var(--ws-border)] flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--ws-ink-muted)]">
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#0B4137]" /> Confirmed</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#166534]" /> Checked-In</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#FDF4E3] border border-[#D4A052]" /> Hold</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#E7F1F8] border border-[#93C5FD]" /> Pending / Sent</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[var(--ws-surface-tint)] border border-[var(--ws-border-strong)]" /> Checked-Out</span>
        </div>

        {/* Scrollable Matrix */}
        <div className="overflow-x-auto hosp-scroll-thin">
          <div style={{ minWidth: `${200 + dates.length * dayWidthPx}px` }}>
            {/* Date Header */}
            <div
              className="grid border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]"
              style={{ gridTemplateColumns: `200px repeat(${dates.length}, ${dayWidthPx}px)` }}
            >
              <div className="sticky left-0 z-10 bg-[var(--ws-surface-soft)] border-r border-[var(--ws-border)] px-3 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)]">
                Room / Category
              </div>
              {dates.map((iso) => {
                const { weekday, day, month } = formatDayHeaderParts(iso);
                const isToday = iso === todayIso;
                const occupiedThatDay = activeReservations.filter((res) => {
                  const inKey = toIstDateKey(res.checkIn);
                  const outKey = toIstDateKey(res.checkOut);
                  return inKey <= iso && outKey > iso;
                }).length;

                return (
                  <div
                    key={iso}
                    className={cn(
                      'px-1 py-2 text-center border-r border-[var(--ws-border)] last:border-r-0',
                      isToday && 'bg-[var(--ws-pine-soft)]'
                    )}
                  >
                    <span className="block text-[9px] uppercase font-semibold text-[var(--ws-ink-muted)]">
                      {weekday}
                    </span>
                    <span className={cn('block text-[11px] font-mono font-bold ws-num', isToday ? 'text-[var(--ws-accent-ink)]' : 'text-[var(--ws-ink)]')}>
                      {day} {dayCount <= 14 ? month : ''}
                    </span>
                    {occupiedThatDay > 0 && (
                      <span className="block text-[9px] text-[var(--ws-ink-muted)] ws-num">
                        {occupiedThatDay} stay{occupiedThatDay > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Room Rows */}
            {filteredRooms.length === 0 ? (
              <div className="p-8 text-center text-xs text-[var(--ws-ink-muted)]">
                No physical rooms match your filter. Add suites in Room Management.
              </div>
            ) : (
              filteredRooms.map((room) => {
                const assignedList = roomBookingsMap.get(room.id) || [];
                return (
                  <div
                    key={room.id}
                    className="grid border-b border-[var(--ws-border)] last:border-b-0 relative"
                    style={{ gridTemplateColumns: `200px ${dates.length * dayWidthPx}px` }}
                  >
                    <div className="sticky left-0 z-10 bg-[var(--ws-surface)] border-r border-[var(--ws-border)] px-3 py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-bold text-[var(--ws-ink)] truncate">
                          #{room.roomNumber}
                        </p>
                        <p className="text-[10px] text-[var(--ws-ink-muted)] truncate">
                          {room.category?.name || 'Suite'}
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className={cn(
                          'text-[9px] px-1.5 py-0 h-5 shrink-0',
                          room.status === 'MAINTENANCE'
                            ? 'text-[var(--ws-err-ink)] border-[var(--ws-err-ink)]/30'
                            : room.housekeeping === 'DIRTY'
                              ? 'text-[var(--ws-warn-ink)] border-[var(--ws-gold)]/40'
                              : 'text-[var(--ws-ok-ink)] border-[var(--ws-ok-ink)]/25'
                        )}
                      >
                        {room.status === 'MAINTENANCE' ? 'Maint' : room.housekeeping === 'DIRTY' ? 'Dirty' : 'Clean'}
                      </Badge>
                    </div>

                    {/* Timeline Grid Track */}
                    <div className="relative h-[54px] flex">
                      {dates.map((iso) => (
                        <div
                          key={iso}
                          style={{ width: `${dayWidthPx}px` }}
                          className={cn(
                            'h-full border-r border-[var(--ws-border)]/70 last:border-r-0 shrink-0',
                            iso === todayIso && 'bg-[var(--ws-pine-soft)]/45',
                            room.status === 'MAINTENANCE' && 'bg-[var(--ws-err-bg)]/25'
                          )}
                        />
                      ))}

                      {/* Reservation Duration Bars */}
                      {assignedList.map((res) => {
                        const inKey = toIstDateKey(res.checkIn);
                        const outKey = toIstDateKey(res.checkOut);
                        const startIdx = dates.findIndex((d) => d >= inKey);
                        const effStart = inKey <= windowStart ? 0 : Math.max(0, startIdx);
                        const effEndIdx = outKey >= windowEndExclusive ? dates.length : dates.findIndex((d) => d >= outKey);
                        const span = Math.max(1, (effEndIdx === -1 ? dates.length : effEndIdx) - effStart);
                        const holdInfo = res.status === 'Hold' ? formatExpiryRelative(res.holdUntil) : null;

                        return (
                          <div
                            key={res.id}
                            style={{
                              left: `${effStart * dayWidthPx + 3}px`,
                              width: `${span * dayWidthPx - 6}px`,
                            }}
                            className="absolute top-1.5 bottom-1.5 z-[2] flex items-center"
                          >
                            <button
                              type="button"
                              onClick={() => onSelectReservation(res)}
                              title={`${res.guestName} · ${formatIstDate(res.checkIn)} – ${formatIstDate(res.checkOut)} (${res.status})`}
                              className={cn(
                                'w-full h-full rounded-lg border px-2 flex items-center justify-between gap-1 text-left text-[11px] font-semibold overflow-hidden shadow-xs hover:brightness-95 transition',
                                BAR_STYLES[res.status] || BAR_STYLES.Pending
                              )}
                            >
                              <span className="truncate">{res.guestName}</span>
                              {holdInfo && (
                                <span className="text-[9px] font-mono shrink-0 opacity-90">
                                  {holdInfo.expired ? 'EXP' : holdInfo.label}
                                </span>
                              )}
                            </button>
                            {canMutate && ['Pending', 'Sent', 'Hold', 'Confirmed', 'Checked-In'].includes(res.status) && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openReassign(res);
                                }}
                                aria-label={`Reassign room for ${res.guestName}`}
                                title="Reassign room"
                                className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-[var(--ws-surface)] border border-[var(--ws-border-strong)] text-[var(--ws-ink)] flex items-center justify-center shadow-sm hover:bg-[var(--ws-gold-soft)]"
                              >
                                <DoorOpen className="h-2.5 w-2.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>

      {/* Unassigned Reservations Lane */}
      {unassignedReservations.length > 0 && (
        <div className="hosp-panel p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)]">
              Unassigned Reservations in Window ({unassignedReservations.length})
            </h4>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {unassignedReservations.map((res) => (
              <div
                key={res.id}
                className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/45 p-3 flex items-center justify-between gap-2"
              >
                <button
                  type="button"
                  onClick={() => onSelectReservation(res)}
                  className="min-w-0 text-left flex-1"
                >
                  <p className="text-xs font-semibold text-[var(--ws-ink)] truncate">{res.guestName}</p>
                  <p className="text-[11px] text-[var(--ws-ink-muted)] truncate ws-num">
                    {res.roomType} × {res.roomsCount} · {formatIstDate(res.checkIn, { day: '2-digit', month: 'short' })} – {formatIstDate(res.checkOut, { day: '2-digit', month: 'short' })}
                  </p>
                </button>
                {canMutate && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => openReassign(res)}
                    className="h-7 px-2 text-[11px] gap-1 shrink-0"
                  >
                    <DoorOpen className="h-3 w-3" aria-hidden="true" /> Assign
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Controlled Server-Validated Room Reassignment Dialog */}
      <Dialog open={Boolean(reassignTarget)} onOpenChange={(o) => !o && setReassignTarget(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold">
              Assign / Reassign Room · {reassignTarget?.guestName}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleConfirmReassign} className="space-y-3 text-xs">
            <p className="text-[var(--ws-ink-muted)]">
              Server validates room locks, category match, housekeeping status, and occupancy conflicts atomically. To change stay dates, edit the reservation directly.
            </p>
            {reassignError && (
              <div role="alert" className="rounded-lg bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] px-3 py-2 font-medium">
                {reassignError}
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor="reassign-room-select" className="font-semibold">
                Select Physical Room
              </label>
              <select
                id="reassign-room-select"
                required
                value={reassignRoomNumber}
                onChange={(e) => setReassignRoomNumber(e.target.value)}
                className="w-full h-10 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 text-sm"
              >
                <option value="">Choose eligible room…</option>
                {candidateRooms.map(({ room, eligible, reason }) => (
                  <option key={room.id} value={room.roomNumber} disabled={!eligible}>
                    Room {room.roomNumber} ({room.category?.name || 'Suite'}) — {eligible ? `${room.housekeeping}` : `Unavailable: ${reason}`}
                  </option>
                ))}
              </select>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setReassignTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingReassign || !reassignRoomNumber}>
                {savingReassign ? 'Validating…' : 'Confirm Assignment'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
