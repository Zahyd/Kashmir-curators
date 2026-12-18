import React from 'react';
import { SearchDock } from '@/components/dds/SearchDock';
import type { MarketplaceTab } from '@/lib/marketplaceApi';

interface UniversalSearchEngineProps {
  initialTab?: MarketplaceTab;
  initialDestination?: string;
  compact?: boolean;
}

export const UniversalSearchEngine: React.FC<UniversalSearchEngineProps> = (props) => {
  return <SearchDock {...props} />;
};
