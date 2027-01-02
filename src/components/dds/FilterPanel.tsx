import React from 'react';
import { ChevronDown, SlidersHorizontal, RotateCcw, ShieldCheck } from 'lucide-react';
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

export interface MarketplaceFiltersState {
  tab: string;
  destination: string;
  category: string;
  maxPrice: string;
  sort: string;
  verifiedOnly: boolean;
}

interface FilterPanelProps {
  filters: MarketplaceFiltersState;
  onChange: (patch: Partial<MarketplaceFiltersState>) => void;
  onReset: () => void;
  destinations?: string[];
  categories?: string[];
  resultCount?: number;
  className?: string;
}

const DEFAULT_DESTINATIONS = [
  'Srinagar',
  'Gulmarg',
  'Pahalgam',
  'Sonamarg',
  'Yusmarg',
  'Doodhpathri',
  'Gurez Valley',
];

const BUDGET_CAPS = [
  { label: 'Any budget', value: '' },
  { label: 'Under ₹15,000', value: '15000' },
  { label: 'Under ₹35,000', value: '35000' },
  { label: 'Under ₹75,000', value: '75000' },
  { label: 'Under ₹1,50,000', value: '150000' },
];

export const FilterPanel: React.FC<FilterPanelProps> = ({
  filters,
  onChange,
  onReset,
  destinations = DEFAULT_DESTINATIONS,
  categories = [],
  resultCount,
  className,
}) => {
  const activeCount = [
    filters.destination,
    filters.category,
    filters.maxPrice,
    filters.verifiedOnly ? 'verified' : '',
  ].filter(Boolean).length;

  const filterFormBody = (
    <div className="space-y-6 text-sm">
      {/* Sort */}
      <div className="space-y-2">
        <label htmlFor="dds-filter-sort" className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">
          Sort order
        </label>
        <div className="relative">
          <select
            id="dds-filter-sort"
            value={filters.sort}
            onChange={(e) => onChange({ sort: e.target.value })}
            className="w-full h-10 appearance-none pl-3 pr-9 rounded-lg border dds-hairline bg-[var(--dds-bg-surface)] text-sm font-medium text-[var(--dds-ink-primary)] cursor-pointer dds-focus-ring"
          >
            <option value="featured">Recommended curation</option>
            <option value="price_asc">Price: Low to high</option>
            <option value="price_desc">Price: High to low</option>
            <option value="rating">Highest rated</option>
          </select>
          <ChevronDown
            className="pointer-events-none w-4 h-4 text-[var(--dds-ink-muted)] absolute right-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Verification toggle */}
      <div className="flex items-center justify-between gap-3 rounded-xl border dds-hairline bg-[var(--dds-bg-subtle)] p-3.5">
        <div className="space-y-0.5">
          <p className="text-xs font-semibold text-[var(--dds-ink-primary)] flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-[var(--dds-brand-primary)]" aria-hidden="true" />
            <span>Verified operators only</span>
          </p>
          <p className="text-[11px] text-[var(--dds-ink-muted)]">J&K registered & vetted</p>
        </div>
        <Switch
          checked={filters.verifiedOnly}
          onCheckedChange={(checked) => onChange({ verifiedOnly: Boolean(checked) })}
          aria-label="Filter to verified operators only"
        />
      </div>

      {/* Destination */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">
          Destination
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ destination: '' })}
            className={cn(
              'px-3 py-1.5 rounded-lg text-xs font-medium border dds-transition dds-focus-ring',
              !filters.destination
                ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
            )}
          >
            All Kashmir
          </button>
          {destinations.map((dest) => (
            <button
              key={dest}
              aria-pressed={filters.destination === dest}
              type="button"
              onClick={() => onChange({ destination: filters.destination === dest ? '' : dest })}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium border dds-transition dds-focus-ring',
                filters.destination === dest
                  ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                  : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
              )}
            >
              {dest}
            </button>
          ))}
        </div>
      </div>

      {/* Category */}
      {categories.length > 0 && <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">
          Category
        </p>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((cat) => {
            const value = cat === 'Houseboats' ? 'houseboat' : cat;
            const selected = filters.category.toLowerCase() === value.toLowerCase();
            return (
            <button
              key={cat}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange({ category: selected ? '' : value })}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium border dds-transition dds-focus-ring',
                selected
                  ? 'bg-[#C68B3C]/20 text-[var(--dds-ink-primary)] border-[#C68B3C]'
                  : 'bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
              )}
            >
              {cat}
            </button>
          );})}
        </div>
      </div>}

      {/* Max Budget */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">
          Price ceiling (INR base)
        </p>
        <div className="space-y-1.5">
          {BUDGET_CAPS.map((cap) => (
            <button
              key={cap.label}
              type="button"
              onClick={() => onChange({ maxPrice: cap.value })}
              className={cn(
                'w-full text-left px-3 py-2 rounded-lg text-xs font-medium border dds-transition flex items-center justify-between dds-focus-ring',
                filters.maxPrice === cap.value
                  ? 'bg-[var(--dds-brand-primary-soft)] border-[var(--dds-brand-primary)] text-[var(--dds-ink-primary)] font-semibold'
                  : 'bg-[var(--dds-bg-surface)] border-transparent hover:bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-secondary)]'
              )}
            >
              <span>{cap.label}</span>
              {filters.maxPrice === cap.value && <span className="text-[var(--dds-brand-primary)]">Active</span>}
            </button>
          ))}
        </div>
      </div>

      {activeCount > 0 && (
        <Button
          type="button"
          variant="outline"
          onClick={onReset}
          className="w-full h-10 rounded-lg dds-hairline inline-flex items-center justify-center gap-2 text-xs font-semibold"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Reset all filters ({activeCount})</span>
        </Button>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Sticky Rail */}
      <aside
        aria-label="Catalog filters"
        className={cn(
          'hidden lg:block rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 sticky top-24 self-start',
          className
        )}
      >
        <div className="flex items-center justify-between pb-4 mb-4 border-b dds-hairline">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[var(--dds-brand-primary)]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[var(--dds-ink-primary)]">Refine collection</h2>
          </div>
          {typeof resultCount === 'number' && (
            <span className="font-mono text-xs text-[var(--dds-ink-muted)]">{resultCount} results</span>
          )}
        </div>
        {filterFormBody}
      </aside>

      {/* Mobile Drawer Trigger */}
      <div className="lg:hidden">
        <Drawer>
          <DrawerTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="h-11 px-4 rounded-xl dds-hairline bg-[var(--dds-bg-surface)] inline-flex items-center gap-2 text-xs font-semibold"
            >
              <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
              <span>Filters{activeCount > 0 ? ` (${activeCount})` : ''}</span>
            </Button>
          </DrawerTrigger>
          <DrawerContent className="max-h-[86dvh] bg-[var(--dds-bg-surface)]">
            <DrawerHeader className="border-b dds-hairline">
              <DrawerTitle className="text-left text-base font-semibold">
                Refine Kashvoya collection
              </DrawerTitle>
            </DrawerHeader>
            <div className="p-5 overflow-y-auto">{filterFormBody}</div>
          </DrawerContent>
        </Drawer>
      </div>
    </>
  );
};
