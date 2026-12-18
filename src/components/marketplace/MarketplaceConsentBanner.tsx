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
      className="fixed bottom-20 lg:bottom-4 right-4 z-30 max-w-sm rounded-2xl bg-white border border-[#E7E2D8] shadow-xl p-4 text-xs text-[#374151] space-y-3"
    >
      <div className="flex items-start gap-2.5">
        <Shield className="w-4 h-4 text-[#14362B] shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Help Kashmir Curators improve discovery with anonymized search & listing analytics. Essential session cookies remain active either way.
        </p>
      </div>
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setAnalyticsConsent(false)}
          className="px-3 py-1.5 rounded-lg border border-[#E7E2D8] text-[#4B5563] hover:bg-[#FAF7F2] font-semibold"
        >
          Decline
        </button>
        <button
          type="button"
          onClick={() => setAnalyticsConsent(true)}
          className="px-3 py-1.5 rounded-lg bg-[#14362B] hover:bg-[#0C231B] text-white font-semibold"
        >
          Allow Analytics
        </button>
      </div>
    </aside>
  );
};
