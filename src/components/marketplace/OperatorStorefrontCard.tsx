import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, MapPin, ArrowUpRight, Layers } from 'lucide-react';
import type { MarketplaceOperatorSummary } from '@/lib/marketplaceApi';

export const OperatorStorefrontCard: React.FC<{ operator: MarketplaceOperatorSummary }> = ({
  operator,
}) => {
  const initials = operator.name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <Link
      to={`/operators/${operator.slug}`}
      className="group flex flex-col justify-between p-5 rounded-2xl bg-white border border-[#E7E2D8] shadow-[0_4px_16px_rgba(20,54,43,0.04)] hover:shadow-[0_10px_24px_rgba(20,54,43,0.1)] hover:border-[#14362B] transition-all"
    >
      <div className="flex items-start gap-3.5">
        {operator.logo ? (
          <img
            src={operator.logo}
            alt={operator.name}
            loading="lazy"
            width={48}
            height={48}
            className="w-12 h-12 rounded-xl object-cover border border-[#E7E2D8] shrink-0"
          />
        ) : (
          <span className="w-12 h-12 rounded-xl bg-[#14362B] text-white font-bold text-sm flex items-center justify-center shrink-0">
            {initials || 'KC'}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h3 className="font-editorial text-lg font-bold text-[#111827] truncate group-hover:text-[#14362B]">
              {operator.name}
            </h3>
            {operator.isMarketplaceVerified && (
              <ShieldCheck
                className="w-4 h-4 text-[#0F5132] shrink-0"
                aria-label="Verified operator"
              />
            )}
          </div>
          <p className="text-xs text-[#4B5563] inline-flex items-center gap-1 mt-0.5">
            <MapPin className="w-3 h-3 text-[#D9822B]" />
            <span>{operator.city || 'Srinagar, Kashmir'}</span>
          </p>
        </div>
      </div>

      {operator.branding?.tagline && (
        <p className="text-xs text-[#4B5563] line-clamp-2 mt-3">{operator.branding.tagline}</p>
      )}

      <div className="mt-4 pt-3 border-t border-[#E7E2D8] flex items-center justify-between text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#374151]">
          <Layers className="w-3.5 h-3.5 text-[#14362B]" />
          {operator.counts.total > 0
            ? `${operator.counts.total} Published Offerings`
            : 'Custom Curation Storefront'}
        </span>
        <span className="inline-flex items-center gap-1 font-semibold text-[#9A4D06] group-hover:underline">
          Storefront
          <ArrowUpRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </Link>
  );
};
