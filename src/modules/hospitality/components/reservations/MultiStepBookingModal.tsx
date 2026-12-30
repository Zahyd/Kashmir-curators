import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BedDouble,
  Calendar,
  CheckCircle2,
  IndianRupee,
  Loader2,
  Send,
  User,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { hospitalityApi } from '@/lib/hospitalityApi';
import { cn } from '@/lib/utils';
import { PropertySwitcher } from '../shared/PropertySwitcher';
import { ExplicitPropertyNotice } from '../shared/OperationalPrimitives';
import {
  addIstDaysIso,
  calculateStayNights,
  formatIstDate,
  getIstTomorrowIso,
  isDateRangeOverlapping,
  isValidStayRange,
} from '../../utils/istDate';
import { computeEffectiveTariffRate, formatInr } from '../../utils/hospitalityFormatters';
import type { HotelRecord, RoomCategoryRecord, SeasonalTariffRecord } from '../../types/hospitality';

export interface MultiStepBookingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  hotels: HotelRecord[];
  initialHotelId?: string;
  onCreated: () => Promise<void> | void;
}

const STEPS = [
  { id: 1, title: 'Property & Guest', Icon: User },
  { id: 2, title: 'Rooms & Preferences', Icon: BedDouble },
  { id: 3, title: 'Tariffs & Review', Icon: IndianRupee },
] as const;

