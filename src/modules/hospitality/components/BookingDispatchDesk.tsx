import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Send,
  MailCheck,
  Pencil,
  Trash2,
  LogIn,
  LogOut as LogOutIcon,
  FileText,
  RefreshCw,
  Plus,
  Eye,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canDeleteHospitalityReservations, canManageHospitalityOperations } from '@/lib/rbac';
import {
  ExplicitPropertyNotice,
  HospStatusPill,
  SectionErrorBanner,
  SectionFreshness,
} from './shared/OperationalPrimitives';
import { PropertySwitcher } from './shared/PropertySwitcher';
import {
  addIstDaysIso,
  calculateStayNights,
  formatIstDate,
  formatIstDateTime,
  getIstTomorrowIso,
  isValidStayRange,
} from '../utils/istDate';
import {
  formatInr,
  getEmailStatusMeta,
  getReservationStatusTone,
  isMarketplaceReservation,
} from '../utils/hospitalityFormatters';
import type { EmailDispatchRecord, HotelRecord, ReservationRecord, RoomCategoryRecord } from '../types/hospitality';

interface BookingDispatchDeskProps {
  selectedHotelId: string;
  hotels: HotelRecord[];
  activeRole?: string | null;
  refreshSignal?: number;
  onRefreshParent?: () => void;
}

