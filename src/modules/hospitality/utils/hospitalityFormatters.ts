import type {
  EmailDispatchRecord,
  HotelRoomRecord,
  MaintenanceRequestRecord,
  ReservationRecord,
  SeasonalTariffRecord,
} from '../types/hospitality';
import { getIstTodayIso, getIstTomorrowIso, isDateRangeOverlapping, toIstDateKey } from './istDate';

export const formatInr = (val?: number | null): string => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return `₹${Math.round(Number(val)).toLocaleString('en-IN')}`;
};

export const formatInrExact = (val?: number | null): string => {
  if (val === null || val === undefined || !Number.isFinite(Number(val))) return '—';
  return `₹${Number(val).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
};

/** Masks sensitive bank account numbers, showing only the trailing 4 digits. */
export const maskAccountNumber = (accountNumber?: string | null): string => {
  if (!accountNumber) return '—';
  const cleaned = String(accountNumber).replace(/\s+/g, '');
  if (cleaned.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(8, cleaned.length - 4))} ${cleaned.slice(-4)}`;
};

/** Masks IFSC code slightly if desired or displays cleanly for finance review. */
export const maskIfsc = (ifsc?: string | null): string => {
  if (!ifsc) return '—';
  const cleaned = String(ifsc).trim().toUpperCase();
  if (cleaned.length <= 4) return '••••';
  return `${cleaned.slice(0, 4)}•••${cleaned.slice(-3)}`;
};

export const normalizeRoomCategoryKey = (name?: string | null): string =>
  String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'STANDARD';

export const isMarketplaceReservation = (res?: Pick<ReservationRecord, 'idempotencyKey'> | null): boolean =>
  Boolean(res?.idempotencyKey?.startsWith('marketplace:'));

export interface RoomEligibilityResult {
  eligible: boolean;
  reason?: string;
}

/**
 * Mirrors server-side updateFrontDeskStay / checkInGuest / assignRoom validation rules
 * so dirty, maintenance, occupied, and incompatible category rooms cannot be selected improperly.
 */
export function evaluateRoomEligibility(
  room: HotelRoomRecord,
  stay: ReservationRecord,
  requireClean = false
): RoomEligibilityResult {
  if (room.hotelId !== stay.hotelId) {
    return { eligible: false, reason: 'Different property' };
  }
  if (room.status === 'MAINTENANCE' || ['UNDER_MAINTENANCE', 'OUT_OF_SERVICE'].includes(room.operationalStatus || '')) {
    return { eligible: false, reason: room.operationalStatus === 'OUT_OF_SERVICE' ? 'Out of service' : 'Under maintenance' };
  }
  const ownedByStay = room.currentReservationId === stay.id;
  if (!ownedByStay && (room.currentReservationId || room.status === 'OCCUPIED' || ['OCCUPIED', 'RESERVED'].includes(room.operationalStatus || ''))) {
    return { eligible: false, reason: room.status === 'OCCUPIED' ? 'Occupied by another guest' : 'Reserved for another stay' };
  }
  const mustBeClean = requireClean || stay.status === 'Checked-In';
  if (mustBeClean && (!['CLEAN', 'INSPECTED'].includes(room.housekeeping) || room.operationalStatus === 'AVAILABLE_DIRTY')) {
    return { eligible: false, reason: `Housekeeping: ${room.housekeeping || 'DIRTY'}` };
  }
  if (isMarketplaceReservation(stay)) {
    const needed = normalizeRoomCategoryKey(stay.roomType);
    const actual = normalizeRoomCategoryKey(room.category?.name);
    if (needed !== 'STANDARD' && actual !== needed) {
      return { eligible: false, reason: `Category mismatch (${room.category?.name || 'Other'})` };
    }
  }
  return { eligible: true };
}

export function getEligibleRoomsForStay(
  rooms: HotelRoomRecord[],
  stay: ReservationRecord,
  requireClean = false
): HotelRoomRecord[] {
  return rooms.filter((room) => evaluateRoomEligibility(room, stay, requireClean).eligible);
}

