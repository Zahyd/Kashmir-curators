import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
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

interface TripRequestWizardProps {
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
}) => {
  const { user, isAuthenticated } = useAuth();
  const { trackEvent } = useMarketplace();

  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [destination, setDestination] = useState('Srinagar & Gulmarg');
  const [duration, setDuration] = useState('5 Nights / 6 Days');
  const [adultsCount, setAdultsCount] = useState(2);
  const [childrenCount, setChildrenCount] = useState(0);
  const [budget, setBudget] = useState('₹40,000 – ₹75,000');
  const [accommodation, setAccommodation] = useState('4-Star Boutique / Houseboat');
  const [notes, setNotes] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [submittedLeadId, setSubmittedLeadId] = useState<string | null>(null);
  const [wasDeduplicated, setWasDeduplicated] = useState(false);

  useEffect(() => {
    if (open) {
      setSubmittedLeadId(null);
      setWasDeduplicated(false);
      if (user?.name && !customerName) setCustomerName(user.name);
      if (user?.email && !email) setEmail(user.email);
      if (user?.phone && !phone) setPhone(user.phone);
      if (prefillProduct) {
        setDestination(prefillProduct.destination || 'Kashmir');
        setDuration(prefillProduct.durationLabel || '5 Nights / 6 Days');
        setNotes(`Interested in: ${prefillProduct.title}`);
      }
    }
  }, [open, user, prefillProduct, customerName, email, phone]);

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
        duration: duration.trim(),
        adultsCount,
        childrenCount,
        budget,
        accommodation,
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
          ? 'Updated your recent quotation request cleanly.'
          : 'Trip quotation request dispatched!'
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
      <DialogContent className="sm:max-w-lg bg-[#FAF7F2] text-[#111827] border border-[#E7E2D8]">
        <DialogHeader>
          <DialogTitle className="font-editorial text-2xl font-bold text-[#14362B]">
            {resolvedOperatorName
              ? `Request Quote from ${resolvedOperatorName}`
              : 'Request Tailored Kashmir Quotes'}
          </DialogTitle>
          <DialogDescription className="text-xs sm:text-sm text-[#4B5563]">
            Submit one structured brief. Receive itemized quotations from verified operators and compare them side-by-side.
          </DialogDescription>
        </DialogHeader>

        {submittedLeadId ? (
          <div className="bg-white rounded-2xl border border-[#E7E2D8] p-6 text-center space-y-4">
            <span className="w-12 h-12 rounded-full bg-emerald-50 text-[#0F5132] flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </span>
            <div>
              <h3 className="font-editorial text-xl font-bold text-[#111827]">
                {wasDeduplicated ? 'Existing Request Matched' : 'Quotation Brief Dispatched'}
              </h3>
              <p className="text-xs text-[#4B5563] mt-1">
                Reference ID: <strong className="font-mono text-[#14362B]">{submittedLeadId}</strong>
              </p>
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
                  value={destination}
                  onChange={(e) => setDestination(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#374151] mb-1">Duration</label>
                <input
                  value={duration}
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
                  value={adultsCount}
                  onChange={(e) => setAdultsCount(Math.max(1, Number(e.target.value) || 2))}
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                />
              </div>
              <div className="col-span-2 sm:col-span-1">
                <label className="block text-xs font-semibold text-[#374151] mb-1">Budget</label>
                <select
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg bg-white border border-[#E7E2D8] text-sm focus:outline-none focus:border-[#D9822B]"
                >
                  <option value="Under ₹30,000">Under ₹30,000</option>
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
                rows={2}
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
                I consent to receive verified quotations for this Kashmir trip via Kashmir Curators and its verified operators.
              </span>
            </label>

            <div className="flex items-center justify-between pt-2 gap-3">
              <span className="inline-flex items-center gap-1.5 text-[11px] text-[#0F5132] font-medium">
                <ShieldCheck className="w-4 h-4" />
                Verified Partner Routing
              </span>
              <button
                type="submit"
                disabled={submitting}
                className="h-11 px-5 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Sending...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    Send Quotation Brief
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
