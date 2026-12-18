import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Luggage,
  Building2,
  Ship,
  Compass,
  Mountain,
  Car,
  HeartHandshake,
  Users,
  Crown,
  Trees,
} from 'lucide-react';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import type { MarketplaceCategoryTile } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

const DEFAULT_CATEGORY_TILES: MarketplaceCategoryTile[] = [
  { slug: 'holiday-packages', label: 'Holiday Packages', tab: 'packages', queryValue: 'Holiday Packages' },
  { slug: 'hotels', label: 'Hotels & Resorts', tab: 'stays', queryValue: 'HOTEL' },
  { slug: 'houseboats', label: 'Houseboats', tab: 'stays', queryValue: 'HOMESTAY' },
  { slug: 'experiences', label: 'Experiences', tab: 'experiences', queryValue: 'ACTIVITY' },
  { slug: 'adventure', label: 'Alpine Treks', tab: 'packages', queryValue: 'Adventure' },
  { slug: 'transportation', label: '4x4 Transport', tab: 'transport', queryValue: 'CAB' },
  { slug: 'honeymoon', label: 'Honeymoon', tab: 'packages', queryValue: 'Honeymoon' },
  { slug: 'group-tours', label: 'Group Journeys', tab: 'packages', queryValue: 'Group Tours' },
  { slug: 'luxury', label: 'Luxury Retreats', tab: 'packages', queryValue: 'Luxury' },
  { slug: 'offbeat-kashmir', label: 'Offbeat Valleys', tab: 'packages', queryValue: 'Offbeat Kashmir' },
];

const CATEGORY_ICON_MAP: Record<string, typeof Luggage> = {
  'holiday-packages': Luggage,
  hotels: Building2,
  houseboats: Ship,
  experiences: Compass,
  adventure: Mountain,
  transportation: Car,
  honeymoon: HeartHandshake,
  'group-tours': Users,
  luxury: Crown,
  'offbeat-kashmir': Trees,
};

interface CategoryNavigationProps {
  categories?: MarketplaceCategoryTile[];
  activeSlug?: string;
  onSelectCategory?: (tile: MarketplaceCategoryTile) => void;
}

export const CategoryNavigation: React.FC<CategoryNavigationProps> = ({
  categories = DEFAULT_CATEGORY_TILES,
  activeSlug = '',
  onSelectCategory,
}) => {
  const navigate = useNavigate();
  const { trackEvent } = useMarketplace();
  const items = categories.length > 0 ? categories : DEFAULT_CATEGORY_TILES;

  const handleClick = (tile: MarketplaceCategoryTile) => {
    trackEvent('CATEGORY_CLICK', { metadata: { slug: tile.slug, label: tile.label } });
    if (onSelectCategory) {
      onSelectCategory(tile);
      return;
    }
    const qs = new URLSearchParams();
    qs.set('tab', tile.tab);
    qs.set('category', tile.queryValue);
    navigate(`/explore?${qs.toString()}`);
  };

  return (
    <section
      aria-label="Curated category discovery rail"
      className="bg-[var(--dds-bg-subtle)] border-b dds-hairline py-4"
    >
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-start xl:justify-between gap-1.5 sm:gap-2 overflow-x-auto no-scrollbar py-1">
          {items.map((tile) => {
            const Icon = CATEGORY_ICON_MAP[tile.slug] || Compass;
            const isSelected = activeSlug === tile.slug;
            return (
              <button
                key={tile.slug}
                type="button"
                onClick={() => handleClick(tile)}
                className={cn(
                  'group relative min-h-[44px] px-2.5 py-2 rounded-xl flex items-center gap-2 text-left whitespace-nowrap shrink-0 dds-transition dds-focus-ring',
                  isSelected
                    ? 'bg-[var(--dds-bg-surface)] text-[var(--dds-brand-primary)] font-semibold shadow-xs border dds-hairline'
                    : 'text-[var(--dds-ink-secondary)] hover:text-[var(--dds-ink-primary)] hover:bg-[var(--dds-bg-surface)]'
                )}
              >
                <span
                  className={cn(
                    'w-7 h-7 rounded-lg flex items-center justify-center shrink-0 dds-transition',
                    isSelected
                      ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                      : 'bg-[var(--dds-bg-surface)] text-[var(--dds-accent-saffron-ink)] group-hover:bg-[var(--dds-brand-primary-soft)] group-hover:text-[var(--dds-brand-primary)]'
                  )}
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <span className="text-xs font-medium">{tile.label}</span>
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 inset-x-3 h-0.5 rounded-full bg-[#C68B3C]"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
};
