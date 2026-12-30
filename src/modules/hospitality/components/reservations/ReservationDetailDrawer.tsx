import React from 'react';
import {
  BedDouble,
  Calendar,
  ExternalLink,
  Mail,
  Phone,
  Repeat,
  ShieldAlert,
  User,
} from 'lucide-react';
import { DetailDrawer } from '@/components/dds/DetailDrawer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { HospStatusPill } from '../shared/OperationalPrimitives';
import {
  calculateStayNights,
  formatExpiryRelative,
  formatIstDate,
  formatIstDateTime,
} from '../../utils/istDate';
import {
  formatInr,
  getConfirmationStageLabel,
  getEmailStatusMeta,
  getReservationStatusTone,
  isMarketplaceReservation,
} from '../../utils/hospitalityFormatters';
import type { HotelRoomRecord, ReservationRecord } from '../../types/hospitality';

export interface ReservationDetailDrawerProps {
  reservation: ReservationRecord | null;
  rooms?: HotelRoomRecord[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  canMutate?: boolean;
  onNavigateTab?: (tab: string) => void;
  onCheckIn?: (res: ReservationRecord) => void;
  onCheckOut?: (res: ReservationRecord) => void;
  onAssignRoom?: (res: ReservationRecord) => void;
  onEdit?: (res: ReservationRecord) => void;
}

export const ReservationDetailDrawer: React.FC<ReservationDetailDrawerProps> = ({
  reservation,
  rooms = [],
  open,
  onOpenChange,
  canMutate = false,
  onNavigateTab,
  onCheckIn,
  onCheckOut,
  onAssignRoom,
  onEdit,
}) => {
  if (!reservation) {
    return (
      <DetailDrawer open={open} onOpenChange={onOpenChange} title="Reservation Details">
        <p className="text-xs text-[var(--ws-ink-muted)]">Select a reservation to inspect details.</p>
      </DetailDrawer>
    );
  }

  const nights = reservation.nights || calculateStayNights(reservation.checkIn, reservation.checkOut);
  const assignedRooms = rooms.filter((r) => r.currentReservationId === reservation.id);
  const holdMeta = reservation.status === 'Hold' ? formatExpiryRelative(reservation.holdUntil) : null;
  const isMkt = isMarketplaceReservation(reservation);

  const auditEntries = (() => {
    if (!reservation.auditLogs) return [];
    try {
      const parsed = JSON.parse(reservation.auditLogs);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })();

  return (
    <DetailDrawer
      open={open}
      onOpenChange={onOpenChange}
      title={reservation.guestName}
      subtitle={`${reservation.hotel?.name || 'Property'} · Ref ${reservation.bookingReference || reservation.id.slice(0, 8)}`}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2 w-full">
          <div className="flex flex-wrap gap-1.5">
            {canMutate && onEdit && (
              <Button size="sm" variant="outline" onClick={() => onEdit(reservation)} className="h-8 text-xs">
                Edit
              </Button>
            )}
            {canMutate && onAssignRoom && ['Pending', 'Sent', 'Hold', 'Confirmed', 'Checked-In'].includes(reservation.status) && (
              <Button
                size="sm"
                variant="outline"
                disabled={isMkt && !['Confirmed', 'Checked-In'].includes(reservation.status)}
                onClick={() => onAssignRoom(reservation)}
                className="h-8 text-xs"
              >
                Assign Room
              </Button>
            )}
            {canMutate && onCheckIn && (reservation.status === 'Confirmed' || (!isMkt && ['Pending', 'Sent', 'Hold'].includes(reservation.status))) && (
              <Button size="sm" onClick={() => onCheckIn(reservation)} className="h-8 text-xs bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
                Check-In
              </Button>
            )}
            {canMutate && onCheckOut && reservation.status === 'Checked-In' && (
              <Button size="sm" onClick={() => onCheckOut(reservation)} className="h-8 text-xs bg-[#B45309] text-white">
                Check-Out
              </Button>
            )}
          </div>
          {onNavigateTab && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                onOpenChange(false);
                onNavigateTab('reception');
              }}
              className="h-8 text-xs gap-1"
            >
              Front Desk <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Button>
          )}
        </div>
      }
    >
      <div className="space-y-5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <HospStatusPill label={reservation.status} tone={getReservationStatusTone(reservation.status)} />
          <Badge variant="outline" className="text-[11px]">
            {getConfirmationStageLabel(reservation.confirmationStage)}
          </Badge>
          {holdMeta && (
            <HospStatusPill
              label={holdMeta.expired ? 'Hold expired' : `Hold: ${holdMeta.label}`}
              tone={holdMeta.expired ? 'danger' : 'warning'}
            />
          )}
          {reservation.hasConflict && (
            <HospStatusPill label="Duplicate overlap" tone="danger" />
          )}
          {isMkt && (
            <HospStatusPill label="Paid Marketplace Stay" tone="gold" />
          )}
        </div>

        {isMkt && (
          <div className="rounded-xl border border-[var(--ws-gold)]/40 bg-[var(--ws-gold-soft)]/50 p-3 flex items-start gap-2 text-[11px] text-[var(--ws-gold-ink)]">
            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Paid marketplace booking — confirmed room category, tariff, payment verification, and hotel CRS reference rules are enforced by the backend before check-in or voucher dispatch.
            </span>
          </div>
        )}

        {/* Guest & Contact */}
        <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/45 p-3.5 space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)] flex items-center gap-1.5">
            <User className="h-3 w-3" aria-hidden="true" /> Guest Profile
          </p>
          <p className="font-semibold text-sm text-[var(--ws-ink)]">{reservation.guestName}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--ws-ink-soft)]">
            <span className="inline-flex items-center gap-1">
              <Mail className="h-3 w-3 text-[var(--ws-ink-muted)]" aria-hidden="true" />
              {reservation.guestEmail || 'No email recorded'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Phone className="h-3 w-3 text-[var(--ws-ink-muted)]" aria-hidden="true" />
              {reservation.guestPhone || 'No phone recorded'}
            </span>
          </div>
          <p className="text-[var(--ws-ink-muted)]">
            {reservation.adults || 2} Adults
            {reservation.children ? ` · ${reservation.children} Children${reservation.childrenAges ? ` (${reservation.childrenAges})` : ''}` : ''}
          </p>
        </div>

        {/* Stay & Rooms */}
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-[var(--ws-border)] p-3.5 space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)] flex items-center gap-1">
              <Calendar className="h-3 w-3" aria-hidden="true" /> Stay Dates (IST)
            </p>
            <p className="font-semibold ws-num text-[var(--ws-ink)]">
              {formatIstDate(reservation.checkIn)} → {formatIstDate(reservation.checkOut)}
            </p>
            <p className="text-[var(--ws-ink-muted)] ws-num">
              {nights} {nights === 1 ? 'night' : 'nights'} · {reservation.mealPlan || 'EP'}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--ws-border)] p-3.5 space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)] flex items-center gap-1">
              <BedDouble className="h-3 w-3" aria-hidden="true" /> Room Allocation
            </p>
            <p className="font-semibold text-[var(--ws-ink)]">
              {reservation.roomsCount || 1} × {reservation.roomType}
            </p>
            <p className="text-[var(--ws-ink-muted)] font-mono">
              {assignedRooms.length > 0
                ? `Assigned: ${assignedRooms.map((r) => `#${r.roomNumber}`).join(', ')}`
                : reservation.assignedRoomNumber
                  ? `Assigned: #${reservation.assignedRoomNumber}`
                  : 'Unassigned'}
            </p>
          </div>
        </div>

        {/* Commercial Summary */}
        <div className="rounded-xl border border-[var(--ws-border)] p-3.5 space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)]">
            Commercials &amp; References
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 ws-num">
            <div>
              <span className="block text-[10px] text-[var(--ws-ink-muted)]">Gross Total</span>
              <span className="font-semibold text-[var(--ws-ink)]">{formatInr(reservation.totalAmount)}</span>
            </div>
            <div>
              <span className="block text-[10px] text-[var(--ws-ink-muted)]">Hotel Dues</span>
              <span className="font-semibold text-[var(--ws-ink)]">{formatInr(reservation.hotelDues)}</span>
            </div>
            <div>
              <span className="block text-[10px] text-[var(--ws-ink-muted)]">Advance</span>
              <span className="font-semibold text-[var(--ws-ink)]">
                {typeof reservation.advanceReceived === 'number' ? formatInr(reservation.advanceReceived) : '—'}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-[var(--ws-ink-muted)]">Payment</span>
              <span className="font-semibold text-[var(--ws-ink)]">{reservation.paymentStatus || 'Unpaid'}</span>
            </div>
          </div>
          {reservation.hotelConfirmationNumber && (
            <p className="text-[11px] font-mono text-[var(--ws-ok-ink)] pt-1 border-t border-[var(--ws-border)]">
              Hotel CRS #: {reservation.hotelConfirmationNumber}
            </p>
          )}
          {reservation.specialRequests && (
            <p className="text-[11px] text-[var(--ws-ink-soft)] pt-1 border-t border-[var(--ws-border)]">
              <strong>Special Requests:</strong> {reservation.specialRequests}
            </p>
          )}
        </div>

        {/* Email Dispatch History */}
        {reservation.emailDispatches && reservation.emailDispatches.length > 0 && (
          <div className="space-y-2">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)]">
              Recent Email Dispatches
            </p>
            <div className="space-y-1.5">
              {reservation.emailDispatches.map((log) => {
                const meta = getEmailStatusMeta(log);
                return (
                  <div key={log.id} className="rounded-lg border border-[var(--ws-border)] p-2.5 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--ws-ink)]">{log.emailType}</span>
                      <HospStatusPill label={meta.label} tone={meta.tone} />
                    </div>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] truncate">
                      {log.recipientEmail} · {formatIstDateTime(log.sentAt || log.lastAttemptAt || log.createdAt)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Audit Timeline */}
        <div className="space-y-2">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)] flex items-center gap-1.5">
            <Repeat className="h-3 w-3" aria-hidden="true" /> Audit Timeline ({auditEntries.length})
          </p>
          {auditEntries.length === 0 ? (
            <p className="text-[var(--ws-ink-muted)]">No audit events recorded.</p>
          ) : (
            <div className="space-y-1.5">
              {auditEntries.slice().reverse().slice(0, 12).map((entry: { action?: string; details?: string; user?: string; timestamp?: string }, idx: number) => (
                <div key={idx} className="rounded-lg border border-[var(--ws-border)] p-2.5 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ws-ink)]">{entry.action || 'Update'}</span>
                    <span className="text-[10px] text-[var(--ws-ink-muted)] ws-num">
                      {entry.timestamp ? formatIstDateTime(entry.timestamp) : ''}
                    </span>
                  </div>
                  {entry.details && <p className="text-[11px] text-[var(--ws-ink-soft)]">{entry.details}</p>}
                  <p className="text-[10px] text-[var(--ws-ink-muted)]">By {entry.user || 'System'}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </DetailDrawer>
  );
};
