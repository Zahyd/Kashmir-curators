import React from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  CreditCard,
  FileText,
  Navigation,
  ArrowRight,
  Building2,
  BedDouble,
  Car,
} from 'lucide-react';
import { useMarketplace } from '@/contexts/MarketplaceContext';

interface AdvisorySummary {
  id: string;
  location: string;
  status: string;
  severity: string;
  message: string;
}

export const PartnerAcquisition: React.FC<{ advisories?: AdvisorySummary[] }> = ({
  advisories = [],
}) => {
  const { trackEvent } = useMarketplace();
  const primaryAdvisory = advisories[0] || null;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Book with Confidence (Warm Ivory Card) */}
        <div className="lg:col-span-5 rounded-3xl bg-white border border-[#E7E2D8] p-6 sm:p-8 flex flex-col justify-between shadow-sm">
          <div className="space-y-5">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-[#14362B]">
                <ShieldCheck className="w-4 h-4 text-[#D9822B]" />
                Marketplace Trust Layer
              </span>
              <h2 className="font-editorial text-2xl sm:text-3xl font-bold text-[#111827] mt-1.5">
                Book with Confidence
              </h2>
            </div>

            <div className="space-y-4 text-sm text-[#374151]">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[#14362B] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-[#111827]">Verified Local Businesses</p>
                  <p className="text-xs text-[#4B5563]">
                    Operators, stays, and commercial 4x4 fleets undergo manual KYC & moderation review before publishing.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <CreditCard className="w-5 h-5 text-[#14362B] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-[#111827]">Transparent Pricing & Taxes</p>
                  <p className="text-xs text-[#4B5563]">
                    Clear per-person or per-night rates, tax percentages, and server-verified Razorpay & Stripe checkout.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <FileText className="w-5 h-5 text-[#14362B] shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-[#111827]">Published Cancellation Terms</p>
                  <p className="text-xs text-[#4B5563]">
                    Each listing shows the operator&apos;s actual cancellation & refund policy prior to payment confirmation.
                  </p>
                </div>
              </div>
            </div>

            {primaryAdvisory && (
              <div className="p-3.5 rounded-2xl bg-[#FAF7F2] border border-[#E7E2D8] space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-[#14362B]">
                    <Navigation className="w-3.5 h-3.5 text-[#D9822B]" />
                    Live Road Radar: {primaryAdvisory.location}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-white border border-[#E7E2D8] text-[10px] font-bold uppercase text-[#14362B]">
                    {primaryAdvisory.status}
                  </span>
                </div>
                <p className="text-xs text-[#4B5563] line-clamp-2">{primaryAdvisory.message}</p>
              </div>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-[#E7E2D8] flex items-center justify-between text-xs font-semibold">
            <Link to="/travel-status" className="text-[#14362B] hover:text-[#D9822B] inline-flex items-center gap-1">
              <span>Inspect Valley Road & Weather Radar</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
            <Link to="/privacy" className="text-[#6B7280] hover:text-[#111827]">
              Policies
            </Link>
          </div>
        </div>

        {/* Right: List Your Travel Business on Kashmir Curators (Deep Pine Panel) */}
        <div className="lg:col-span-7 rounded-3xl bg-[#14362B] text-white p-6 sm:p-8 flex flex-col justify-between shadow-lg relative overflow-hidden">
          <div className="relative z-10 space-y-5">
            <div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-[#F6B668] text-[11px] font-bold uppercase tracking-wider">
                Kashmir Curators Partner OS
              </span>
              <h2 className="font-editorial text-2xl sm:text-3xl font-bold mt-3 leading-tight">
                List Your Travel Business on Kashmir Curators
              </h2>
              <p className="text-sm text-white/80 max-w-xl mt-2">
                Operate a digital storefront, manage real-time room & 4x4 allotments, and respond to verified tourist inquiries through integrated Travel OS portals.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
              <Link
                to="/agent/landing"
                onClick={() => trackEvent('PARTNER_CTA_CLICK', { metadata: { portal: 'agent' } })}
                className="p-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors block"
              >
                <Building2 className="w-5 h-5 text-[#D9822B] mb-2" />
                <p className="text-sm font-bold">B2B Agent Portal</p>
                <p className="text-xs text-white/75 mt-0.5">
                  Publish curated packages & manage custom storefronts.
                </p>
              </Link>

              <Link
                to="/hospitality/landing"
                onClick={() => trackEvent('PARTNER_CTA_CLICK', { metadata: { portal: 'hospitality' } })}
                className="p-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors block"
              >
                <BedDouble className="w-5 h-5 text-[#D9822B] mb-2" />
                <p className="text-sm font-bold">Hospitality CRS Desk</p>
                <p className="text-xs text-white/75 mt-0.5">
                  Room categories, allotments, reception & seasonal rates.
                </p>
              </Link>

              <Link
                to="/driver/landing"
                onClick={() => trackEvent('PARTNER_CTA_CLICK', { metadata: { portal: 'driver' } })}
                className="p-4 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 transition-colors block"
              >
                <Car className="w-5 h-5 text-[#D9822B] mb-2" />
                <p className="text-sm font-bold">Chauffeur Cockpit</p>
                <p className="text-xs text-white/75 mt-0.5">
                  4x4 fleet KYC, live trip dispatch & verified settlements.
                </p>
              </Link>
            </div>
          </div>

          <div className="relative z-10 mt-6 pt-5 border-t border-white/15 flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/vendor"
              onClick={() => trackEvent('PARTNER_CTA_CLICK', { metadata: { portal: 'vendor' } })}
              className="px-5 py-3 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors"
            >
              <span>Become a Partner</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              to="/agent/pricing"
              className="text-xs font-semibold text-white/85 hover:text-white underline"
            >
              View Partner Plans & Fee Schedule
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
};
