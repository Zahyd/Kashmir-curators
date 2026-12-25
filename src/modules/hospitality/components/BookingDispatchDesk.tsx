import React, { useState, useEffect, useCallback } from 'react';
import {
  Send,
  MailCheck,
  Pencil,
  Trash2,
  LogIn,
  LogOut as LogOutIcon,
  FileText,
  RefreshCw,
  AlertCircle,
  Plus,
  ChevronDown,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canDeleteHospitalityReservations, canManageHospitalityOperations } from '@/lib/rbac';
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
  const [submitting, setSubmitting] = useState(false);

  const [dispatchForm, setDispatchForm] = useState({
    hotelId: '',
    guestName: '',
    guestEmail: '',
    guestPhone: '',
    checkIn: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    checkOut: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    roomType: '',
    roomsCount: '1',
    mealPlan: 'MAP',
    paymentStatus: 'Unpaid',
    ratePerNight: '',
    totalAmount: '',
    specialRequests: '',
  });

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
  const [emailLogsTarget, setEmailLogsTarget] = useState<ReservationRecord | null>(null);
  const [emailLogs, setEmailLogs] = useState<EmailDispatchRecord[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<ReservationRecord | null>(null);

  const loadReservations = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await hospitalityApi.getReservations({ hotelId: selectedHotelId });
      setReservations(Array.isArray(list) ? list : []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load dispatch reservations.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    loadReservations();
  }, [loadReservations, refreshSignal]);

  useEffect(() => {
    const hotelId = selectedHotelId !== 'ALL' ? selectedHotelId : hotels[0]?.id;
    if (!hotelId) return;
    setDispatchForm(f => f.hotelId && (selectedHotelId === 'ALL' || f.hotelId === hotelId)
      ? f : { ...f, hotelId, roomType: '', ratePerNight: '', totalAmount: '' });
  }, [selectedHotelId, hotels]);

  useEffect(() => {
    let current = true;
    setCategories([]);
    if (dispatchForm.hotelId) {
      hospitalityApi.getCategories(dispatchForm.hotelId)
        .then(cats => { if (current && Array.isArray(cats)) setCategories(cats); })
        .catch(() => { /* The free-text field remains available. */ });
    }
    return () => { current = false; };
  }, [dispatchForm.hotelId]);

  const handleDispatchCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dispatchForm.hotelId || !dispatchForm.guestName.trim()) {
      toast.error('Property and guest name are required.');
      return;
    }
    setSubmitting(true);
    try {
      const nights = Math.max(
        1,
        Math.round(
          (new Date(dispatchForm.checkOut).getTime() - new Date(dispatchForm.checkIn).getTime()) /
            (1000 * 60 * 60 * 24)
        ) || 1
      );
      const rate = Number(dispatchForm.ratePerNight) || 0;
      const rooms = Math.max(1, Number(dispatchForm.roomsCount) || 1);
      const computedTotal =
        Number(dispatchForm.totalAmount) > 0 ? Number(dispatchForm.totalAmount) : rate * rooms * nights;

      const created = await hospitalityApi.createReservation({
        hotelId: dispatchForm.hotelId,
        guestName: dispatchForm.guestName.trim(),
        guestEmail: dispatchForm.guestEmail.trim() || undefined,
        guestPhone: dispatchForm.guestPhone.trim() || undefined,
        checkIn: dispatchForm.checkIn,
        checkOut: dispatchForm.checkOut,
        roomType: dispatchForm.roomType.trim() || 'Standard',
        roomsCount: rooms,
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
    } catch (err: any) {
      toast.error(err?.message || 'Dispatch failed.');
    } finally {
      setSubmitting(false);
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update booking.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVoucherSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voucherTarget) return;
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send voucher.');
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
    if (!emailLogsTarget || !window.confirm(`Have you checked the provider history and verified this email to ${log.recipientEmail} was never sent?`)) return;
    setSubmitting(true);
    try {
      await hospitalityApi.releaseInterruptedEmail(emailLogsTarget.id, log.id, log.attempts);
      setEmailLogs(current => current.map(entry => entry.id === log.id ? { ...entry, status: 'FAILED' } : entry));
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to dispatch email.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Check-in failed.');
    }
  };

  const handleCheckOut = async (res: ReservationRecord) => {
    try {
      await hospitalityApi.checkOutGuest(res.id);
      toast.success(`${res.guestName} checked out.`);
      await loadReservations();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Check-out failed.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Delete failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex items-center justify-between text-sm text-destructive">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={loadReservations}>
            Retry
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Send className="h-5 w-5 text-emerald-500" />
            Live Hotel Booking &amp; Voucher Dispatch Desk
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Dispatch new hotel room requests, manage guest booking vouchers, and audit SMTP delivery logs.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canMutate && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => document.getElementById('dispatch-guest-name')?.focus()}
              className="gap-1.5"
            >
              <Plus className="h-3.5 w-3.5" /> New Booking
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={loadReservations} className="gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>
      </div>

      {canMutate && (
        <form onSubmit={handleDispatchCreate} className="rounded-2xl border border-border bg-card p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Plus className="h-4 w-4 text-emerald-500" /> Quick Booking Request Dispatch
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Property *</label>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    className="w-full h-9 justify-between px-2.5 text-sm font-normal"
                  >
                    <span className="truncate">
                      {hotels.find((h) => h.id === dispatchForm.hotelId)?.name || 'Select Property'}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent className="w-64">
                  {hotels.map((h) => (
                    <DropdownMenuItem
                      key={h.id}
                      onClick={() => setDispatchForm(f => ({ ...f, hotelId: h.id, roomType: '', ratePerNight: '', totalAmount: '' }))}
                    >
                      {h.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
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
                  className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="">Standard (no preference)</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name} (₹{c.basePrice.toLocaleString('en-IN')})
                    </option>
                  ))}
                </select>
              ) : (
                <Input
                  value={dispatchForm.roomType}
                  onChange={(e) => setDispatchForm((f) => ({ ...f, roomType: e.target.value }))}
                  placeholder="Room category"
                />
              )}
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Guest Name *</label>
              <Input
                id="dispatch-guest-name"
                required
                value={dispatchForm.guestName}
                onChange={(e) => setDispatchForm((f) => ({ ...f, guestName: e.target.value }))}
                placeholder="Guest Full Name (e.g. Aarav Sharma)"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Guest Email</label>
              <Input
                type="email"
                value={dispatchForm.guestEmail}
                onChange={(e) => setDispatchForm((f) => ({ ...f, guestEmail: e.target.value }))}
                placeholder="guest@domain.com"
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
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Check-In</label>
              <Input
                type="date"
                value={dispatchForm.checkIn}
                onChange={(e) => setDispatchForm((f) => ({ ...f, checkIn: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Check-Out</label>
              <Input
                type="date"
                value={dispatchForm.checkOut}
                onChange={(e) => setDispatchForm((f) => ({ ...f, checkOut: e.target.value }))}
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Payment Status</label>
              <select
                value={dispatchForm.paymentStatus}
                onChange={(e) => setDispatchForm((f) => ({ ...f, paymentStatus: e.target.value }))}
                className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm"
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
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Input
              value={dispatchForm.specialRequests}
              onChange={(e) => setDispatchForm((f) => ({ ...f, specialRequests: e.target.value }))}
              placeholder="Special requests, airport pickup notes, meal preferences..."
              className="flex-1 min-w-[220px]"
            />
            <Button type="submit" disabled={submitting} className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white">
              <Send className="h-4 w-4" /> Confirm Dispatch &amp; Email
            </Button>
          </div>
        </form>
      )}

      {/* Dispatched Bookings Ledger */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/60 text-xs uppercase text-muted-foreground border-b border-border">
              <tr>
                <th className="py-3 px-4">Voucher / Guest</th>
                <th className="py-3 px-4">Property</th>
                <th className="py-3 px-4">Voucher State</th>
                <th className="py-3 px-4">Totals</th>
                <th className="py-3 px-4 text-right">Dispatch Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {reservations.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted-foreground">
                    No dispatched booking vouchers found.
                  </td>
                </tr>
              ) : (
                reservations.map((res) => (
                  <tr key={res.id} className="hover:bg-muted/30">
                    <td className="py-3.5 px-4">
                      <p className="font-semibold">{res.guestName}</p>
                      <p className="text-xs font-mono text-muted-foreground">
                        {res.bookingReference || res.id.slice(0, 8)}
                      </p>
                      <p className="text-xs text-muted-foreground">{res.guestEmail || 'No guest email'}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <p className="font-medium">{res.hotel?.name || 'Property'}</p>
                      <p className="text-xs text-muted-foreground">
                        {res.roomType} • {new Date(res.checkIn).toLocaleDateString('en-IN')}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 space-y-1">
                      <Badge variant={res.guestVoucherDispatched ? 'default' : 'outline'} className="text-[11px]">
                        {res.guestVoucherDispatched && res.status === 'Confirmed' ? 'Voucher Dispatched' : res.status}
                      </Badge>
                      <p className="text-[11px] text-muted-foreground">{res.paymentStatus || 'Unpaid'}</p>
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <p className="font-semibold">₹{Number(res.totalAmount || 0).toLocaleString('en-IN')}</p>
                      <p className="text-muted-foreground">Dues: ₹{Number(res.hotelDues || 0).toLocaleString('en-IN')}</p>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {canMutate && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => handleOpenLogs(res)} className="h-7 px-2 text-xs gap-1">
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
                              className="h-7 px-2 text-xs gap-1"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={res.idempotencyKey?.startsWith('marketplace:') && !['Confirmed', 'Checked-In', 'Checked-Out'].includes(res.status)}
                              onClick={() => {
                                setVoucherTarget(res);
                                setVoucherForm({ recipientEmail: res.guestEmail || '', customNotes: '' });
                              }}
                              className="h-7 px-2 text-xs gap-1 text-emerald-600"
                            >
                              <MailCheck className="h-3 w-3" /> Send Voucher
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!['Pending', 'Sent', 'Hold'].includes(res.status)}
                              onClick={() => handleResendEmail(res, res.status === 'Pending' ? 'CONFIRMATION_REQUEST' : 'REMINDER')}
                              className="h-7 px-2 text-xs"
                            >
                              {res.status === 'Pending' ? 'Send to Hotel' : 'Remind Hotel'}
                            </Button>
                            {(res.status === 'Confirmed' || (!res.idempotencyKey?.startsWith('marketplace:') && ['Pending', 'Sent', 'Hold'].includes(res.status))) && (
                              res.roomsCount > 1 || !res.assignedRoomNumber ? (
                                <a className="text-xs underline" href="/hospitality?tab=overview">Assign rooms at check-in</a>
                              ) : (
                              <Button size="sm" variant="outline" onClick={() => handleCheckIn(res)} className="h-7 px-2 text-xs gap-1">
                                <LogIn className="h-3 w-3" /> In
                              </Button>
                              )
                            )}
                            {res.status === 'Checked-In' && (
                              <Button size="sm" variant="outline" onClick={() => handleCheckOut(res)} className="h-7 px-2 text-xs gap-1">
                                <LogOutIcon className="h-3 w-3" /> Out
                              </Button>
                            )}
                          </>
                        )}
                        {canDelete && !res.idempotencyKey?.startsWith('marketplace:') && res.status !== 'Checked-In' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleteTarget(res)}
                            className="h-7 px-2 text-xs text-destructive"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Dialog */}
      <Dialog open={Boolean(editing)} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Amend Booking Voucher</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <Input
              required
              value={editData.guestName}
              onChange={(e) => setEditData((d) => ({ ...d, guestName: e.target.value }))}
              placeholder="Guest name"
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                type="email"
                value={editData.guestEmail}
                onChange={(e) => setEditData((d) => ({ ...d, guestEmail: e.target.value }))}
                placeholder="Guest email"
              />
              <Input
                value={editData.guestPhone}
                onChange={(e) => setEditData((d) => ({ ...d, guestPhone: e.target.value }))}
                placeholder="Guest phone"
              />
            </div>
            <div className="grid grid-cols-3 gap-3">
              <select
                value={editData.paymentStatus}
                onChange={(e) => setEditData((d) => ({ ...d, paymentStatus: e.target.value }))}
                className="h-9 rounded-md border border-input bg-background px-2 text-sm"
              >
                <option value="Unpaid">Unpaid</option>
                <option value="Partial">Partial</option>
                <option value="Paid">Paid</option>
              </select>
              <Input
                type="number"
                value={editData.contractRate}
                onChange={(e) => setEditData((d) => ({ ...d, contractRate: e.target.value }))}
                placeholder="Contract rate"
              />
              <Input
                type="number"
                value={editData.totalAmount}
                onChange={(e) => setEditData((d) => ({ ...d, totalAmount: e.target.value }))}
                placeholder="Total amount"
              />
            </div>
            <Input
              value={editData.specialRequests}
              onChange={(e) => setEditData((d) => ({ ...d, specialRequests: e.target.value }))}
              placeholder="Special requests"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                Update Voucher
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Send Guest Voucher Dialog */}
      <Dialog open={Boolean(voucherTarget)} onOpenChange={(o) => !o && setVoucherTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Dispatch Official Guest Voucher</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleVoucherSend} className="space-y-3">
            <Input
              required
              type="email"
              value={voucherForm.recipientEmail}
              onChange={(e) => setVoucherForm((v) => ({ ...v, recipientEmail: e.target.value }))}
              placeholder="Recipient guest email"
            />
            <Input
              value={voucherForm.customNotes}
              onChange={(e) => setVoucherForm((v) => ({ ...v, customNotes: e.target.value }))}
              placeholder="Concierge check-in instructions (optional)"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setVoucherTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                Approve &amp; Dispatch
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Email Logs Dialog */}
      <Dialog open={Boolean(emailLogsTarget)} onOpenChange={(o) => !o && setEmailLogsTarget(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Email Delivery Audit: {emailLogsTarget?.guestName}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
            {emailLogs.length === 0 ? (
              <p className="text-muted-foreground py-6 text-center">No SMTP/Resend logs recorded yet.</p>
            ) : (
              emailLogs.map((log) => (
                <div key={log.id} className="rounded-lg border border-border p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <Badge variant="outline">{log.emailType}</Badge>
                    <Badge>{log.provider === 'SIMULATION' ? 'SIMULATED' : log.status}</Badge>
                  </div>
                  <p className="font-medium">{log.subject}</p>
                  <p className="text-muted-foreground">
                    To: {log.recipientEmail} • Provider: {log.provider}
                  </p>
                  {log.lastAttemptAt && <p>Last attempt: {new Date(log.lastAttemptAt).toLocaleString()}</p>}
                  {log.status === 'DELIVERY_UNKNOWN' && <>
                    <p>Delivery was interrupted. Check the provider’s sent messages before trying again.</p>
                    {canMutate && <Button size="sm" variant="outline" disabled={submitting} onClick={() => clearInterruptedEmail(log)}>
                      I verified this email was not sent
                    </Button>}
                  </>}
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Confirm Deletion</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Delete reservation for <span className="font-semibold text-foreground">{deleteTarget?.guestName}</span>?
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={handleDeleteConfirm} disabled={submitting}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default BookingDispatchDesk;
