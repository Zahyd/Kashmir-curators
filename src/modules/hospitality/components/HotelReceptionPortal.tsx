import React, { useState, useEffect, useCallback, useRef } from 'react';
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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations } from '@/lib/rbac';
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
    setIsLoading(true);
    setError(null);
    try {
      if (isPublicMode && publicToken) {
        const pub = await hospitalityApi.getPublicReservation(publicToken.trim());
        setPublicRecord(pub);
        setPubRoomType(pub?.confirmedRoomType || pub?.roomType || '');
        setPubRoomsCount(String(pub.confirmedRoomsCount ?? pub.roomsCount));
        setPubTariff(String(pub?.confirmedTariff ?? pub?.contractRate ?? ''));
        setIsLoading(false);
        return;
      }

      const [list, roomList] = await Promise.all([
        hospitalityApi.getReservations({ hotelId: selectedHotelId }),
        hospitalityApi.getRooms(selectedHotelId).catch(() => []),
      ]);
      const items = Array.isArray(list) ? list : [];
      setReservations(items);
      setRooms(Array.isArray(roomList) ? roomList : []);
      const curSelected = selectedIdRef.current;
      if (items.length > 0 && (!curSelected || !items.some((r) => r.id === curSelected))) {
        setSelectedId(items[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load reception portal queue.');
    } finally {
      setIsLoading(false);
    }
  }, [isPublicMode, publicToken, selectedHotelId]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshSignal]);

  const active = reservations.find((r) => r.id === selectedId) || reservations[0] || null;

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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to regenerate secure token.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to dispatch reception email.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to accept alternative.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to send clarification reply.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCheckIn = async (res: ReservationRecord) => {
    setSubmitting(true);
    try {
      await hospitalityApi.checkInGuest(res.id, {
        assignedRoomNumber: res.assignedRoomNumber || undefined,
      });
      toast.success(`${res.guestName} checked in.`);
      await loadData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Check-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickCheckOut = async (res: ReservationRecord) => {
    setSubmitting(true);
    try {
      await hospitalityApi.checkOutGuest(res.id);
      toast.success(`${res.guestName} checked out.`);
      await loadData();
      onRefreshParent?.();
    } catch (err: any) {
      toast.error(err?.message || 'Check-out failed.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to confirm reservation.');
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
    } catch (err: any) {
      toast.error(err?.message || 'AI reply parsing failed.');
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
        toast.success('Room availability confirmed.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to submit reception response.');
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

  // Dedicated unauthenticated partner confirmation view when accessed via ?tab=reception&token=...
  if (isPublicMode) {
    return (
      <div className="max-w-3xl mx-auto p-4 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold tracking-tight flex items-center gap-2">
              <Inbox className="h-5 w-5 text-emerald-500" />
              Hotel Reception Confirmation Portal
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground">
              Secure partner confirmation &amp; CRS link for Kashmir Curators Reservations Desk.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={loadData} className="gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
        </div>

        {error && (
          <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" /> {error}
          </div>
        )}

        {isLoading ? (
          <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
            Loading partner confirmation details...
          </div>
        ) : !publicRecord ? (
          <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
            Reservation record not found or confirmation link is invalid.
          </div>
        ) : (
          <div className="space-y-5">
            {publicRecord.isExpired && (
              <div className="rounded-xl border border-[#C68B3C]/40 bg-[var(--dds-accent-saffron-soft)] p-4 text-xs sm:text-sm text-amber-800 dark:text-amber-200">
                This confirmation link has expired. Contact Kashmir Curators operations for an extended token.
              </div>
            )}

            <div className="rounded-2xl border border-border bg-card p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div>
                  <h3 className="text-lg font-bold">{publicRecord.guestName}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {publicRecord.hotelName} ({publicRecord.hotelLocation}) • Ref:{' '}
                    <span className="font-mono">{publicRecord.bookingReference || publicRecord.id}</span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge>{publicRecord.status}</Badge>
                  <Badge variant="outline">{publicRecord.confirmationStage || 'PENDING_RESPONSE'}</Badge>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-muted/40 p-3.5 space-y-1">
                  <p className="font-semibold uppercase tracking-wider text-[11px]">Stay Particulars</p>
                  <p>
                    Check-In:{' '}
                    <span className="font-semibold">
                      {new Date(publicRecord.checkIn).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                    </span>
                  </p>
                  <p>
                    Check-Out:{' '}
                    <span className="font-semibold">
                      {new Date(publicRecord.checkOut).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}
                    </span>{' '}
                    ({publicRecord.nights} nights)
                  </p>
                  <p>
                    Category: <span className="font-semibold">{publicRecord.roomType}</span> ({publicRecord.roomsCount} room(s) • {publicRecord.mealPlan})
                  </p>
                  <p>
                    Guests: <span className="font-semibold">{publicRecord.adults}A / {publicRecord.children}C</span>
                  </p>
                </div>

                <div className="rounded-xl bg-muted/40 p-3.5 space-y-1">
                  <p className="font-semibold uppercase tracking-wider text-[11px]">CRS &amp; Special Instructions</p>
                  <p>
                    CRS #: <span className="font-mono font-semibold">{publicRecord.hotelConfirmationNumber || 'Pending Hotel CRS'}</span>
                  </p>
                  <p>
                    Contract Rate: <span className="font-semibold">₹{Number(publicRecord.contractRate || 0).toLocaleString('en-IN')}/night</span>
                  </p>
                  <p>
                    Special Requests:{' '}
                    <span className="text-foreground font-medium">{publicRecord.specialRequests || 'None specified'}</span>
                  </p>
                </div>
              </div>

              {publicRecord.clarificationRequest && (
                <div className="rounded-xl border border-blue-500/30 bg-blue-500/10 p-3 text-xs space-y-1">
                  <p className="font-semibold">Clarification Query</p>
                  <p>{publicRecord.clarificationRequest}</p>
                  {publicRecord.clarificationResponse && (
                    <p className="text-emerald-700 dark:text-emerald-300 font-medium">
                      Reply: {publicRecord.clarificationResponse}
                    </p>
                  )}
                </div>
              )}

              {publicRecord.confirmationStage === 'ALTERNATIVE_OFFERED' && (
                <p className="rounded-xl border p-3 text-sm" role="status">
                  Your alternative has been sent for review. To confirm the original request, enter the requested room category and number of rooms.
                </p>
              )}
              {!publicRecord.isExpired && publicRecord.confirmationStage !== 'EXPIRED' && ['Pending', 'Sent', 'Hold'].includes(publicRecord.status) && (
                <form onSubmit={handlePublicSubmit} className="space-y-4 pt-2 border-t border-border">
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        ['confirm', 'Confirm Booking (CRS #)'],
                        ['availability', 'Confirm Availability'],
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
                        className="text-xs h-8"
                      >
                        {label}
                      </Button>
                    ))}
                  </div>

                  {publicAction === 'confirm' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input
                        required
                        value={pubCrsNumber}
                        onChange={(e) => setPubCrsNumber(e.target.value)}
                        placeholder="Hotel CRS Confirmation # *"
                      />
                      <Input
                        value={pubRoomType}
                        onChange={(e) => setPubRoomType(e.target.value)}
                        placeholder="Confirmed Room Category"
                      />
                      <label className="text-xs font-medium">
                        Confirmed rooms
                        <Input type="number" required min={1} max={100} value={pubRoomsCount}
                          onChange={(e) => setPubRoomsCount(e.target.value)} />
                      </label>
                      <Input
                        type="number"
                        min={0}
                        value={pubTariff}
                        onChange={(e) => setPubTariff(e.target.value)}
                        placeholder="Confirmed Nightly Rate (₹)"
                      />
                      <Input
                        value={pubResponder}
                        onChange={(e) => setPubResponder(e.target.value)}
                        placeholder="Reception Officer Name"
                      />
                      <Input
                        value={pubNotes}
                        onChange={(e) => setPubNotes(e.target.value)}
                        placeholder="Reception confirmation notes"
                        className="sm:col-span-2"
                      />
                    </div>
                  )}

                  {publicAction === 'availability' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input
                        value={pubResponder}
                        onChange={(e) => setPubResponder(e.target.value)}
                        placeholder="Receptionist Name"
                      />
                      <Input
                        value={pubNotes}
                        onChange={(e) => setPubNotes(e.target.value)}
                        placeholder="Hold notes / wing allocation"
                      />
                    </div>
                  )}

                  {publicAction === 'alternative' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input
                        value={pubAltRoom}
                        onChange={(e) => setPubAltRoom(e.target.value)}
                        placeholder="Alternative Room Type"
                      />
                      <Input
                        type="number"
                        min={0}
                        value={pubAltTariff}
                        onChange={(e) => setPubAltTariff(e.target.value)}
                        placeholder="Alternative Tariff (₹/night)"
                      />
                      <Input
                        value={pubAltDates}
                        onChange={(e) => setPubAltDates(e.target.value)}
                        placeholder="Alternative Dates (optional)"
                      />
                      <Input
                        value={pubNotes}
                        onChange={(e) => setPubNotes(e.target.value)}
                        placeholder="Proposal Notes"
                      />
                    </div>
                  )}

                  {publicAction === 'clarify' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input
                        required
                        value={pubQuestion}
                        onChange={(e) => setPubQuestion(e.target.value)}
                        placeholder="Question for Kashmir Curators Desk *"
                        className="sm:col-span-2"
                      />
                      <Input
                        value={pubResponder}
                        onChange={(e) => setPubResponder(e.target.value)}
                        placeholder="Receptionist Name"
                        className="sm:col-span-2"
                      />
                    </div>
                  )}

                  {publicAction === 'reject' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input
                        value={pubRejectReason}
                        onChange={(e) => setPubRejectReason(e.target.value)}
                        placeholder="Reason (e.g. Sold out / Maintenance)"
                      />
                      <Input
                        value={pubResponder}
                        onChange={(e) => setPubResponder(e.target.value)}
                        placeholder="Receptionist Name"
                      />
                    </div>
                  )}

                  <Button type="submit" disabled={submitting} className="gap-1.5 bg-emerald-700 hover:bg-emerald-800 text-white">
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
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex items-center justify-between text-sm text-destructive">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={loadData}>
            Retry
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <Inbox className="h-5 w-5 text-emerald-500" />
            Hotel Reception Confirmation Portal
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Track live hotel confirmations, alternative offers, reception clarification queries, and front-desk handoffs.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={loadData} className="gap-1.5">
          <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Sync Queue
        </Button>
      </div>

      <div className="grid lg:grid-cols-12 gap-5">
        {/* Left Queue */}
        <div className="lg:col-span-5 rounded-2xl border border-border bg-card overflow-hidden">
          <div className="p-3.5 border-b border-border bg-muted/40 flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Active CRS Queue ({reservations.length})
            </span>
          </div>
          <div className="divide-y divide-border max-h-[650px] overflow-y-auto">
            {isLoading ? (
              <div className="p-8 text-center text-sm text-muted-foreground">Loading reception queue...</div>
            ) : reservations.length === 0 ? (
              <div className="p-8 text-center text-sm text-muted-foreground">No reservations in reception queue.</div>
            ) : (
              reservations.map((item) => {
                const isSelected = active?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left p-4 transition-colors hover:bg-muted/40 ${
                      isSelected ? 'bg-emerald-500/10 border-l-4 border-l-emerald-600' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm truncate">{item.guestName}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {item.hotel?.name || 'Property'} • {item.roomType}
                        </p>
                      </div>
                      <Badge variant="outline" className="text-[10px] shrink-0">
                        {item.confirmationStage || item.status}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-2 text-[11px] text-muted-foreground">
                      <span className="font-mono truncate">
                        {item.hotelConfirmationNumber || item.bookingReference || item.id.slice(0, 8)}
                      </span>
                      <span>
                        {new Date(item.checkIn).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}
                      </span>
                    </div>
                    {item.clarificationRequest && !item.clarificationResponse && (
                      <Badge variant="secondary" className="mt-2 text-[10px]">
                        Clarification Pending
                      </Badge>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Detail Inspector */}
        <div className="lg:col-span-7 rounded-2xl border border-border bg-card p-5 space-y-5">
          {!active ? (
            <div className="py-16 text-center text-sm text-muted-foreground">
              Select a reservation from the queue to inspect CRS reception communication and front-desk actions.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-lg font-bold">{active.guestName}</h3>
                    <Badge>{active.status}</Badge>
                    <Badge variant="outline">{active.confirmationStage || 'PENDING_RESPONSE'}</Badge>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">
                    {active.hotel?.name} ({active.hotel?.location}) • Ref:{' '}
                    <span className="font-mono">{active.bookingReference || active.id}</span>
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => copyReceptionLink(active)} className="gap-1.5 h-8 text-xs">
                    <Copy className="h-3.5 w-3.5" /> Copy Portal Link
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => window.print()} className="gap-1.5 h-8 text-xs">
                    <Printer className="h-3.5 w-3.5" /> Print
                  </Button>
                </div>
              </div>

              {/* Property Reception Contact & CRS Snapshot */}
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl bg-muted/40 p-3.5 space-y-1">
                  <p className="font-semibold text-foreground uppercase tracking-wider text-[11px]">
                    Hotel Reception Coordinates
                  </p>
                  <p>
                    Contact: <span className="font-medium">{active.receptionContact || active.hotel?.managerName || active.hotel?.contactName || '—'}</span>
                  </p>
                  <p>
                    Email: <span className="font-medium">{active.receptionEmail || active.hotel?.receptionEmail || active.hotel?.contactEmail || '—'}</span>
                  </p>
                  <p>
                    Phone: <span className="font-medium">{active.receptionPhone || active.hotel?.whatsappNumber || active.hotel?.contactPhone || '—'}</span>
                  </p>
                </div>

                <div className="rounded-xl bg-muted/40 p-3.5 space-y-1">
                  <p className="font-semibold text-foreground uppercase tracking-wider text-[11px]">
                    CRS &amp; Room Allocation
                  </p>
                  <p>
                    Hotel CRS #: <span className="font-mono font-semibold">{active.hotelConfirmationNumber || 'Awaiting Hotel'}</span>
                  </p>
                  <p>
                    Assigned rooms: <span className="font-semibold">
                      {rooms.filter(room => room.currentReservationId === active.id).map(room => room.roomNumber).join(', ') || active.assignedRoomNumber || 'Not Assigned'}
                    </span>
                  </p>
                  <p>
                    Reception Notes: <span className="text-muted-foreground">{active.receptionNotes || '—'}</span>
                  </p>
                </div>
              </div>

              {/* Alternative Offer Banner */}
              {active.confirmationStage === 'ALTERNATIVE_OFFERED' && (
                <div className="rounded-xl border border-[#C68B3C]/30 bg-[var(--dds-accent-saffron-soft)] p-4 space-y-2">
                  <p className="text-xs font-bold uppercase text-amber-800 dark:text-amber-300">
                    Hotel Proposed Alternative
                  </p>
                  <p className="text-sm">
                    Rooms: <span className="font-semibold">{active.confirmedRoomsCount ?? active.roomsCount} × {active.alternativeRoomType || active.confirmedRoomType || active.roomType}</span> • Rate:{' '}
                    <span className="font-semibold">
                      {active.alternativeTariff ? `₹${active.alternativeTariff.toLocaleString('en-IN')}/night` : 'Same'}
                    </span>
                  </p>
                  {active.alternativeNotes && <p className="text-xs text-muted-foreground">{active.alternativeNotes}</p>}
                  {active.idempotencyKey?.startsWith('marketplace:') ? (
                    <p className="text-sm">Only the original rooms can be confirmed for this paid quote. Contact the traveller about changes.</p>
                  ) : canMutate && (
                    <Button size="sm" onClick={() => handleAcceptAlternative(active)} disabled={submitting} className="gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Accept Alternative &amp; Confirm
                    </Button>
                  )}
                </div>
              )}

              {/* Clarification Thread */}
              {active.clarificationRequest && (
                <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
                  <div className="flex items-start gap-2 text-sm">
                    <MessageSquare className="h-4 w-4 text-blue-500 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold uppercase text-muted-foreground">Hotel Clarification Query</p>
                      <p className="mt-0.5">{active.clarificationRequest}</p>
                    </div>
                  </div>
                  {active.clarificationResponse ? (
                    <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 p-3 text-xs">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300">Operations Reply: </span>
                      {active.clarificationResponse}
                    </div>
                  ) : (
                    canMutate && (
                      <form onSubmit={handleClarificationReply} className="flex gap-2">
                        <Input
                          value={clarificationReply}
                          onChange={(e) => setClarificationReply(e.target.value)}
                          placeholder="Type reply to hotel reception..."
                          className="h-9 text-sm"
                        />
                        <Button type="submit" size="sm" disabled={submitting} className="gap-1">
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
                    className="gap-1.5"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Confirm CRS #
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleSendReceptionEmail(active)} disabled={submitting} className="gap-1.5">
                    <Mail className="h-3.5 w-3.5" /> Email Portal Link
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => handleRegenerateToken(active)} disabled={submitting} className="gap-1.5">
                    <KeyRound className="h-3.5 w-3.5" /> Regenerate Token
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setAiModalOpen(true)} className="gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-purple-500" /> AI Parse Hotel Reply
                  </Button>
                  {(active.status === 'Confirmed' || (!active.idempotencyKey?.startsWith('marketplace:') && ['Pending', 'Sent', 'Hold'].includes(active.status))) && (
                    active.roomsCount > 1 || !active.assignedRoomNumber ? (
                      <a href="/hospitality?tab=overview" className="text-sm underline">Assign rooms at check-in</a>
                    ) : (
                    <Button size="sm" onClick={() => handleQuickCheckIn(active)} disabled={submitting} className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white">
                      <LogIn className="h-3.5 w-3.5" /> Check-In Guest
                    </Button>
                    )
                  )}
                  {active.status === 'Checked-In' && (
                    <Button size="sm" onClick={() => handleQuickCheckOut(active)} disabled={submitting} className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white">
                      <LogOutIcon className="h-3.5 w-3.5" /> Check-Out Guest
                    </Button>
                  )}
                </div>
              )}

              {/* Audit Timeline */}
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                  <Repeat className="h-3.5 w-3.5" /> Audit &amp; Reception Activity Trail
                </h4>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {parseAuditLogs(active.auditLogs).map((entry: any, idx: number) => (
                    <div key={idx} className="rounded-lg border border-border p-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground">{entry.action}</span>
                        <span className="text-[11px] text-muted-foreground">
                          {entry.timestamp ? new Date(entry.timestamp).toLocaleString('en-IN') : ''}
                        </span>
                      </div>
                      <p className="text-muted-foreground">{entry.details}</p>
                      <p className="text-[11px] text-muted-foreground">By: {entry.user || 'System'}</p>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Staff CRS Confirm Modal */}
      <Dialog open={confirmModalOpen} onOpenChange={setConfirmModalOpen}>
        <DialogContent className="sm:max-w-md">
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
                <Input
                  value={crsForm.confirmedRoomType}
                  onChange={(e) => setCrsForm((f) => ({ ...f, confirmedRoomType: e.target.value }))}
                  placeholder="Room Type"
                />
              </div>
              <label className="text-xs font-medium space-y-1">
                Confirmed rooms
                <Input type="number" required min={1} max={100} value={crsForm.confirmedRoomsCount}
                  onChange={(e) => setCrsForm((f) => ({ ...f, confirmedRoomsCount: e.target.value }))} />
              </label>
              <div className="space-y-1">
                <label className="text-xs font-medium">Confirmed Rate (₹/night)</label>
                <Input
                  type="number"
                  min={0}
                  value={crsForm.confirmedTariff}
                  onChange={(e) => setCrsForm((f) => ({ ...f, confirmedTariff: e.target.value }))}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Reception Notes</label>
              <Input
                value={crsForm.receptionNotes}
                onChange={(e) => setCrsForm((f) => ({ ...f, receptionNotes: e.target.value }))}
                placeholder="Wing allocation, inclusions, contact name..."
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setConfirmModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting} className="bg-emerald-700 hover:bg-emerald-800 text-white">
                Confirm Reservation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* AI Inbound Reply Modal */}
      <Dialog open={aiModalOpen} onOpenChange={setAiModalOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>AI Parse Hotel Reception Email / WhatsApp Reply</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleAiReplyParse} className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Paste the raw reply from {active?.hotel?.name || 'the hotel'}. The AI agent will extract CRS confirmation numbers, tariffs, or alternatives directly into the reservation record.
            </p>
            <textarea
              required
              rows={5}
              value={rawEmailText}
              onChange={(e) => setRawEmailText(e.target.value)}
              placeholder="Paste hotel confirmation message or email body here..."
              className="w-full rounded-lg border border-input bg-background p-3 text-sm"
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setAiModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                Parse &amp; Apply to CRS
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default HotelReceptionPortal;
