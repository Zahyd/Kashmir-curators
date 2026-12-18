import React from 'react';
import { BaseProductCard } from '@/components/dds/BaseProductCard';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';

interface MarketplaceProductCardProps {
  product: MarketplaceProduct;
  onQuickRequest?: (product: MarketplaceProduct) => void;
  variant?: 'default' | 'compact';
}

export const MarketplaceProductCard: React.FC<MarketplaceProductCardProps> = ({
  product,
  onQuickRequest,
  variant = 'default',
}) => {
  return (
    <BaseProductCard
      product={product}
      onQuickRequest={onQuickRequest}
      variant={variant}
    />
  );
};
