import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Inbox,
  CheckCircle2,
  MessageSquare,
  RefreshCw,
  Copy,
  Mail,
  Sparkles,
  LogIn,
  LogOut as LogOutIcon,
  Printer,
  Send,
  AlertCircle,
  KeyRound,
  Repeat,
  ShieldCheck,
  XCircle,
  Search,
  List,
  CalendarCheck2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations } from '@/lib/rbac';
import { cn } from '@/lib/utils';
import { HospStatusPill, SectionErrorBanner, SectionFreshness } from './shared/OperationalPrimitives';
import {
  evaluateRoomEligibility,
  formatInr,
  getConfirmationStageLabel,
  getReservationStatusTone,
  isMarketplaceReservation,
} from '../utils/hospitalityFormatters';
import { formatIstDate, formatIstDateTime, getIstTodayIso, toIstDateKey } from '../utils/istDate';
import type {
  HotelRecord,
  HotelRoomRecord,
  PublicReservationRecord,
  ReservationRecord,
} from '../types/hospitality';

interface HotelReceptionPortalProps {
  selectedHotelId: string;
  hotels: HotelRecord[];
  activeRole?: string | null;
  refreshSignal?: number;
  onRefreshParent?: () => void;
  publicToken?: string;
}

export const HotelReceptionPortal: React.FC<HotelReceptionPortalProps> = ({
  selectedHotelId,
  activeRole,
  refreshSignal = 0,
  onRefreshParent,
  publicToken,
}) => {
  const isPublicMode = Boolean(publicToken && publicToken.trim());
  const canMutate = !isPublicMode && canManageHospitalityOperations(activeRole);

  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [rooms, setRooms] = useState<HotelRoomRecord[]>([]);
  const [publicRecord, setPublicRecord] = useState<PublicReservationRecord | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const selectedIdRef = useRef<string>('');
  selectedIdRef.current = selectedId;

  const [viewMode, setViewMode] = useState<'queue' | 'arrivals'>('queue');
  const [queueSearch, setQueueSearch] = useState('');
  const [stageFilter, setStageFilter] = useState('ALL');
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Staff clarification reply & AI reply modal
  const [clarificationReply, setClarificationReply] = useState('');
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [rawEmailText, setRawEmailText] = useState('');

  // Staff CRS confirm modal
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [crsForm, setCrsForm] = useState({
    hotelConfirmationNumber: '',
    confirmedRoomType: '',
    confirmedRoomsCount: '',
    confirmedTariff: '',
    receptionNotes: '',
  });

  // Public reception portal forms
  const [publicAction, setPublicAction] = useState<'confirm' | 'availability' | 'alternative' | 'clarify' | 'reject'>('confirm');
  const [pubCrsNumber, setPubCrsNumber] = useState('');
  const [pubRoomType, setPubRoomType] = useState('');
  const [pubRoomsCount, setPubRoomsCount] = useState('');
  const [pubTariff, setPubTariff] = useState('');
  const [pubResponder, setPubResponder] = useState('');
  const [pubNotes, setPubNotes] = useState('');
  const [pubAltRoom, setPubAltRoom] = useState('');
  const [pubAltTariff, setPubAltTariff] = useState('');
  const [pubAltDates, setPubAltDates] = useState('');
  const [pubQuestion, setPubQuestion] = useState('');
  const [pubRejectReason, setPubRejectReason] = useState('');

  const loadData = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      if (isPublicMode && publicToken) {
        const pub = await hospitalityApi.getPublicReservation(publicToken.trim());
        if (seq !== reqSeqRef.current) return;
        setPublicRecord(pub);
        setPubRoomType(pub?.confirmedRoomType || pub?.roomType || '');
        setPubRoomsCount(String(pub.confirmedRoomsCount ?? pub.roomsCount));
        setPubTariff(String(pub?.confirmedTariff ?? pub?.contractRate ?? ''));
        setSyncedAt(new Date().toISOString());
        return;
      }

      const [list, roomList] = await Promise.all([
        hospitalityApi.getReservations({ hotelId: selectedHotelId }, controller.signal),
        hospitalityApi.getRooms(selectedHotelId, controller.signal).catch(() => []),
      ]);
      if (seq !== reqSeqRef.current) return;
      const items = Array.isArray(list) ? list : [];
      setReservations(items);
      setRooms(Array.isArray(roomList) ? roomList : []);
      setSyncedAt(new Date().toISOString());
      const curSelected = selectedIdRef.current;
      if (items.length > 0 && (!curSelected || !items.some((r) => r.id === curSelected))) {
        setSelectedId(items[0].id);
      }
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load reception portal queue.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [isPublicMode, publicToken, selectedHotelId]);

  useEffect(() => {
    loadData();
    return () => abortRef.current?.abort();
  }, [loadData, refreshSignal]);

  const filteredQueue = useMemo(() => {
    const q = queueSearch.trim().toLowerCase();
    return reservations.filter((r) => {
      if (stageFilter !== 'ALL' && (r.confirmationStage || 'PENDING_RESPONSE') !== stageFilter) return false;
      if (!q) return true;
      return [r.guestName, r.bookingReference, r.hotelConfirmationNumber, r.roomType, r.hotel?.name, r.assignedRoomNumber]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [reservations, queueSearch, stageFilter]);

  const todayIso = getIstTodayIso();
  const arrivalBoard = useMemo(
    () =>
      reservations.filter(
        (r) =>
          !['Cancelled', 'Rejected'].includes(r.status) &&
          (toIstDateKey(r.checkIn) === todayIso || r.status === 'Checked-In')
      ),
    [reservations, todayIso]
  );

  const active = filteredQueue.find((r) => r.id === selectedId) || filteredQueue[0] || null;

  const copyReceptionLink = async (res: ReservationRecord) => {
    if (!res.secureToken || (res.tokenExpiresAt && new Date(res.tokenExpiresAt) <= new Date())) {
      toast.error('Generate a new reception link before sharing it.');
      return;
    }
    const url = `${window.location.origin}/hospitality?tab=reception&token=${encodeURIComponent(res.secureToken)}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Reception confirmation link copied to clipboard.');
    } catch {
      toast.info(`Portal link: ${url}`);
    }
  };

  const handleRegenerateToken = async (res: ReservationRecord) => {
    setSubmitting(true);
    try {
      await hospitalityApi.regenerateToken(res.id, 48);
      toast.success('Secure confirmation link regenerated & extended by 48h.');
      await loadData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to regenerate secure token.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendReceptionEmail = async (res: ReservationRecord) => {
    setSubmitting(true);
    try {
      const targetEmail = res.receptionEmail || res.hotel?.receptionEmail || res.hotel?.contactEmail || '';
      const delivery = await hospitalityApi.sendReceptionEmail(res.id, targetEmail || undefined);
      const notify = delivery.simulated || delivery.alreadySent ? toast.warning : toast.success;
      notify(delivery.message);
      await loadData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to dispatch reception email.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptAlternative = async (res: ReservationRecord) => {
    setSubmitting(true);
    try {
      await hospitalityApi.acceptAlternative(res.id);
      toast.success('Hotel alternative proposal accepted and booking confirmed.');
      await loadData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to accept alternative.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClarificationReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !clarificationReply.trim()) return;
    setSubmitting(true);
    try {
      await hospitalityApi.updateReservation(active.id, {
        clarificationResponse: clarificationReply.trim(),
      });
      toast.success('Clarification reply recorded and synced.');
      setClarificationReply('');
      await loadData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to send clarification reply.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCheckIn = async (res: ReservationRecord) => {
    if (res.assignedRoomNumber) {
      const assignedRoom = rooms.find((r) => r.hotelId === res.hotelId && r.roomNumber === res.assignedRoomNumber);
      if (assignedRoom) {
        const check = evaluateRoomEligibility(assignedRoom, res, true);
        if (!check.eligible) {
          toast.error(`Cannot check in to Room ${assignedRoom.roomNumber}: ${check.reason}`);
          return;
        }
      }
    }
    setSubmitting(true);
    try {
      await hospitalityApi.checkInGuest(res.id, {
        assignedRoomNumber: res.assignedRoomNumber || undefined,
      });
      toast.success(`${res.guestName} checked in.`);
      await loadData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Check-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCheckOut = async (res: ReservationRecord) => {
    setSubmitting(true);
    try {
      await hospitalityApi.checkOutGuest(res.id);
      toast.success(`${res.guestName} checked out & room returned to dirty housekeeping queue.`);
      await loadData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Check-out failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStaffCrsConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !crsForm.hotelConfirmationNumber.trim()) {
      toast.error('Please enter Hotel CRS Confirmation Number.');
      return;
    }
    setSubmitting(true);
    try {
      const response = await hospitalityApi.confirmReservation(active.id, {
        hotelConfirmationNumber: crsForm.hotelConfirmationNumber.trim(),
        confirmedRoomType: crsForm.confirmedRoomType.trim() || active.roomType,
        confirmedRoomsCount: Number(crsForm.confirmedRoomsCount),
        confirmedTariff: crsForm.confirmedTariff ? Number(crsForm.confirmedTariff) : undefined,
        receptionNotes: crsForm.receptionNotes.trim() || undefined,
      });
      if (response.confirmationStage === 'ALTERNATIVE_OFFERED') {
        toast.info('Room offer saved. The booking is pending review.');
      } else {
        toast.success(`Reservation confirmed with CRS #${crsForm.hotelConfirmationNumber.trim()}`);
      }
      setConfirmModalOpen(false);
      await loadData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to confirm reservation.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAiReplyParse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!active || !rawEmailText.trim()) return;
    setSubmitting(true);
    try {
      const result = await hospitalityApi.parseInboundAiReply({
        reservationId: active.id,
        fromEmail: active.receptionEmail || active.hotel?.contactEmail || 'hotel@partner.com',
        subject: `Re: Booking ${active.bookingReference || active.guestName}`,
        rawBody: rawEmailText.trim(),
      });
      toast.info(result.message || 'Hotel reply analyzed.');
      setRawEmailText('');
      setAiModalOpen(false);
      await loadData();
      onRefreshParent?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'AI reply parsing failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePublicSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!publicToken) return;
    setSubmitting(true);
    try {
      if (publicAction === 'availability') {
        await hospitalityApi.publicConfirmAvailability(publicToken, {
          receptionistName: pubResponder.trim() || undefined,
          notes: pubNotes.trim() || undefined,
        });
        toast.success('Room availability verified — final CRS confirmation still pending.');
      } else if (publicAction === 'confirm') {
        if (!pubCrsNumber.trim()) {
          toast.error('Hotel confirmation number is required.');
          setSubmitting(false);
          return;
        }
        const response = await hospitalityApi.publicConfirmBooking(publicToken, {
          hotelConfirmationNumber: pubCrsNumber.trim(),
          confirmedRoomType: pubRoomType.trim() || undefined,
          confirmedRoomsCount: Number(pubRoomsCount),
          confirmedTariff: pubTariff ? Number(pubTariff) : undefined,
          receptionNotes: pubNotes.trim() || undefined,
          respondedBy: pubResponder.trim() || undefined,
        });
        if (response.reservation.confirmationStage === 'ALTERNATIVE_OFFERED') {
          toast.info('Room offer sent. The booking is pending review.');
        } else {
          toast.success('Booking confirmed. Kashmir Curators has received your reference.');
        }
      } else if (publicAction === 'alternative') {
        await hospitalityApi.publicOfferAlternative(publicToken, {
          alternativeRoomType: pubAltRoom.trim() || undefined,
          alternativeTariff: pubAltTariff ? Number(pubAltTariff) : undefined,
          alternativeDates: pubAltDates.trim() || undefined,
          alternativeNotes: pubNotes.trim() || undefined,
          respondedBy: pubResponder.trim() || undefined,
        });
        toast.success('Alternative proposal sent.');
      } else if (publicAction === 'clarify') {
        if (!pubQuestion.trim()) {
          toast.error('Please enter your question for Kashmir Curators.');
          setSubmitting(false);
          return;
        }
        await hospitalityApi.publicRequestClarification(publicToken, {
          question: pubQuestion.trim(),
          respondedBy: pubResponder.trim() || undefined,
        });
        setPubQuestion('');
        toast.success('Clarification request posted.');
      } else if (publicAction === 'reject') {
        await hospitalityApi.publicRejectReservation(publicToken, {
          reason: pubRejectReason.trim() || 'Sold out for requested dates',
          respondedBy: pubResponder.trim() || undefined,
        });
        toast.success('Decline status recorded.');
      }
      await loadData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to submit reception response.');
    } finally {
      setSubmitting(false);
    }
  };

  const parseAuditLogs = (raw?: string | null) => {
    if (!raw) return [];
    try {
      const arr = JSON.parse(raw);
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  };

  // Dedicated unauthenticated partner confirmation view (strictly isolated)
  if (isPublicMode) {
    return (
      <div className="max-w-3xl mx-auto p-4 sm:p-8 space-y-6">
        <div className="hosp-hero-band rounded-2xl p-5 sm:p-6 relative overflow-hidden">
          <div className="hosp-gold-rule h-[2px] absolute inset-x-0 bottom-0" aria-hidden="true" />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="ws-display text-xl sm:text-2xl font-semibold tracking-tight flex items-center gap-2 text-[#F8F9F6]">
                <Inbox className="h-5 w-5 text-[#F0CF8F]" aria-hidden="true" />
                Hotel Reception Confirmation Portal
              </h2>
              <p className="text-xs sm:text-sm text-[#F8F9F6]/75 mt-1">
                Secure external partner confirmation link — Kashmir Curators Reservations Desk.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={loadData}
              className="gap-1.5 bg-white/10 text-[#F8F9F6] border-white/25 hover:bg-white/20"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
            </Button>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        {isLoading ? (
          <div className="hosp-panel p-10 text-center text-sm text-[var(--ws-ink-muted)]">
            Loading partner confirmation details…
          </div>
        ) : !publicRecord ? (
          <div className="hosp-panel p-10 text-center text-sm text-[var(--ws-ink-muted)]">
            Reservation record not found or confirmation link is invalid.
          </div>
        ) : (
          <div className="space-y-5">
            {publicRecord.isExpired && (
              <div className="rounded-xl border border-[var(--ws-gold)]/45 bg-[var(--ws-gold-soft)] p-4 text-xs sm:text-sm text-[var(--ws-gold-ink)]">
                This confirmation link has expired. Contact Kashmir Curators operations for an extended token.
              </div>
            )}

            <div className="hosp-panel p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--ws-border)] pb-4">
                <div>
                  <h3 className="text-lg font-bold text-[var(--ws-ink)]">{publicRecord.guestName}</h3>
                  <p className="text-xs text-[var(--ws-ink-muted)] mt-0.5">
                    {publicRecord.hotelName} ({publicRecord.hotelLocation}) • Ref:{' '}
                    <span className="font-mono">{publicRecord.bookingReference || publicRecord.id}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <HospStatusPill label={publicRecord.status} tone={getReservationStatusTone(publicRecord.status)} />
                  <Badge variant="outline">{getConfirmationStageLabel(publicRecord.confirmationStage)}</Badge>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-[var(--ws-surface-soft)] p-3.5 space-y-1">
                  <p className="font-semibold uppercase tracking-wider text-[10px] text-[var(--ws-ink-muted)]">Stay Particulars</p>
                  <p>Check-In: <span className="font-semibold ws-num">{formatIstDate(publicRecord.checkIn)}</span></p>
                  <p>Check-Out: <span className="font-semibold ws-num">{formatIstDate(publicRecord.checkOut)}</span> ({publicRecord.nights} nights)</p>
                  <p>Category: <span className="font-semibold">{publicRecord.roomType}</span> ({publicRecord.roomsCount} room(s) • {publicRecord.mealPlan})</p>
                  <p>Guests: <span className="font-semibold">{publicRecord.adults}A / {publicRecord.children}C</span></p>
                </div>

                <div className="rounded-xl bg-[var(--ws-surface-soft)] p-3.5 space-y-1">
                  <p className="font-semibold uppercase tracking-wider text-[10px] text-[var(--ws-ink-muted)]">CRS &amp; Special Instructions</p>
                  <p>CRS #: <span className="font-mono font-semibold">{publicRecord.hotelConfirmationNumber || 'Pending Hotel CRS'}</span></p>
                  <p>Contract Rate: <span className="font-semibold ws-num">{formatInr(publicRecord.contractRate)}/night</span></p>
                  <p>Special Requests: <span className="font-medium">{publicRecord.specialRequests || 'None specified'}</span></p>
                </div>
              </div>

              {publicRecord.confirmationStage === 'AVAILABILITY_CONFIRMED' && (
                <div className="rounded-xl border border-[var(--ws-info-ink)]/25 bg-[var(--ws-info-bg)]/60 p-3 text-xs text-[var(--ws-info-ink)]">
                  Availability has been verified only. A hotel CRS confirmation number is still required to confirm this booking.
                </div>
              )}

              {publicRecord.clarificationRequest && (
                <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-3 text-xs space-y-1">
                  <p className="font-semibold">Clarification Query</p>
                  <p>{publicRecord.clarificationRequest}</p>
                  {publicRecord.clarificationResponse && (
                    <p className="text-[var(--ws-ok-ink)] font-medium">
                      Reply: {publicRecord.clarificationResponse}
                    </p>
                  )}
                </div>
              )}

              {publicRecord.confirmationStage === 'ALTERNATIVE_OFFERED' && (
                <p className="rounded-xl border border-[var(--ws-gold)]/40 bg-[var(--ws-gold-soft)]/50 p-3 text-sm" role="status">
                  Your alternative has been sent for review. To confirm the original request, enter the requested room category and number of rooms.
                </p>
              )}

              {!publicRecord.isExpired && publicRecord.confirmationStage !== 'EXPIRED' && ['Pending', 'Sent', 'Hold'].includes(publicRecord.status) && (
                <form onSubmit={handlePublicSubmit} className="space-y-4 pt-2 border-t border-[var(--ws-border)]">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['confirm', 'Confirm Booking (CRS #)'],
                        ['availability', 'Confirm Availability Only'],
                        ['alternative', 'Propose Alternative'],
                        ['clarify', 'Ask Clarification'],
                        ['reject', 'Decline / Sold Out'],
                      ] as const
                    ).map(([mode, label]) => (
                      <Button
                        key={mode}
                        type="button"
                        size="sm"
                        variant={publicAction === mode ? 'default' : 'outline'}
                        onClick={() => setPublicAction(mode)}
                        className="text-xs h-8 rounded-lg"
                      >
                        {label}
                      </Button>
                    ))}
                  </div>

                  {publicAction === 'confirm' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input required value={pubCrsNumber} onChange={(e) => setPubCrsNumber(e.target.value)} placeholder="Hotel CRS Confirmation # *" />
                      <Input value={pubRoomType} onChange={(e) => setPubRoomType(e.target.value)} placeholder="Confirmed Room Category" />
                      <label className="text-xs font-medium space-y-1">
                        <span>Confirmed rooms</span>
                        <Input type="number" required min={1} max={100} value={pubRoomsCount} onChange={(e) => setPubRoomsCount(e.target.value)} />
                      </label>
                      <Input type="number" min={0} value={pubTariff} onChange={(e) => setPubTariff(e.target.value)} placeholder="Confirmed Nightly Rate (₹)" />
                      <Input value={pubResponder} onChange={(e) => setPubResponder(e.target.value)} placeholder="Reception Officer Name" />
                      <Input value={pubNotes} onChange={(e) => setPubNotes(e.target.value)} placeholder="Reception confirmation notes" className="sm:col-span-2" />
                    </div>
                  )}

                  {publicAction === 'availability' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input value={pubResponder} onChange={(e) => setPubResponder(e.target.value)} placeholder="Receptionist Name" />
                      <Input value={pubNotes} onChange={(e) => setPubNotes(e.target.value)} placeholder="Hold notes / wing allocation" />
                    </div>
                  )}

                  {publicAction === 'alternative' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input value={pubAltRoom} onChange={(e) => setPubAltRoom(e.target.value)} placeholder="Alternative Room Type" />
                      <Input type="number" min={0} value={pubAltTariff} onChange={(e) => setPubAltTariff(e.target.value)} placeholder="Alternative Tariff (₹/night)" />
                      <Input value={pubAltDates} onChange={(e) => setPubAltDates(e.target.value)} placeholder="Alternative Dates (optional)" />
                      <Input value={pubNotes} onChange={(e) => setPubNotes(e.target.value)} placeholder="Proposal Notes" />
                    </div>
                  )}

                  {publicAction === 'clarify' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input required value={pubQuestion} onChange={(e) => setPubQuestion(e.target.value)} placeholder="Question for Kashmir Curators Desk *" className="sm:col-span-2" />
                      <Input value={pubResponder} onChange={(e) => setPubResponder(e.target.value)} placeholder="Receptionist Name" className="sm:col-span-2" />
                    </div>
                  )}

                  {publicAction === 'reject' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input value={pubRejectReason} onChange={(e) => setPubRejectReason(e.target.value)} placeholder="Reason (e.g. Sold out / Maintenance)" />
                      <Input value={pubResponder} onChange={(e) => setPubResponder(e.target.value)} placeholder="Receptionist Name" />
                    </div>
                  )}

                  <Button type="submit" disabled={submitting} className="gap-1.5 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] rounded-xl">
                    {publicAction === 'reject' ? <XCircle className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
                    Submit Reception Update
                  </Button>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <SectionErrorBanner message={error} onRetry={loadData} preservedData={reservations.length > 0} />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl font-semibold tracking-tight flex items-center gap-2 text-[var(--ws-ink)]">
            <Inbox className="h-5 w-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            Hotel Reception Confirmation Portal
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs sm:text-sm text-[var(--ws-ink-muted)]">
              Digital front desk: verify availability vs CRS confirmations, handle queries, and manage check-ins.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <div role="tablist" aria-label="Reception view mode" className="inline-flex rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-0.5">
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'queue'}
              onClick={() => setViewMode('queue')}
              className={cn(
                'h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1',
                viewMode === 'queue' ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]' : 'text-[var(--ws-ink-muted)]'
              )}
            >
              <List className="h-3.5 w-3.5" aria-hidden="true" /> CRS Queue
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'arrivals'}
              onClick={() => setViewMode('arrivals')}
              className={cn(
                'h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1',
                viewMode === 'arrivals' ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]' : 'text-[var(--ws-ink-muted)]'
              )}
            >
              <CalendarCheck2 className="h-3.5 w-3.5" aria-hidden="true" /> Arrivals ({arrivalBoard.length})
            </button>
          </div>
          <Button size="sm" variant="outline" onClick={loadData} className="gap-1.5 h-9 rounded-xl text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Sync Queue
          </Button>
        </div>
      </div>

      {viewMode === 'arrivals' ? (
        <div className="hosp-panel overflow-hidden">
          <div className="px-4 py-3 border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/50 text-xs font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider">
            Guest Arrival &amp; In-House Board · {formatIstDate(todayIso)} (IST)
          </div>
          {arrivalBoard.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--ws-ink-muted)]">
              No arrivals today or currently in-house guests for this property scope.
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4">
              {arrivalBoard.map((item) => (
                <div key={item.id} className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/35 p-3.5 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[var(--ws-ink)] truncate">{item.guestName}</p>
                      <p className="text-[11px] text-[var(--ws-ink-muted)] truncate">{item.hotel?.name}</p>
                    </div>
                    <HospStatusPill label={item.status} tone={getReservationStatusTone(item.status)} />
                  </div>
                  <div className="text-[11px] text-[var(--ws-ink-soft)] space-y-0.5 ws-num">
                    <p>{item.roomsCount} × {item.roomType} ({item.mealPlan})</p>
                    <p className="font-mono">Room: {item.assignedRoomNumber || 'Not assigned'}</p>
                    <p>CRS: {item.hotelConfirmationNumber || 'Pending'}</p>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setSelectedId(item.id);
                      setViewMode('queue');
                    }}
                    className="w-full h-8 text-xs rounded-lg"
                  >
                    Open in Front Desk
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="grid lg:grid-cols-12 gap-5">
          {/* Left Queue */}
          <div className="lg:col-span-5 hosp-panel overflow-hidden flex flex-col">
            <div className="p-3 border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/55 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)]">
                  Active CRS Queue ({filteredQueue.length})
                </span>
              </div>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ws-ink-muted)]" aria-hidden="true" />
                  <Input
                    value={queueSearch}
                    onChange={(e) => setQueueSearch(e.target.value)}
                    placeholder="Filter guest, CRS #, room…"
                    className="h-8 pl-8 text-xs rounded-lg bg-[var(--ws-surface)]"
                  />
                </div>
                <select
                  aria-label="Filter CRS stage"
                  value={stageFilter}
                  onChange={(e) => setStageFilter(e.target.value)}
                  className="h-8 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2 text-xs"
                >
                  <option value="ALL">All Stages</option>
                  <option value="PENDING_RESPONSE">Pending</option>
                  <option value="AVAILABILITY_CONFIRMED">Avail. Verified</option>
                  <option value="ALTERNATIVE_OFFERED">Alternative</option>
                  <option value="HOTEL_CONFIRMED">Confirmed</option>
                </select>
              </div>
            </div>
            <div className="divide-y divide-[var(--ws-border)] max-h-[640px] overflow-y-auto hosp-scroll-thin">
              {isLoading && reservations.length === 0 ? (
                <div className="p-8 text-center text-sm text-[var(--ws-ink-muted)]">Loading reception queue…</div>
              ) : filteredQueue.length === 0 ? (
                <div className="p-8 text-center text-sm text-[var(--ws-ink-muted)]">No reservations in reception queue.</div>
              ) : (
                filteredQueue.map((item) => {
                  const isSelected = active?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={cn(
                        'w-full text-left p-3.5 transition-colors hover:bg-[var(--ws-surface-soft)]',
                        isSelected && 'bg-[var(--ws-pine-soft)] border-l-[3px] border-l-[var(--ws-pine)]'
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-sm text-[var(--ws-ink)] truncate">{item.guestName}</p>
                          <p className="text-xs text-[var(--ws-ink-muted)] truncate">
                            {item.hotel?.name || 'Property'} • {item.roomType}
                          </p>
                        </div>
                        <Badge variant="outline" className="text-[10px] shrink-0">
                          {item.confirmationStage || item.status}
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-2 text-[11px] text-[var(--ws-ink-muted)] ws-num">
                        <span className="font-mono truncate">
                          {item.hotelConfirmationNumber || item.bookingReference || item.id.slice(0, 8)}
                        </span>
                        <span>{formatIstDate(item.checkIn, { day: '2-digit', month: 'short' })}</span>
                      </div>
                      {item.clarificationRequest && !item.clarificationResponse && (
                        <HospStatusPill label="Clarification Pending" tone="warning" className="mt-2" />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right Detail Inspector */}
          <div className="lg:col-span-7 hosp-panel p-5 space-y-5">
            {!active ? (
              <div className="py-16 text-center text-sm text-[var(--ws-ink-muted)]">
                Select a reservation from the queue to inspect CRS reception communication and front-desk actions.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--ws-border)] pb-4">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-bold text-[var(--ws-ink)]">{active.guestName}</h3>
                      <HospStatusPill label={active.status} tone={getReservationStatusTone(active.status)} />
                      <Badge variant="outline">{getConfirmationStageLabel(active.confirmationStage)}</Badge>
                    </div>
                    <p className="text-xs text-[var(--ws-ink-muted)] mt-1">
                      {active.hotel?.name} ({active.hotel?.location}) • Ref:{' '}
                      <span className="font-mono">{active.bookingReference || active.id}</span>
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <Button size="sm" variant="outline" onClick={() => copyReceptionLink(active)} className="gap-1.5 h-8 text-xs rounded-lg">
                      <Copy className="h-3.5 w-3.5" /> Copy Portal Link
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => window.print()} className="gap-1.5 h-8 text-xs rounded-lg">
                      <Printer className="h-3.5 w-3.5" /> Print
                    </Button>
                  </div>
                </div>

                {active.confirmationStage === 'AVAILABILITY_CONFIRMED' && (
                  <div className="rounded-xl border border-[var(--ws-info-ink)]/25 bg-[var(--ws-info-bg)]/60 p-3 text-xs text-[var(--ws-info-ink)]">
                    <strong>Availability Verified Only:</strong> Awaiting final Hotel CRS confirmation number before booking is confirmed or guest voucher can be dispatched.
                  </div>
                )}

                {/* Property Reception Contact & CRS Snapshot */}
                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div className="rounded-xl bg-[var(--ws-surface-soft)]/70 p-3.5 space-y-1">
                    <p className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider text-[10px]">
                      Hotel Reception Coordinates
                    </p>
                    <p>Contact: <span className="font-medium">{active.receptionContact || active.hotel?.managerName || active.hotel?.contactName || '—'}</span></p>
                    <p>Email: <span className="font-medium">{active.receptionEmail || active.hotel?.receptionEmail || active.hotel?.contactEmail || '—'}</span></p>
                    <p>Phone: <span className="font-medium">{active.receptionPhone || active.hotel?.whatsappNumber || active.hotel?.contactPhone || '—'}</span></p>
                  </div>

                  <div className="rounded-xl bg-[var(--ws-surface-soft)]/70 p-3.5 space-y-1">
                    <p className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider text-[10px]">
                      CRS &amp; Room Allocation
                    </p>
                    <p>Hotel CRS #: <span className="font-mono font-semibold">{active.hotelConfirmationNumber || 'Awaiting Hotel'}</span></p>
                    <p>
                      Assigned rooms:{' '}
                      <span className="font-semibold font-mono">
                        {rooms.filter((room) => room.currentReservationId === active.id).map((room) => room.roomNumber).join(', ') || active.assignedRoomNumber || 'Not Assigned'}
                      </span>
                    </p>
                    <p>Reception Notes: <span className="text-[var(--ws-ink-muted)]">{active.receptionNotes || '—'}</span></p>
                  </div>
                </div>

                {/* Alternative Offer Banner */}
                {active.confirmationStage === 'ALTERNATIVE_OFFERED' && (
                  <div className="rounded-xl border border-[var(--ws-gold)]/45 bg-[var(--ws-gold-soft)]/60 p-4 space-y-2">
                    <p className="text-xs font-bold uppercase text-[var(--ws-gold-ink)]">
                      Hotel Proposed Alternative
                    </p>
                    <p className="text-sm">
                      Rooms:{' '}
                      <span className="font-semibold">
                        {active.confirmedRoomsCount ?? active.roomsCount} × {active.alternativeRoomType || active.confirmedRoomType || active.roomType}
                      </span>{' '}
                      • Rate:{' '}
                      <span className="font-semibold ws-num">
                        {active.alternativeTariff ? `${formatInr(active.alternativeTariff)}/night` : 'Same'}
                      </span>
                    </p>
                    {active.alternativeNotes && <p className="text-xs text-[var(--ws-ink-muted)]">{active.alternativeNotes}</p>}
                    {isMarketplaceReservation(active) ? (
                      <p className="text-xs text-[var(--ws-gold-ink)]">
                        Only the original rooms can be confirmed for this paid quote. Contact the traveller about changes.
                      </p>
                    ) : (
                      canMutate && (
                        <Button size="sm" onClick={() => handleAcceptAlternative(active)} disabled={submitting} className="gap-1.5 rounded-lg">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Accept Alternative &amp; Confirm
                        </Button>
                      )
                    )}
                  </div>
                )}

                {/* Clarification Thread */}
                {active.clarificationRequest && (
                  <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/45 p-4 space-y-3">
                    <div className="flex items-start gap-2 text-sm">
                      <MessageSquare className="h-4 w-4 text-[var(--ws-info-ink)] shrink-0 mt-0.5" />
                      <div>
                        <p className="text-[10px] font-semibold uppercase text-[var(--ws-ink-muted)]">Hotel Clarification Query</p>
                        <p className="mt-0.5 text-xs sm:text-sm">{active.clarificationRequest}</p>
                      </div>
                    </div>
                    {active.clarificationResponse ? (
                      <div className="rounded-lg bg-[var(--ws-ok-bg)] border border-[var(--ws-ok-ink)]/20 p-3 text-xs">
                        <span className="font-semibold text-[var(--ws-ok-ink)]">Operations Reply: </span>
                        {active.clarificationResponse}
                      </div>
                    ) : (
                      canMutate && (
                        <form onSubmit={handleClarificationReply} className="flex gap-2">
                          <Input
                            value={clarificationReply}
                            onChange={(e) => setClarificationReply(e.target.value)}
                            placeholder="Type reply to hotel reception…"
                            className="h-9 text-sm rounded-lg"
                          />
                          <Button type="submit" size="sm" disabled={submitting} className="gap-1 rounded-lg">
                            <Send className="h-3.5 w-3.5" /> Reply
                          </Button>
                        </form>
                      )
                    )}
                  </div>
                )}

                {/* Operations Controls */}
                {canMutate && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={!['Pending', 'Sent', 'Hold'].includes(active.status)}
                      onClick={() => {
                        setCrsForm({
                          hotelConfirmationNumber: active.hotelConfirmationNumber || '',
                          confirmedRoomType: active.confirmedRoomType || active.roomType || '',
                          confirmedRoomsCount: String(active.confirmedRoomsCount ?? active.roomsCount),
                          confirmedTariff: String(active.confirmedTariff ?? active.contractRate ?? ''),
                          receptionNotes: active.receptionNotes || '',
                        });
                        setConfirmModalOpen(true);
                      }}
                      className="gap-1.5 rounded-lg"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--ws-ok-ink)]" /> Confirm CRS #
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => handleSendReceptionEmail(active)} disabled={submitting} className="gap-1.5 rounded-lg">
                      <Mail className="h-3.5 w-3.5" /> Email Portal Link
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => handleRegenerateToken(active)} disabled={submitting} className="gap-1.5 rounded-lg">
                      <KeyRound className="h-3.5 w-3.5" /> Regenerate Token
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setAiModalOpen(true)} className="gap-1.5 rounded-lg">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--ws-gold-ink)]" /> AI Parse Hotel Reply
                    </Button>
                    {(active.status === 'Confirmed' || (!isMarketplaceReservation(active) && ['Pending', 'Sent', 'Hold'].includes(active.status))) &&
                      (active.roomsCount > 1 || !active.assignedRoomNumber ? (
                        <a href="/hospitality?tab=overview" className="text-xs self-center underline text-[var(--ws-accent-ink)] font-medium">
                          Assign rooms at check-in
                        </a>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => handleQuickCheckIn(active)}
                          disabled={submitting}
                          className="gap-1.5 rounded-lg bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
                        >
                          <LogIn className="h-3.5 w-3.5" /> Check-In Guest
                        </Button>
                      ))}
                    {active.status === 'Checked-In' && (
                      <Button
                        size="sm"
                        onClick={() => handleQuickCheckOut(active)}
                        disabled={submitting}
                        className="gap-1.5 rounded-lg bg-[#B45309] hover:bg-[#92400E] text-white"
                      >
                        <LogOutIcon className="h-3.5 w-3.5" /> Check-Out Guest
                      </Button>
                    )}
                  </div>
                )}

                {/* Audit Timeline */}
                <div className="space-y-2">
                  <h4 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)] flex items-center gap-1.5">
                    <Repeat className="h-3.5 w-3.5" /> Audit &amp; Reception Activity Trail
                  </h4>
                  <div className="space-y-2 max-h-56 overflow-y-auto hosp-scroll-thin pr-1">
                    {parseAuditLogs(active.auditLogs).map((entry: { action?: string; details?: string; user?: string; timestamp?: string }, idx: number) => (
                      <div key={idx} className="rounded-lg border border-[var(--ws-border)] p-2.5 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--ws-ink)]">{entry.action}</span>
                          <span className="text-[10px] text-[var(--ws-ink-muted)] ws-num">
                            {entry.timestamp ? formatIstDateTime(entry.timestamp) : ''}
                          </span>
                        </div>
                        <p className="text-[var(--ws-ink-soft)]">{entry.details}</p>
                        <p className="text-[10px] text-[var(--ws-ink-muted)]">By: {entry.user || 'System'}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Staff CRS Confirm Modal */}
      <Dialog open={confirmModalOpen} onOpenChange={setConfirmModalOpen}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Record Hotel CRS Confirmation</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleStaffCrsConfirm} className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Hotel CRS Confirmation Number *</label>
              <Input
                required
                value={crsForm.hotelConfirmationNumber}
                onChange={(e) => setCrsForm((f) => ({ ...f, hotelConfirmationNumber: e.target.value }))}
                placeholder="e.g. CRS-JKB-9021"
              />
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Confirmed Room Category</label>
                <Input value={crsForm.confirmedRoomType} onChange={(e) => setCrsForm((f) => ({ ...f, confirmedRoomType: e.target.value }))} placeholder="Room Type" />
              </div>
              <label className="text-xs font-medium space-y-1">
                <span>Confirmed rooms</span>
                <Input type="number" required min={1} max={100} value={crsForm.confirmedRoomsCount} onChange={(e) => setCrsForm((f) => ({ ...f, confirmedRoomsCount: e.target.value }))} />
              </label>
              <div className="space-y-1">
                <label className="text-xs font-medium">Confirmed Rate (₹/night)</label>
                <Input type="number" min={0} value={crsForm.confirmedTariff} onChange={(e) => setCrsForm((f) => ({ ...f, confirmedTariff: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Reception Notes</label>
              <Input value={crsForm.receptionNotes} onChange={(e) => setCrsForm((f) => ({ ...f, receptionNotes: e.target.value }))} placeholder="Wing allocation, inclusions, contact name…" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirmModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting} className="bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
                Confirm Reservation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* AI Inbound Reply Modal */}
      <Dialog open={aiModalOpen} onOpenChange={setAiModalOpen}>
        <DialogContent className="sm:max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>AI Parse Hotel Reception Email / WhatsApp Reply</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAiReplyParse} className="space-y-4">
            <p className="text-xs text-[var(--ws-ink-muted)]">
              Paste the raw reply from {active?.hotel?.name || 'the hotel'}. The AI parser extracts CRS confirmation numbers, tariffs, or alternatives for review.
            </p>
            <textarea
              required
              rows={5}
              value={rawEmailText}
              onChange={(e) => setRawEmailText(e.target.value)}
              placeholder="Paste hotel confirmation message or email body here…"
              className="w-full rounded-xl border border-input bg-background p-3 text-sm"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAiModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>Parse &amp; Apply to CRS</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default HotelReceptionPortal;