export const BookingDispatchDesk: React.FC<BookingDispatchDeskProps> = ({
  selectedHotelId,
  hotels,
  activeRole,
  refreshSignal = 0,
  onRefreshParent,
}) => {
  const canMutate = canManageHospitalityOperations(activeRole);
  const canDelete = canDeleteHospitalityReservations(activeRole);

  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [categories, setCategories] = useState<RoomCategoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitGuardRef = useRef(false);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const [dispatchForm, setDispatchForm] = useState(() => ({
    // Strictly never preselect hotels[0] when "All Properties" is active!
    hotelId: selectedHotelId && selectedHotelId !== 'ALL' ? selectedHotelId : '',
    guestName: '',
    guestEmail: '',
    guestPhone: '',
    checkIn: getIstTomorrowIso(),
    checkOut: addIstDaysIso(getIstTomorrowIso(), 2),
    roomType: '',
    roomsCount: '1',
    mealPlan: 'MAP',
    paymentStatus: 'Unpaid',
    ratePerNight: '',
    totalAmount: '',
    specialRequests: '',
  }));

  const [editing, setEditing] = useState<ReservationRecord | null>(null);
  const [editData, setEditData] = useState({
    guestName: '',
    guestEmail: '',
    guestPhone: '',
    paymentStatus: 'Unpaid',
    contractRate: '',
    totalAmount: '',
    specialRequests: '',
  });

  const [voucherTarget, setVoucherTarget] = useState<ReservationRecord | null>(null);
  const [voucherForm, setVoucherForm] = useState({ recipientEmail: '', customNotes: '' });
  const [previewTarget, setPreviewTarget] = useState<ReservationRecord | null>(null);
  const [emailLogsTarget, setEmailLogsTarget] = useState<ReservationRecord | null>(null);
  const [emailLogs, setEmailLogs] = useState<EmailDispatchRecord[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<ReservationRecord | null>(null);

  const loadReservations = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      const list = await hospitalityApi.getReservations({ hotelId: selectedHotelId }, controller.signal);
      if (seq !== reqSeqRef.current) return;
      setReservations(Array.isArray(list) ? list : []);
      setSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load dispatch reservations.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadReservations();
    return () => abortRef.current?.abort();
  }, [loadReservations, refreshSignal]);

  // Sync explicit property scope; when "ALL", clear form selection so user chooses explicitly
  useEffect(() => {
    if (selectedHotelId && selectedHotelId !== 'ALL') {
      setDispatchForm((f) =>
        f.hotelId === selectedHotelId
          ? f
          : { ...f, hotelId: selectedHotelId, roomType: '', ratePerNight: '', totalAmount: '' }
      );
    } else {
      setDispatchForm((f) =>
        !f.hotelId
          ? f
          : hotels.some((h) => h.id === f.hotelId)
            ? f
            : { ...f, hotelId: '', roomType: '', ratePerNight: '', totalAmount: '' }
      );
    }
  }, [selectedHotelId, hotels]);

  // Load room categories for explicitly selected property (abort on property switch)
  useEffect(() => {
    if (!dispatchForm.hotelId) {
      setCategories([]);
      return;
    }
    const controller = new AbortController();
    setCategories([]);
    hospitalityApi
      .getCategories(dispatchForm.hotelId, controller.signal)
      .then((cats) => {
        if (!controller.signal.aborted && Array.isArray(cats)) setCategories(cats);
      })
      .catch(() => {
        // Free-text fallback remains available
      });
    return () => controller.abort();
  }, [dispatchForm.hotelId]);

  const handleDispatchPropertyChange = (nextHotelId: string) => {
    setCategories([]);
    setDispatchForm((f) => ({
      ...f,
      hotelId: nextHotelId,
      roomType: '',
      ratePerNight: '',
      totalAmount: '',
    }));
  };

  const handleDispatchCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitGuardRef.current || submitting) return;
    if (!dispatchForm.hotelId) {
      toast.error('Please explicitly select a property before dispatching a booking request.');
      return;
    }
    if (!dispatchForm.guestName.trim()) {
      toast.error('Lead guest name is required.');
      return;
    }
    if (!isValidStayRange(dispatchForm.checkIn, dispatchForm.checkOut)) {
      toast.error('Check-out date must be after check-in date (Asia/Kolkata).');
      return;
    }

    submitGuardRef.current = true;
    setSubmitting(true);
    try {
      const nights = Math.max(1, calculateStayNights(dispatchForm.checkIn, dispatchForm.checkOut));
      const rate = Number(dispatchForm.ratePerNight) || 0;
      const roomsCount = Math.max(1, Number(dispatchForm.roomsCount) || 1);
      const computedTotal =
        Number(dispatchForm.totalAmount) > 0 ? Number(dispatchForm.totalAmount) : rate * roomsCount * nights;

      const created = await hospitalityApi.createReservation({
        hotelId: dispatchForm.hotelId,
        guestName: dispatchForm.guestName.trim(),
        guestEmail: dispatchForm.guestEmail.trim() || undefined,
        guestPhone: dispatchForm.guestPhone.trim() || undefined,
        checkIn: dispatchForm.checkIn,
        checkOut: dispatchForm.checkOut,
        roomType: dispatchForm.roomType.trim() || 'Standard',
        roomsCount,
        mealPlan: dispatchForm.mealPlan,
        paymentStatus: dispatchForm.paymentStatus,
        contractRate: rate,
        totalAmount: computedTotal,
        specialRequests: dispatchForm.specialRequests.trim() || undefined,
        dispatchEmailImmediately: true,
      });

      const notify = created.deliveryMessage && !created.receptionEmailSent ? toast.warning : toast.success;
      notify('Booking request created.', { description: created.deliveryMessage });
      setDispatchForm((prev) => ({
        ...prev,
        guestName: '',
        guestEmail: '',
        guestPhone: '',
        ratePerNight: '',
        totalAmount: '',
        specialRequests: '',
      }));
      await loadReservations();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Dispatch failed.');
    } finally {
      setSubmitting(false);
      submitGuardRef.current = false;
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSubmitting(true);
    try {
      await hospitalityApi.updateReservation(editing.id, {
        guestName: editData.guestName.trim(),
        guestEmail: editData.guestEmail.trim(),
        guestPhone: editData.guestPhone.trim(),
        paymentStatus: editData.paymentStatus,
        contractRate: Number(editData.contractRate) || 0,
        totalAmount: Number(editData.totalAmount) || 0,
        specialRequests: editData.specialRequests,
      });
      toast.success('Reservation updated.');
      setEditing(null);
      await loadReservations();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update booking.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoucherSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voucherTarget || submitting) return;
    setSubmitting(true);
    try {
      const delivery = await hospitalityApi.dispatchGuestVoucher(voucherTarget.id, {
        recipientEmail: voucherForm.recipientEmail.trim() || undefined,
        customNotes: voucherForm.customNotes.trim() || undefined,
      });
      const notify = delivery.simulated || delivery.dispatchResult?.alreadySent ? toast.warning : toast.success;
      notify(delivery.message);
      setVoucherTarget(null);
      await loadReservations();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to send voucher.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenLogs = async (res: ReservationRecord) => {
    setEmailLogs([]);
    setEmailLogsTarget(res);
    try {
      const logs = await hospitalityApi.getReservationEmailLogs(res.id);
      setEmailLogs(Array.isArray(logs) ? logs : []);
    } catch {
      setEmailLogs([]);
    }
  };

  const clearInterruptedEmail = async (log: EmailDispatchRecord) => {
    if (
      !emailLogsTarget ||
      !window.confirm(`Have you checked the provider history and verified this email to ${log.recipientEmail} was never sent?`)
    ) {
      return;
    }
    setSubmitting(true);
    try {
      await hospitalityApi.releaseInterruptedEmail(emailLogsTarget.id, log.id, log.attempts);
      setEmailLogs((current) => current.map((entry) => (entry.id === log.id ? { ...entry, status: 'FAILED' } : entry)));
      toast.success('Review recorded. You can now resend the email from the reservation.');
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Could not record the delivery review.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendEmail = async (res: ReservationRecord, emailType: string) => {
    try {
      const delivery = await hospitalityApi.resendReservationEmail(res.id, emailType);
      const notify = delivery.simulated || delivery.result?.alreadySent ? toast.warning : toast.success;
      notify(delivery.message);
      await loadReservations();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to dispatch email.');
    }
  };

  const handleCheckIn = async (res: ReservationRecord) => {
    try {
      await hospitalityApi.checkInGuest(res.id, {
        assignedRoomNumber: res.assignedRoomNumber || undefined,
      });
      toast.success(`${res.guestName} checked in.`);
      await loadReservations();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Check-in failed.');
    }
  };

  const handleCheckOut = async (res: ReservationRecord) => {
    try {
      await hospitalityApi.checkOutGuest(res.id);
      toast.success(`${res.guestName} checked out.`);
      await loadReservations();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Check-out failed.');
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await hospitalityApi.deleteReservation(deleteTarget.id);
      toast.success('Reservation deleted.');
      setDeleteTarget(null);
      await loadReservations();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Delete failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      {error && (
        <SectionErrorBanner message={error} onRetry={loadReservations} preservedData={reservations.length > 0} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl font-semibold tracking-tight flex items-center gap-2 text-[var(--ws-ink)]">
            <Send className="h-5 w-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            Live Hotel Booking &amp; Voucher Dispatch Desk
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs sm:text-sm text-[var(--ws-ink-muted)]">
              Dispatch hotel requests, preview vouchers, verify delivery outcomes, and recover interrupted emails.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          {canMutate && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => document.getElementById('dispatch-guest-name')?.focus()}
              className="gap-1.5 h-9 rounded-xl text-xs"
            >
              <Plus className="h-3.5 w-3.5" /> New Booking
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={loadReservations} className="gap-1.5 h-9 rounded-xl text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      {canMutate && (
        <form onSubmit={handleDispatchCreate} className="hosp-panel p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ws-ink)]">
              <Plus className="h-4 w-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
              Quick Booking Request Dispatch
            </div>
            <span className="text-[11px] text-[var(--ws-ink-muted)]">IST dates · Duplicate submission guarded</span>
          </div>

          {!dispatchForm.hotelId && (
            <ExplicitPropertyNotice context="before dispatching a new booking request" />
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label htmlFor="dispatch-property" className="text-xs font-medium">Property *</label>
              <PropertySwitcher
                id="dispatch-property"
                hotels={hotels}
                value={dispatchForm.hotelId}
                onChange={handleDispatchPropertyChange}
                allowAll={false}
                placeholder="Select Property"
                ariaLabel="Dispatch target property"
                className="w-full"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Room Category</label>
              {categories.length > 0 ? (
                <select
                  value={dispatchForm.roomType}
                  onChange={(e) => {
                    const cat = categories.find((c) => c.name === e.target.value);
                    setDispatchForm((f) => ({
                      ...f,
                      roomType: e.target.value,
                      ratePerNight: cat ? String(cat.basePrice) : '',
                    }));
                  }}
                  className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 text-sm"
                >
                  <option value="">Standard (no preference)</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name} ({formatInr(c.basePrice)})
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  value={dispatchForm.roomType}
                  onChange={(e) => setDispatchForm((f) => ({ ...f, roomType: e.target.value }))}
                  placeholder="Room category"
                  className="h-9 rounded-xl"
                />
              )}
            </div>
            <div className="space-y-1">
              <label htmlFor="dispatch-guest-name" className="text-xs font-medium">Guest Name *</label>
              <Input
                id="dispatch-guest-name"
                required
                value={dispatchForm.guestName}
                onChange={(e) => setDispatchForm((f) => ({ ...f, guestName: e.target.value }))}
                placeholder="Guest Full Name (e.g. Aarav Sharma)"
                className="h-9 rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Guest Email</label>
              <Input
                type="email"
                value={dispatchForm.guestEmail}
                onChange={(e) => setDispatchForm((f) => ({ ...f, guestEmail: e.target.value }))}
                placeholder="guest@domain.com"
                className="h-9 rounded-xl"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Guest Phone</label>
              <Input
                value={dispatchForm.guestPhone}
                onChange={(e) => setDispatchForm((f) => ({ ...f, guestPhone: e.target.value }))}
                placeholder="Phone / WhatsApp (+91...)"
                className="h-9 rounded-xl"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Check-In (IST)</label>
              <Input
                type="date"
                value={dispatchForm.checkIn}
                onChange={(e) => setDispatchForm((f) => ({ ...f, checkIn: e.target.value }))}
                className="h-9 rounded-xl font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Check-Out (IST)</label>
              <Input
                type="date"
                value={dispatchForm.checkOut}
                onChange={(e) => setDispatchForm((f) => ({ ...f, checkOut: e.target.value }))}
                className="h-9 rounded-xl font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Payment Status</label>
              <select
                value={dispatchForm.paymentStatus}
                onChange={(e) => setDispatchForm((f) => ({ ...f, paymentStatus: e.target.value }))}
                className="w-full h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-sm"
              >
                <option value="Unpaid">Unpaid</option>
                <option value="Partial">Partial</option>
                <option value="Paid">Paid</option>
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Rate / Night (₹)</label>
              <Input
                type="number"
                min={0}
                value={dispatchForm.ratePerNight}
                onChange={(e) => setDispatchForm((f) => ({ ...f, ratePerNight: e.target.value }))}
                placeholder="0"
                className="h-9 rounded-xl font-mono"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Client Total (₹)</label>
              <Input
                type="number"
                min={0}
                value={dispatchForm.totalAmount}
                onChange={(e) => setDispatchForm((f) => ({ ...f, totalAmount: e.target.value }))}
                placeholder="0"
                className="h-9 rounded-xl font-mono"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Input
              value={dispatchForm.specialRequests}
              onChange={(e) => setDispatchForm((f) => ({ ...f, specialRequests: e.target.value }))}
              placeholder="Special requests, airport pickup notes, meal preferences…"
              className="flex-1 min-w-[220px] h-9 rounded-xl"
            />
            <Button
              type="submit"
              disabled={submitting || !dispatchForm.hotelId}
              className="gap-1.5 h-9 rounded-xl bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] font-semibold"
            >
              <Send className="h-4 w-4" aria-hidden="true" /> Confirm Dispatch &amp; Email
            </Button>
          </div>
        </form>
      )}

      {/* Dispatched Bookings Ledger */}
      <div className="hosp-panel overflow-hidden">
        <div className="overflow-x-auto hosp-scroll-thin">
          <table className="w-full text-sm text-left hosp-table">
            <thead>
              <tr>
                <th className="py-3 px-4">Voucher / Guest</th>
                <th className="py-3 px-4">Property</th>
                <th className="py-3 px-4">Voucher &amp; Delivery</th>
                <th className="py-3 px-4">Totals</th>
                <th className="py-3 px-4 text-right">Dispatch Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ws-border)]">
              {reservations.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[var(--ws-ink-muted)]">
                    No dispatched booking vouchers found.
                  </td>
                </tr>
              ) : (
                reservations.map((res) => {
                  const latestEmail = res.emailDispatches?.[0] || null;
                  const latestMeta = latestEmail ? getEmailStatusMeta(latestEmail) : null;
                  return (
                    <tr key={res.id}>
                      <td className="py-3.5 px-4">
                        <p className="font-semibold text-[var(--ws-ink)]">{res.guestName}</p>
                        <p className="text-xs font-mono text-[var(--ws-ink-muted)]">
                          {res.bookingReference || res.id.slice(0, 8)}
                        </p>
                        <p className="text-xs text-[var(--ws-ink-muted)]">{res.guestEmail || 'No guest email'}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <p className="font-medium text-[var(--ws-ink)]">{res.hotel?.name || 'Property'}</p>
                        <p className="text-xs text-[var(--ws-ink-muted)] ws-num">
                          {res.roomType} • {formatIstDate(res.checkIn)}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <HospStatusPill
                            label={res.guestVoucherDispatched && res.status === 'Confirmed' ? 'Voucher Dispatched' : res.status}
                            tone={getReservationStatusTone(res.status)}
                          />
                          {latestMeta && (
                            <HospStatusPill label={`Mail: ${latestMeta.label}`} tone={latestMeta.tone} />
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--ws-ink-muted)]">
                          {res.paymentStatus || 'Unpaid'}
                          {latestEmail?.sentAt || latestEmail?.lastAttemptAt
                            ? ` · ${formatIstDateTime(latestEmail.sentAt || latestEmail.lastAttemptAt)}`
                            : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs ws-num">
                        <p className="font-semibold text-[var(--ws-ink)]">{formatInr(res.totalAmount)}</p>
                        <p className="text-[var(--ws-ink-muted)]">Dues: {formatInr(res.hotelDues)}</p>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <Button size="sm" variant="outline" onClick={() => setPreviewTarget(res)} className="h-7 px-2 text-xs gap-1 rounded-lg">
                            <Eye className="h-3 w-3" /> Preview
                          </Button>
                          {canMutate && (
                            <>
                              <Button size="sm" variant="outline" onClick={() => handleOpenLogs(res)} className="h-7 px-2 text-xs gap-1 rounded-lg">
                                <FileText className="h-3 w-3" /> Logs
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setEditing(res);
                                  setEditData({
                                    guestName: res.guestName || '',
                                    guestEmail: res.guestEmail || '',
                                    guestPhone: res.guestPhone || '',
                                    paymentStatus: res.paymentStatus || 'Unpaid',
                                    contractRate: String(res.contractRate ?? 0),
                                    totalAmount: String(res.totalAmount ?? 0),
                                    specialRequests: res.specialRequests || '',
                                  });
                                }}
                                className="h-7 px-2 text-xs gap-1 rounded-lg"
                              >
                                <Pencil className="h-3 w-3" /> Edit
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={isMarketplaceReservation(res) && !['Confirmed', 'Checked-In', 'Checked-Out'].includes(res.status)}
                                onClick={() => {
                                  setVoucherTarget(res);
                                  setVoucherForm({ recipientEmail: res.guestEmail || '', customNotes: '' });
                                }}
                                className="h-7 px-2 text-xs gap-1 rounded-lg text-[var(--ws-ok-ink)]"
                              >
                                <MailCheck className="h-3 w-3" /> Send Voucher
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={!['Pending', 'Sent', 'Hold'].includes(res.status)}
                                onClick={() => handleResendEmail(res, res.status === 'Pending' ? 'CONFIRMATION_REQUEST' : 'REMINDER')}
                                className="h-7 px-2 text-xs rounded-lg"
                              >
                                {res.status === 'Pending' ? 'Send to Hotel' : 'Remind Hotel'}
                              </Button>
                              {(res.status === 'Confirmed' || (!isMarketplaceReservation(res) && ['Pending', 'Sent', 'Hold'].includes(res.status))) &&
                                (res.roomsCount > 1 || !res.assignedRoomNumber ? (
                                  <a className="text-xs underline self-center text-[var(--ws-accent-ink)]" href="/hospitality?tab=overview">
                                    Assign rooms at check-in
                                  </a>
                                ) : (
                                  <Button size="sm" variant="outline" onClick={() => handleCheckIn(res)} className="h-7 px-2 text-xs gap-1 rounded-lg">
                                    <LogIn className="h-3 w-3" /> In
                                  </Button>
                                ))}
                              {res.status === 'Checked-In' && (
                                <Button size="sm" variant="outline" onClick={() => handleCheckOut(res)} className="h-7 px-2 text-xs gap-1 rounded-lg">
                                  <LogOutIcon className="h-3 w-3" /> Out
                                </Button>
                              )}
                            </>
                          )}
                          {canDelete && !isMarketplaceReservation(res) && res.status !== 'Checked-In' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setDeleteTarget(res)}
                              className="h-7 px-2 text-xs text-destructive rounded-lg"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Voucher & Email Preview Dialog (React JSX — no raw HTML injection) */}
      <Dialog open={Boolean(previewTarget)} onOpenChange={(o) => !o && setPreviewTarget(null)}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--ws-accent-ink)]" />
              Voucher &amp; Confirmation Preview
            </DialogTitle>
          </DialogHeader>
          {previewTarget && (
            <div className="rounded-xl border border-[var(--ws-border-strong)] overflow-hidden text-xs">
              <div className="hosp-hero-band p-4">
                <p className="text-[10px] uppercase tracking-widest text-[#F0CF8F]">Kashmir Curators · Guest Voucher Preview</p>
                <p className="text-base font-semibold text-[#F8F9F6] mt-0.5">{previewTarget.hotel?.name || 'Partner Property'}</p>
                <p className="text-[11px] text-[#F8F9F6]/75">
                  Ref: {previewTarget.bookingReference || previewTarget.id} · CRS: {previewTarget.hotelConfirmationNumber || 'Pending hotel confirmation'}
                </p>
              </div>
              <div className="p-4 space-y-2.5 bg-[var(--ws-surface)]">
                <div className="grid grid-cols-2 gap-2 ws-num">
                  <div>
                    <span className="text-[10px] uppercase text-[var(--ws-ink-muted)] block">Guest</span>
                    <span className="font-semibold">{previewTarget.guestName}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-[var(--ws-ink-muted)] block">Room &amp; Plan</span>
                    <span className="font-semibold">{previewTarget.roomsCount} × {previewTarget.roomType} ({previewTarget.mealPlan})</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-[var(--ws-ink-muted)] block">Check-In (IST)</span>
                    <span className="font-semibold">{formatIstDate(previewTarget.checkIn)}</span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase text-[var(--ws-ink-muted)] block">Check-Out (IST)</span>
                    <span className="font-semibold">{formatIstDate(previewTarget.checkOut)}</span>
                  </div>
                </div>
                {previewTarget.specialRequests && (
                  <p className="text-[11px] text-[var(--ws-ink-soft)] pt-2 border-t border-[var(--ws-border)]">
                    <strong>Notes:</strong> {previewTarget.specialRequests}
                  </p>
                )}
                {isMarketplaceReservation(previewTarget) && !['Confirmed', 'Checked-In', 'Checked-Out'].includes(previewTarget.status) && (
                  <p className="text-[11px] text-[var(--ws-gold-ink)] bg-[var(--ws-gold-soft)] p-2 rounded-lg">
                    Paid marketplace stays require verified payment and hotel CRS confirmation before voucher dispatch.
                  </p>
                )}
                <p className="text-[10px] text-[var(--ws-ink-muted)] pt-1">
                  Recipient: {previewTarget.guestEmail || 'No email recorded'} · Preview only — does not transmit email.
                </p>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Amend Booking Voucher</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <Input required value={editData.guestName} onChange={(e) => setEditData((d) => ({ ...d, guestName: e.target.value }))} placeholder="Guest name" />
            <div className="grid grid-cols-2 gap-3">
              <Input type="email" value={editData.guestEmail} onChange={(e) => setEditData((d) => ({ ...d, guestEmail: e.target.value }))} placeholder="Guest email" />
              <Input value={editData.guestPhone} onChange={(e) => setEditData((d) => ({ ...d, guestPhone: e.target.value }))} placeholder="Guest phone" />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <select value={editData.paymentStatus} onChange={(e) => setEditData((d) => ({ ...d, paymentStatus: e.target.value }))} className="h-9 rounded-md border border-input bg-background px-2 text-sm">
                <option value="Unpaid">Unpaid</option>
                <option value="Partial">Partial</option>
                <option value="Paid">Paid</option>
              </select>
              <Input type="number" value={editData.contractRate} onChange={(e) => setEditData((d) => ({ ...d, contractRate: e.target.value }))} placeholder="Contract rate" />
              <Input type="number" value={editData.totalAmount} onChange={(e) => setEditData((d) => ({ ...d, totalAmount: e.target.value }))} placeholder="Total amount" />
            </div>
            <Input value={editData.specialRequests} onChange={(e) => setEditData((d) => ({ ...d, specialRequests: e.target.value }))} placeholder="Special requests" />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>Update Voucher</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Send Guest Voucher Dialog */}
      <Dialog open={Boolean(voucherTarget)} onOpenChange={(o) => !o && setVoucherTarget(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Dispatch Official Guest Voucher</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleVoucherSend} className="space-y-3">
            <Input required type="email" value={voucherForm.recipientEmail} onChange={(e) => setVoucherForm((v) => ({ ...v, recipientEmail: e.target.value }))} placeholder="Recipient guest email" />
            <Input value={voucherForm.customNotes} onChange={(e) => setVoucherForm((v) => ({ ...v, customNotes: e.target.value }))} placeholder="Concierge check-in instructions (optional)" />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setVoucherTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={submitting} className="bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
                Approve &amp; Dispatch
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Email Logs Dialog */}
      <Dialog open={Boolean(emailLogsTarget)} onOpenChange={(o) => !o && setEmailLogsTarget(null)}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>Email Delivery Audit: {emailLogsTarget?.guestName}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 max-h-80 overflow-y-auto hosp-scroll-thin text-xs">
            {emailLogs.length === 0 ? (
              <p className="text-[var(--ws-ink-muted)] py-6 text-center">No SMTP/Resend logs recorded yet.</p>
            ) : (
              emailLogs.map((log) => {
                const meta = getEmailStatusMeta(log);
                return (
                  <div key={log.id} className="rounded-xl border border-[var(--ws-border)] p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Badge variant="outline">{log.emailType}</Badge>
                      <HospStatusPill label={meta.label} tone={meta.tone} />
                    </div>
                    <p className="font-medium text-[var(--ws-ink)]">{log.subject}</p>
                    <p className="text-[var(--ws-ink-muted)]">
                      To: {log.recipientEmail} • Provider: {log.provider || 'Unknown'} • Attempts: {log.attempts ?? 1}
                    </p>
                    <p className="text-[11px] text-[var(--ws-ink-soft)]">{meta.description}</p>
                    {(log.sentAt || log.lastAttemptAt || log.createdAt) && (
                      <p className="text-[11px] text-[var(--ws-ink-muted)] ws-num">
                        Timestamp: {formatIstDateTime(log.sentAt || log.lastAttemptAt || log.createdAt)} IST
                      </p>
                    )}
                    {log.errorMessage && (
                      <p className="text-[11px] text-[var(--ws-err-ink)]">{log.errorMessage}</p>
                    )}
                    {log.status === 'DELIVERY_UNKNOWN' && (
                      <div className="pt-1 space-y-1.5">
                        <p className="text-[var(--ws-err-ink)]">
                          Delivery was interrupted. Check the provider’s sent messages before trying again.
                        </p>
                        {canMutate && (
                          <Button size="sm" variant="outline" disabled={submitting} onClick={() => clearInterruptedEmail(log)}>
                            I verified this email was not sent
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>Confirm Deletion</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Delete reservation for <span className="font-semibold text-foreground">{deleteTarget?.guestName}</span>?
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={handleDeleteConfirm} disabled={submitting}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default BookingDispatchDesk;
