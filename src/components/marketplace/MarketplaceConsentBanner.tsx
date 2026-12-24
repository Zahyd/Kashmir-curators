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

  if (!isPublicMarketplaceRoute) return null;

  return (
    <aside
      role="region"
      aria-label="Analytics consent preferences"
      className="mt-6 border-t border-white/20 pt-5 text-xs text-white/85 flex flex-wrap items-center justify-between gap-3"
    >
      <div className="flex items-start gap-2.5">
        <Shield className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          Optional search analytics and personalized suggestions: {analyticsConsent ? 'on' : 'off'}. Essential session cookies stay active.
        </p>
      </div>
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={() => setAnalyticsConsent(false)}
          aria-pressed={analyticsConsent === false}
          className="px-4 py-3 rounded-full border border-white/50 text-white"
        >
          Decline
        </button>
        <button
          type="button"
          onClick={() => setAnalyticsConsent(true)}
          aria-pressed={analyticsConsent === true}
          className="px-4 py-3 rounded-full border border-white/50 text-white"
        >
          Allow Analytics
        </button>
      </div>
    </aside>
  );
};