export const MultiStepBookingModal: React.FC<MultiStepBookingModalProps> = ({
  open,
  onOpenChange,
  hotels,
  initialHotelId = 'ALL',
  onCreated,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  const [categories, setCategories] = useState<RoomCategoryRecord[]>([]);
  const [tariffs, setTariffs] = useState<SeasonalTariffRecord[]>([]);
  const [loadingCats, setLoadingCats] = useState(false);
  const submitGuardRef = useRef(false);

  const buildInitialForm = (hotelScope: string) => ({
    // Strictly never preselect hotels[0] when portfolio "All Properties" is active!
    hotelId: hotelScope && hotelScope !== 'ALL' ? hotelScope : '',
    guestName: '',
    guestEmail: '',
    guestPhone: '',
    checkIn: getIstTomorrowIso(),
    checkOut: addIstDaysIso(getIstTomorrowIso(), 2),
    adults: '2',
    children: '0',
    childrenAges: '',
    roomType: '',
    roomsCount: '1',
    mealPlan: 'MAP',
    bedConfiguration: 'King / Double',
    specialRequests: '',
    contractRate: '',
    totalAmount: '',
    taxGstRate: '12',
    advanceReceived: '0',
    dispatchEmailImmediately: true,
  });

  const [form, setForm] = useState(() => buildInitialForm(initialHotelId));
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setFormError(null);
    submitGuardRef.current = false;
    setForm(buildInitialForm(initialHotelId));
  }, [open, initialHotelId]);

  // Fetch room categories & seasonal tariffs strictly for the explicitly chosen hotel
  useEffect(() => {
    if (!open || !form.hotelId) {
      setCategories([]);
      setTariffs([]);
      return;
    }
    const controller = new AbortController();
    setLoadingCats(true);
    Promise.all([
      hospitalityApi.getCategories(form.hotelId, controller.signal),
      hospitalityApi.getSeasonalTariffs(form.hotelId, undefined, controller.signal).catch(() => []),
    ])
      .then(([catList, tariffList]) => {
        setCategories(Array.isArray(catList) ? catList : []);
        setTariffs(Array.isArray(tariffList) ? tariffList : []);
      })
      .catch((err) => {
        if ((err as { name?: string })?.name === 'AbortError') return;
        setCategories([]);
        setTariffs([]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingCats(false);
      });
    return () => controller.abort();
  }, [open, form.hotelId]);

  const selectedHotel = useMemo(() => hotels.find((h) => h.id === form.hotelId) || null, [hotels, form.hotelId]);
  const selectedCategory = useMemo(
    () => categories.find((c) => c.name === form.roomType) || null,
    [categories, form.roomType]
  );

  const nights = calculateStayNights(form.checkIn, form.checkOut);
  const roomsCountNum = Math.max(1, Math.floor(Number(form.roomsCount) || 1));

  // Find seasonal tariff rules overlapping the stay dates for the selected category
  const matchingTariffs = useMemo(() => {
    if (!selectedCategory || !isValidStayRange(form.checkIn, form.checkOut)) return [];
    const lastNight = addIstDaysIso(form.checkOut, -1);
    return tariffs.filter(
      (t) =>
        t.categoryId === selectedCategory.id &&
        isDateRangeOverlapping(form.checkIn, lastNight, t.startDate, t.endDate, true)
    );
  }, [selectedCategory, tariffs, form.checkIn, form.checkOut]);

  const handlePropertyChange = (nextHotelId: string) => {
    const nextHotel = hotels.find((h) => h.id === nextHotelId);
    // Clear incompatible room categories, rates, and computed amounts immediately!
    setCategories([]);
    setTariffs([]);
    setForm((f) => ({
      ...f,
      hotelId: nextHotelId,
      roomType: '',
      contractRate: '',
      totalAmount: '',
      taxGstRate: String(nextHotel?.taxRatePct ?? 12),
    }));
    setFormError(null);
  };

  const handleCategoryChange = (nextName: string) => {
    const cat = categories.find((c) => c.name === nextName);
    setForm((f) => ({
      ...f,
      roomType: nextName,
      contractRate: cat ? String(cat.basePrice) : '',
    }));
  };

  const contractRateNum = Math.max(0, Number(form.contractRate) || 0);
  const estimatedWholesale = contractRateNum * roomsCountNum * Math.max(0, nights);
  const grossTotalNum = Number(form.totalAmount) > 0 ? Number(form.totalAmount) : estimatedWholesale;
  const gstPct = Math.max(0, Math.min(100, Number(form.taxGstRate) || 0));
  const advanceNum = Math.max(0, Number(form.advanceReceived) || 0);
  const balanceDue = Math.max(0, grossTotalNum - advanceNum);

  const validateStep = (targetStep: 1 | 2 | 3): string | null => {
    if (targetStep >= 1) {
      if (!form.hotelId) return 'Explicitly select a hotel or houseboat before continuing.';
      if (!form.guestName.trim()) return 'Lead guest full name is required.';
      if (!isValidStayRange(form.checkIn, form.checkOut)) {
        return 'Check-out date must be at least 1 night after check-in date (Asia/Kolkata).';
      }
      if (form.guestPhone.trim()) {
        const digits = form.guestPhone.replace(/\D/g, '');
        if (!/^\+?[0-9\s\-()]+$/.test(form.guestPhone.trim()) || digits.length < 7 || digits.length > 15) {
          return 'Enter a valid phone number (7–15 digits) or leave blank.';
        }
      }
      if (Number(form.adults) < 1) return 'At least 1 adult guest is required.';
    }
    if (targetStep >= 2) {
      if (!Number.isInteger(Number(form.roomsCount)) || Number(form.roomsCount) < 1 || Number(form.roomsCount) > 100) {
        return 'Rooms count must be a whole number between 1 and 100.';
      }
    }
    return null;
  };

  const handleNext = () => {
    const err = validateStep(step);
    if (err) {
      setFormError(err);
      return;
    }
    setFormError(null);
    setStep((s) => (s === 1 ? 2 : 3));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 3) {
      handleNext();
      return;
    }
    if (submitGuardRef.current || submitting) return;
    const err = validateStep(3);
    if (err) {
      setFormError(err);
      return;
    }

    submitGuardRef.current = true;
    setSubmitting(true);
    setFormError(null);
    try {
      const created = await hospitalityApi.createReservation({
        hotelId: form.hotelId,
        guestName: form.guestName.trim(),
        guestEmail: form.guestEmail.trim() || undefined,
        guestPhone: form.guestPhone.trim() || undefined,
        checkIn: form.checkIn,
        checkOut: form.checkOut,
        roomType: form.roomType.trim() || 'Standard',
        roomsCount: roomsCountNum,
        adults: Math.max(1, Number(form.adults) || 2),
        children: Math.max(0, Number(form.children) || 0),
        childrenAges: Number(form.children) > 0 && form.childrenAges.trim() ? form.childrenAges.trim() : undefined,
        mealPlan: form.mealPlan,
        bedConfiguration: form.bedConfiguration || undefined,
        specialRequests: form.specialRequests.trim() || undefined,
        contractRate: contractRateNum,
        totalAmount: grossTotalNum,
        taxGstRate: gstPct,
        advanceReceived: advanceNum,
        outstandingAmount: balanceDue,
        dispatchEmailImmediately: form.dispatchEmailImmediately,
      });

      const notify = created.deliveryMessage && !created.receptionEmailSent ? toast.warning : toast.success;
      notify('Reservation created.', { description: created.deliveryMessage });
      onOpenChange(false);
      await onCreated();
    } catch (submitErr: unknown) {
      const msg = submitErr instanceof Error ? submitErr.message : 'Failed to create reservation.';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
      submitGuardRef.current = false;
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[92vh] overflow-y-auto p-0 rounded-2xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)]">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/50">
          <DialogTitle className="ws-display text-lg font-semibold text-[var(--ws-ink)]">
            New Reservation &amp; CRS Request
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--ws-ink-muted)]">
            Dates are evaluated in Asia/Kolkata (IST). Server validates inventory locks and final dues.
          </DialogDescription>

          {/* Stepper */}
          <ol className="flex items-center gap-2 pt-3" aria-label="Booking steps">
            {STEPS.map((s) => {
              const Icon = s.Icon;
              const isActive = step === s.id;
              const isDone = step > s.id;
              return (
                <li key={s.id} className="flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      if (s.id < step) {
                        setStep(s.id as 1 | 2 | 3);
                        setFormError(null);
                      }
                    }}
                    disabled={s.id > step}
                    className={cn(
                      'w-full flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left text-xs transition-colors',
                      isActive
                        ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)] border-transparent font-semibold'
                        : isDone
                          ? 'bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)] border-[var(--ws-ok-ink)]/20 font-medium'
                          : 'bg-[var(--ws-surface)] text-[var(--ws-ink-muted)] border-[var(--ws-border)]'
                    )}
                  >
                    {isDone ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    ) : (
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate hidden sm:inline">{s.title}</span>
                    <span className="sm:hidden">Step {s.id}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="px-6 py-5 space-y-5">
          {formError && (
            <div
              role="alert"
              className="rounded-xl border border-[var(--ws-err-ink)]/25 bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] px-3.5 py-2.5 text-xs font-medium"
            >
              {formError}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              {!form.hotelId && <ExplicitPropertyNotice context="for this reservation" />}

              <div className="space-y-1.5">
                <Label htmlFor="wiz-hotel" className="text-xs font-semibold">
                  Property *
                </Label>
                <PropertySwitcher
                  id="wiz-hotel"
                  hotels={hotels}
                  value={form.hotelId}
                  onChange={handlePropertyChange}
                  allowAll={false}
                  placeholder="Select hotel or houseboat…"
                  ariaLabel="Reservation property"
                  className="w-full h-10"
                />
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div className="space-y-1.5 sm:col-span-1">
                  <Label htmlFor="wiz-guest-name" className="text-xs font-semibold">
                    Lead Guest Name *
                  </Label>
                  <Input
                    id="wiz-guest-name"
                    required
                    value={form.guestName}
                    onChange={(e) => setForm((f) => ({ ...f, guestName: e.target.value }))}
                    placeholder="Full legal name"
                    className="h-10 rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-guest-email" className="text-xs font-semibold">
                    Guest Email
                  </Label>
                  <Input
                    id="wiz-guest-email"
                    type="email"
                    value={form.guestEmail}
                    onChange={(e) => setForm((f) => ({ ...f, guestEmail: e.target.value }))}
                    placeholder="guest@domain.com"
                    className="h-10 rounded-xl"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-guest-phone" className="text-xs font-semibold">
                    Guest Phone / WhatsApp
                  </Label>
                  <Input
                    id="wiz-guest-phone"
                    value={form.guestPhone}
                    onChange={(e) => setForm((f) => ({ ...f, guestPhone: e.target.value }))}
                    placeholder="+91 98765 43210"
                    className="h-10 rounded-xl"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-checkin" className="text-xs font-semibold">
                    Check-In (IST) *
                  </Label>
                  <Input
                    id="wiz-checkin"
                    type="date"
                    required
                    value={form.checkIn}
                    onChange={(e) => setForm((f) => ({ ...f, checkIn: e.target.value }))}
                    className="h-10 rounded-xl font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-checkout" className="text-xs font-semibold">
                    Check-Out (IST) *
                  </Label>
                  <Input
                    id="wiz-checkout"
                    type="date"
                    required
                    min={form.checkIn ? addIstDaysIso(form.checkIn, 1) : undefined}
                    value={form.checkOut}
                    onChange={(e) => setForm((f) => ({ ...f, checkOut: e.target.value }))}
                    className="h-10 rounded-xl font-mono text-xs"
                  />
                </div>
                <div className="rounded-xl bg-[var(--ws-surface-soft)] border border-[var(--ws-border)] px-3 flex flex-col justify-center min-h-[60px]">
                  <span className="text-[10px] uppercase tracking-wider text-[var(--ws-ink-muted)] font-semibold">
                    Stay Duration
                  </span>
                  <span className="text-sm font-semibold ws-num text-[var(--ws-ink)] inline-flex items-center gap-1.5 mt-0.5">
                    <Calendar className="h-3.5 w-3.5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
                    {nights > 0 ? `${nights} ${nights === 1 ? 'night' : 'nights'}` : 'Invalid range'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-adults" className="text-xs font-semibold">Adults</Label>
                  <Input
                    id="wiz-adults"
                    type="number"
                    min={1}
                    max={200}
                    value={form.adults}
                    onChange={(e) => setForm((f) => ({ ...f, adults: e.target.value }))}
                    className="h-10 rounded-xl ws-num"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-children" className="text-xs font-semibold">Children</Label>
                  <Input
                    id="wiz-children"
                    type="number"
                    min={0}
                    max={100}
                    value={form.children}
                    onChange={(e) => setForm((f) => ({ ...f, children: e.target.value }))}
                    className="h-10 rounded-xl ws-num"
                  />
                </div>
                {Number(form.children) > 0 && (
                  <div className="space-y-1.5 col-span-2 sm:col-span-1">
                    <Label htmlFor="wiz-children-ages" className="text-xs font-semibold">Children’s Ages</Label>
                    <Input
                      id="wiz-children-ages"
                      value={form.childrenAges}
                      onChange={(e) => setForm((f) => ({ ...f, childrenAges: e.target.value }))}
                      placeholder="e.g. 5, 9"
                      className="h-10 rounded-xl"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[var(--ws-surface-soft)] border border-[var(--ws-border)] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[var(--ws-ink)]">{selectedHotel?.name || 'Property'}</span>
                <span className="text-[var(--ws-ink-muted)] ws-num">
                  {formatIstDate(form.checkIn)} → {formatIstDate(form.checkOut)} ({nights}N)
                </span>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-category" className="text-xs font-semibold">
                    Room Category {loadingCats ? '(Loading…)' : ''}
                  </Label>
                  {categories.length > 0 ? (
                    <select
                      id="wiz-category"
                      value={form.roomType}
                      onChange={(e) => handleCategoryChange(e.target.value)}
                      className="w-full h-10 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 text-sm"
                    >
                      <option value="">Standard (no preference)</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.name}>
                          {c.name} ({formatInr(c.basePrice)}/night · Max {c.maxOccupancy || c.capacity})
                        </option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      id="wiz-category"
                      value={form.roomType}
                      onChange={(e) => setForm((f) => ({ ...f, roomType: e.target.value }))}
                      placeholder="e.g. Deluxe Room / Royal Cedar Suite"
                      className="h-10 rounded-xl"
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="wiz-rooms" className="text-xs font-semibold">
                    Number of Rooms *
                  </Label>
                  <Input
                    id="wiz-rooms"
                    type="number"
                    min={1}
                    max={100}
                    value={form.roomsCount}
                    onChange={(e) => setForm((f) => ({ ...f, roomsCount: e.target.value }))}
                    className="h-10 rounded-xl ws-num"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-meal" className="text-xs font-semibold">Meal Plan</Label>
                  <select
                    id="wiz-meal"
                    value={form.mealPlan}
                    onChange={(e) => setForm((f) => ({ ...f, mealPlan: e.target.value }))}
                    className="w-full h-10 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 text-sm"
                  >
                    <option value="EP">EP — Room Only</option>
                    <option value="CP">CP — Breakfast Included</option>
                    <option value="MAP">MAP — Breakfast &amp; Dinner</option>
                    <option value="AP">AP — All Meals</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="wiz-bed" className="text-xs font-semibold">Room / Bed Preference</Label>
                  <Input
                    id="wiz-bed"
                    value={form.bedConfiguration}
                    onChange={(e) => setForm((f) => ({ ...f, bedConfiguration: e.target.value }))}
                    placeholder="King, Twin, Interconnecting…"
                    className="h-10 rounded-xl"
                  />
                </div>
              </div>

              {matchingTariffs.length > 0 && (
                <div className="rounded-xl border border-[var(--ws-gold)]/35 bg-[var(--ws-gold-soft)]/50 p-3 space-y-1.5 text-xs">
                  <p className="font-semibold text-[var(--ws-gold-ink)]">
                    Applicable seasonal tariff rules for stay dates
                  </p>
                  {matchingTariffs.map((rule) => (
                    <div key={rule.id} className="flex items-center justify-between gap-2 ws-num">
                      <span className="truncate">{rule.seasonName}</span>
                      <span className="font-mono font-semibold shrink-0">
                        {formatInr(computeEffectiveTariffRate(selectedCategory?.basePrice || 0, rule.multiplier, rule.flatRate))}/night ({rule.multiplier}×)
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="wiz-requests" className="text-xs font-semibold">Special Requests</Label>
                <textarea
                  id="wiz-requests"
                  rows={3}
                  value={form.specialRequests}
                  onChange={(e) => setForm((f) => ({ ...f, specialRequests: e.target.value }))}
                  placeholder="Bukhari pre-heating, Shikara pickup time, dietary requirements, late check-in…"
                  className="w-full rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ws-pine)]"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-contract-rate" className="text-xs font-semibold">Wholesale / Night (₹)</Label>
                  <Input
                    id="wiz-contract-rate"
                    type="number"
                    min={0}
                    value={form.contractRate}
                    onChange={(e) => setForm((f) => ({ ...f, contractRate: e.target.value }))}
                    placeholder="0"
                    className="h-10 rounded-xl font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-total" className="text-xs font-semibold">Client Gross Total (₹)</Label>
                  <Input
                    id="wiz-total"
                    type="number"
                    min={0}
                    value={form.totalAmount}
                    onChange={(e) => setForm((f) => ({ ...f, totalAmount: e.target.value }))}
                    placeholder={String(estimatedWholesale)}
                    className="h-10 rounded-xl font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-gst" className="text-xs font-semibold">GST Rate (%)</Label>
                  <Input
                    id="wiz-gst"
                    type="number"
                    min={0}
                    max={100}
                    value={form.taxGstRate}
                    onChange={(e) => setForm((f) => ({ ...f, taxGstRate: e.target.value }))}
                    className="h-10 rounded-xl font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="wiz-advance" className="text-xs font-semibold">Advance Paid (₹)</Label>
                  <Input
                    id="wiz-advance"
                    type="number"
                    min={0}
                    value={form.advanceReceived}
                    onChange={(e) => setForm((f) => ({ ...f, advanceReceived: e.target.value }))}
                    className="h-10 rounded-xl font-mono"
                  />
                </div>
              </div>

              {/* Final Booking Review */}
              <div className="rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface-soft)]/55 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--ws-border)] pb-2">
                  <span className="font-semibold text-sm text-[var(--ws-ink)]">Booking Review Summary</span>
                  <Badge variant="outline" className="text-[10px]">Pending Hotel Confirmation</Badge>
                </div>
                <div className="grid sm:grid-cols-2 gap-y-2 gap-x-6">
                  <p><span className="text-[var(--ws-ink-muted)]">Property:</span> <strong>{selectedHotel?.name}</strong></p>
                  <p><span className="text-[var(--ws-ink-muted)]">Guest:</span> <strong>{form.guestName}</strong></p>
                  <p><span className="text-[var(--ws-ink-muted)]">Dates:</span> <strong>{formatIstDate(form.checkIn)} – {formatIstDate(form.checkOut)} ({nights}N)</strong></p>
                  <p><span className="text-[var(--ws-ink-muted)]">Room:</span> <strong>{roomsCountNum} × {form.roomType || 'Standard'} ({form.mealPlan})</strong></p>
                  <p><span className="text-[var(--ws-ink-muted)]">Occupancy:</span> <strong>{form.adults}A{Number(form.children) > 0 ? ` + ${form.children}C${form.childrenAges ? ` (ages ${form.childrenAges})` : ''}` : ''}</strong></p>
                  <p><span className="text-[var(--ws-ink-muted)]">Est. Wholesale Dues:</span> <strong className="ws-num">{formatInr(estimatedWholesale)}</strong></p>
                  <p><span className="text-[var(--ws-ink-muted)]">Client Gross:</span> <strong className="ws-num">{formatInr(grossTotalNum)}</strong> <span className="text-[var(--ws-ink-muted)]">(GST {gstPct}%)</span></p>
                  <p><span className="text-[var(--ws-ink-muted)]">Outstanding Balance:</span> <strong className="ws-num text-[var(--ws-gold-ink)]">{formatInr(balanceDue)}</strong></p>
                </div>
                <p className="text-[11px] text-[var(--ws-ink-muted)] pt-1">
                  Server calculates authoritative inventory holds, contracted tariffs, and hotel dues atomically upon submission.
                </p>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-[var(--ws-ink-soft)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={form.dispatchEmailImmediately}
                  onChange={(e) => setForm((f) => ({ ...f, dispatchEmailImmediately: e.target.checked }))}
                  className="rounded border-[var(--ws-border-strong)]"
                />
                Dispatch confirmation request email to hotel reception immediately after saving
              </label>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-[var(--ws-border)]">
            <Button
              type="button"
              variant="outline"
              onClick={() => (step === 1 ? onOpenChange(false) : setStep((s) => (s === 3 ? 2 : 1)))}
              className="rounded-xl gap-1.5"
            >
              {step > 1 && <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />}
              {step === 1 ? 'Cancel' : 'Back'}
            </Button>

            {step < 3 ? (
              <Button
                type="button"
                onClick={handleNext}
                className="rounded-xl gap-1.5 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
              >
                Next Step
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="submit"
                disabled={submitting}
                className="rounded-xl gap-1.5 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Creating…
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" aria-hidden="true" />
                    Create Reservation
                  </>
                )}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
