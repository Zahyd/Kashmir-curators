import React, { useState } from 'react';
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
} from 'lucide-react';
import { format } from 'date-fns';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import type { MarketplaceTab } from '@/lib/marketplaceApi';

const SEARCH_TABS: Array<{ id: MarketplaceTab; label: string; icon: typeof Package }> = [
  { id: 'packages', label: 'Packages', icon: Package },
  { id: 'stays', label: 'Stays', icon: BedDouble },
  { id: 'experiences', label: 'Experiences', icon: Compass },
  { id: 'transport', label: 'Transport', icon: Car },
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

interface UniversalSearchEngineProps {
  initialTab?: MarketplaceTab;
  initialDestination?: string;
  compact?: boolean;
}

export const UniversalSearchEngine: React.FC<UniversalSearchEngineProps> = ({
  initialTab = 'packages',
  initialDestination = '',
  compact = false,
}) => {
  const navigate = useNavigate();
  const { trackEvent } = useMarketplace();

  const [activeTab, setActiveTab] = useState<MarketplaceTab>(initialTab);
  const [destination, setDestination] = useState(initialDestination);
  const [travelDate, setTravelDate] = useState<Date | undefined>(undefined);
  const [adults, setAdults] = useState(2);
  const [children, setChildren] = useState(0);
  const [budgetMax, setBudgetMax] = useState('');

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

    navigate(`/explore?${qs.toString()}`);
  };

  return (
    <div className={cn('w-full max-w-5xl mx-auto', compact ? 'mt-2' : 'mt-6')}>
      {/* Tabbed Mode Bar + Flights Handoff */}
      <div className="flex items-center justify-between gap-2 pb-2 px-1">
        <div
          role="tablist"
          aria-label="Marketplace search categories"
          className="flex items-center justify-center sm:justify-start gap-2 overflow-x-auto no-scrollbar"
        >
          {SEARCH_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  'inline-flex items-center gap-2 px-4 py-2.5 rounded-t-xl sm:rounded-full text-xs sm:text-sm font-semibold transition-all whitespace-nowrap min-h-[42px] border',
                  active
                    ? 'bg-[#14362B] text-white border-[#14362B] shadow-md'
                    : 'bg-[#FAF7F2]/95 text-[#111827] border-[#E7E2D8] hover:bg-white'
                )}
              >
                <Icon className={cn('w-4 h-4', active ? 'text-[#F6B668]' : 'text-[#14362B]')} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => navigate('/planner?flights=true')}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold bg-white/95 hover:bg-white text-[#14362B] border border-[#E7E2D8] whitespace-nowrap min-h-[40px] shrink-0"
          title="Check DEL to SXR airfares"
        >
          <Plane className="w-3.5 h-3.5 text-[#9A4D06]" />
          <span>Flights</span>
        </button>
      </div>

      {/* Main White Search Surface */}
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-2xl border border-[#E7E2D8] shadow-[0_16px_40px_rgba(12,35,27,0.18)] p-3 sm:p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-center"
      >
        {/* Destination */}
        <div className="lg:col-span-3 flex items-center gap-3 px-3 py-2 rounded-xl bg-[#FAF7F2] border border-[#E7E2D8] focus-within:border-[#D9822B]">
          <MapPin className="w-4 h-4 text-[#D9822B] shrink-0" />
          <div className="min-w-0 flex-1 text-left">
            <label
              htmlFor="hero-destination-select"
              className="block text-[10px] font-bold uppercase tracking-wider text-[#6B7280]"
            >
              Destination
            </label>
            <select
              id="hero-destination-select"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              className="w-full bg-transparent text-sm font-semibold text-[#111827] focus:outline-none cursor-pointer"
            >
              {DESTINATIONS.map((d) => (
                <option key={d} value={d === 'All Destinations' ? '' : d}>
                  {d === 'All Destinations' ? 'Where do you want to go?' : d}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Travel Dates */}
        <div className="lg:col-span-3">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="w-full flex items-center gap-3 px-3 py-2 rounded-xl bg-[#FAF7F2] border border-[#E7E2D8] hover:border-[#D9822B] text-left transition-colors"
              >
                <CalendarIcon className="w-4 h-4 text-[#14362B] shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                    Travel dates
                  </span>
                  <span className="block text-sm font-semibold text-[#111827] truncate">
                    {travelDate ? format(travelDate, 'dd MMM yyyy') : 'Select dates'}
                  </span>
                </div>
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0 bg-white border-[#E7E2D8]" align="start">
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

        {/* Travellers */}
        <div className="lg:col-span-2">
          <Popover>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#FAF7F2] border border-[#E7E2D8] hover:border-[#D9822B] text-left transition-colors"
              >
                <Users className="w-4 h-4 text-[#14362B] shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-[#6B7280]">
                    Travellers
                  </span>
                  <span className="block text-sm font-semibold text-[#111827] truncate">
                    {adults}A{children > 0 ? `, ${children}C` : ', 0C'}
                  </span>
                </div>
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-4 bg-white border-[#E7E2D8] space-y-3" align="start">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#111827]">Adults</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease adults"
                    onClick={() => setAdults((v) => Math.max(1, v - 1))}
                    className="w-8 h-8 rounded-lg border border-[#E7E2D8] font-bold text-[#111827]"
                  >
                    -
                  </button>
                  <span className="w-5 text-center text-sm font-bold">{adults}</span>
                  <button
                    type="button"
                    aria-label="Increase adults"
                    onClick={() => setAdults((v) => Math.min(20, v + 1))}
                    className="w-8 h-8 rounded-lg border border-[#E7E2D8] font-bold text-[#111827]"
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-[#111827]">Children</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label="Decrease children"
                    onClick={() => setChildren((v) => Math.max(0, v - 1))}
                    className="w-8 h-8 rounded-lg border border-[#E7E2D8] font-bold text-[#111827]"
                  >
                    -
                  </button>
                  <span className="w-5 text-center text-sm font-bold">{children}</span>
                  <button
                    type="button"
                    aria-label="Increase children"
                    onClick={() => setChildren((v) => Math.min(10, v + 1))}
                    className="w-8 h-8 rounded-lg border border-[#E7E2D8] font-bold text-[#111827]"
                  >
                    +
                  </button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>

        {/* Budget */}
        <div className="lg:col-span-2 flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#FAF7F2] border border-[#E7E2D8] focus-within:border-[#D9822B]">
          <Wallet className="w-4 h-4 text-[#14362B] shrink-0" />
          <div className="min-w-0 flex-1 text-left">
            <label
              htmlFor="hero-budget-select"
              className="block text-[10px] font-bold uppercase tracking-wider text-[#6B7280]"
            >
              Budget
            </label>
            <select
              id="hero-budget-select"
              value={budgetMax}
              onChange={(e) => setBudgetMax(e.target.value)}
              className="w-full bg-transparent text-sm font-semibold text-[#111827] focus:outline-none cursor-pointer"
            >
              {BUDGET_OPTIONS.map((b) => (
                <option key={b.label} value={b.value}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Submit CTA */}
        <div className="sm:col-span-2 lg:col-span-2">
          <button
            type="submit"
            className="w-full h-12 px-4 rounded-xl bg-[#B45309] hover:bg-[#92400E] text-white text-sm font-bold flex items-center justify-center gap-1.5 shadow-md transition-colors whitespace-nowrap"
          >
            <span>Explore</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
};
