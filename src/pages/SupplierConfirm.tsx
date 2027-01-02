import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  ShieldCheck,
  User,
  XCircle,
} from 'lucide-react';
import { TransactionCheckoutShell } from '@/components/dds';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { API_BASE_URL } from '@/lib/api';
import { BRAND_CONFIG } from '@/config/brand';
import { toast } from 'sonner';

interface PublicSupplierConfirmation {
  isExpired: boolean;
  entityType: 'HOTEL_RESERVATION' | 'BOOKING' | 'CAB_RESERVATION';
  supplierName: string;
  itemTitle: string;
  summary?: {
    guestLabel?: string;
    scheduleLabel?: string;
    pickupLocation?: string;
    dropLocation?: string;
    serviceType?: string;
    reference?: string;
  };
  status: 'PENDING' | 'CONFIRMED' | 'DECLINED' | 'EXPIRED' | 'REVOKED';
  confirmationRef?: string | null;
  declineReason?: string | null;
  expiresAt?: string;
  respondedAt?: string | null;
}

function formatIstDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

export default function SupplierConfirm() {
  const { token } = useParams<{ token: string }>();
  const [data, setData] = useState<PublicSupplierConfirmation | null>(null);
  const [loading, setLoading] = useState(true);
  const [expiredError, setExpiredError] = useState<string | null>(null);
  const [mode, setMode] = useState<'idle' | 'confirm' | 'decline'>('idle');
  const [confirmationRef, setConfirmationRef] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadConfirmation = async () => {
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/supplier-confirm/public/${encodeURIComponent(token)}`);
      const body = await res.json().catch(() => ({}));
      if (res.status === 410) {
        setExpiredError(body.error || `This confirmation link expired. Please contact ${BRAND_CONFIG.name} operations.`);
        setData(null);
        return;
      }
      if (!res.ok) {
        setData(null);
        return;
      }
      setExpiredError(null);
      setData(body as PublicSupplierConfirmation);
    } catch {
      toast.error('Could not reach confirmation service. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfirmation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const submitResponse = async (action: 'CONFIRM' | 'DECLINE') => {
    if (!token) return;
    if (action === 'DECLINE' && !reason.trim()) {
      toast.error('Please enter a brief reason for declining.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch(`${API_BASE_URL}/supplier-confirm/public/${encodeURIComponent(token)}/respond`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'CONFIRM'
            ? { action: 'CONFIRM', ...(confirmationRef.trim() ? { confirmationRef: confirmationRef.trim() } : {}) }
            : { action: 'DECLINE', reason: reason.trim() }
        ),
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 || res.status === 410) {
        toast.error(body.error || 'This request was already updated.');
        await loadConfirmation();
        return;
      }
      if (!res.ok) {
        toast.error(body.error || 'Could not record response.');
        return;
      }
      setData((prev) =>
        prev
          ? {
              ...prev,
              status: body.status,
              confirmationRef: body.confirmationRef,
              declineReason: body.declineReason,
              respondedAt: body.respondedAt,
            }
          : prev
      );
      toast.success(action === 'CONFIRM' ? 'Availability confirmed!' : 'Decline recorded.');
    } catch {
      toast.error('Network error. Please retry.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <TransactionCheckoutShell titleBadge="Partner Confirmation">
        <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3">
          <Loader2 className="w-8 h-8 animate-spin text-[var(--dds-brand-primary)]" />
          <p className="text-xs font-mono uppercase tracking-widest text-[var(--dds-ink-muted)]">
            Loading request…
          </p>
        </div>
      </TransactionCheckoutShell>
    );
  }

  if (expiredError || !data) {
    return (
      <TransactionCheckoutShell titleBadge="Partner Confirmation">
        <div className="min-h-[60vh] flex items-center justify-center">
          <Card className="max-w-md w-full bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-8 text-center space-y-4">
            <AlertCircle className="w-12 h-12 text-[var(--dds-status-danger)] mx-auto" />
            <h1 className="dds-editorial-title text-2xl text-[var(--dds-ink-primary)]">
              {expiredError ? 'Link Expired or Replaced' : 'Invalid Confirmation Link'}
            </h1>
            <p className="text-sm text-[var(--dds-ink-muted)] leading-relaxed">
              {expiredError ||
                `This confirmation link is invalid or has been revoked. Please contact ${BRAND_CONFIG.name} operations.`}
            </p>
          </Card>
        </div>
      </TransactionCheckoutShell>
    );
  }

  if (data.status === 'CONFIRMED') {
    return (
      <TransactionCheckoutShell titleBadge="Confirmed">
        <div className="min-h-[60vh] flex items-center justify-center">
          <Card className="max-w-md w-full bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-8 text-center space-y-5 relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-1 bg-[var(--dds-status-success)]" />
            <CheckCircle2 className="w-12 h-12 text-[var(--dds-status-success)] mx-auto" />
            <h1 className="dds-editorial-title text-3xl text-[var(--dds-ink-primary)]">Confirmed</h1>
            <p className="text-sm text-[var(--dds-ink-secondary)]">
              Thank you, <strong>{data.supplierName}</strong>. Your confirmation for{' '}
              <strong>{data.itemTitle}</strong> has been logged on {BRAND_CONFIG.name}.
            </p>
            {data.confirmationRef && (
              <div className="p-3.5 bg-[var(--dds-status-success-bg)] rounded-xl border border-current/20 inline-block">
                <span className="text-[10px] uppercase font-mono font-semibold text-[var(--dds-status-success)] block mb-0.5">
                  Confirmation Reference
                </span>
                <strong className="text-base font-mono text-[var(--dds-ink-primary)]">
                  {data.confirmationRef}
                </strong>
              </div>
            )}
            <p className="text-xs text-[var(--dds-ink-muted)]">
              Recorded {formatIstDateTime(data.respondedAt)} IST. No further action needed.
            </p>
          </Card>
        </div>
      </TransactionCheckoutShell>
    );
  }

  if (data.status === 'DECLINED') {
    return (
      <TransactionCheckoutShell titleBadge="Declined">
        <div className="min-h-[60vh] flex items-center justify-center">
          <Card className="max-w-md w-full bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-8 text-center space-y-4 relative overflow-hidden">
            <div className="absolute top-0 inset-x-0 h-1 bg-[var(--dds-status-danger)]" />
            <XCircle className="w-12 h-12 text-[var(--dds-status-danger)] mx-auto" />
            <h1 className="dds-editorial-title text-3xl text-[var(--dds-ink-primary)]">Declined</h1>
            <p className="text-sm text-[var(--dds-ink-secondary)]">
              We recorded that you cannot accommodate <strong>{data.itemTitle}</strong>. The {BRAND_CONFIG.name} operations team has been notified.
            </p>
            {data.declineReason && (
              <p className="text-xs text-[var(--dds-ink-muted)] italic">“{data.declineReason}”</p>
            )}
          </Card>
        </div>
      </TransactionCheckoutShell>
    );
  }

  return (
    <TransactionCheckoutShell titleBadge="1-Tap WhatsApp Confirmation" maxWidthClassName="max-w-xl">
      <div className="space-y-5">
        <div className="space-y-1">
          <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{BRAND_CONFIG.name} · Quick Partner Confirm</span>
          </p>
          <h1 className="dds-editorial-title text-2xl sm:text-3xl text-[var(--dds-ink-primary)]">
            {data.itemTitle}
          </h1>
          <p className="text-sm text-[var(--dds-ink-muted)]">
            Hi {data.supplierName}, tap below to respond in 3 seconds — no login required.
          </p>
        </div>

        <Card className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-5 sm:p-7 space-y-5 shadow-[var(--dds-shadow-raised)]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            {data.summary?.guestLabel && (
              <div className="space-y-0.5">
                <span className="text-[11px] font-mono uppercase text-[var(--dds-ink-muted)]">Guest</span>
                <p className="font-semibold text-[var(--dds-ink-primary)] flex items-center gap-1.5">
                  <User className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                  <span>{data.summary.guestLabel}</span>
                </p>
              </div>
            )}
            {data.summary?.scheduleLabel && (
              <div className="space-y-0.5">
                <span className="text-[11px] font-mono uppercase text-[var(--dds-ink-muted)]">Dates</span>
                <p className="font-semibold text-[var(--dds-ink-primary)] flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                  <span>{data.summary.scheduleLabel}</span>
                </p>
              </div>
            )}
            {(data.summary?.pickupLocation || data.summary?.dropLocation) && (
              <div className="space-y-0.5 sm:col-span-2">
                <span className="text-[11px] font-mono uppercase text-[var(--dds-ink-muted)]">Route</span>
                <p className="font-semibold text-[var(--dds-ink-primary)] flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                  <span>
                    {data.summary.pickupLocation || 'TBD'} → {data.summary.dropLocation || 'TBD'}
                  </span>
                </p>
              </div>
            )}
            {data.expiresAt && (
              <div className="space-y-0.5 sm:col-span-2">
                <span className="text-[11px] font-mono uppercase text-[var(--dds-ink-muted)]">Link Expiry</span>
                <p className="text-xs font-medium text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{formatIstDateTime(data.expiresAt)} IST</span>
                </p>
              </div>
            )}
          </div>

          {mode === 'idle' ? (
            <div className="pt-4 border-t dds-hairline flex flex-col gap-3">
              <Button
                type="button"
                disabled={submitting}
                onClick={() => setMode('confirm')}
                className="w-full min-h-[52px] rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-sm gap-2"
              >
                <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                <span>Confirm Availability</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={submitting}
                onClick={() => setMode('decline')}
                className="w-full min-h-[48px] rounded-xl dds-hairline text-[var(--dds-status-danger)] hover:bg-[var(--dds-status-danger-bg)] font-semibold text-sm gap-2"
              >
                <XCircle className="w-4 h-4" aria-hidden="true" />
                <span>Decline Request</span>
              </Button>
            </div>
          ) : mode === 'confirm' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitResponse('CONFIRM');
              }}
              className="pt-4 border-t dds-hairline space-y-4"
            >
              <div className="space-y-1.5">
                <label htmlFor="sup-confirm-ref" className="text-xs font-medium text-[var(--dds-ink-muted)] block">
                  Your Reference / Voucher Code (optional)
                </label>
                <Input
                  id="sup-confirm-ref"
                  value={confirmationRef}
                  onChange={(e) => setConfirmationRef(e.target.value)}
                  placeholder="e.g. HB-104 or Driver Note"
                  className="h-11 rounded-xl bg-[var(--dds-bg-canvas)] border dds-hairline"
                />
              </div>
              <div className="flex gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMode('idle')}
                  disabled={submitting}
                  className="flex-1 min-h-[48px] rounded-xl dds-hairline"
                >
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 min-h-[48px] rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Submit Confirm'}
                </Button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitResponse('DECLINE');
              }}
              className="pt-4 border-t dds-hairline space-y-4"
            >
              <div className="space-y-1.5">
                <label htmlFor="sup-decline-reason" className="text-xs font-medium text-[var(--dds-ink-muted)] block">
                  Reason for Decline *
                </label>
                <Textarea
                  id="sup-decline-reason"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Sold out / vehicle under maintenance for these dates"
                  className="min-h-[96px] rounded-xl bg-[var(--dds-bg-canvas)] border dds-hairline"
                />
              </div>
              <div className="flex gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setMode('idle')}
                  disabled={submitting}
                  className="flex-1 min-h-[48px] rounded-xl dds-hairline"
                >
                  Back
                </Button>
                <Button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 min-h-[48px] rounded-xl bg-[var(--dds-status-danger)] text-white hover:opacity-90 font-semibold"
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
