import React from 'react';
import { Calendar, Route } from 'lucide-react';
import type { MarketplaceProduct, PartnerContactCard } from '@/lib/marketplaceApi';
import { BaseProductCard } from './BaseProductCard';

interface PackageCardProps {
  product: MarketplaceProduct;
  onQuickRequest?: (product: MarketplaceProduct) => void;
  contact?: PartnerContactCard | null;
  variant?: 'default' | 'compact' | 'horizontal';
  className?: string;
}

export const PackageCard: React.FC<PackageCardProps> = ({
  product,
  onQuickRequest,
  contact,
  variant = 'default',
  className,
}) => {
  return (
    <BaseProductCard
      product={product}
      onQuickRequest={onQuickRequest}
      contact={contact}
      variant={variant}
      ctaLabel="Inspect itinerary"
      className={className}
      metaSlot={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--dds-ink-muted)]">
          {product.durationLabel && (
            <span className="inline-flex items-center gap-1 font-medium text-[var(--dds-ink-secondary)]">
              <Calendar className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
              {product.durationLabel}
            </span>
          )}
          {product.inclusions.length > 0 && (
            <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
              <Route className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {product.inclusions.slice(0, 2).join(' · ')}
            </span>
          )}
        </div>
      }
    />
  );
};
