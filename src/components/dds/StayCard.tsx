import React from 'react';
import { BedDouble, ShieldCheck } from 'lucide-react';
import type { MarketplaceProduct, PartnerContactCard } from '@/lib/marketplaceApi';
import { BaseProductCard } from './BaseProductCard';

interface StayCardProps {
  product: MarketplaceProduct;
  onQuickRequest?: (product: MarketplaceProduct) => void;
  onCompareOffers?: (product: MarketplaceProduct) => void;
  contact?: PartnerContactCard | null;
  variant?: 'default' | 'compact' | 'horizontal';
  className?: string;
}

export const StayCard: React.FC<StayCardProps> = ({
  product,
  onQuickRequest,
  onCompareOffers,
  contact,
  variant = 'default',
  className,
}) => {
  return (
    <BaseProductCard
      product={product}
      onQuickRequest={onQuickRequest}
      onCompareOffers={onCompareOffers}
      contact={contact}
      variant={variant}
      className={className}
      aspectClassName="aspect-[4/3]"
      metaSlot={
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--dds-ink-muted)]">
          <span className="inline-flex items-center gap-1 font-medium text-[var(--dds-ink-secondary)]">
            <BedDouble className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
            {product.category || 'Boutique Stay'}
          </span>
          {product.cancellationPolicy && (
            <span className="inline-flex items-center gap-1 text-[var(--dds-status-success)] font-medium truncate">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {product.cancellationPolicy}
            </span>
          )}
        </div>
      }
    />
  );
};
