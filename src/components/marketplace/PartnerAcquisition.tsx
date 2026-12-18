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
import { BRAND_CONFIG } from '@/config/brand';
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
    <section className="max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Left: Marketplace Governance & Trust */}
        <div className="lg:col-span-5 rounded-xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] p-6 sm:p-8 flex flex-col justify-between">
          <div className="space-y-6">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                07 / Platform Governance
              </p>
              <h2 className="dds-os-display text-3xl text-[var(--dds-ink-primary)] mt-1">
                Book with Certainty
              </h2>
            </div>

            <div className="space-y-4 text-sm">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-[var(--dds-brand-primary)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[var(--dds-ink-primary)]">Verified Local Businesses</p>
                  <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed mt-0.5">
                    Every operator, houseboat, and commercial 4x4 fleet clears manual KYC & J&K compliance review before publishing.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <CreditCard className="w-5 h-5 text-[var(--dds-brand-primary)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[var(--dds-ink-primary)]">Transparent Pricing & GST</p>
                  <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed mt-0.5">
                    Itemized per-night or per-person figures, tax percentages, and Razorpay server verification.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <FileText className="w-5 h-5 text-[var(--dds-brand-primary)] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="font-semibold text-[var(--dds-ink-primary)]">Explicit Refund Rules</p>
                  <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed mt-0.5">
                    Each operator publishes enforceable cancellation schedules prior to itinerary lock-in.
                  </p>
                </div>
              </div>
            </div>

            {primaryAdvisory && (
              <div className="p-4 rounded-xl bg-[var(--dds-bg-subtle)] border dds-hairline space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--dds-brand-primary)]">
                    <Navigation className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                    Road Radar: {primaryAdvisory.location}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[var(--dds-bg-surface)] border dds-hairline font-mono text-[10px] font-semibold uppercase">
                    {primaryAdvisory.status}
                  </span>
                </div>
                <p className="text-xs text-[var(--dds-ink-muted)] line-clamp-2">{primaryAdvisory.message}</p>
              </div>
            )}
          </div>

          <div className="pt-6 mt-6 border-t dds-hairline flex flex-wrap gap-5 text-xs font-semibold">
            <Link to="/travel-status" className="text-[var(--dds-brand-primary)] hover:underline">
              Live Road & Pass Status →
            </Link>
            <Link to="/terms" className="text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]">
              Refund & Dispute Terms
            </Link>
          </div>
        </div>

        {/* Right: Enterprise Partner Operating System Acquisition */}
        <div className="lg:col-span-7 rounded-xl bg-[#090F0D] text-[#FAF9F6] p-6 sm:p-9 border border-white/15 dds-os-grid-bg flex flex-col justify-between">
          <div className="space-y-6">
            <div>
              <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[#E4B169] font-semibold">
                OS WORKSPACES · {BRAND_CONFIG.partnerNetworkName}
              </p>
              <h2 className="dds-os-display text-3xl sm:text-4xl text-[#FAF9F6] mt-1 leading-[1.02]">
                Four Operating Modules. One Kashmir Stack.
              </h2>
              <p className="mt-2.5 text-sm text-white/75 max-w-2xl leading-relaxed">
                Distribute packages, rooms, shikara experiences, and commercial fleets through a unified operating system—backed by tenant-scoped CRM, CRS inventory desks, and instant digital vouchers.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <Link
                to="/agent/landing"
                onClick={() => trackEvent('PARTNER_ONBOARDING_CLICK', { metadata: { target: 'agent' } })}
                className="p-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 dds-transition group"
              >
                <Building2 className="w-5 h-5 text-[#E4B169] mb-2.5" aria-hidden="true" />
                <p className="text-sm font-semibold text-[#FAF9F6]">B2B Travel Agencies</p>
                <p className="text-xs text-white/65 mt-1 leading-relaxed">
                  Operator storefront, net tariff exchange & team CRM.
                </p>
              </Link>

              <Link
                to="/hospitality/landing"
                onClick={() => trackEvent('PARTNER_ONBOARDING_CLICK', { metadata: { target: 'hospitality' } })}
                className="p-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 dds-transition group"
              >
                <BedDouble className="w-5 h-5 text-[#6EE7B7] mb-2.5" aria-hidden="true" />
                <p className="text-sm font-semibold text-[#FAF9F6]">Hotels & Houseboats</p>
                <p className="text-xs text-white/65 mt-1 leading-relaxed">
                  Live room allotments, reception confirmation & CRS desk.
                </p>
              </Link>

              <Link
                to="/driver/landing"
                onClick={() => trackEvent('PARTNER_ONBOARDING_CLICK', { metadata: { target: 'driver' } })}
                className="p-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 dds-transition group"
              >
                <Car className="w-5 h-5 text-[#E4B169] mb-2.5" aria-hidden="true" />
                <p className="text-sm font-semibold text-[#FAF9F6]">4x4 Fleets & Chauffeurs</p>
                <p className="text-xs text-white/65 mt-1 leading-relaxed">
                  Corridor dispatches, duty slips & passenger safety cards.
                </p>
              </Link>
            </div>
          </div>

          <div className="pt-6 mt-6 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
            <Link
              to="/vendor"
              onClick={() => trackEvent('PARTNER_ONBOARDING_CLICK', { metadata: { target: 'vendor_hub' } })}
              className="h-11 px-5 rounded-lg bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] text-xs sm:text-sm font-bold inline-flex items-center gap-2 dds-transition"
            >
              <span>Become a Partner</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <p className="text-xs text-white/65">
              Zero listing fees · Admin KYC moderation before public storefront activation
            </p>
          </div>
        </div>
      </div>
    </section>
  );
};
