import React from 'react';
import { Car, Users } from 'lucide-react';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';
import { BaseProductCard } from './BaseProductCard';

interface TransportCardProps {
  product: MarketplaceProduct;
  onQuickRequest?: (product: MarketplaceProduct) => void;
  variant?: 'default' | 'compact' | 'horizontal';
  className?: string;
}

export const TransportCard: React.FC<TransportCardProps> = ({
  product,
  onQuickRequest,
  variant = 'default',
  className,
}) => {
  return (
    <BaseProductCard
      product={product}
      onQuickRequest={onQuickRequest}
      variant={variant}
      ctaLabel="Book chauffeur"
      className={className}
      metaSlot={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--dds-ink-muted)]">
          <span className="inline-flex items-center gap-1 font-medium text-[var(--dds-ink-secondary)]">
            <Car className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
            {product.category || 'Private Fleet'}
          </span>
          {product.durationLabel && (
            <span className="inline-flex items-center gap-1">
              <Users className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {product.durationLabel}
            </span>
          )}
        </div>
      }
    />
  );
};
