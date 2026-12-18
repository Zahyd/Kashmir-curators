import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, MapPin, Building2 } from 'lucide-react';
import type { MarketplaceOrganization } from '@/lib/marketplaceApi';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import { VerificationBadge } from './VerificationBadge';
import { cn } from '@/lib/utils';

interface OperatorCardProps {
  organization: MarketplaceOrganization;
  activeListingsCount?: number;
  className?: string;
}

export const OperatorCard: React.FC<OperatorCardProps> = ({
  organization,
  activeListingsCount,
  className,
}) => {
  const logoSrc = optimizeImageUrl(organization.branding?.logoUrl || organization.logo, 240, 85);
  const initials = (organization.name || 'KC')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <Link
      to={`/operators/${organization.slug}`}
      className={cn(
        'group flex flex-col justify-between rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 dds-transition dds-focus-ring',
        'hover:border-[var(--dds-border-strong)] hover:shadow-[var(--dds-shadow-raised)]',
        className
      )}
    >
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="w-12 h-12 rounded-xl bg-[var(--dds-bg-subtle)] border dds-hairline flex items-center justify-center overflow-hidden shrink-0">
            {logoSrc ? (
              <img
                src={logoSrc}
                alt={`${organization.name} emblem`}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-mono text-sm font-bold text-[var(--dds-brand-primary)]">
                {initials}
              </span>
            )}
          </div>
          {organization.isMarketplaceVerified && (
            <VerificationBadge
              variant="verified"
              compact
              licenseNumber={organization.branding?.licenseNumber}
            />
          )}
        </div>

        <div className="space-y-1.5">
          <h3 className="text-base font-semibold text-[var(--dds-ink-primary)] group-hover:text-[var(--dds-brand-primary)] dds-transition flex items-center justify-between gap-2">
            <span className="truncate">{organization.branding?.agencyName || organization.name}</span>
            <ArrowUpRight
              className="w-4 h-4 shrink-0 text-[var(--dds-ink-muted)] group-hover:text-[var(--dds-brand-primary)] dds-transition"
              aria-hidden="true"
            />
          </h3>
          {organization.branding?.tagline && (
            <p className="text-xs text-[var(--dds-ink-muted)] line-clamp-2 leading-relaxed">
              {organization.branding.tagline}
            </p>
          )}
        </div>
      </div>

      <div className="mt-5 pt-3.5 border-t dds-hairline flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--dds-ink-muted)]">
        <span className="inline-flex items-center gap-1">
          <MapPin className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
          <span>{organization.city || 'Srinagar, Kashmir'}</span>
        </span>
        <span className="inline-flex items-center gap-1 font-mono text-[11px]">
          <Building2 className="w-3.5 h-3.5" aria-hidden="true" />
          {typeof activeListingsCount === 'number'
            ? `${activeListingsCount} listings`
            : organization.branding?.operatingSince
              ? `Est. ${organization.branding.operatingSince}`
              : organization.type}
        </span>
      </div>
    </Link>
  );
};