export interface EmailStatusMeta {
  label: string;
  tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  description: string;
}

export function getEmailStatusMeta(log: Pick<EmailDispatchRecord, 'status' | 'provider'>): EmailStatusMeta {
  if (log.provider === 'SIMULATION') {
    return {
      label: 'Simulated',
      tone: 'warning',
      description: 'Email simulation only — no message was transmitted externally.',
    };
  }
  const s = String(log.status || '').toUpperCase();
  switch (s) {
    case 'SENT':
    case 'DELIVERED':
      return { label: s === 'DELIVERED' ? 'Delivered' : 'Sent', tone: 'success', description: 'Accepted by mail provider.' };
    case 'QUEUED':
      return { label: 'Queued', tone: 'info', description: 'Waiting in outbound queue.' };
    case 'PENDING':
      return { label: 'Pending', tone: 'warning', description: 'Awaiting dispatch.' };
    case 'DELIVERY_UNKNOWN':
      return {
        label: 'Interrupted',
        tone: 'danger',
        description: 'Provider outcome unconfirmed. Verify sent mail before retrying.',
      };
    case 'BOUNCED':
      return {
        label: 'Bounced',
        tone: 'danger',
        description: 'Recipient mail server rejected delivery — verify address before retrying.',
      };
    case 'FAILED':
      return { label: 'Failed', tone: 'danger', description: 'Delivery failed — review recipient or provider.' };
    default:
      return { label: log.status || 'Unknown', tone: 'neutral', description: 'Dispatch state recorded by server.' };
  }
}

export function getReservationStatusTone(status?: string | null): 'success' | 'warning' | 'danger' | 'info' | 'neutral' {
  const s = String(status || '').toLowerCase();
  if (s === 'confirmed' || s === 'checked-in') return 'success';
  if (s === 'checked-out' || s === 'completed') return 'neutral';
  if (s === 'cancelled' || s === 'rejected') return 'danger';
  if (s === 'sent') return 'info';
  return 'warning';
}

export function getConfirmationStageLabel(stage?: string | null): string {
  switch (stage) {
    case 'PENDING_RESPONSE':
      return 'Pending Response';
    case 'AVAILABILITY_CONFIRMED':
      return 'Availability Verified';
    case 'ALTERNATIVE_OFFERED':
      return 'Alternative Offered';
    case 'HOTEL_CONFIRMED':
      return 'Hotel Confirmed';
    case 'REJECTED_UNAVAILABLE':
      return 'Declined / Unavailable';
    case 'CANCELLED':
      return 'Cancelled';
    case 'EXPIRED':
      return 'Expired';
    default:
      return stage || 'Pending Response';
  }
}

export type PriorityCategory =
  | 'OVERDUE_CONFIRMATION'
  | 'EXPIRING_HOLD'
  | 'APPROACHING_ARRIVAL'
  | 'MISSING_ROOM'
  | 'CLARIFICATION'
  | 'FAILED_DISPATCH'
  | 'HOUSEKEEPING_DELAY'
  | 'MAINTENANCE_BLOCK';

export interface PriorityQueueItem {
  id: string;
  category: PriorityCategory;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  subtitle: string;
  reservationId?: string;
  hotelId?: string;
  targetTab: string;
  actionLabel: string;
  timestamp?: string | null;
}

/**
 * Builds an honest, server-backed operational priority queue strictly from
 * live loaded reservations, rooms, and maintenance records.
 */
