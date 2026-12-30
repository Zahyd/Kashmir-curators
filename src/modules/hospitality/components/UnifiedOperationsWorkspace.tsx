import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  CalendarCheck,
  Clock,
  CheckCircle2,
  IndianRupee,
  BedDouble,
  Plus,
  Search,
  LogIn,
  LogOut as LogOutIcon,
  DoorOpen,
  Trash2,
  ShieldAlert,
  Pencil,
  MailCheck,
  Sparkles,
  ExternalLink,
  Wrench,
  Lock,
  ArrowUpRight,
  ArrowDownLeft,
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
import { cn } from '@/lib/utils';
import {
  HospStatusPill,
  SectionErrorBanner,
  SectionFreshness,
} from './shared/OperationalPrimitives';
import { OperationalPriorityQueue } from './dashboard/OperationalPriorityQueue';
import { GuestArrivalReadinessPanel } from './winter/GuestArrivalReadinessPanel';
import { MultiStepBookingModal } from './reservations/MultiStepBookingModal';
import { ReservationDetailDrawer } from './reservations/ReservationDetailDrawer';
import {
  buildPriorityQueue,
  formatInr,
  getConfirmationStageLabel,
  getEligibleRoomsForStay,
  getReservationStatusTone,
  isMarketplaceReservation,
  type PriorityQueueItem,
} from '../utils/hospitalityFormatters';
import { formatIstDate, getIstTodayIso, toIstDateKey } from '../utils/istDate';
import type {
  HospitalityKpiSummary,
  HotelRecord,
  HotelRoomRecord,
  MaintenanceRequestRecord,
  OperationsDashboardSummary,
  ReservationRecord,
} from '../types/hospitality';

interface UnifiedOperationsWorkspaceProps {
  selectedHotelId: string;
  hotels: HotelRecord[];
  activeRole?: string | null;
  operationalDate?: string;
  refreshSignal?: number;
  onRefreshParent?: () => void;
  onNavigateTab?: (tab: string) => void;
  externalCreateTrigger?: number;
  externalInspectId?: string | null;
  onClearExternalInspect?: () => void;
}

