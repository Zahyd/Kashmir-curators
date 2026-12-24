import React, { useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { dateKey, isStay, localDay, todayInMarket } from '@/lib/storefront';
import { addDays, differenceInCalendarDays } from 'date-fns';
import { Loader2, CheckCircle2, Sparkles, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useAuth } from '@/contexts/AuthContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import {
  submitMarketplaceQuoteRequest,
  type MarketplaceProduct,
} from '@/lib/marketplaceApi';

export interface TripDraft {
  destination:string;
  duration?:string;
  checkIn?:string;
  checkOut?:string;
  rooms?:number;
  adults?:number;
  children?:number;
  notes?:string;
  accommodation?:string;
  sourceItemId?:string;
  sourceItemType?:MarketplaceProduct['itemType'];
  roomCategory?:string;
}
interface TripRequestWizardProps {
  draft?:TripDraft;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  prefillProduct?: MarketplaceProduct | null;
  prefillOperatorSlug?: string | null;
  prefillOperatorName?: string | null;
}

export const TripRequestWizard: React.FC<TripRequestWizardProps> = ({
  open,
  onOpenChange,
  prefillProduct = null,
  prefillOperatorSlug = null,
  prefillOperatorName = null,
  draft,
}) => {
  const [params] = useSearchParams();
  const { user, isAuthenticated } = useAuth();
  const { trackEvent } = useMarketplace();

  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [destination, setDestination] = useState('');
  const [duration, setDuration] = useState('');
  const [adultsCount, setAdultsCount] = useState(2);
  const [childrenCount, setChildrenCount] = useState(0);
  const [budget, setBudget] = useState('');
  const [checkIn,setCheckIn] = useState('');
  const [checkOut,setCheckOut] = useState('');
  const [rooms,setRooms] = useState(1);
  const arrival = localDay(checkIn);
  const departure = localDay(checkOut);
  const customStay = !draft && !prefillProduct && params.get('tab') === 'stays';
  const hotel = (draft?.sourceItemType || prefillProduct?.itemType) === 'HOTEL';
  const stay = customStay || hotel || (!!prefillProduct && isStay(prefillProduct));
  const nights = stay && arrival && departure ? differenceInCalendarDays(departure, arrival) : null;
  const tripDuration = nights === null ? duration : `${nights} ${nights === 1 ? 'night' : 'nights'}`;
  const accommodation = draft?.accommodation || (stay ? prefillProduct?.title : undefined)
    || (customStay && params.get('category') === 'houseboat' ? 'Houseboat' : undefined);
  const [notes, setNotes] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedLeadId, setSubmittedLeadId] = useState<string | null>(null);
  const [wasDeduplicated, setWasDeduplicated] = useState(false);

  useEffect(() => {
    if (open) {
      setSubmittedLeadId(null);
      setWasDeduplicated(false);
      setCustomerName(user?.name || '');
      setEmail(user?.email || '');
      setPhone(user?.phone || '');
      setConsentAccepted(false);
      setBudget('');
      setDestination(draft?.destination || params.get('drop') || prefillProduct?.destination || params.get('destination') || 'Kashmir');
      setDuration(draft?.duration || (prefillProduct?.itemType === 'PACKAGE' ? prefillProduct.durationLabel : '') || 'Flexible');
      setAdultsCount(draft?.adults || Number(params.get('adults') || 2));
      setChildrenCount(draft?.children ?? Number(params.get('children') || 0));
      setRooms(draft?.rooms || Number(params.get('rooms') || 1));
      setCheckIn(draft?.checkIn || params.get('checkIn') || '');
      setCheckOut(draft?.checkOut || params.get('checkOut') || '');
      const time = params.get('scheduleTime') || params.get('diningTime');
      setNotes([draft?.notes, prefillProduct?.title, params.get('pickup') && `Pickup: ${params.get('pickup')}`, time && `Requested time: ${time} IST`].filter(Boolean).join('\n'));
    }
  }, [open, user, prefillProduct, params, draft]);

  const resolvedOperatorSlug =
    prefillOperatorSlug || prefillProduct?.organization?.slug || undefined;
  const resolvedOperatorName =
    prefillOperatorName || prefillProduct?.organization?.name || null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentAccepted) {
      toast.error('Please accept quote & privacy terms before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const qs = new URLSearchParams(window.location.search);
      const res = await submitMarketplaceQuoteRequest({
        customerName: customerName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        destination: destination.trim(),
        duration: tripDuration.trim(),
        adultsCount,
        childrenCount,
        budget,
        accommodation,
        sourceItemId:draft?.sourceItemId || prefillProduct?.id,
        sourceItemType:draft?.sourceItemType || prefillProduct?.itemType,
        roomCategory:draft?.roomCategory,
        pickup:params.get('pickup') || undefined,
        drop:params.has('drop') ? destination.trim() : undefined,
        time:params.get('scheduleTime') || params.get('diningTime') || undefined,
        checkIn:checkIn || undefined,
        checkOut:stay && checkIn && checkOut ? checkOut : undefined,
        rooms:stay ? rooms : undefined,
        notes: notes.trim() || undefined,
        targetOperatorSlug: resolvedOperatorSlug,
        consentAccepted: true,
        utmSource: qs.get('utm_source') || undefined,
        utmMedium: qs.get('utm_medium') || undefined,
        utmCampaign: qs.get('utm_campaign') || undefined,
      });

      const leadCode = String((res.inquiry as Record<string, unknown>)?.leadId || 'SUBMITTED');
      setSubmittedLeadId(leadCode);
      setWasDeduplicated(Boolean(res.deduplicated));
      trackEvent('QUOTE_REQUEST', {
        itemType: prefillProduct?.itemType || null,
        itemId: prefillProduct?.id || null,
        organizationId: prefillProduct?.organization?.id || null,
      });
      toast.success(
        res.deduplicated
          ? 'You already have a recent request for this trip.'
          : 'Quote requested. Your booking is awaiting a proposal.'
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to submit trip request';
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-lenis-prevent className="kc-sheet kc-quote sm:max-w-xl max-h-[90dvh] overflow-y-auto bg-[#F8F7F4] text-[#121513] border border-[#E7E2D8]">
        <DialogHeader>
          <DialogTitle className="font-editorial text-2xl font-bold text-[#14362B]">
            {resolvedOperatorName
              ? `Request Quote from ${resolvedOperatorName}`
              : 'Request Tailored Kashmir Quotes'}
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm text-[#4B5563]">
            Review your trip details. You can compare offers before making a payment. No rooms or services are reserved yet.
          </DialogDescription>
        </DialogHeader>

        {submittedLeadId ? (
          <div className="bg-white rounded-2xl border border-[#E7E2D8] p-6 text-center space-y-4">
            <span className="w-12 h-12 rounded-full bg-emerald-50 text-[#0F5132] flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </span>
            <div>
              <h3 className="font-editorial text-xl font-bold text-[#111827]">
                {wasDeduplicated ? 'We already have this request' : 'Quote request sent'}
              </h3>
              {submittedLeadId !== 'SUBMITTED' && <p className="text-sm text-[#4B5563] mt-1">
                Reference ID: <strong className="font-mono text-[#14362B]">{submittedLeadId}</strong>
              </p>}
              {!isAuthenticated && <p className="text-sm mt-3">Your planner can reach you by phone.{email && ' Sign in with the email you provided to review your quotes.'}</p>}
            </div>
            <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
              {isAuthenticated && (
                <Link
                  to="/profile?tab=proposals"
                  onClick={() => onOpenChange(false)}
                  className="px-4 py-2.5 rounded-xl bg-[#14362B] text-white text-xs font-bold"
                >
                  Compare Quotes in My Trips
                </Link>
              )}
              {!isAuthenticated && email && <Link className="kc-pill" to="/auth?redirect=%2Fprofile%3Ftab%3Dproposals">Sign in to track</Link>}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="px-4 py-2.5 rounded-xl border border-[#E7E2D8] bg-white text-xs font-semibold text-[#111827]"
              >
                Continue Browsing
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">
                  Full Name *
                </label>
                <input
                  required
                  aria-label="Full name" minLength={2} maxLength={120} autoComplete="name"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g. Aarav Sharma"
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">
                  WhatsApp / Phone *
                </label>
                <input
                  required
                  aria-label="Phone" minLength={6} maxLength={32} autoComplete="tel" type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Email</label>
                <input
                  type="email"
                  aria-label="Email" autoComplete="email" readOnly={!!user?.email}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="traveler@example.com"
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">
                  Destinations *
                </label>
                <input
                  required
                  aria-label="Destinations" minLength={2} maxLength={120}
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <label>{stay ? 'Check-in' : 'Travel date'}{hotel && ' *'}
                <input type="date" required={hotel} min={todayInMarket()} value={checkIn} onChange={e=>{
                  setCheckIn(e.target.value);
                  if (!e.target.value || e.target.value >= checkOut) setCheckOut('');
                }} className="block w-full rounded-lg p-2 h-10 mt-1"/>
              </label>
              {stay && <label>Check-out{hotel && ' *'}
                <input type="date" min={arrival ? dateKey(addDays(arrival,1)) : undefined} max={arrival ? dateKey(addDays(arrival,60)) : undefined} disabled={!arrival} required={!!arrival} value={checkOut} onChange={e=>setCheckOut(e.target.value)} className="block w-full rounded-lg p-2 h-10 mt-1"/>
              </label>}
              {stay && <label>Rooms
                <input type="number" min={1} max={20} value={rooms} onChange={e=>setRooms(Number(e.target.value))} className="block w-full rounded-lg p-2 h-10 mt-1"/>
              </label>}
              <label>Children
                <input type="number" min={0} max={20} value={childrenCount} onChange={e=>setChildrenCount(Number(e.target.value))} className="block w-full rounded-lg p-2 h-10 mt-1"/>
              </label>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Duration</label>
                <input
                  aria-label="Duration" readOnly={nights !== null} value={tripDuration} maxLength={60}
                  onChange={(e) => setDuration(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Adults</label>
                <input
                  type="number"
                  min={1}
                  max={40}
                  aria-label="Adults" value={adultsCount}
                  onChange={(e) => setAdultsCount(Math.max(1, Number(e.target.value) || 2))}
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-semibold text-[#374151] mb-1">Budget</label>
                <select
                  aria-label="Budget" value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                >
                  <option value="">Flexible</option>
                  <option value="Under ₹40,000">Under ₹40,000</option>
                  <option value="₹40,000 – ₹75,000">₹40k – ₹75k</option>
                  <option value="₹75,000 – ₹1,50,000">₹75k – ₹1.5L</option>
                  <option value="Luxury ₹1,50,000+">₹1.5L+</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#374151] mb-1">
                Notes & Stay Preferences
              </label>
              <textarea
                aria-label="Trip notes" rows={2} maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Houseboat preference, Gulmarg Gondola, 4x4 snow vehicle, dietary notes..."
                className="w-full p-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-[#4B5563] cursor-pointer">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 rounded border-[#E7E2D8]"
              />
              <span>
                I consent to receive quotations for this trip from Kashmir Curators and its partners.
              </span>
            </label>

            <div className="kc-quote-actions flex items-center justify-between pt-2 gap-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#0F5132] font-medium">
                <ShieldCheck className="w-4 h-4" />
                Quote request
              </span>
              <button
                type="submit"
                disabled={submitting}
                className="kc-pill disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Send request
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
};
