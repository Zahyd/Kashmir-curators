import React, { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Package,
  BedDouble,
  Compass,
  Car,
  MapPin,
  Calendar as CalendarIcon,
  Users,
  Wallet,
  ArrowRight,
  Plane,
  ChevronDown,
} from 'lucide-react';
import { format } from 'date-fns';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import type { MarketplaceTab } from '@/lib/marketplaceApi';
import { cn } from '@/lib/utils';

const SEARCH_TABS: Array<{
  id: MarketplaceTab;
  label: string;
  icon: typeof Package;
  destinationHint: string;
  travellerLabel: string;
}> = [
  { id: 'packages', label: 'Packages', icon: Package, destinationHint: 'Srinagar, Gulmarg, Pahalgam…', travellerLabel: 'Travellers' },
  { id: 'stays', label: 'Stays', icon: BedDouble, destinationHint: 'Dal Lake, Nigeen, Gulmarg…', travellerLabel: 'Guests' },
  { id: 'experiences', label: 'Experiences', icon: Compass, destinationHint: 'Gondola, Shikara, Treks…', travellerLabel: 'Participants' },
  { id: 'transport', label: 'Transport', icon: Car, destinationHint: 'SXR Airport, Gulmarg route…', travellerLabel: 'Seats needed' },
];

const DESTINATIONS = [
  'All Destinations',
  'Srinagar',
  'Gulmarg',
  'Pahalgam',
  'Sonamarg',
  'Yusmarg',
  'Doodhpathri',
  'Gurez Valley',
];

const BUDGET_OPTIONS = [
  { label: 'Any budget', value: '' },
  { label: 'Under ₹25,000', value: '25000' },
  { label: 'Up to ₹50,000', value: '50000' },
  { label: 'Up to ₹1,00,000', value: '100000' },
  { label: 'Luxury ₹1,00,000+', value: '250000' },
];

export interface SearchDockProps {
  initialTab?: MarketplaceTab;
  initialDestination?: string;
  initialAdults?: number;
  initialChildren?: number;
  initialBudgetMax?: string;
  compact?: boolean;
  variant?: 'light' | 'os';
  className?: string;
  onSearchSubmit?: (queryString: string) => void;
}

