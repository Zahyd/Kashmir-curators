import React from 'react';
import { useLocation } from 'react-router-dom';
import { Shield } from 'lucide-react';
import { useMarketplace } from '@/contexts/MarketplaceContext';

const CONSENT_BANNER_PREFIXES = ['/', '/explore', '/experiences', '/operators', '/wishlist', '/packages'];

export const MarketplaceConsentBanner: React.FC = () => {
  const { pathname } = useLocation();
  const { analyticsConsent, setAnalyticsConsent } = useMarketplace();

  const isPublicMarketplaceRoute = CONSENT_BANNER_PREFIXES.some((prefix) =>
    prefix === '/' ? pathname === '/' : pathname.startsWith(prefix)
  );

  if (!isPublicMarketplaceRoute || analyticsConsent !== null) return null;

  return (
    <aside
      role="region"
      aria-label="Analytics consent preferences"
      className="fixed bottom-20 lg:bottom-4 right-4 z-30 max-w-sm rounded-2xl bg-[var(--dds-bg-surface)] border dds-hairline shadow-[var(--dds-shadow-floating)] p-4 text-xs text-[var(--dds-ink-secondary)] space-y-3"
    >
      <div className="flex items-start gap-2.5">
        <Shield className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          Help Kashmir Curators improve discovery with anonymized search &amp; listing analytics. Essential session cookies remain active either way.
        </p>
      </div>
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setAnalyticsConsent(false)}
          className="px-3 py-1.5 rounded-lg border dds-hairline text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-subtle)] font-semibold dds-focus-ring"
        >
          Decline
        </button>
        <button
          type="button"
          onClick={() => setAnalyticsConsent(true)}
          className="px-3 py-1.5 rounded-lg bg-[#163D32] hover:bg-[#102E25] text-[#FAF9F6] font-semibold dds-focus-ring"
        >
          Allow Analytics
        </button>
      </div>
    </aside>
  );
};