export const UnifiedOperationsWorkspace: React.FC<UnifiedOperationsWorkspaceProps> = ({
  selectedHotelId,
  hotels,
  activeRole,
  operationalDate,
  refreshSignal = 0,
  onRefreshParent,
  onNavigateTab,
  externalCreateTrigger = 0,
  externalInspectId = null,
  onClearExternalInspect,
}) => {
  const canMutateOps = canManageHospitalityOperations(activeRole);
  const canDelete = canDeleteHospitalityReservations(activeRole);
  const canOverride = canOverrideReservationStatus(activeRole);
  const canSeeFinance = canViewHospitalityFinance(activeRole);

  const [kpis, setKpis] = useState<HospitalityKpiSummary | null>(null);
  const [opsDash, setOpsDash] = useState<OperationsDashboardSummary | null>(null);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [rooms, setRooms] = useState<HotelRoomRecord[]>([]);
  const [maintenance, setMaintenance] = useState<MaintenanceRequestRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);

  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [stageFilter, setStageFilter] = useState('ALL');
  const hasLoadedOnceRef = useRef(false);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchTerm.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchTerm]);

  // Modals / Drawers State
  const [createOpen, setCreateOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState<ReservationRecord | null>(null);
  const [editingRes, setEditingRes] = useState<ReservationRecord | null>(null);
  const [checkInTarget, setCheckInTarget] = useState<ReservationRecord | null>(null);
  const [assignRoomTarget, setAssignRoomTarget] = useState<ReservationRecord | null>(null);
  const [overrideTarget, setOverrideTarget] = useState<ReservationRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReservationRecord | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Trigger create wizard from top nav quick action
  useEffect(() => {
    if (externalCreateTrigger > 0 && canMutateOps) {
      setCreateOpen(true);
    }
  }, [externalCreateTrigger, canMutateOps]);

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
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    if (!hasLoadedOnceRef.current) setIsLoading(true);
    setError(null);
    try {
      const [kpiData, dashData, resList, roomList, maintList] = await Promise.all([
        hospitalityApi.getKpiSummary(selectedHotelId, controller.signal),
        hospitalityApi.getOperationsDashboard(selectedHotelId, controller.signal),
        hospitalityApi.getReservations(
          {
            hotelId: selectedHotelId,
            status: statusFilter,
            confirmationStage: stageFilter,
            search: debouncedSearch || undefined,
          },
          controller.signal
        ),
        hospitalityApi.getRooms(selectedHotelId, controller.signal),
        hospitalityApi.getMaintenanceRequests(selectedHotelId, controller.signal).catch(() => []),
      ]);
      if (seq !== reqSeqRef.current) return;
      setKpis(kpiData);
      setOpsDash(dashData);
      setReservations(Array.isArray(resList) ? resList : []);
      setRooms(Array.isArray(roomList) ? roomList : []);
      setMaintenance(Array.isArray(maintList) ? maintList : []);
      setSyncedAt(new Date().toISOString());
      hasLoadedOnceRef.current = true;
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load live hospitality operations data.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [selectedHotelId, statusFilter, stageFilter, debouncedSearch]);

  useEffect(() => {
    loadWorkspaceData();
    return () => abortRef.current?.abort();
  }, [loadWorkspaceData, refreshSignal]);

  // Open detail drawer if global search triggered an inspection
  useEffect(() => {
    if (!externalInspectId) return;
    const found = reservations.find((r) => r.id === externalInspectId);
    if (found) {
      setDetailTarget(found);
      onClearExternalInspect?.();
    }
  }, [externalInspectId, reservations, onClearExternalInspect]);

  const activeDateIso = operationalDate || getIstTodayIso();
  const activeHoldsCount = useMemo(
    () => reservations.filter((r) => r.status === 'Hold').length,
    [reservations]
  );
  const arrivalsOnDate = useMemo(
    () =>
      reservations.filter(
        (r) => toIstDateKey(r.checkIn) === activeDateIso && !['Cancelled', 'Rejected'].includes(r.status)
      ).length,
    [reservations, activeDateIso]
  );
  const departuresOnDate = useMemo(
    () =>
      reservations.filter(
        (r) => toIstDateKey(r.checkOut) === activeDateIso && !['Cancelled', 'Rejected'].includes(r.status)
      ).length,
    [reservations, activeDateIso]
  );

  const priorityQueue = useMemo(
    () => buildPriorityQueue({ reservations, rooms, maintenance }),
    [reservations, rooms, maintenance]
  );

  const openCheckInDialog = (res: ReservationRecord) => {
    const available = getEligibleRoomsForStay(rooms, res, true);
    const primary = available.find((room) => room.roomNumber === res.assignedRoomNumber) || available[0];
    setCheckInTarget(res);
    setCheckInForm({
      assignedRoomNumber: primary?.roomNumber || '',
      additionalRooms: rooms.some((room) => room.hotelId === res.hotelId)
        ? Array.from({ length: Math.max(0, res.roomsCount - 1) }, () => '')
        : [],
      guestIdType: res.guestIdType || 'Passport / Aadhaar',
      guestIdNumber: res.guestIdNumber || '',
    });
  };

  const openAssignDialog = (res: ReservationRecord) => {
    setAssignRoomTarget(res);
    setAssignRoomNumber(res.status === 'Checked-In' ? '' : res.assignedRoomNumber || '');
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

  const handlePriorityAction = (item: PriorityQueueItem) => {
    if (item.reservationId) {
      const target = reservations.find((r) => r.id === item.reservationId);
      if (target) {
        if (item.category === 'MISSING_ROOM' && canMutateOps) {
          openAssignDialog(target);
          return;
        }
        if (item.category === 'APPROACHING_ARRIVAL' && target.status === 'Confirmed' && canMutateOps) {
          openCheckInDialog(target);
          return;
        }
        setDetailTarget(target);
        return;
      }
    }
    onNavigateTab?.(item.targetTab);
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update reservation.');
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
          ? [checkInForm.assignedRoomNumber, ...checkInForm.additionalRooms]
          : undefined,
        guestIdType: checkInForm.guestIdType.trim() || undefined,
        guestIdNumber: checkInForm.guestIdNumber.trim() || undefined,
      });
      toast.success(`${checkInTarget.guestName} checked in successfully.`);
      setCheckInTarget(null);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Check-in failed.');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Check-out failed.');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Room assignment failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async (res: ReservationRecord) => {
    try {
      if (isMarketplaceReservation(res)) {
        onNavigateTab?.('reception');
        toast.info(`Enter the hotel reference and room details for ${res.guestName} in reception.`);
        return;
      }
      const result = await hospitalityApi.confirmReservation(res.id, res.bookingReference || undefined);
      if (result.status === 'Confirmed') toast.success(`Confirmed ${res.guestName}'s reservation.`);
      await loadWorkspaceData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to confirm reservation.');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Voucher dispatch failed.');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Override failed.');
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete reservation.');
    } finally {
      setSubmitting(false);
    }
  };

  const cleanRooms = checkInTarget ? getEligibleRoomsForStay(rooms, checkInTarget, true) : [];
  const assignableRooms = assignRoomTarget ? getEligibleRoomsForStay(rooms, assignRoomTarget) : [];
  const trackingRooms = Boolean(checkInTarget && rooms.some((room) => room.hotelId === checkInTarget.hotelId));
  const selectedHotel = hotels.find((h) => h.id === selectedHotelId) || null;
  const dirtyRoomsCount = opsDash?.housekeeping?.dirty ?? rooms.filter((r) => r.housekeeping === 'DIRTY').length;
  const maintenanceCount = opsDash?.maintenanceRooms ?? maintenance.filter((m) => m.status !== 'RESOLVED').length;

  return (
    <div className="space-y-5">
      {error && (
        <SectionErrorBanner
          message={error}
          onRetry={loadWorkspaceData}
          preservedData={hasLoadedOnceRef.current}
        />
      )}

      {/* Workspace Heading & Quick Controls (locked single-row layout >= xl to prevent CLS on sync/font swap) */}
      <div className="flex flex-col xl:flex-row xl:flex-nowrap xl:items-center xl:justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 className="ws-display text-xl leading-7 font-semibold tracking-tight text-[var(--ws-ink)] truncate">
            Operations Dashboard &amp; Daily Front Office
          </h2>
          <div className="flex items-center gap-2.5 mt-0.5 min-w-0">
            <p className="text-xs sm:text-sm leading-5 text-[var(--ws-ink-muted)] truncate">
              Live occupancy, arrivals, departures, priority actions, and CRS dispatch orchestration.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} className="shrink-0" />
          </div>
        </div>
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
          {onNavigateTab && (
            <>
              <Button variant="outline" size="sm" onClick={() => onNavigateTab('reservations')} className="h-9 rounded-xl text-xs">
                Room Calendar
              </Button>
              <Button variant="outline" size="sm" onClick={() => onNavigateTab('reception')} className="h-9 rounded-xl text-xs">
                Open Reception Queue
              </Button>
            </>
          )}
          {canMutateOps && (
            <Button
              size="sm"
              onClick={() => setCreateOpen(true)}
              className="h-9 rounded-xl text-xs gap-1.5 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] font-semibold"
            >
              <Plus className="h-4 w-4" aria-hidden="true" /> New Reservation
            </Button>
          )}
        </div>
      </div>

      {/* Compact Actionable KPI Strip — Only server-supported metrics */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 gap-3">
        <button
          type="button"
          onClick={() => onNavigateTab?.('accommodations')}
          className="hosp-kpi hosp-kpi-btn p-3.5 text-left space-y-1"
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)]">
            <span>Occupancy</span>
            <BedDouble className="h-3.5 w-3.5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
          </div>
          {isLoading && !opsDash ? (
            <div className="ws-skeleton h-8 w-14" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ink)]">{opsDash?.occupancyRate ?? 0}%</p>
          )}
          <p className="text-[11px] ws-num text-[var(--ws-ink-muted)]">
            {opsDash ? `${opsDash.occupiedRooms} occ · ${opsDash.availableRooms} avail` : 'Loading…'}
          </p>
        </button>

        <div className="hosp-kpi p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)]">
            <span>Arrivals / Dep.</span>
            <span className="inline-flex items-center gap-0.5 text-[var(--ws-ok-ink)]">
              <ArrowDownLeft className="h-3 w-3" aria-hidden="true" />
              <ArrowUpRight className="h-3 w-3 text-[var(--ws-gold-ink)]" aria-hidden="true" />
            </span>
          </div>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-8 w-16" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ink)]">
              {arrivalsOnDate} / {departuresOnDate}
            </p>
          )}
          <p className="text-[11px] ws-num text-[var(--ws-ink-muted)]">
            {formatIstDate(activeDateIso, { day: '2-digit', month: 'short' })} IST
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab?.('reception')}
          className="hosp-kpi hosp-kpi-btn p-3.5 text-left space-y-1"
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)]">
            <span>Pending CRS</span>
            <Clock className="h-3.5 w-3.5 text-[var(--ws-gold-ink)]" aria-hidden="true" />
          </div>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-7 w-12" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ink)]">
              {kpis?.pendingHotelResponses ?? 0}
            </p>
          )}
          <p className="text-[11px] ws-num text-[var(--ws-ink-muted)]">
            {kpis ? `${kpis.alternativeOffered ?? 0} alternatives · ${activeHoldsCount} holds` : 'Loading…'}
          </p>
        </button>

        <div className="hosp-kpi p-3.5 space-y-1">
          <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)]">
            <span>Confirmed / In</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ws-ok-ink)]" aria-hidden="true" />
          </div>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-8 w-16" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ink)]">
              {kpis?.hotelConfirmed ?? 0} / {kpis?.guestCheckedIn ?? 0}
            </p>
          )}
          <p className="text-[11px] ws-num text-[var(--ws-ink-muted)]">
            {kpis ? `${kpis.totalReservations} total stays` : 'Loading…'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab?.('housekeeping')}
          className="hosp-kpi hosp-kpi-btn p-3.5 text-left space-y-1"
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)]">
            <span>Dirty / Maint.</span>
            <span className="inline-flex items-center gap-1">
              <Sparkles className="h-3 w-3 text-[var(--ws-gold-ink)]" aria-hidden="true" />
              <Wrench className="h-3 w-3 text-[var(--ws-err-ink)]" aria-hidden="true" />
            </span>
          </div>
          {isLoading && !opsDash ? (
            <div className="ws-skeleton h-8 w-14" />
          ) : (
            <p className="ws-display text-2xl font-semibold ws-num text-[var(--ws-ink)]">
              {dirtyRoomsCount} / {maintenanceCount}
            </p>
          )}
          <p className="text-[11px] text-[var(--ws-ink-muted)]">Rooms needing action</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab?.(canSeeFinance ? 'settlement' : 'revenue')}
          className="hosp-kpi hosp-kpi-btn p-3.5 text-left space-y-1"
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--ws-ink-muted)]">
            <span>{canSeeFinance ? 'Hotel Dues' : 'Gross Volume'}</span>
            {canSeeFinance ? (
              <IndianRupee className="h-3.5 w-3.5 text-[var(--ws-gold-ink)]" aria-hidden="true" />
            ) : (
              <Lock className="h-3.5 w-3.5 text-[var(--ws-ink-muted)]" aria-hidden="true" />
            )}
          </div>
          {isLoading && !kpis ? (
            <div className="ws-skeleton h-8 w-20" />
          ) : (
            <p className="ws-display text-xl sm:text-2xl font-semibold truncate ws-num text-[var(--ws-ink)]">
              {canSeeFinance ? formatInr(kpis?.outstandingHotelPayments) : formatInr(kpis?.totalRevenue)}
            </p>
          )}
          <p className="text-[11px] ws-num text-[var(--ws-ink-muted)] truncate">
            {canSeeFinance
              ? `Gross ${formatInr(kpis?.totalRevenue)}`
              : `${kpis?.guestVoucherDispatched ?? 0} vouchers sent`}
          </p>
        </button>
      </div>

      {/* Priority Queue + Kashmir Arrival Readiness Side-by-Side */}
      <div className="grid xl:grid-cols-12 gap-4 xl:min-h-[344px]">
        <div className="xl:col-span-7">
          <OperationalPriorityQueue
            items={priorityQueue}
            loading={isLoading && !hasLoadedOnceRef.current}
            onAction={handlePriorityAction}
          />
        </div>
        <div className="xl:col-span-5">
          <GuestArrivalReadinessPanel
            latestLog={opsDash?.winterOps || null}
            rooms={rooms}
            propertyName={selectedHotel?.name}
            compact
            onOpenWinterOps={() => onNavigateTab?.('winter-ops')}
            className="h-full flex flex-col justify-between"
          />
        </div>
      </div>

      {/* Filters & Search */}
      <div className="hosp-panel p-3.5 flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-[var(--ws-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
          <Input
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search guest, CRS ref, phone, room type…"
            className="pl-9 h-9 rounded-xl bg-[var(--ws-bg)] border-[var(--ws-border-strong)]"
          />
        </div>
        <select
          aria-label="Filter by reservation status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-bg)] px-3 text-xs sm:text-sm"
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
        <select
          aria-label="Filter by confirmation stage"
          value={stageFilter}
          onChange={(e) => setStageFilter(e.target.value)}
          className="h-9 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-bg)] px-3 text-xs sm:text-sm"
        >
          <option value="ALL">All CRS Stages</option>
          <option value="PENDING_RESPONSE">Pending Response</option>
          <option value="AVAILABILITY_CONFIRMED">Availability Verified</option>
          <option value="ALTERNATIVE_OFFERED">Alternative Offered</option>
          <option value="HOTEL_CONFIRMED">Hotel Confirmed</option>
          <option value="REJECTED_UNAVAILABLE">Rejected</option>
        </select>
      </div>

      {/* Reservations Table (Preserves exact E2E row semantics & buttons) */}
      <div className="hosp-panel overflow-hidden">
        <div className="overflow-x-auto hosp-scroll-thin max-h-[680px]">
          <table className="w-full text-sm text-left lg:table-fixed hosp-table">
            <thead>
              <tr>
                <th className="py-3 px-4 lg:w-[19%]">Guest &amp; Reference</th>
                <th className="py-3 px-4 lg:w-[19%]">Property &amp; Room</th>
                <th className="py-3 px-4 lg:w-[13%]">Dates &amp; Pax</th>
                <th className="py-3 px-4 lg:w-[13%]">Commercials</th>
                <th className="py-3 px-4 lg:w-[15%]">CRS &amp; Status</th>
                <th className="py-3 px-4 text-right lg:w-[21%]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ws-border)]">
              {isLoading && !hasLoadedOnceRef.current ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={`skeleton-${idx}`}>
                    {Array.from({ length: 6 }).map((__, cellIdx) => (
                      <td key={`cell-${idx}-${cellIdx}`} className="py-3.5 px-4 align-top">
                        <div className="ws-skeleton h-[58px] w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : reservations.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-16 text-center text-[var(--ws-ink-muted)] text-sm">
                    <CalendarCheck className="h-7 w-7 mx-auto mb-2 opacity-40" aria-hidden="true" />
                    No reservations match the current filter.
                  </td>
                </tr>
              ) : (
                reservations.map((res) => (
                  <tr key={res.id}>
                    <td className="py-3.5 px-4 align-top">
                      <button
                        type="button"
                        onClick={() => setDetailTarget(res)}
                        className="font-semibold text-[var(--ws-ink)] hover:text-[var(--ws-accent-ink)] text-left flex items-center gap-1.5 flex-wrap"
                      >
                        <span>{res.guestName}</span>
                        {res.hasConflict && (
                          <Badge variant="destructive" className="text-[10px]">
                            Overlap
                          </Badge>
                        )}
                      </button>
                      <p className="text-xs font-mono text-[var(--ws-ink-muted)] mt-0.5">
                        {res.bookingReference || res.id.slice(0, 8)}
                      </p>
                      {res.guestPhone && (
                        <p className="text-xs text-[var(--ws-ink-muted)]">{res.guestPhone}</p>
                      )}
                      {(res.travelAgent || res.agentName) && (
                        <Badge variant="outline" className="mt-1 text-[10px] font-medium">
                          Agent: {res.travelAgent || res.agentName}
                        </Badge>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top">
                      <p className="font-medium text-[var(--ws-ink)]">{res.hotel?.name || 'Property'}</p>
                      <p className="text-xs text-[var(--ws-ink-muted)]">
                        {res.roomType} • {res.roomsCount || 1} rm ({res.mealPlan || 'EP'})
                      </p>
                      {res.assignedRoomNumber && (
                        <Badge variant="outline" className="mt-1 text-[10px] font-mono">
                          {res.status === 'Checked-In' && res.roomsCount > 1
                            ? `Rooms ${rooms.filter((room) => room.currentReservationId === res.id).map((room) => room.roomNumber).join(', ') || res.assignedRoomNumber}`
                            : `Room ${res.assignedRoomNumber}`}
                        </Badge>
                      )}
                    </td>

                    <td className="py-3.5 px-4 align-top text-xs ws-num">
                      <p className="font-medium text-[var(--ws-ink)]">{formatIstDate(res.checkIn)}</p>
                      <p className="text-[var(--ws-ink-muted)]">to {formatIstDate(res.checkOut)}</p>
                      <p className="text-[var(--ws-ink-muted)] mt-0.5">
                        {res.adults || 2}A {res.children ? `+ ${res.children}C` : ''}
                      </p>
                    </td>

                    <td className="py-3.5 px-4 align-top text-xs ws-num">
                      <p className="font-semibold text-[var(--ws-ink)]">{formatInr(res.totalAmount)}</p>
                      <p className="text-[var(--ws-ink-muted)]">Dues: {formatInr(res.hotelDues)}</p>
                      <Badge variant="outline" className="mt-1 text-[10px]">
                        {res.paymentStatus || 'Unpaid'}
                      </Badge>
                    </td>

                    <td className="py-3.5 px-4 align-top space-y-1">
                      <HospStatusPill label={res.status} tone={getReservationStatusTone(res.status)} />
                      <p className="text-[11px] text-[var(--ws-ink-muted)]">
                        {getConfirmationStageLabel(res.confirmationStage)}
                      </p>
                      {res.hotelConfirmationNumber && (
                        <p className="text-[11px] font-mono text-[var(--ws-ok-ink)]">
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
                              className="h-7 px-2 text-xs gap-1 rounded-lg"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </Button>

                            {['Pending', 'Sent', 'Hold'].includes(res.status) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleConfirm(res)}
                                className="h-7 px-2 text-xs gap-1 rounded-lg text-[var(--ws-ok-ink)]"
                              >
                                <CheckCircle2 className="h-3 w-3" /> Confirm
                              </Button>
                            )}

                            <Button
                              size="sm"
                              variant="outline"
                              disabled={
                                !['Pending', 'Sent', 'Hold', 'Confirmed', 'Checked-In'].includes(res.status) ||
                                (isMarketplaceReservation(res) && !['Confirmed', 'Checked-In'].includes(res.status))
                              }
                              onClick={() => openAssignDialog(res)}
                              className="h-7 px-2 text-xs gap-1 rounded-lg"
                            >
                              <DoorOpen className="h-3 w-3" /> Room
                            </Button>

                            {(res.status === 'Confirmed' || (!isMarketplaceReservation(res) && ['Pending', 'Sent', 'Hold'].includes(res.status))) && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => openCheckInDialog(res)}
                                className="h-7 px-2 text-xs gap-1 rounded-lg text-[var(--ws-info-ink)]"
                              >
                                <LogIn className="h-3 w-3" /> Check-In
                              </Button>
                            )}

                            {res.status === 'Checked-In' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleCheckOut(res)}
                                className="h-7 px-2 text-xs gap-1 rounded-lg text-[var(--ws-gold-ink)]"
                              >
                                <LogOutIcon className="h-3 w-3" /> Check-Out
                              </Button>
                            )}

                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => handleDispatchVoucher(res)}
                              disabled={isMarketplaceReservation(res) && !['Confirmed', 'Checked-In', 'Checked-Out'].includes(res.status)}
                              title="Dispatch Guest Voucher"
                              className="h-7 px-2 text-xs gap-1 rounded-lg"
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
                            className="inline-flex items-center gap-1 h-7 px-2 rounded-lg border border-input text-xs hover:bg-muted"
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
                                newStatus: isMarketplaceReservation(res) ? 'Cancelled' : res.status,
                                newConfirmationStage: isMarketplaceReservation(res)
                                  ? 'CANCELLED'
                                  : res.confirmationStage || 'PENDING_RESPONSE',
                                reason: '',
                              });
                            }}
                            title="Managerial Override"
                            className="h-7 px-2 text-xs gap-1 rounded-lg"
                          >
                            <ShieldAlert className="h-3 w-3" /> Override
                          </Button>
                        )}

                        {canDelete && res.status !== 'Checked-In' && !isMarketplaceReservation(res) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setDeleteTarget(res)}
                            title="Delete Reservation"
                            className="h-7 px-2 text-xs text-destructive hover:bg-destructive/10 rounded-lg"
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

      {/* Multi-Step Booking Modal */}
      <MultiStepBookingModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        hotels={hotels}
        initialHotelId={selectedHotelId}
        onCreated={async () => {
          await loadWorkspaceData();
          onRefreshParent?.();
        }}
      />

      {/* Detail Drawer */}
      <ReservationDetailDrawer
        reservation={detailTarget}
        rooms={rooms}
        open={Boolean(detailTarget)}
        onOpenChange={(o) => !o && setDetailTarget(null)}
        canMutate={canMutateOps}
        onNavigateTab={onNavigateTab}
        onEdit={(res) => {
          setDetailTarget(null);
          openEditModal(res);
        }}
        onAssignRoom={(res) => {
          setDetailTarget(null);
          openAssignDialog(res);
        }}
        onCheckIn={(res) => {
          setDetailTarget(null);
          openCheckInDialog(res);
        }}
        onCheckOut={(res) => {
          setDetailTarget(null);
          void handleCheckOut(res);
        }}
      />

      {/* Edit Reservation Dialog */}
      <Dialog open={Boolean(editingRes)} onOpenChange={(o) => !o && setEditingRes(null)}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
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

      {/* Check-In Dialog (Exact E2E labels preserved: Room 1 of N, Complete Check-In) */}
      <Dialog open={Boolean(checkInTarget)} onOpenChange={(o) => !o && setCheckInTarget(null)}>
        <DialogContent className="sm:max-w-md max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle>Check-In Guest: {checkInTarget?.guestName}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCheckInSubmit} className="space-y-3">
            <div className="space-y-2">
              <p className="text-xs font-medium">Assign Physical Rooms · {checkInTarget?.roomType}</p>
              {trackingRooms ? (
                [checkInForm.assignedRoomNumber, ...checkInForm.additionalRooms].map((number, index, selection) => (
                  <label className="block text-xs space-y-1" key={index}>
                    <span>Room {index + 1} of {selection.length}</span>
                    <select
                      required
                      value={number}
                      onChange={(e) => {
                        const chosen = e.target.value;
                        setCheckInForm((f) =>
                          index === 0
                            ? { ...f, assignedRoomNumber: chosen }
                            : {
                                ...f,
                                additionalRooms: f.additionalRooms.map((n, i) => (i === index - 1 ? chosen : n)),
                              }
                        );
                      }}
                      className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
                    >
                      <option value="">Choose a clean room</option>
                      {cleanRooms.map((room) => (
                        <option
                          key={room.id}
                          value={room.roomNumber}
                          disabled={number !== room.roomNumber && selection.includes(room.roomNumber)}
                        >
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
              {trackingRooms && checkInTarget && cleanRooms.length < checkInTarget.roomsCount && (
                <p role="alert" className="text-sm text-destructive">
                  Only {cleanRooms.length} of {checkInTarget.roomsCount} rooms ready. Check housekeeping and assignments.
                </p>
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
              <Button
                type="submit"
                disabled={submitting || Boolean(trackingRooms && checkInTarget && cleanRooms.length < checkInTarget.roomsCount)}
              >
                Complete Check-In
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Assign Room Dialog */}
      <Dialog open={Boolean(assignRoomTarget)} onOpenChange={(o) => !o && setAssignRoomTarget(null)}>
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>
              Assign {assignRoomTarget && assignRoomTarget.roomsCount > 1 ? 'Primary ' : ''}Room for {assignRoomTarget?.guestName}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAssignRoomSubmit} className="space-y-3">
            {assignableRooms.length > 0 ? (
              <select
                required
                value={assignRoomNumber}
                onChange={(e) => setAssignRoomNumber(e.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-sm"
              >
                <option value="">Choose Room…</option>
                {assignableRooms.map((r) => (
                  <option key={r.id} value={r.roomNumber}>
                    Room {r.roomNumber} ({r.status} • {r.housekeeping})
                  </option>
                ))}
              </select>
            ) : (
              <p role="status" className="text-sm text-[var(--ws-ink-muted)]">
                No eligible rooms are available. Check housekeeping and property inventory.
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAssignRoomTarget(null)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={submitting || !assignableRooms.some((room) => room.roomNumber === assignRoomNumber)}
              >
                Assign Room
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Managerial Override Dialog */}
      <Dialog open={Boolean(overrideTarget)} onOpenChange={(o) => !o && setOverrideTarget(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Managerial Status Override</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleOverrideSubmit} className="space-y-3">
            {overrideTarget && isMarketplaceReservation(overrideTarget) ? (
              <p className="text-sm">
                Cancel the hotel reservation and release its rooms. The traveller’s payment and booking will remain with operations for review.
              </p>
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
                placeholder="Reason for overriding workflow state…"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOverrideTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {overrideTarget && isMarketplaceReservation(overrideTarget) ? 'Cancel hotel reservation' : 'Apply Override'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>Delete Reservation?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Permanently remove reservation for{' '}
            <span className="font-semibold text-foreground">{deleteTarget?.guestName}</span> (
            {deleteTarget?.bookingReference || deleteTarget?.id.slice(0, 8)})? Assigned rooms will be freed.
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
