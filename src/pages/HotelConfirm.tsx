import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { 
  Building, 
  Calendar, 
  User, 
  CheckCircle2, 
  XCircle, 
  AlertCircle, 
  Loader2,
  Lock,
  MessageSquare
} from 'lucide-react';
import { TransactionCheckoutShell } from '@/components/dds';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { API_BASE_URL } from '@/lib/api';
import { toast } from 'sonner';

interface PublicReservation {
  id: string;
  hotelName: string;
  hotelLocation: string;
  guestName: string;
  checkIn: string;
  checkOut: string;
  roomType: string;
  roomsCount: number;
  mealPlan: string;
  specialRequests?: string | null;
  status: string;
  contractRate?: number;
  confirmationStage?: string;
}

export default function HotelConfirm() {
  const params = useParams<{ reservationId?: string; tokenOrId?: string }>();
  const activeId = params.tokenOrId || params.reservationId;
  const [reservation, setReservation] = useState<PublicReservation | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [action, setAction] = useState<'confirm' | 'decline' | null>(null);
  const [confirmRef, setConfirmRef] = useState('');
  const [declineReason, setDeclineReason] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  useEffect(() => {
    if (activeId) {
      fetchReservationDetails();
    }
  }, [activeId]);

  const fetchReservationDetails = async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/hospitality/public/${activeId}`);
      if (!response.ok) throw new Error('Reservation details not found');
      const data = await response.json();
      setReservation(data);
      const source = new URLSearchParams(window.location.search).get('source');
      if (
        source === 'whatsapp' &&
        !['Confirmed', 'Checked-In', 'Checked-Out', 'Rejected', 'Cancelled'].includes(data.status)
      ) {
        setAction((prev) => prev ?? 'confirm');
      }
    } catch (error) {
      console.error(error);
      toast.error('Failed to load reservation details');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId) return;
    setSubmitting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/hospitality/public/${activeId}/confirm-booking`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          hotelConfirmationNumber: confirmRef.trim(),
          confirmedTariff: reservation?.contractRate || undefined,
          confirmedRoomType: reservation?.roomType || undefined,
          confirmedRoomsCount: reservation?.roomsCount,
          confirmedMealPlan: reservation?.mealPlan || undefined
        })
      });
      const result = await response.json();
      if (response.status === 409) {
        toast.error(result.error || 'This reservation was updated elsewhere. Refreshing latest status.');
        await fetchReservationDetails();
        return;
      }
      if (!response.ok || result.reservation?.status !== 'Confirmed') {
        throw new Error(result.error || result.message || 'Failed to submit confirmation');
      }
      setSuccessMsg('confirmed');
      toast.success('Reservation successfully confirmed!');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit confirmation');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDecline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeId) return;
    if (!declineReason.trim()) {
      toast.error('Please specify a reason for declining the reservation.');
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch(`${API_BASE_URL}/hospitality/public/${activeId}/reject`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: declineReason })
      });
      if (response.status === 409) {
        const result = await response.json().catch(() => ({}));
        toast.error(result.error || 'This reservation changed elsewhere. Reloaded current details.');
        await fetchReservationDetails();
        return;
      }
      if (!response.ok) throw new Error('Failed to submit decline request');
      setSuccessMsg('declined');
      toast.success('Reservation decline successfully recorded');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit decline request');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <TransactionCheckoutShell titleBadge="Hospitality Acknowledgment">
        <div className="min-h-[60vh] flex flex-col items-center justify-center space-y-3">
          <Loader2 className="w-8 h-8 animate-spin text-[var(--dds-brand-primary)]" />
          <p className="text-xs font-mono uppercase tracking-widest text-[var(--dds-ink-muted)]">
            Loading reservation details…
          </p>
        </div>
      </TransactionCheckoutShell>
    );
  }

  if (!reservation) {
    return (
      <TransactionCheckoutShell titleBadge="Hospitality Acknowledgment">
        <div className="min-h-[60vh] flex items-center justify-center">
          <Card className="max-w-md w-full bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-8 text-center space-y-4">
            <AlertCircle className="w-12 h-12 text-[var(--dds-status-danger)] mx-auto" />
            <h1 className="dds-editorial-title text-2xl text-[var(--dds-ink-primary)]">Invalid or Expired Link</h1>
            <p className="text-sm text-[var(--dds-ink-muted)] leading-relaxed">
              This reservation confirmation link is invalid, expired, or has been revoked. Please contact Kashvoya operations.
            </p>
          </Card>
        </div>
      </TransactionCheckoutShell>
    );
  }

  if (successMsg === 'confirmed' || ['Confirmed', 'Checked-In', 'Checked-Out'].includes(reservation.status)) {
    return (
      <TransactionCheckoutShell titleBadge="Reservation Confirmed">
        <div className="min-h-[60vh] flex items-center justify-center">
          <Card className="max-w-md w-full bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-8 text-center space-y-5 relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-1 bg-[var(--dds-status-success)]" />
            <CheckCircle2 className="w-12 h-12 text-[var(--dds-status-success)] mx-auto" />
            <h1 className="dds-editorial-title text-3xl text-[var(--dds-ink-primary)]">Reservation Confirmed</h1>
            <p className="text-sm text-[var(--dds-ink-secondary)] leading-relaxed">
              The booking for <strong>{reservation.guestName}</strong> at <strong>{reservation.hotelName}</strong> has been confirmed.
            </p>
            {confirmRef && (
              <div className="p-4 bg-[var(--dds-status-success-bg)] rounded-xl border border-current/20 inline-block">
                <span className="text-[10px] text-[var(--dds-status-success)] uppercase font-mono font-semibold block mb-1">
                  Confirmation Code
                </span>
                <strong className="text-lg font-mono text-[var(--dds-ink-primary)]">{confirmRef}</strong>
              </div>
            )}
            <p className="text-xs text-[var(--dds-ink-muted)]">
              Confirmation recorded on the Kashvoya operations desk. No further action required.
            </p>
          </Card>
        </div>
      </TransactionCheckoutShell>
    );
  }

  if (successMsg === 'declined' || reservation.status === 'Rejected') {
    return (
      <TransactionCheckoutShell titleBadge="Reservation Declined">
        <div className="min-h-[60vh] flex items-center justify-center">
          <Card className="max-w-md w-full bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-8 text-center space-y-5 relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-1 bg-[var(--dds-status-danger)]" />
            <XCircle className="w-12 h-12 text-[var(--dds-status-danger)] mx-auto" />
            <h1 className="dds-editorial-title text-3xl text-[var(--dds-ink-primary)]">Request Declined</h1>
            <p className="text-sm text-[var(--dds-ink-secondary)] leading-relaxed">
              This reservation request has been marked as declined and the operations team has been notified to re-route inventory.
            </p>
          </Card>
        </div>
      </TransactionCheckoutShell>
    );
  }

  return (
    <TransactionCheckoutShell titleBadge="Hotel Acknowledgment Desk" maxWidthClassName="max-w-3xl">
      <div className="space-y-6">
        <div className="space-y-1">
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold inline-flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5" />
            <span>Reception Verification Portal</span>
          </p>
          <h1 className="dds-editorial-title text-3xl sm:text-4xl text-[var(--dds-ink-primary)]">
            {reservation.hotelName}
          </h1>
          <p className="text-sm text-[var(--dds-ink-muted)] flex items-center gap-1.5">
            <Building className="w-4 h-4" />
            <span>{reservation.hotelLocation}</span>
          </p>
        </div>

        <Card className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-8 shadow-[var(--dds-shadow-raised)] space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm">
            <div className="space-y-1">
              <span className="text-[11px] font-mono uppercase text-[var(--dds-ink-muted)]">Lead Guest</span>
              <p className="font-semibold text-[var(--dds-ink-primary)] flex items-center gap-2">
                <User className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" /> {reservation.guestName}
              </p>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] font-mono uppercase text-[var(--dds-ink-muted)]">Meal Plan</span>
              <p className="font-semibold text-[var(--dds-brand-primary)]">{reservation.mealPlan}</p>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] font-mono uppercase text-[var(--dds-ink-muted)]">Stay Dates</span>
              <p className="font-semibold text-[var(--dds-ink-primary)] flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
                {new Date(reservation.checkIn).toLocaleDateString(undefined, { dateStyle: 'medium' })} —{' '}
                {new Date(reservation.checkOut).toLocaleDateString(undefined, { dateStyle: 'medium' })}
              </p>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] font-mono uppercase text-[var(--dds-ink-muted)]">Rooms & Category</span>
              <p className="font-semibold text-[var(--dds-ink-primary)]">
                {reservation.roomsCount}× {reservation.roomType}
              </p>
            </div>
          </div>

          {reservation.specialRequests && (
            <div className="p-4 rounded-xl bg-[var(--dds-bg-subtle)] border dds-hairline space-y-1.5">
              <span className="text-[11px] font-mono uppercase text-[var(--dds-ink-muted)] flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" /> Special Requests
              </span>
              <p className="text-xs sm:text-sm text-[var(--dds-ink-secondary)] leading-relaxed">
                "{reservation.specialRequests}"
              </p>
            </div>
          )}

          {reservation.status === 'Cancelled' || reservation.confirmationStage === 'EXPIRED' ? (
            <p role="status">This request is closed. Please contact the operations team for help.</p>
          ) : action === null ? (
            <div className="pt-5 border-t dds-hairline flex flex-col sm:flex-row gap-3">
              <Button
                onClick={() => setAction('confirm')}
                className="flex-1 rounded-xl h-12 bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs sm:text-sm"
              >
                Accept & Confirm Booking
              </Button>
              <Button
                onClick={() => setAction('decline')}
                variant="outline"
                className="flex-1 rounded-xl h-12 dds-hairline text-[var(--dds-status-danger)] hover:bg-[var(--dds-status-danger-bg)] font-semibold text-xs sm:text-sm"
              >
                Decline Request
              </Button>
            </div>
          ) : action === 'confirm' ? (
            <form onSubmit={handleConfirm} className="pt-5 border-t dds-hairline space-y-5">
              <h2 className="text-sm font-semibold text-[var(--dds-status-success)] uppercase tracking-wider">
                Confirming Reservation
              </h2>
              <div className="space-y-2">
                <label htmlFor="hotel-reference" className="text-xs font-medium text-[var(--dds-ink-muted)] block">
                  Property Confirmation Reference *
                </label>
                <Input
                  id="hotel-reference"
                  required
                  placeholder="e.g. KC-REF-98721"
                  value={confirmRef}
                  onChange={(e) => setConfirmRef(e.target.value)}
                  className="bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl h-11 text-sm"
                />
              </div>

              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAction(null)}
                  disabled={submitting}
                  className="flex-1 rounded-xl h-11 dds-hairline font-semibold text-xs"
                >
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 rounded-xl h-11 bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Submit Confirmation'}
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleDecline} className="pt-5 border-t dds-hairline space-y-5">
              <h2 className="text-sm font-semibold text-[var(--dds-status-danger)] uppercase tracking-wider">
                Declining Reservation
              </h2>
              <div className="space-y-2">
                <label className="text-xs font-medium text-[var(--dds-ink-muted)] block">
                  Reason for Decline / Notes
                </label>
                <Textarea
                  required
                  placeholder="e.g. Fully booked / Maintenance for requested dates."
                  value={declineReason}
                  onChange={(e) => setDeclineReason(e.target.value)}
                  className="bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl min-h-[100px] text-sm"
                />
              </div>

              <div className="flex gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAction(null)}
                  disabled={submitting}
                  className="flex-1 rounded-xl h-11 dds-hairline font-semibold text-xs"
                >
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 rounded-xl h-11 bg-[var(--dds-status-danger)] text-white hover:opacity-90 font-semibold text-xs"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Confirm Decline'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>
    </TransactionCheckoutShell>
  );
}
