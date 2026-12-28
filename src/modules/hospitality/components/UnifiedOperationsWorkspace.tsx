import React, { useState, useEffect, useCallback } from 'react';
import {
  CalendarCheck,
  Clock,
  CheckCircle2,
  AlertTriangle,
  IndianRupee,
  BedDouble,
  Plus,
  Search,
  RefreshCw,
  LogIn,
  LogOut as LogOutIcon,
  DoorOpen,
  Send,
  Trash2,
  ShieldAlert,
  Pencil,
  MailCheck,
  Sparkles,
  ExternalLink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import {
  canDeleteHospitalityReservations,
  canManageHospitalityOperations,
  canOverrideReservationStatus,
  canViewHospitalityFinance,
} from '@/lib/rbac';
import type {
  HospitalityKpiSummary,
  HotelRecord,
  HotelRoomRecord,
  OperationsDashboardSummary,
  ReservationRecord,
  RoomCategoryRecord,
} from '../types/hospitality';

interface UnifiedOperationsWorkspaceProps {
  selectedHotelId: string;
  hotels: HotelRecord[];
  activeRole?: string | null;
  refreshSignal?: number;
  onRefreshParent?: () => void;
  onNavigateTab?: (tab: string) => void;
}

const formatInr = (val: number | undefined | null) =>
  `₹${Number(val || 0).toLocaleString('en-IN')}`;

const formatDateShort = (iso?: string | null) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const UnifiedOperationsWorkspace: React.FC<UnifiedOperationsWorkspaceProps> = ({
  selectedHotelId,
  hotels,
  activeRole,
  refreshSignal = 0,
  onRefreshParent,
  onNavigateTab,
}) => {
  const canMutateOps = canManageHospitalityOperations(activeRole);
  const canDelete = canDeleteHospitalityReservations(activeRole);
  const canOverride = canOverrideReservationStatus(activeRole);
  const canSeeFinance = canViewHospitalityFinance(activeRole);

  const [kpis, setKpis] = useState<HospitalityKpiSummary | null>(null);
  const [opsDash, setOpsDash] = useState<OperationsDashboardSummary | null>(null);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [rooms, setRooms] = useState<HotelRoomRecord[]>([]);
  const [categories, setCategories] = useState<RoomCategoryRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [stageFilter, setStageFilter] = useState('ALL');
  const hasLoadedOnceRef = React.useRef(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchTerm.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  // Modals State
  const [createOpen, setCreateOpen] = useState(false);
  const [editingRes, setEditingRes] = useState<ReservationRecord | null>(null);
  const [checkInTarget, setCheckInTarget] = useState<ReservationRecord | null>(null);
  const [assignRoomTarget, setAssignRoomTarget] = useState<ReservationRecord | null>(null);
  const [overrideTarget, setOverrideTarget] = useState<ReservationRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReservationRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Create Reservation Form
  const [newForm, setNewForm] = useState({
    hotelId: '',
    guestName: '',
    guestEmail: '',
    guestPhone: '',
    checkIn: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    checkOut: new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10),
    roomType: '',
    roomsCount: '1',
    adults: '2',
    children: '0',
    mealPlan: 'MAP',
    contractRate: '',
    totalAmount: '',
    specialRequests: '',
    dispatchEmailImmediately: true,
  });

  // Check-In Form
  const [checkInForm, setCheckInForm] = useState({
    assignedRoomNumber: '',
    additionalRooms: [] as string[],
    guestIdType: 'Passport / Aadhaar',
    guestIdNumber: '',
  });

  // Assign Room Form
  const [assignRoomNumber, setAssignRoomNumber] = useState('');

  // Edit Form
  const [editForm, setEditForm] = useState({
    guestName: '',
    guestPhone: '',
    guestEmail: '',
    roomType: '',
    roomsCount: '1',
    mealPlan: 'MAP',
    paymentStatus: 'Unpaid',
    contractRate: '',
    totalAmount: '',
    specialRequests: '',
  });

  // Override Form
  const [overrideForm, setOverrideForm] = useState({
    newStatus: 'Confirmed',
    newConfirmationStage: 'HOTEL_CONFIRMED',
    reason: '',
  });

  const loadWorkspaceData = useCallback(async () => {
    if (!hasLoadedOnceRef.current) setIsLoading(true);
    setError(null);
    try {
      const [kpiData, dashData, resList, roomList] = await Promise.all([
        hospitalityApi.getKpiSummary(selectedHotelId),
        hospitalityApi.getOperationsDashboard(selectedHotelId),
        hospitalityApi.getReservations({
          hotelId: selectedHotelId,
          status: statusFilter,
          confirmationStage: stageFilter,
          search: debouncedSearch || undefined,
        }),
        hospitalityApi.getRooms(selectedHotelId),
      ]);
      setKpis(kpiData);
      setOpsDash(dashData);
      setReservations(Array.isArray(resList) ? resList : []);
      setRooms(Array.isArray(roomList) ? roomList : []);
      hasLoadedOnceRef.current = true;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load live hospitality operations data.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedHotelId, statusFilter, stageFilter, debouncedSearch]);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData, refreshSignal]);

  // Load room categories for the hotel currently selected in New Reservation modal
  const targetHotel = newForm.hotelId || (selectedHotelId !== 'ALL' ? selectedHotelId : hotels[0]?.id || '');
  useEffect(() => {
    if (!targetHotel) return;
    let current = true;
    setCategories([]);
    hospitalityApi
      .getCategories(targetHotel)
      .then((cats) => {
        const list = Array.isArray(cats) ? cats : [];
        if (current) setCategories(list);
      })
      .catch(() => { /* The free-text field remains available. */ });
    return () => { current = false; };
  }, [targetHotel]);

  const openCreateModal = () => {
    const defaultHotelId = selectedHotelId !== 'ALL' ? selectedHotelId : hotels[0]?.id || '';
    setNewForm((prev) => ({
      ...prev,
      hotelId: defaultHotelId,
      guestName: '',
      guestEmail: '',
      guestPhone: '',
      roomType: '',
      contractRate: '',
      totalAmount: '',
      specialRequests: '',
    }));
    setCreateOpen(true);
  };

  const handleCreateReservation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.hotelId || !newForm.guestName.trim()) {
      toast.error('Please select a property and enter guest name.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await hospitalityApi.createReservation({
        hotelId: newForm.hotelId,
        guestName: newForm.guestName.trim(),
        guestEmail: newForm.guestEmail.trim() || undefined,
        guestPhone: newForm.guestPhone.trim() || undefined,
        checkIn: newForm.checkIn,
        checkOut: newForm.checkOut,
        roomType: newForm.roomType.trim() || 'Standard',
        roomsCount: Number(newForm.roomsCount) || 1,
        adults: Number(newForm.adults) || 2,
        children: Number(newForm.children) || 0,
        mealPlan: newForm.mealPlan,
        contractRate: Number(newForm.contractRate) || 0,
        totalAmount: Number(newForm.totalAmount) || 0,
        specialRequests: newForm.specialRequests.trim() || undefined,
        dispatchEmailImmediately: newForm.dispatchEmailImmediately,
      });
      const notify = created.deliveryMessage && !created.receptionEmailSent ? toast.warning : toast.success;
      notify('Reservation created.', { description: created.deliveryMessage });
      setCreateOpen(false);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to create reservation.');
    } finally {
      setSubmitting(false);
    }
  };

  const openEditModal = (res: ReservationRecord) => {
    setEditingRes(res);
    setEditForm({
      guestName: res.guestName || '',
      guestPhone: res.guestPhone || '',
      guestEmail: res.guestEmail || '',
      roomType: res.roomType || '',
      roomsCount: String(res.roomsCount || 1),
      mealPlan: res.mealPlan || 'MAP',
      paymentStatus: res.paymentStatus || 'Unpaid',
      contractRate: String(res.contractRate ?? 0),
      totalAmount: String(res.totalAmount ?? 0),
      specialRequests: res.specialRequests || '',
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRes) return;
    setSubmitting(true);
    try {
      await hospitalityApi.updateReservation(editingRes.id, {
        guestName: editForm.guestName.trim(),
        guestPhone: editForm.guestPhone.trim(),
        guestEmail: editForm.guestEmail.trim(),
        roomType: editForm.roomType,
        roomsCount: Number(editForm.roomsCount) || 1,
        mealPlan: editForm.mealPlan,
        paymentStatus: editForm.paymentStatus,
        contractRate: Number(editForm.contractRate) || 0,
        totalAmount: Number(editForm.totalAmount) || 0,
        specialRequests: editForm.specialRequests,
      });
      toast.success('Reservation updated in database.');
      setEditingRes(null);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update reservation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInTarget) return;
    setSubmitting(true);
    try {
      await hospitalityApi.checkInGuest(checkInTarget.id, {
        assignedRoomNumber: checkInForm.assignedRoomNumber.trim() || undefined,
        assignedRoomNumbers: checkInForm.additionalRooms.length
          ? [checkInForm.assignedRoomNumber, ...checkInForm.additionalRooms] : undefined,
        guestIdType: checkInForm.guestIdType.trim() || undefined,
        guestIdNumber: checkInForm.guestIdNumber.trim() || undefined,
      });
      toast.success(`${checkInTarget.guestName} checked in successfully.`);
      setCheckInTarget(null);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Check-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckOut = async (res: ReservationRecord) => {
    try {
      await hospitalityApi.checkOutGuest(res.id);
      toast.success(`${res.guestName} checked out & housekeeping turnover task created.`);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Check-out failed.');
    }
  };

  const handleAssignRoomSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignRoomTarget || !assignRoomNumber.trim()) return;
    setSubmitting(true);
    try {
      await hospitalityApi.assignRoom(assignRoomTarget.id, assignRoomNumber.trim());
      toast.success(`Assigned Room ${assignRoomNumber} to ${assignRoomTarget.guestName}.`);
      setAssignRoomTarget(null);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Room assignment failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async (res: ReservationRecord) => {
    try {
      if (res.idempotencyKey?.startsWith('marketplace:')) {
        onNavigateTab?.('reception');
        toast.info(`Enter the hotel reference and room details for ${res.guestName} in reception.`);
        return;
      }
      const result = await hospitalityApi.confirmReservation(res.id, res.bookingReference || undefined);
      if (result.status === 'Confirmed') toast.success(`Confirmed ${res.guestName}'s reservation.`);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to confirm reservation.');
    }
  };

  const handleDispatchVoucher = async (res: ReservationRecord) => {
    try {
      if (!res.guestEmail) {
        toast.error('Please add a guest email by editing the reservation before dispatching voucher.');
        return;
      }
      const delivery = await hospitalityApi.dispatchGuestVoucher(res.id, { recipientEmail: res.guestEmail });
      const notify = delivery.simulated || delivery.dispatchResult?.alreadySent ? toast.warning : toast.success;
      notify(delivery.message);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Voucher dispatch failed.');
    }
  };

  const handleOverrideSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideTarget || !overrideForm.reason.trim()) {
      toast.error('Please provide an audit justification reason.');
      return;
    }
    setSubmitting(true);
    try {
      await hospitalityApi.overrideReservationStatus(overrideTarget.id, overrideForm);
      toast.success('Managerial status override recorded.');
      setOverrideTarget(null);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Override failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await hospitalityApi.deleteReservation(deleteTarget.id);
      toast.success('Reservation permanently deleted.');
      setDeleteTarget(null);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete reservation.');
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadgeClass = (status?: string) => {
    const s = (status || '').toLowerCase();
    if (s === 'confirmed' || s === 'checked-in') return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    if (s === 'checked-out') return 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30';
    if (s === 'cancelled' || s === 'rejected') return 'bg-destructive/15 text-destructive border-destructive/30';
    return 'bg-[#C68B3C]/15 text-amber-800 dark:text-amber-300 border-[#C68B3C]/30';
  };

  const targetHotelRooms = (stay: ReservationRecord, checkIn = false) => {
    const category = (name?: string) => name?.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'STANDARD';
    const needed = category(stay.roomType);
    return rooms.filter(room =>
      room.hotelId === stay.hotelId && room.status === 'AVAILABLE' &&
      !['UNDER_MAINTENANCE', 'OUT_OF_SERVICE', 'OCCUPIED'].includes(room.operationalStatus || '') &&
      (room.currentReservationId === stay.id || (!room.currentReservationId && room.operationalStatus !== 'RESERVED')) &&
      (!(checkIn || stay.status === 'Checked-In') || (['CLEAN', 'INSPECTED'].includes(room.housekeeping) && room.operationalStatus !== 'AVAILABLE_DIRTY')) &&
      (!stay.idempotencyKey?.startsWith('marketplace:') || needed === 'STANDARD' || category(room.category?.name) === needed)
    );
  };
  const cleanRooms = checkInTarget ? targetHotelRooms(checkInTarget, true) : [];
  const assignableRooms = assignRoomTarget ? targetHotelRooms(assignRoomTarget) : [];
  const trackingRooms = checkInTarget && rooms.some(room => room.hotelId === checkInTarget.hotelId);

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-destructive"
        >
          <div className="flex items-center gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span>{error}</span>
          </div>
          <Button size="sm" variant="outline" onClick={loadWorkspaceData} className="gap-1.5">
            <RefreshCw className="h-3.5 w-3.5" /> Retry Live Fetch
          </Button>
        </div>
      )}

      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 min-h-[56px]">
        <div className="min-w-0">
          <h2 className="text-xl font-bold tracking-tight">Operations Dashboard &amp; Live Reservations</h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Real-time database KPIs, front-desk check-in/out orchestration, and CRS dispatch monitoring.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigateTab && (
            <Button variant="outline" size="sm" onClick={() => onNavigateTab('reception')}>
              Open Reception Queue
            </Button>
          )}
          {canMutateOps && (
            <Button size="sm" onClick={openCreateModal} className="gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white">
              <Plus className="h-4 w-4" /> New Reservation
            </Button>
          )}
        </div>
      </div>

      {/* Live DB KPI Grid — Matched skeletons eliminate misleading 0s during initial fetch */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        <div className="ws-card p-4 space-y-1.5 min-h-[112px]">
          <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--ws-ink-muted)' }}>
            <span>Total Stays</span>
            <CalendarCheck className="h-4 w-4 shrink-0" style={{ color: 'var(--ws-accent-ink)' }} aria-hidden="true" />
          </div>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-8 w-16 my-0.5" aria-hidden="true" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num">{kpis?.totalReservations ?? 0}</p>
          )}
          <p className="text-[11px] ws-num" style={{ color: 'var(--ws-ink-muted)' }}>
            {isLoading && !kpis ? 'Loading…' : `${kpis?.upcomingCheckIns ?? 0} arrivals in 48h`}
          </p>
        </div>

        <div className="ws-card p-4 space-y-1.5 min-h-[112px]">
          <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--ws-ink-muted)' }}>
            <span>Pending Hotel</span>
            <Clock className="h-4 w-4 shrink-0" style={{ color: 'var(--ws-gold-ink)' }} aria-hidden="true" />
          </div>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-8 w-16 my-0.5" aria-hidden="true" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num">{kpis?.pendingHotelResponses ?? 0}</p>
          )}
          <p className="text-[11px] ws-num" style={{ color: 'var(--ws-ink-muted)' }}>
            {isLoading && !kpis ? 'Loading…' : `${kpis?.alternativeOffered ?? 0} alternatives`}
          </p>
        </div>

        <div className="ws-card p-4 space-y-1.5 min-h-[112px]">
          <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--ws-ink-muted)' }}>
            <span>Confirmed / In</span>
            <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--ws-ok-ink)' }} aria-hidden="true" />
          </div>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-8 w-20 my-0.5" aria-hidden="true" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num">
              {(kpis?.hotelConfirmed ?? 0)} / {(kpis?.guestCheckedIn ?? 0)}
            </p>
          )}
          <p className="text-[11px] ws-num" style={{ color: 'var(--ws-ink-muted)' }}>
            {isLoading && !kpis ? 'Loading…' : `${kpis?.todayCheckOuts ?? 0} check-outs today`}
          </p>
        </div>

        <div className="ws-card p-4 space-y-1.5 min-h-[112px]">
          <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--ws-ink-muted)' }}>
            <span>Occupancy</span>
            <BedDouble className="h-4 w-4 shrink-0" style={{ color: 'var(--ws-info-ink)' }} aria-hidden="true" />
          </div>
          {isLoading && !opsDash ? (
            <div className="ws-skeleton h-8 w-16 my-0.5" aria-hidden="true" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num">{opsDash?.occupancyRate ?? 0}%</p>
          )}
          <p className="text-[11px] ws-num" style={{ color: 'var(--ws-ink-muted)' }}>
            {isLoading && !opsDash ? 'Loading…' : `${opsDash?.occupiedRooms ?? 0} / ${opsDash?.totalRooms ?? 0} occupied`}
          </p>
        </div>

        <div className="ws-card p-4 space-y-1.5 min-h-[112px]">
          <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--ws-ink-muted)' }}>
            <span>Gross Volume</span>
            <IndianRupee className="h-4 w-4 shrink-0" style={{ color: 'var(--ws-ok-ink)' }} aria-hidden="true" />
          </div>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-8 w-24 my-0.5" aria-hidden="true" />
          ) : (
            <p className="ws-display text-xl sm:text-2xl font-semibold truncate ws-num">{formatInr(kpis?.totalRevenue)}</p>
          )}
          <p className="text-[11px] ws-num" style={{ color: 'var(--ws-ink-muted)' }}>
            {isLoading && !kpis ? 'Loading…' : `${kpis?.guestVoucherDispatched ?? 0} vouchers sent`}
          </p>
        </div>

        <div className="ws-card p-4 space-y-1.5 min-h-[112px]">
          <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--ws-ink-muted)' }}>
            <span>Hotel Dues</span>
            <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--ws-gold-ink)' }} aria-hidden="true" />
          </div>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-8 w-24 my-0.5" aria-hidden="true" />
          ) : (
            <p className="ws-display text-xl sm:text-2xl font-semibold truncate ws-num">
              {formatInr(kpis?.outstandingHotelPayments)}
            </p>
          )}
          <p className="text-[11px] ws-num" style={{ color: 'var(--ws-ink-muted)' }}>
            {isLoading && !kpis
              ? 'Loading…'
              : canSeeFinance
                ? 'Ledger synced'
                : `${opsDash?.housekeeping?.dirty ?? 0} dirty rooms`}
          </p>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="rounded-2xl border border-border bg-card p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search guest, CRS ref, phone, room type..."
            className="pl-9 h-9"
          />
        </div>
        <select
          aria-label="Filter by reservation status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
        >
          <option value="ALL">All Statuses</option>
          <option value="Pending">Pending</option>
          <option value="Sent">Sent</option>
          <option value="Confirmed">Confirmed</option>
          <option value="Checked-In">Checked-In</option>
          <option value="Checked-Out">Checked-Out</option>
          <option value="Cancelled">Cancelled</option>
          <option value="Rejected">Rejected</option>
        </select>
        <select
          aria-label="Filter by confirmation stage"
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
        >
          <option value="ALL">All CRS Stages</option>
          <option value="PENDING_RESPONSE">Pending Response</option>
          <option value="AVAILABILITY_CONFIRMED">Availability Verified</option>
          <option value="ALTERNATIVE_OFFERED">Alternative Offered</option>
          <option value="HOTEL_CONFIRMED">Hotel Confirmed</option>
          <option value="REJECTED_UNAVAILABLE">Rejected</option>
        </select>
      </div>

      {/* Reservations List */}
      <div className="rounded-2xl border border-border bg-card overflow-hidden min-h-[540px]">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left lg:table-fixed">
            <thead className="bg-muted/60 text-xs uppercase text-muted-foreground border-b border-border">
              <tr>
                <th className="py-3 px-4 lg:w-[19%]">Guest &amp; Reference</th>
                <th className="py-3 px-4 lg:w-[20%]">Property &amp; Room</th>
                <th className="py-3 px-4 lg:w-[13%]">Dates &amp; Pax</th>
                <th className="py-3 px-4 lg:w-[13%]">Commercials</th>
                <th className="py-3 px-4 lg:w-[15%]">CRS &amp; Status</th>
                <th className="py-3 px-4 text-right lg:w-[20%]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {isLoading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={`skeleton-${idx}`} className="animate-pulse">
                    {Array.from({ length: 6 }).map((__, cellIdx) => (
                      <td key={`cell-${idx}-${cellIdx}`} className="py-3.5 px-4 align-top">
                        <div className="h-[68px] rounded-lg bg-muted/60 w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : reservations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-24 text-center text-muted-foreground">
                    No reservations match the current filter.
                  </td>
                </tr>
              ) : (
                reservations.map((res) => (
                  <tr key={res.id} className="hover:bg-muted/30 transition-colors">
                    <td className="py-3.5 px-4 align-top">
                      <div className="font-semibold text-foreground flex items-center gap-2 flex-wrap">
                        <span>{res.guestName}</span>
                        {res.hasConflict && (
                          <Badge variant="destructive" className="text-[10px]">
                            Overlap
                          </Badge>
                        )}
                      </div>
                      <p className="text-xs font-mono text-muted-foreground mt-0.5">
                        {res.bookingReference || res.id.slice(0, 8)}
                      </p>
                      {res.guestPhone && (
                        <p className="text-xs text-muted-foreground">{res.guestPhone}</p>
                      )}
                      {(res.agentName || res.travelAgent || (res as { inquiry?: { agent?: { name?: string } } }).inquiry?.agent?.name) && (
                        <Badge variant="outline" className="mt-1 text-[10px] font-medium">
                          Agent: {res.travelAgent || res.agentName || (res as { inquiry?: { agent?: { name?: string } } }).inquiry?.agent?.name}
                        </Badge>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top">
                      <p className="font-medium text-foreground">{res.hotel?.name || 'Property'}</p>
                      <p className="text-xs text-muted-foreground">
                        {res.roomType} • {res.roomsCount || 1} rm ({res.mealPlan || 'EP'})
                      </p>
                      {res.assignedRoomNumber && (
                        <Badge variant="outline" className="mt-1 text-[10px]">
                          {res.status === 'Checked-In' && res.roomsCount > 1
                            ? `Rooms ${rooms.filter(room => room.currentReservationId === res.id).map(room => room.roomNumber).join(', ') || res.assignedRoomNumber}`
                            : `Room ${res.assignedRoomNumber}`}
                        </Badge>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top text-xs">
                      <p className="font-medium">{formatDateShort(res.checkIn)}</p>
                      <p className="text-muted-foreground">to {formatDateShort(res.checkOut)}</p>
                      <p className="text-muted-foreground mt-0.5">
                        {res.adults || 2}A {res.children ? `+ ${res.children}C` : ''}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 align-top text-xs">
                      <p className="font-semibold text-foreground">{formatInr(res.totalAmount)}</p>
                      <p className="text-muted-foreground">Dues: {formatInr(res.hotelDues)}</p>
                      <Badge variant="outline" className="mt-1 text-[10px]">
                        {res.paymentStatus || 'Unpaid'}
                      </Badge>
                    </td>

                    <td className="py-3.5 px-4 align-top space-y-1">
                      <Badge className={`border text-[11px] ${statusBadgeClass(res.status)}`}>
                        {res.status}
                      </Badge>
                      <p className="text-[11px] text-muted-foreground">
                        {res.confirmationStage || 'PENDING_RESPONSE'}
                      </p>
                      {res.hotelConfirmationNumber && (
                        <p className="text-[11px] font-mono text-[var(--dds-status-success)]">
                          CRS: {res.hotelConfirmationNumber}
                        </p>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {canMutateOps && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openEditModal(res)}
                              title="Edit Reservation"
                              className="h-7 px-2 text-xs gap-1"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </Button>

                            {['Pending', 'Sent', 'Hold'].includes(res.status) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleConfirm(res)}
                                className="h-7 px-2 text-xs gap-1 text-emerald-600"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Confirm
                              </Button>
                            )}

                            <Button
                              size="sm"
                              variant="outline"
                              disabled={!['Pending', 'Sent', 'Hold', 'Confirmed', 'Checked-In'].includes(res.status) ||
                                (res.idempotencyKey?.startsWith('marketplace:') && !['Confirmed', 'Checked-In'].includes(res.status))}
                              onClick={() => {
                                setAssignRoomTarget(res);
                                setAssignRoomNumber(res.status === 'Checked-In' ? '' : res.assignedRoomNumber || '');
                              }}
                              className="h-7 px-2 text-xs gap-1"
                            >
                              <DoorOpen className="h-3 w-3" /> Room
                            </Button>

                            {(res.status === 'Confirmed' || (!res.idempotencyKey?.startsWith('marketplace:') && ['Pending', 'Sent', 'Hold'].includes(res.status))) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  const available = targetHotelRooms(res, true);
                                  const primary = available.find(room => room.roomNumber === res.assignedRoomNumber) || available[0];
                                  setCheckInTarget(res);
                                  setCheckInForm({
                                    assignedRoomNumber: primary?.roomNumber || '',
                                    additionalRooms: rooms.some(room => room.hotelId === res.hotelId)
                                      ? Array.from({ length: Math.max(0, res.roomsCount - 1) }, () => '') : [],
                                    guestIdType: res.guestIdType || 'Passport / Aadhaar',
                                    guestIdNumber: res.guestIdNumber || '',
                                  });
                                }}
                                className="h-7 px-2 text-xs gap-1 text-blue-600 dark:text-blue-400"
                              >
                                <LogIn className="h-3 w-3" /> Check-In
                              </Button>
                            )}

                            {res.status === 'Checked-In' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleCheckOut(res)}
                                className="h-7 px-2 text-xs gap-1 text-[var(--dds-accent-saffron-ink)]"
                              >
                                <LogOutIcon className="h-3 w-3" /> Check-Out
                              </Button>
                            )}

                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleDispatchVoucher(res)}
                              disabled={res.idempotencyKey?.startsWith('marketplace:') && !['Confirmed', 'Checked-In', 'Checked-Out'].includes(res.status)}
                              title="Dispatch Guest Voucher"
                              className="h-7 px-2 text-xs gap-1"
                            >
                              <MailCheck className="h-3 w-3" /> Voucher
                            </Button>
                          </>
                        )}

                        {res.secureToken && (
                          <a
                            href={`/hospitality?tab=reception&token=${encodeURIComponent(res.secureToken)}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-md border border-input text-xs hover:bg-muted"
                            title="Open Hotel Reception Portal Link"
                          >
                            <ExternalLink className="h-3 w-3" /> Portal
                          </a>
                        )}

                        {canOverride && ['Pending', 'Sent', 'Hold', 'Confirmed'].includes(res.status) && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setOverrideTarget(res);
                              setOverrideForm({
                                newStatus: res.idempotencyKey?.startsWith('marketplace:') ? 'Cancelled' : res.status,
                                newConfirmationStage: res.idempotencyKey?.startsWith('marketplace:') ? 'CANCELLED' : res.confirmationStage || 'PENDING_RESPONSE',
                                reason: '',
                              });
                            }}
                            title="Managerial Override"
                            className="h-7 px-2 text-xs gap-1 text-purple-600 dark:text-purple-400"
                          >
                            <ShieldAlert className="h-3 w-3" /> Override
                          </Button>
                        )}

                        {canDelete && res.status !== 'Checked-In' && !res.idempotencyKey?.startsWith('marketplace:') && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleteTarget(res)}
                            title="Delete Reservation"
                            className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10"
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

      {/* Create Reservation Modal */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Reservation &amp; Dispatch CRS Request</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateReservation} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Property *</label>
                <select
                  required
                  value={newForm.hotelId}
                  onChange={(e) => setNewForm((f) => ({ ...f, hotelId: e.target.value, roomType: '', contractRate: '', totalAmount: '' }))}
                  className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="">Select Hotel / Houseboat</option>
                  {hotels.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.location})
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Room Category</label>
                {categories.length > 0 ? (
                  <select
                    value={newForm.roomType}
                    onChange={(e) => {
                      const chosen = categories.find((c) => c.name === e.target.value);
                      setNewForm((f) => ({
                        ...f,
                        roomType: e.target.value,
                        contractRate: chosen ? String(chosen.basePrice) : '',
                      }));
                    }}
                    className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                  >
                    <option value="">Standard (no preference)</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name} ({formatInr(c.basePrice)}/night)
                      </option>
                    ))}
                  </select>
                ) : (
                  <Input
                    value={newForm.roomType}
                    onChange={(e) => setNewForm((f) => ({ ...f, roomType: e.target.value }))}
                    placeholder="e.g. Deluxe Room"
                  />
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Guest Name *</label>
                <Input
                  required
                  value={newForm.guestName}
                  onChange={(e) => setNewForm((f) => ({ ...f, guestName: e.target.value }))}
                  placeholder="Lead guest full name"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Guest Email</label>
                <Input
                  type="email"
                  value={newForm.guestEmail}
                  onChange={(e) => setNewForm((f) => ({ ...f, guestEmail: e.target.value }))}
                  placeholder="guest@example.com"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Guest Phone</label>
                <Input
                  value={newForm.guestPhone}
                  onChange={(e) => setNewForm((f) => ({ ...f, guestPhone: e.target.value }))}
                  placeholder="+91..."
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Check-In *</label>
                <Input
                  type="date"
                  required
                  value={newForm.checkIn}
                  onChange={(e) => setNewForm((f) => ({ ...f, checkIn: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Check-Out *</label>
                <Input
                  type="date"
                  required
                  value={newForm.checkOut}
                  onChange={(e) => setNewForm((f) => ({ ...f, checkOut: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Rooms</label>
                <Input
                  type="number"
                  min={1}
                  value={newForm.roomsCount}
                  onChange={(e) => setNewForm((f) => ({ ...f, roomsCount: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Meal Plan</label>
                <select
                  value={newForm.mealPlan}
                  onChange={(e) => setNewForm((f) => ({ ...f, mealPlan: e.target.value }))}
                  className="w-full h-9 rounded-md border border-input bg-background px-2 text-sm"
                >
                  <option value="EP">EP (Room Only)</option>
                  <option value="CP">CP (Breakfast)</option>
                  <option value="MAP">MAP (Half Board)</option>
                  <option value="AP">AP (Full Board)</option>
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Wholesale Contract Rate / Night (₹)</label>
                <Input
                  type="number"
                  min={0}
                  value={newForm.contractRate}
                  onChange={(e) => setNewForm((f) => ({ ...f, contractRate: e.target.value }))}
                  placeholder="0"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Client Gross Total (₹)</label>
                <Input
                  type="number"
                  min={0}
                  value={newForm.totalAmount}
                  onChange={(e) => setNewForm((f) => ({ ...f, totalAmount: e.target.value }))}
                  placeholder="0"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Special Requests</label>
              <Input
                value={newForm.specialRequests}
                onChange={(e) => setNewForm((f) => ({ ...f, specialRequests: e.target.value }))}
                placeholder="Heating, honeymoon setup, late check-in..."
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={newForm.dispatchEmailImmediately}
                onChange={(e) => setNewForm((f) => ({ ...f, dispatchEmailImmediately: e.target.checked }))}
              />
              Dispatch confirmation request email to hotel reception immediately
            </label>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} className="gap-1.5">
                <Send className="h-4 w-4" /> Create Reservation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Edit Reservation Dialog */}
      <Dialog open={Boolean(editingRes)} onOpenChange={(o) => !o && setEditingRes(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Edit Reservation</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Guest Name</label>
                <Input
                  required
                  value={editForm.guestName}
                  onChange={(e) => setEditForm((f) => ({ ...f, guestName: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Payment Status</label>
                <select
                  value={editForm.paymentStatus}
                  onChange={(e) => setEditForm((f) => ({ ...f, paymentStatus: e.target.value }))}
                  className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="Unpaid">Unpaid</option>
                  <option value="Partial">Partial</option>
                  <option value="Paid">Paid</option>
                </select>
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Guest Email</label>
                <Input
                  type="email"
                  value={editForm.guestEmail}
                  onChange={(e) => setEditForm((f) => ({ ...f, guestEmail: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Guest Phone</label>
                <Input
                  value={editForm.guestPhone}
                  onChange={(e) => setEditForm((f) => ({ ...f, guestPhone: e.target.value }))}
                />
              </div>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Rooms</label>
                <Input
                  type="number"
                  min={1}
                  value={editForm.roomsCount}
                  onChange={(e) => setEditForm((f) => ({ ...f, roomsCount: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Contract Rate</label>
                <Input
                  type="number"
                  min={0}
                  value={editForm.contractRate}
                  onChange={(e) => setEditForm((f) => ({ ...f, contractRate: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Total Amount</label>
                <Input
                  type="number"
                  min={0}
                  value={editForm.totalAmount}
                  onChange={(e) => setEditForm((f) => ({ ...f, totalAmount: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Special Requests</label>
              <Input
                value={editForm.specialRequests}
                onChange={(e) => setEditForm((f) => ({ ...f, specialRequests: e.target.value }))}
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditingRes(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Check-In Dialog */}
      <Dialog open={Boolean(checkInTarget)} onOpenChange={(o) => !o && setCheckInTarget(null)}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Check-In Guest: {checkInTarget?.guestName}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCheckInSubmit} className="space-y-3">
            <div className="space-y-1">
              <p className="text-xs font-medium">Assign Physical Rooms · {checkInTarget?.roomType}</p>
              {trackingRooms ? (
                [checkInForm.assignedRoomNumber, ...checkInForm.additionalRooms].map((number, index, selection) => (
                  <label className="block text-xs" key={index}>
                    Room {index + 1} of {selection.length}
                    <select
                      required
                      value={number}
                      onChange={e => {
                        const chosen = e.target.value;
                        setCheckInForm(f => index === 0 ? { ...f, assignedRoomNumber: chosen } : {
                          ...f, additionalRooms: f.additionalRooms.map((n, i) => i === index - 1 ? chosen : n),
                        });
                      }}
                      className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                    >
                      <option value="">Choose a clean room</option>
                      {cleanRooms.map(room => (
                        <option key={room.id} value={room.roomNumber} disabled={number !== room.roomNumber && selection.includes(room.roomNumber)}>
                          Room {room.roomNumber} ({room.category?.name || room.housekeeping})
                        </option>
                      ))}
                    </select>
                  </label>
                ))
              ) : (
                <Input
                  value={checkInForm.assignedRoomNumber}
                  onChange={(e) => setCheckInForm((f) => ({ ...f, assignedRoomNumber: e.target.value }))}
                  placeholder="Room number (e.g. 101)"
                />
              )}
              {trackingRooms && cleanRooms.length < checkInTarget.roomsCount && (
                <p role="alert" className="text-sm text-destructive">Only {cleanRooms.length} of {checkInTarget.roomsCount} rooms ready. Check housekeeping and assignments.</p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">ID Document Type</label>
                <Input
                  value={checkInForm.guestIdType}
                  onChange={(e) => setCheckInForm((f) => ({ ...f, guestIdType: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">ID Number</label>
                <Input
                  value={checkInForm.guestIdNumber}
                  onChange={(e) => setCheckInForm((f) => ({ ...f, guestIdNumber: e.target.value }))}
                  placeholder="Verification number"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCheckInTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting || Boolean(trackingRooms && cleanRooms.length < checkInTarget.roomsCount)}>
                Complete Check-In
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Assign Room Dialog */}
      <Dialog open={Boolean(assignRoomTarget)} onOpenChange={(o) => !o && setAssignRoomTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Assign {assignRoomTarget && assignRoomTarget.roomsCount > 1 ? 'Primary ' : ''}Room for {assignRoomTarget?.guestName}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAssignRoomSubmit} className="space-y-3">
            {assignableRooms.length > 0 ? (
              <select
                required
                value={assignRoomNumber}
                onChange={(e) => setAssignRoomNumber(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">Choose Room...</option>
                {assignableRooms.map((r) => (
                  <option key={r.id} value={r.roomNumber}>
                    Room {r.roomNumber} ({r.status} • {r.housekeeping})
                  </option>
                ))}
              </select>
            ) : (
              <p role="status" className="text-sm">No eligible rooms are available. Check housekeeping and property inventory.</p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAssignRoomTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting || !assignableRooms.some(room => room.roomNumber === assignRoomNumber)}>
                Assign Room
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Managerial Override Dialog */}
      <Dialog open={Boolean(overrideTarget)} onOpenChange={(o) => !o && setOverrideTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Managerial Status Override</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleOverrideSubmit} className="space-y-3">
            {overrideTarget?.idempotencyKey?.startsWith('marketplace:') ? (
              <p className="text-sm">Cancel the hotel reservation and release its rooms. The traveller’s payment and booking will remain with operations for review.</p>
            ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">New Status</label>
                <select
                  value={overrideForm.newStatus}
                  onChange={(e) => setOverrideForm((f) => ({ ...f, newStatus: e.target.value }))}
                  className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="Pending">Pending</option>
                  <option value="Sent">Sent</option>
                  <option value="Hold">Hold</option>
                  <option value="Confirmed">Confirmed</option>
                  <option value="Cancelled">Cancelled</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">CRS Stage</label>
                <select
                  value={overrideForm.newConfirmationStage}
                  onChange={(e) => setOverrideForm((f) => ({ ...f, newConfirmationStage: e.target.value }))}
                  className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                >
                  <option value="PENDING_RESPONSE">PENDING_RESPONSE</option>
                  <option value="AVAILABILITY_CONFIRMED">AVAILABILITY_CONFIRMED</option>
                  <option value="ALTERNATIVE_OFFERED">ALTERNATIVE_OFFERED</option>
                  <option value="HOTEL_CONFIRMED">HOTEL_CONFIRMED</option>
                </select>
              </div>
            </div>
            )}
            <div className="space-y-1">
              <label className="text-xs font-medium">Mandatory Justification Reason *</label>
              <Input
                required
                value={overrideForm.reason}
                onChange={(e) => setOverrideForm((f) => ({ ...f, reason: e.target.value }))}
                placeholder="Reason for overriding workflow state..."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOverrideTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {overrideTarget?.idempotencyKey?.startsWith('marketplace:') ? 'Cancel hotel reservation' : 'Apply Override'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete Reservation?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Permanently remove reservation for <span className="font-semibold text-foreground">{deleteTarget?.guestName}</span> ({deleteTarget?.bookingReference || deleteTarget?.id.slice(0, 8)})? Assigned rooms will be freed.
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={handleDeleteConfirm} disabled={submitting}>
              Delete Reservation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default UnifiedOperationsWorkspace;