export const SearchDock: React.FC<SearchDockProps> = ({
  initialTab = 'packages',
  initialDestination = '',
  initialAdults = 2,
  initialChildren = 0,
  initialBudgetMax = '',
  compact = false,
  variant = 'light',
  className,
  onSearchSubmit,
}) => {
  const isOs = variant === 'os';
  const navigate = useNavigate();
  const { trackEvent } = useMarketplace();

  const [activeTab, setActiveTab] = useState<MarketplaceTab>(initialTab);
  const [destination, setDestination] = useState(initialDestination);
  const [travelDate, setTravelDate] = useState<Date | undefined>(undefined);
  const [adults, setAdults] = useState(initialAdults);
  const [children, setChildren] = useState(initialChildren);
  const [budgetMax, setBudgetMax] = useState(initialBudgetMax);
  const [flightRouteNote, setFlightRouteNote] = useState('DEL → SXR');

  const activeTabMeta = useMemo(
    () => SEARCH_TABS.find((t) => t.id === activeTab) || SEARCH_TABS[0],
    [activeTab]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const qs = new URLSearchParams();
    qs.set('tab', activeTab);
    if (destination && destination !== 'All Destinations') {
      qs.set('destination', destination);
    }
    if (travelDate) {
      qs.set('checkIn', format(travelDate, 'yyyy-MM-dd'));
    }
    qs.set('adults', String(adults));
    if (children > 0) qs.set('children', String(children));
    if (budgetMax) qs.set('maxPrice', budgetMax);

    trackEvent('SEARCH', {
      metadata: {
        tab: activeTab,
        destination: destination || 'all',
        adults,
        children,
        budgetMax: budgetMax || 'any',
      },
    });

    const queryStr = qs.toString();
    if (onSearchSubmit) {
      onSearchSubmit(queryStr);
      return;
    }
    navigate(`/explore?${queryStr}`);
  };

  return (
    <div
      className={cn(
        'w-full overflow-hidden',
        isOs
          ? 'dds-search-os text-[#FAF9F6] border-t border-white/15'
          : 'rounded-2xl dds-search-glass text-[var(--dds-ink-primary)]',
        className
      )}
    >
      {/* Multimodal Mode Switcher */}
      <div
        className={cn(
          'flex items-center justify-between gap-2 px-3 sm:px-5 pt-2 pb-0 border-b overflow-x-auto no-scrollbar',
          isOs
            ? 'border-white/10 bg-black/25'
            : 'border-[var(--dds-border-subtle)] bg-[var(--dds-bg-subtle)] pb-2.5 pt-3'
        )}
      >
        <div
          role="tablist"
          aria-label="Marketplace search category"
          className="flex items-center gap-1 sm:gap-1.5"
        >
          {SEARCH_TABS.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'relative h-9 px-2 sm:px-3 text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1 sm:gap-1.5 whitespace-nowrap dds-transition dds-focus-ring',
                  isOs
                    ? selected
                      ? 'text-[#FAF9F6]'
                      : 'text-white/60 hover:text-white/90'
                    : cn(
                        'rounded-lg h-10 sm:px-3.5 sm:text-[13px]',
                        selected
                          ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] shadow-sm'
                          : 'text-[var(--dds-ink-secondary)] hover:bg-[var(--dds-bg-surface)] hover:text-[var(--dds-ink-primary)]'
                      )
                )}
              >
                <Icon
                  className={cn(
                    'w-3.5 h-3.5 shrink-0',
                    selected && (isOs ? 'text-[#E4B169]' : 'text-[#E4B169]')
                  )}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
                {isOs && selected && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 inset-x-1 h-[2px] bg-[#E4B169]"
                  />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => navigate(`/planner?flights=true&route=${encodeURIComponent(flightRouteNote)}`)}
          className={cn(
            'hidden md:inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.14em] hover:underline whitespace-nowrap shrink-0 px-2 py-1 rounded dds-focus-ring',
            isOs ? 'text-[#E4B169]' : 'text-[var(--dds-brand-primary)] font-sans text-xs normal-case tracking-normal font-medium'
          )}
        >
          <Plane className={cn('w-3.5 h-3.5', !isOs && 'text-[var(--dds-accent-saffron-ink)]')} aria-hidden="true" />
          <span>Flights</span>
        </button>
      </div>

      {/* Form Matrix */}
      <form
        onSubmit={handleSubmit}
        className={cn(
          'grid grid-cols-1 md:grid-cols-12 items-stretch divide-y md:divide-y-0 md:divide-x',
          isOs ? 'divide-white/10 p-1 sm:p-1.5' : 'divide-[var(--dds-border-subtle)]',
          !isOs && (compact ? 'p-1' : 'p-1.5 sm:p-2')
        )}
      >
        {/* Field 1: Destination / Route */}
        <div className="md:col-span-3 px-3.5 py-2 flex flex-col justify-center">
          <label
            htmlFor="search-dock-destination"
            className={cn(
              'text-[10px] font-mono font-semibold uppercase tracking-[0.14em] flex items-center gap-1.5',
              isOs ? 'text-white/55' : 'text-[var(--dds-ink-muted)]'
            )}
          >
            <MapPin className={cn('w-3 h-3', isOs ? 'text-[#E4B169]' : 'text-[var(--dds-accent-saffron-ink)]')} aria-hidden="true" />
            <span>{activeTab === 'transport' ? 'Route corridor' : 'Destination'}</span>
          </label>
          <div className="relative mt-0.5 flex items-center">
            <select
              id="search-dock-destination"
              aria-label="Destination"
              value={destination || 'All Destinations'}
              onChange={(e) => {
                const val = e.target.value;
                setDestination(val === 'All Destinations' ? '' : val);
                if (activeTab === 'transport') {
                  setFlightRouteNote(val);
                }
              }}
              className={cn(
                'w-full bg-transparent text-sm font-semibold appearance-none pr-6 py-1 focus:outline-none cursor-pointer',
                isOs ? 'text-[#FAF9F6]' : 'text-[var(--dds-ink-primary)]'
              )}
            >
              {DESTINATIONS.map((dest) => (
                <option key={dest} value={dest} className="bg-[#0F1714] text-[#FAF9F6]">
                  {dest === 'All Destinations' ? activeTabMeta.destinationHint : dest}
                </option>
              ))}
            </select>
            <ChevronDown className={cn('w-3.5 h-3.5 pointer-events-none absolute right-0', isOs ? 'text-white/50' : 'text-[var(--dds-ink-muted)]')} aria-hidden="true" />
          </div>
        </div>

        {/* Field 2: Travel Dates */}
        <div className="md:col-span-3 px-3.5 py-2 flex flex-col justify-center">
          <span
            className={cn(
              'text-[10px] font-mono font-semibold uppercase tracking-[0.14em] flex items-center gap-1.5',
              isOs ? 'text-white/55' : 'text-[var(--dds-ink-muted)]'
            )}
          >
            <CalendarIcon className={cn('w-3 h-3', isOs ? 'text-[#E4B169]' : 'text-[var(--dds-accent-saffron-ink)]')} aria-hidden="true" />
            <span>{activeTab === 'stays' ? 'Check-in' : 'Date'}</span>
          </span>
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Select travel date"
                className={cn(
                  'mt-0.5 w-full text-left text-sm font-semibold py-1 truncate dds-focus-ring rounded',
                  isOs ? 'text-[#FAF9F6]' : 'text-[var(--dds-ink-primary)]'
                )}
              >
                {travelDate ? format(travelDate, 'dd MMM yyyy') : 'Flexible dates'}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0 bg-[var(--dds-bg-surface)] border dds-hairline" align="start">
              <Calendar
                mode="single"
                selected={travelDate}
                onSelect={setTravelDate}
                disabled={(date) => date < new Date(new Date().setHours(0, 0, 0, 0))}
                initialFocus
              />
            </PopoverContent>
          </Popover>
        </div>

        {/* Field 3: Travellers / Seats */}
        <div className="md:col-span-2 px-3.5 py-2 flex flex-col justify-center">
          <span
            className={cn(
              'text-[10px] font-mono font-semibold uppercase tracking-[0.14em] flex items-center gap-1.5',
              isOs ? 'text-white/55' : 'text-[var(--dds-ink-muted)]'
            )}
          >
            <Users className={cn('w-3 h-3', isOs ? 'text-[#E4B169]' : 'text-[var(--dds-accent-saffron-ink)]')} aria-hidden="true" />
            <span>{activeTabMeta.travellerLabel}</span>
          </span>
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                aria-label="Configure travellers"
                className={cn(
                  'mt-0.5 w-full text-left text-sm font-semibold py-1 truncate dds-focus-ring rounded',
                  isOs ? 'text-[#FAF9F6]' : 'text-[var(--dds-ink-primary)]'
                )}
              >
                {adults} {adults === 1 ? 'Adult' : 'Adults'}
                {children > 0 ? `, ${children} Ch` : ''}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-4 space-y-3 bg-[var(--dds-bg-surface)] border dds-hairline" align="start">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold">Adults</p>
                  <p className="text-xs text-[var(--dds-ink-muted)]">Age 12+</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease adults"
                    onClick={() => setAdults((v) => Math.max(1, v - 1))}
                    className="w-8 h-8 rounded-lg border dds-hairline font-mono font-bold flex items-center justify-center hover:bg-[var(--dds-bg-subtle)]"
                  >
                    −
                  </button>
                  <span className="w-5 text-center font-mono text-sm font-semibold">{adults}</span>
                  <button
                    type="button"
                    aria-label="Increase adults"
                    onClick={() => setAdults((v) => Math.min(24, v + 1))}
                    className="w-8 h-8 rounded-lg border dds-hairline font-mono font-bold flex items-center justify-center hover:bg-[var(--dds-bg-subtle)]"
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t dds-hairline">
                <div>
                  <p className="text-sm font-semibold">Children</p>
                  <p className="text-xs text-[var(--dds-ink-muted)]">Age 2–11</p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease children"
                    onClick={() => setChildren((v) => Math.max(0, v - 1))}
                    className="w-8 h-8 rounded-lg border dds-hairline font-mono font-bold flex items-center justify-center hover:bg-[var(--dds-bg-subtle)]"
                  >
                    −
                  </button>
                  <span className="w-5 text-center font-mono text-sm font-semibold">{children}</span>
                  <button
                    type="button"
                    aria-label="Increase children"
                    onClick={() => setChildren((v) => Math.min(12, v + 1))}
                    className="w-8 h-8 rounded-lg border dds-hairline font-mono font-bold flex items-center justify-center hover:bg-[var(--dds-bg-subtle)]"
                  >
                    +
                  </button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* Field 4: Budget + Search Button */}
        <div className="md:col-span-4 flex items-center justify-between gap-2 pl-3.5 pr-1.5 py-2">
          <div className="flex-1 min-w-0">
            <label
              htmlFor="search-dock-budget"
              className={cn(
                'text-[10px] font-mono font-semibold uppercase tracking-[0.14em] flex items-center gap-1.5',
                isOs ? 'text-white/55' : 'text-[var(--dds-ink-muted)]'
              )}
            >
              <Wallet className={cn('w-3 h-3', isOs ? 'text-[#E4B169]' : 'text-[var(--dds-accent-saffron-ink)]')} aria-hidden="true" />
              <span>Budget</span>
            </label>
            <select
              id="search-dock-budget"
              aria-label="Budget ceiling"
              value={budgetMax}
              onChange={(e) => setBudgetMax(e.target.value)}
              className={cn(
                'mt-0.5 w-full bg-transparent text-sm font-semibold py-1 focus:outline-none cursor-pointer truncate',
                isOs ? 'text-[#FAF9F6]' : 'text-[var(--dds-ink-primary)]'
              )}
            >
              {BUDGET_OPTIONS.map((opt) => (
                <option key={opt.label} value={opt.value} className="bg-[#0F1714] text-[#FAF9F6]">
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            className={cn(
              'h-10 px-4 sm:px-5 rounded-lg text-xs sm:text-sm font-bold inline-flex items-center gap-2 shrink-0 dds-transition dds-focus-ring',
              isOs
                ? 'bg-[#C68B3C] hover:bg-[#D59A49] text-[#0B1210]'
                : 'h-11 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)]'
            )}
          >
            <span>Explore</span>
            <ArrowRight className={cn('w-4 h-4', isOs ? 'text-[#0B1210]' : 'text-[#E4B169]')} aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  );
};