export function buildPriorityQueue(params: {
  reservations: ReservationRecord[];
  rooms: HotelRoomRecord[];
  maintenance?: MaintenanceRequestRecord[];
  nowMs?: number;
}): PriorityQueueItem[] {
  const { reservations, rooms, maintenance = [], nowMs = Date.now() } = params;
  const todayIso = getIstTodayIso(new Date(nowMs));
  const tomorrowIso = getIstTomorrowIso(new Date(nowMs));
  const items: PriorityQueueItem[] = [];

  for (const res of reservations) {
    const isClosed = ['Cancelled', 'Rejected', 'Checked-Out'].includes(res.status);
    if (isClosed) continue;

    const checkInKey = toIstDateKey(res.checkIn);
    const ref = res.bookingReference || res.id.slice(0, 8);
    const hotelLabel = res.hotel?.name || 'Property';

    // 1. Overdue hotel confirmations
    if (['Pending', 'Sent', 'Hold'].includes(res.status) && res.confirmationDeadline) {
      const deadlineMs = Date.parse(res.confirmationDeadline);
      if (Number.isFinite(deadlineMs) && deadlineMs < nowMs) {
        items.push({
          id: `overdue-${res.id}`,
          category: 'OVERDUE_CONFIRMATION',
          severity: 'critical',
          title: `Overdue confirmation · ${res.guestName}`,
          subtitle: `${hotelLabel} · Ref ${ref}`,
          reservationId: res.id,
          hotelId: res.hotelId,
          targetTab: 'reception',
          actionLabel: 'Follow up',
          timestamp: res.confirmationDeadline,
        });
      }
    }

    // 2. Expiring holds (within 6h or already expired)
    if (res.status === 'Hold' && res.holdUntil) {
      const holdMs = Date.parse(res.holdUntil);
      if (Number.isFinite(holdMs) && holdMs - nowMs <= 6 * 3_600_000) {
        items.push({
          id: `hold-${res.id}`,
          category: 'EXPIRING_HOLD',
          severity: holdMs <= nowMs ? 'critical' : 'warning',
          title: `${holdMs <= nowMs ? 'Hold expired' : 'Hold expiring'} · ${res.guestName}`,
          subtitle: `${hotelLabel} · ${res.roomType} × ${res.roomsCount}`,
          reservationId: res.id,
          hotelId: res.hotelId,
          targetTab: 'reception',
          actionLabel: 'Inspect hold',
          timestamp: res.holdUntil,
        });
      }
    }

    // 3. Unresolved hotel clarification queries
    if (res.clarificationRequest && !res.clarificationResponse) {
      items.push({
        id: `clarify-${res.id}`,
        category: 'CLARIFICATION',
        severity: 'warning',
        title: `Hotel query pending · ${res.guestName}`,
        subtitle: `${hotelLabel} · "${res.clarificationRequest.slice(0, 72)}"`,
        reservationId: res.id,
        hotelId: res.hotelId,
        targetTab: 'reception',
        actionLabel: 'Reply',
        timestamp: res.respondedAt || res.updatedAt || res.createdAt,
      });
    }

    // 4. Approaching check-ins (today / tomorrow) & missing room assignment
    if ((checkInKey === todayIso || checkInKey === tomorrowIso) && ['Confirmed', 'Pending', 'Sent', 'Hold'].includes(res.status)) {
      if (!res.assignedRoomNumber && res.status === 'Confirmed') {
        items.push({
          id: `room-${res.id}`,
          category: 'MISSING_ROOM',
          severity: checkInKey === todayIso ? 'critical' : 'warning',
          title: `Missing room assignment · ${res.guestName}`,
          subtitle: `${checkInKey === todayIso ? 'Arriving today' : 'Arriving tomorrow'} · ${hotelLabel} · ${res.roomType}`,
          reservationId: res.id,
          hotelId: res.hotelId,
          targetTab: 'overview',
          actionLabel: 'Assign room',
          timestamp: res.checkIn,
        });
      } else if (checkInKey === todayIso) {
        items.push({
          id: `arrival-${res.id}`,
          category: 'APPROACHING_ARRIVAL',
          severity: res.status === 'Confirmed' ? 'info' : 'warning',
          title: `Arrival today (${res.status}) · ${res.guestName}`,
          subtitle: `${hotelLabel} · ${res.assignedRoomNumber ? `Room ${res.assignedRoomNumber}` : res.roomType}`,
          reservationId: res.id,
          hotelId: res.hotelId,
          targetTab: 'overview',
          actionLabel: res.status === 'Confirmed' ? 'Check-In' : 'Verify CRS',
          timestamp: res.checkIn,
        });
      }
    }

    // 5. Failed / interrupted outbound emails or vouchers
    const failedDispatch = res.emailDispatches?.find(
      (d) => d.status === 'FAILED' || d.status === 'DELIVERY_UNKNOWN' || d.status === 'BOUNCED'
    );
    if (failedDispatch) {
      items.push({
        id: `dispatch-${res.id}`,
        category: 'FAILED_DISPATCH',
        severity: 'critical',
        title: `${failedDispatch.status === 'DELIVERY_UNKNOWN' ? 'Interrupted' : 'Failed'} email · ${res.guestName}`,
        subtitle: `${failedDispatch.emailType} to ${failedDispatch.recipientEmail}`,
        reservationId: res.id,
        hotelId: res.hotelId,
        targetTab: 'dispatch',
        actionLabel: 'Inspect logs',
        timestamp: failedDispatch.lastAttemptAt || failedDispatch.createdAt,
      });
    }
  }

  // 6. Dirty rooms awaiting housekeeping turnover
  const dirtyRooms = rooms.filter((r) => r.housekeeping === 'DIRTY' && r.status !== 'MAINTENANCE');
  if (dirtyRooms.length > 0) {
    items.push({
      id: 'hk-dirty-summary',
      category: 'HOUSEKEEPING_DELAY',
      severity: dirtyRooms.length >= 3 ? 'warning' : 'info',
      title: `${dirtyRooms.length} ${dirtyRooms.length === 1 ? 'room' : 'rooms'} awaiting cleaning`,
      subtitle: dirtyRooms.slice(0, 5).map((r) => `#${r.roomNumber}`).join(', ') + (dirtyRooms.length > 5 ? '…' : ''),
      targetTab: 'housekeeping',
      actionLabel: 'Open board',
    });
  }

  // 7. Open maintenance blocks
  const openMaint = maintenance.filter((m) => m.status !== 'RESOLVED');
  if (openMaint.length > 0) {
    items.push({
      id: 'maint-open-summary',
      category: 'MAINTENANCE_BLOCK',
      severity: openMaint.some((m) => m.priority === 'HIGH') ? 'warning' : 'info',
      title: `${openMaint.length} active maintenance ${openMaint.length === 1 ? 'ticket' : 'tickets'}`,
      subtitle: openMaint.slice(0, 3).map((m) => `Rm ${m.roomNumber}: ${m.task}`).join(' · '),
      targetTab: 'maintenance',
      actionLabel: 'Open desk',
    });
  }

  const weight = { critical: 0, warning: 1, info: 2 } as const;
  return items.sort((a, b) => weight[a.severity] - weight[b.severity]);
}

/** Finds any overlapping seasonal tariffs for the same room category (inclusive dates). */
export function findTariffOverlaps(
  candidate: { id?: string; categoryId: string; startDate: string; endDate: string },
  existing: SeasonalTariffRecord[]
): SeasonalTariffRecord[] {
  if (!candidate.categoryId || !candidate.startDate || !candidate.endDate) return [];
  return existing.filter((rule) => {
    if (candidate.id && rule.id === candidate.id) return false;
    if (rule.categoryId !== candidate.categoryId) return false;
    return isDateRangeOverlapping(candidate.startDate, candidate.endDate, rule.startDate, rule.endDate, true);
  });
}

export function computeEffectiveTariffRate(
  basePrice: number,
  multiplier?: number | null,
  flatRate?: number | null
): number {
  if (flatRate !== null && flatRate !== undefined && Number.isFinite(Number(flatRate)) && Number(flatRate) >= 0) {
    return Math.round(Number(flatRate));
  }
  const m = Number.isFinite(Number(multiplier)) && Number(multiplier) > 0 ? Number(multiplier) : 1;
  return Math.round(Math.max(0, basePrice) * m);
}
