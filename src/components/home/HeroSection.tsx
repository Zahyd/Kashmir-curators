import { useState, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  MapPin,
  Calendar as CalendarIcon,
  Users,
  Loader2,
  Sparkles,
  Search,
  CheckCircle,
  ShieldCheck,
  Car,
  Navigation,
  Clock,
  Star,
  Bed,
  Plane,
  Bus,
  Luggage,
  MessageCircle,
  Headphones,
  Building2,
  ArrowRight,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { usePackages, useHotels, useCabs, useDestinations } from '@/hooks/useCMSData';
import { useLeadCapture } from '@/contexts/LeadCaptureContext';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useLandingPageContent } from '@/hooks/useLandingPageContent';

const CORE_KASHMIR_DESTINATIONS = [
  'Srinagar',
  'Gulmarg',
  'Pahalgam',
  'Sonamarg',
  'Doodhpathri',
  'Gurez Valley',
];

const CAB_LOCATIONS = [
  'Srinagar Airport (SXR)',
  'Dal Lake Ghats, Srinagar',
  'Lal Chowk, Srinagar',
  'Gulmarg Gondola Resort, Gulmarg',
  'Pahalgam Main Market, Pahalgam',
  'Thajiwas Glacier, Sonamarg',
  'Doodhpathri Meadows',
  'Yousmarg Alpine Valley',
];

const ORIGIN_AIRPORTS = [
  { label: 'New Delhi (DEL)', value: 'DEL' },
  { label: 'Mumbai (BOM)', value: 'BOM' },
  { label: 'Bengaluru (BLR)', value: 'BLR' },
  { label: 'Hyderabad (HYD)', value: 'HYD' },
  { label: 'Chennai (MAA)', value: 'MAA' },
  { label: 'Kolkata (CCU)', value: 'CCU' },
  { label: 'Amritsar (ATQ)', value: 'ATQ' },
];

const SEARCH_TABS = [
  { id: 'packages', label: 'Luxury Packages', icon: Luggage },
  { id: 'hotels', label: 'Stays & Houseboats', icon: Bed },
  { id: 'cabs', label: '4x4 Snow Fleet', icon: Car },
  { id: 'flights', label: 'Flights', icon: Plane },
  { id: 'bus', label: 'Luxury Coaches', icon: Bus },
] as const;

type SearchTabId = (typeof SEARCH_TABS)[number]['id'];

interface SelectOption {
  label: string;
  value: string;
}

function HeroSelectField({
  icon: Icon,
  label,
  value,
  placeholder,
  options,
  onValueChange,
  flexClass = 'flex-1',
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  placeholder: string;
  options: SelectOption[];
  onValueChange: (val: string) => void;
  flexClass?: string;
}) {
  return (
    <div className={cn(flexClass, 'rounded-[1.5rem] md:rounded-full hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-all')}>
      <div className="px-6 py-3.5 md:py-3 flex items-center gap-4">
        <div className="w-10 h-10 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
          <Icon className="w-4 h-4" />
        </div>
        <div className="flex-1 text-left min-w-0">
          <span className="block text-[9px] font-black uppercase tracking-widest text-[#4A5568] dark:text-white/50 mb-0.5">
            {label}
          </span>
          <Select value={value} onValueChange={onValueChange}>
            <SelectTrigger className="h-auto p-0 border-none bg-transparent text-[#111439] dark:text-white font-bold focus:ring-0 text-sm md:text-base [&>svg]:hidden w-full text-left truncate">
              <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent className="bg-white dark:bg-[#0F141C] border-slate-200 dark:border-white/10 text-[#111439] dark:text-white rounded-2xl p-1.5 shadow-2xl z-50">
              {options.map((opt) => (
                <SelectItem key={opt.value} value={opt.value} className="rounded-xl cursor-pointer py-2.5 px-4">
                  {opt.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}

function HeroDateField({
  icon: Icon = CalendarIcon,
  label,
  selectedDate,
  onSelectDate,
}: {
  icon?: LucideIcon;
  label: string;
  selectedDate: Date | undefined;
  onSelectDate: (date: Date | undefined) => void;
}) {
  return (
    <div className="flex-1 rounded-[1.5rem] md:rounded-full hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-all">
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" className="w-full text-left outline-none">
            <div className="px-6 py-3.5 md:py-3 flex items-center gap-4">
              <div className="w-10 h-10 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                <Icon className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <span className="block text-[9px] font-black uppercase tracking-widest text-[#4A5568] dark:text-white/50 mb-0.5">
                  {label}
                </span>
                <span
                  className={cn(
                    'block text-sm md:text-base font-bold truncate leading-tight',
                    selectedDate ? 'text-[#111439] dark:text-white' : 'text-slate-400 dark:text-white/40'
                  )}
                >
                  {selectedDate ? format(selectedDate, 'dd MMM yyyy') : 'Select date'}
                </span>
              </div>
            </div>
          </button>
        </PopoverTrigger>
        <PopoverContent
          className="w-auto p-0 bg-white dark:bg-[#0F141C] border-slate-200 dark:border-white/10 rounded-2xl shadow-2xl z-50"
          align="start"
          sideOffset={8}
        >
          <Calendar
            mode="single"
            selected={selectedDate}
            onSelect={onSelectDate}
            disabled={(date) => date < new Date(new Date().setHours(0, 0, 0, 0))}
            initialFocus
            className="rounded-2xl"
          />
        </PopoverContent>
      </Popover>
    </div>
  );
}

const Divider = () => <div className="hidden md:block w-[1px] h-8 bg-slate-200 dark:bg-white/10 self-center mx-1" />;

export default function HeroSection() {
  const navigate = useNavigate();
  const { openLeadModal, openCallbackModal, openWhatsAppLead } = useLeadCapture();
  const { formatPrice } = useCurrency();
  const { hero, liveSummary } = useLandingPageContent();

  const { data: cmsDestinations = [] } = useDestinations();
  const { data: packages = [] } = usePackages();
  const { data: hotels = [] } = useHotels();
  const { data: cabs = [] } = useCabs();

  const [isSearching, setIsSearching] = useState(false);
  const [searchTab, setSearchTab] = useState<SearchTabId>('packages');

  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [searchData, setSearchData] = useState({ destination: '', dates: '', travelers: '2' });

  const [selectedHotelDate, setSelectedHotelDate] = useState<Date | undefined>(undefined);
  const [hotelData, setHotelData] = useState({ destination: '', checkIn: '', guests: '2' });

  const [selectedCabDate, setSelectedCabDate] = useState<Date | undefined>(undefined);
  const [cabData, setCabData] = useState({ pickup: '', drop: '', date: '' });

  const [selectedFlightDate, setSelectedFlightDate] = useState<Date | undefined>(undefined);
  const [flightData, setFlightData] = useState({ origin: 'DEL', dates: '', travelers: '2' });

  const [selectedBusDate, setSelectedBusDate] = useState<Date | undefined>(undefined);
  const [busData, setBusData] = useState({ pickup: 'Srinagar Airport (SXR)', date: '', passengers: '12' });

  const destinationOptions = useMemo<SelectOption[]>(() => {
    const merged = new Set<string>(CORE_KASHMIR_DESTINATIONS);
    if (Array.isArray(cmsDestinations)) {
      cmsDestinations.forEach((d) => {
        if (d && typeof d === 'string') merged.add(d);
      });
    }
    return Array.from(merged).map((name) => ({ label: name, value: name }));
  }, [cmsDestinations]);

  // Real-time inventory indicator based on active search tab & selected destination
  const liveMatchSummary = useMemo(() => {
    if (searchTab === 'packages') {
      const count = searchData.destination
        ? packages.filter((p) => p.destination?.toLowerCase().includes(searchData.destination.toLowerCase())).length
        : packages.length || liveSummary?.packagesCount || 0;
      const floor = liveSummary?.minPackagePrice ?? 24500;
      return `${count} verified collection${count === 1 ? '' : 's'} ready • From ${formatPrice(floor)} / couple`;
    }
    if (searchTab === 'hotels') {
      const count = hotelData.destination
        ? hotels.filter((h) => h.location?.toLowerCase().includes(hotelData.destination.toLowerCase())).length
        : hotels.length || liveSummary?.hotelsCount || 0;
      const floor = liveSummary?.minHotelPrice ?? 4500;
      return `${count} audited hotel & houseboat stay${count === 1 ? '' : 's'} • From ${formatPrice(floor)} / night`;
    }
    if (searchTab === 'cabs') {
      const count = cabs.length || liveSummary?.cabsCount || 0;
      const floor = liveSummary?.minCabPerKm ?? 14;
      return `${count} snow-certified 4x4 & chauffeur vehicle${count === 1 ? '' : 's'} • From ${formatPrice(floor)}/km`;
    }
    if (searchTab === 'flights') {
      return `Live ${flightData.origin} → SXR fare & flight schedule check via /planner`;
    }
    const coachCount = cabs.filter((c) => Number(c.capacity) >= 8).length || cabs.length;
    return `${coachCount} group Urbania & Tempo coach fleet option${coachCount === 1 ? '' : 's'} ready`;
  }, [searchTab, searchData.destination, hotelData.destination, flightData.origin, packages, hotels, cabs, liveSummary, formatPrice]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();

    if (searchTab === 'packages') {
      if (!searchData.destination) {
        toast.error('Select your destination');
        return;
      }
      setIsSearching(true);
      const params = new URLSearchParams({ destination: searchData.destination, travelers: searchData.travelers });
      if (searchData.dates) params.set('date', searchData.dates);
      navigate(`/packages?${params.toString()}`);
    } else if (searchTab === 'hotels') {
      if (!hotelData.destination) {
        toast.error('Select your destination');
        return;
      }
      setIsSearching(true);
      const params = new URLSearchParams({ destination: hotelData.destination, guests: hotelData.guests });
      if (hotelData.checkIn) params.set('checkIn', hotelData.checkIn);
      navigate(`/hotels?${params.toString()}`);
    } else if (searchTab === 'cabs') {
      if (!cabData.pickup) {
        toast.error('Enter pickup location');
        return;
      }
      setIsSearching(true);
      const params = new URLSearchParams({ pickup: cabData.pickup });
      if (cabData.drop) params.set('drop', cabData.drop);
      if (cabData.date) params.set('date', cabData.date);
      navigate(`/cabs?${params.toString()}`);
    } else if (searchTab === 'flights') {
      setIsSearching(true);
      const params = new URLSearchParams({
        flights: 'true',
        origin: flightData.origin,
        travelers: flightData.travelers,
      });
      if (flightData.dates) params.set('date', flightData.dates);
      navigate(`/planner?${params.toString()}`);
    } else if (searchTab === 'bus') {
      if (!busData.pickup) {
        toast.error('Select pickup point');
        return;
      }
      setIsSearching(true);
      const params = new URLSearchParams({
        tripType: 'local',
        pickup: busData.pickup,
        capacity: busData.passengers,
      });
      if (busData.date) params.set('date', busData.date);
      navigate(`/cabs?${params.toString()}`);
    }

    setIsSearching(false);
  };

  const renderStyledTitle = (title: string) => {
    const words = title.trim().split(' ');
    if (words.length <= 1) return title;
    const lastWord = words.pop();
    const rest = words.join(' ');
    return (
      <>
        {rest} <br className="hidden md:block" />
        <span className="text-transparent bg-clip-text bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 dark:from-amber-400 dark:via-yellow-300 dark:to-amber-500">
          {lastWord}
        </span>
      </>
    );
  };

  return (
    <section className="relative min-h-[92vh] flex items-center justify-center overflow-hidden bg-[#F8F8F9] dark:bg-[#05080a] pt-28 pb-20 transition-colors">
      {/* Daylight Stripe Aurora Gradient Mesh & Obsidian Night Glow */}
      <div className="absolute inset-0 z-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-32 -left-40 w-[680px] h-[680px] rounded-full bg-gradient-to-br from-[#FFB800]/28 to-amber-400/10 dark:from-amber-500/15 dark:to-transparent blur-[130px]" />
        <div className="absolute top-10 right-0 w-[720px] h-[620px] rounded-full bg-gradient-to-br from-[#00D4FF]/25 via-blue-500/15 to-transparent dark:from-emerald-500/10 dark:via-sky-500/10 blur-[140px]" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[850px] h-[550px] rounded-full bg-gradient-to-tr from-[#7928CA]/15 via-[#FF6584]/15 to-transparent dark:from-amber-400/5 dark:via-transparent blur-[150px]" />

        <div
          className="absolute inset-0 bg-cover bg-bottom bg-no-repeat opacity-[0.05] dark:opacity-[0.14] mix-blend-multiply dark:mix-blend-luminosity"
          style={{ backgroundImage: `url(${hero.imageUrl})` }}
        />
        <div
          className="absolute inset-0 opacity-[0.03] dark:opacity-[0.06]"
          style={{ backgroundImage: 'radial-gradient(currentColor 1px, transparent 1px)', backgroundSize: '36px 36px' }}
        />
      </div>

      <div className="relative z-10 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-10 pb-8 sm:pt-14 sm:pb-12">
        <div className="flex flex-col items-center text-center">
          {/* Elite Signature Eyebrow Badge */}
          <div className="inline-flex items-center gap-3 px-6 py-2.5 rounded-full bg-white/90 dark:bg-white/[0.06] border border-slate-200/90 dark:border-white/10 shadow-sm mb-8 animate-fade-up cursor-default">
            <Sparkles className="w-4 h-4 text-amber-500 animate-pulse" />
            <span className="text-[10px] font-black uppercase tracking-[0.25em] text-[#111439] dark:text-white">
              {hero.badgeText}
            </span>
          </div>

          {/* Editorial Headline */}
          <div className="max-w-5xl mb-8 space-y-4">
            <h1
              className="font-display text-3xl sm:text-5xl md:text-7xl lg:text-[5.5rem] font-black text-[#111439] dark:text-white leading-[1.03] tracking-tight animate-fade-up"
              style={{ animationDelay: '80ms' }}
            >
              {renderStyledTitle(hero.title)}
            </h1>
            <p
              className="text-base sm:text-lg md:text-xl text-[#4A5568] dark:text-white/65 font-medium max-w-2xl mx-auto leading-relaxed animate-fade-up"
              style={{ animationDelay: '150ms' }}
            >
              {hero.subtitle}
            </p>
          </div>

          {/* Single-Focus Primary Action Strip */}
          <div
            className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-2.5 sm:gap-4 mb-9 w-full max-w-xl sm:max-w-none px-2 animate-fade-up"
            style={{ animationDelay: '220ms' }}
          >
            <Button
              onClick={() => openLeadModal({ sourceCta: 'BUILD_ITINERARY', intent: 'Bespoke Itinerary' })}
              className="w-full sm:w-auto h-12 sm:h-13 px-7 rounded-full bg-[#111439] hover:bg-[#1a205a] dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-black font-black text-xs uppercase tracking-widest shadow-xl shadow-[#111439]/20 hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2.5"
            >
              <Sparkles className="w-4 h-4 text-amber-400 dark:text-black" />
              <span>{hero.ctaText || 'Build My Itinerary'}</span>
            </Button>

            <Button
              onClick={() => navigate('/planner')}
              variant="outline"
              className="w-full sm:w-auto h-12 sm:h-13 px-6 rounded-full border-slate-300 dark:border-white/20 bg-white/85 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-[#111439] dark:text-white font-black text-xs uppercase tracking-widest shadow-sm hover:scale-105 active:scale-95 transition-all flex items-center justify-center gap-2"
            >
              <span>AI Trip Planner</span>
              <ArrowRight className="w-3.5 h-3.5 text-amber-500" />
            </Button>

            <div className="flex items-center gap-2 w-full sm:w-auto justify-center">
              <Button
                onClick={() => openCallbackModal({ sourceCta: 'HERO_EXPERT' })}
                variant="ghost"
                className="flex-1 sm:flex-initial h-11 sm:h-13 px-4 sm:px-5 rounded-full text-[#111439] dark:text-white hover:bg-white/80 dark:hover:bg-white/10 font-bold text-[11px] uppercase tracking-widest flex items-center justify-center gap-2 transition-all"
              >
                <Headphones className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <span>Talk to Expert</span>
              </Button>

              <button
                type="button"
                onClick={() => openWhatsAppLead({ intent: 'General Curation' })}
                className="flex-1 sm:flex-initial h-11 sm:h-13 px-4 rounded-full bg-[#25D366]/10 hover:bg-[#25D366]/20 border border-[#25D366]/30 text-emerald-700 dark:text-emerald-400 font-bold text-[11px] uppercase tracking-widest flex items-center justify-center gap-2 transition-all"
              >
                <MessageCircle className="w-4 h-4 text-[#25D366]" />
                <span>WhatsApp</span>
              </button>
            </div>
          </div>

          {/* Command Search Module */}
          <div className="w-full max-w-5xl animate-fade-up" style={{ animationDelay: '280ms' }}>
            <div className="inline-flex p-1.5 rounded-full bg-slate-100/90 dark:bg-white/[0.07] backdrop-blur-md border border-slate-200/80 dark:border-white/10 shadow-inner mb-5 overflow-x-auto max-w-full no-scrollbar">
              <div className="flex items-center gap-1">
                {SEARCH_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = searchTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSearchTab(tab.id)}
                      className={cn(
                        'flex items-center gap-2 px-4 sm:px-5 py-2.5 rounded-full text-xs font-bold tracking-wide transition-all duration-300 whitespace-nowrap',
                        isActive
                          ? 'bg-white dark:bg-amber-400 text-[#111439] dark:text-black shadow-md shadow-slate-900/10 scale-[1.02]'
                          : 'text-slate-600 dark:text-white/70 hover:text-slate-900 dark:hover:text-white hover:bg-white/50 dark:hover:bg-white/5'
                      )}
                    >
                      <Icon className={cn('w-3.5 h-3.5', isActive ? 'text-amber-600 dark:text-black' : 'text-amber-500')} />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleSearch}
              className="bg-white/95 dark:bg-[#0a0f14]/95 backdrop-blur-2xl border border-slate-200/90 dark:border-white/10 rounded-[2rem] md:rounded-full p-2.5 md:p-3.5 shadow-2xl shadow-slate-900/8 flex flex-col md:flex-row gap-2 md:gap-0 relative group transition-all duration-500 hover:border-slate-300 dark:hover:border-white/20"
            >
              {searchTab === 'packages' && (
                <div className="flex-1 flex flex-col md:flex-row gap-2 md:gap-0">
                  <HeroSelectField
                    icon={MapPin}
                    label="Where to?"
                    flexClass="flex-1 md:flex-[1.2]"
                    value={searchData.destination}
                    placeholder="Srinagar, Gulmarg, Doodhpathri..."
                    options={destinationOptions}
                    onValueChange={(value) => setSearchData((prev) => ({ ...prev, destination: value }))}
                  />
                  <Divider />
                  <HeroDateField
                    label="When"
                    selectedDate={selectedDate}
                    onSelectDate={(date) => {
                      setSelectedDate(date);
                      setSearchData((prev) => ({ ...prev, dates: date ? format(date, 'yyyy-MM-dd') : '' }));
                    }}
                  />
                  <Divider />
                  <HeroSelectField
                    icon={Users}
                    label="Travelers"
                    flexClass="flex-1 md:flex-[0.9]"
                    value={searchData.travelers}
                    placeholder="Add guests"
                    options={['1', '2', '4', '6', '8', '10+'].map((n) => ({
                      label: `${n} ${n === '1' ? 'Guest' : 'Guests'}`,
                      value: n,
                    }))}
                    onValueChange={(value) => setSearchData((prev) => ({ ...prev, travelers: value }))}
                  />
                </div>
              )}

              {searchTab === 'hotels' && (
                <div className="flex-1 flex flex-col md:flex-row gap-2 md:gap-0 animate-in fade-in slide-in-from-left-4 duration-300">
                  <HeroSelectField
                    icon={MapPin}
                    label="Destination Area"
                    flexClass="flex-1 md:flex-[1.2]"
                    value={hotelData.destination}
                    placeholder="Where to stay?"
                    options={destinationOptions}
                    onValueChange={(value) => setHotelData((prev) => ({ ...prev, destination: value }))}
                  />
                  <Divider />
                  <HeroDateField
                    label="Check-In"
                    selectedDate={selectedHotelDate}
                    onSelectDate={(date) => {
                      setSelectedHotelDate(date);
                      setHotelData((prev) => ({ ...prev, checkIn: date ? format(date, 'yyyy-MM-dd') : '' }));
                    }}
                  />
                  <Divider />
                  <HeroSelectField
                    icon={Users}
                    label="Guests"
                    flexClass="flex-1 md:flex-[0.9]"
                    value={hotelData.guests}
                    placeholder="Add guests"
                    options={['1', '2', '3', '4', '5', '6+'].map((n) => ({
                      label: `${n} ${n === '1' ? 'Guest' : 'Guests'}`,
                      value: n,
                    }))}
                    onValueChange={(value) => setHotelData((prev) => ({ ...prev, guests: value }))}
                  />
                </div>
              )}

              {searchTab === 'cabs' && (
                <div className="flex-1 flex flex-col md:flex-row gap-2 md:gap-0 animate-in fade-in slide-in-from-left-4 duration-300">
                  <HeroSelectField
                    icon={Navigation}
                    label="Pickup Point"
                    flexClass="flex-1 md:flex-[1.2]"
                    value={cabData.pickup}
                    placeholder="Pickup location"
                    options={CAB_LOCATIONS.map((loc) => ({ label: loc, value: loc }))}
                    onValueChange={(value) => setCabData((prev) => ({ ...prev, pickup: value }))}
                  />
                  <Divider />
                  <HeroSelectField
                    icon={MapPin}
                    label="Drop Point"
                    flexClass="flex-1 md:flex-[1.2]"
                    value={cabData.drop}
                    placeholder="Where to drop?"
                    options={CAB_LOCATIONS.map((loc) => ({ label: loc, value: loc }))}
                    onValueChange={(value) => setCabData((prev) => ({ ...prev, drop: value }))}
                  />
                  <Divider />
                  <HeroDateField
                    icon={Clock}
                    label="Date"
                    selectedDate={selectedCabDate}
                    onSelectDate={(date) => {
                      setSelectedCabDate(date);
                      setCabData((prev) => ({ ...prev, date: date ? format(date, 'yyyy-MM-dd') : '' }));
                    }}
                  />
                </div>
              )}

              {searchTab === 'flights' && (
                <div className="flex-1 flex flex-col md:flex-row gap-2 md:gap-0 animate-in fade-in slide-in-from-left-4 duration-300">
                  <HeroSelectField
                    icon={MapPin}
                    label="Flying From"
                    flexClass="flex-1 md:flex-[1.2]"
                    value={flightData.origin}
                    placeholder="Origin airport"
                    options={ORIGIN_AIRPORTS}
                    onValueChange={(value) => setFlightData((prev) => ({ ...prev, origin: value }))}
                  />
                  <Divider />
                  <div className="flex-1 rounded-[1.5rem] md:rounded-full hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-all">
                    <div className="px-6 py-3.5 md:py-3 flex items-center gap-4">
                      <div className="w-10 h-10 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                        <Plane className="w-4 h-4" />
                      </div>
                      <div className="flex-1 text-left min-w-0">
                        <span className="block text-[9px] font-black uppercase tracking-widest text-[#4A5568] dark:text-white/50 mb-0.5">
                          Flying To
                        </span>
                        <span className="block text-sm md:text-base font-bold text-[#111439] dark:text-white leading-tight">
                          Srinagar (SXR)
                        </span>
                      </div>
                    </div>
                  </div>
                  <Divider />
                  <HeroDateField
                    label="Departure Date"
                    selectedDate={selectedFlightDate}
                    onSelectDate={(date) => {
                      setSelectedFlightDate(date);
                      setFlightData((prev) => ({ ...prev, dates: date ? format(date, 'yyyy-MM-dd') : '' }));
                    }}
                  />
                </div>
              )}

              {searchTab === 'bus' && (
                <div className="flex-1 flex flex-col md:flex-row gap-2 md:gap-0 animate-in fade-in slide-in-from-left-4 duration-300">
                  <HeroSelectField
                    icon={Navigation}
                    label="Pickup Location"
                    flexClass="flex-1 md:flex-[1.2]"
                    value={busData.pickup}
                    placeholder="Pickup location"
                    options={CAB_LOCATIONS.slice(0, 5).map((loc) => ({ label: loc, value: loc }))}
                    onValueChange={(value) => setBusData((prev) => ({ ...prev, pickup: value }))}
                  />
                  <Divider />
                  <HeroDateField
                    label="Travel Date"
                    selectedDate={selectedBusDate}
                    onSelectDate={(date) => {
                      setSelectedBusDate(date);
                      setBusData((prev) => ({ ...prev, date: date ? format(date, 'yyyy-MM-dd') : '' }));
                    }}
                  />
                  <Divider />
                  <HeroSelectField
                    icon={Users}
                    label="Capacity"
                    flexClass="flex-1 md:flex-[0.9]"
                    value={busData.passengers}
                    placeholder="Passengers"
                    options={[
                      { label: '9-Seater (Urbania)', value: '10' },
                      { label: '12-Seater (Tempo)', value: '12' },
                      { label: '17-Seater Coach', value: '17' },
                      { label: '26-Seater Mini-Bus', value: '26' },
                    ]}
                    onValueChange={(value) => setBusData((prev) => ({ ...prev, passengers: value }))}
                  />
                </div>
              )}

              <div className="p-1 md:p-0 flex items-center">
                <Button
                  type="submit"
                  disabled={isSearching}
                  className="w-full md:w-auto h-13 md:h-14 md:px-8 rounded-[1.5rem] md:rounded-full bg-[#111439] hover:bg-[#1c225a] dark:bg-amber-400 dark:hover:bg-amber-300 text-white dark:text-black font-black text-xs uppercase tracking-[0.2em] shadow-xl shadow-[#111439]/20 hover:scale-[1.03] active:scale-95 transition-all duration-300 flex items-center justify-center gap-2.5"
                >
                  {isSearching ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <>
                      <Search className="w-4 h-4" />
                      <span>Search</span>
                    </>
                  )}
                </Button>
              </div>
            </form>

            {/* Live Inventory Match Indicator */}
            <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs">
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-white/85 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/10 shadow-sm font-semibold text-slate-600 dark:text-white/75">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>{liveMatchSummary}</span>
              </div>
            </div>
          </div>

          {/* Unified Ground Operations & B2B Gateway Ribbon */}
          <div
            className="w-full max-w-4xl mt-10 px-5 sm:px-6 py-3.5 rounded-3xl sm:rounded-full bg-white/90 dark:bg-[#0a0f14]/90 border border-slate-200/90 dark:border-white/10 shadow-lg shadow-slate-900/5 backdrop-blur-xl flex flex-wrap items-center justify-around gap-3 sm:gap-4 text-xs font-semibold animate-fade-up"
            style={{ animationDelay: '350ms' }}
          >
            <Link to="/travel-status" className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-[11px] tracking-wide hover:underline">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
              </span>
              <span>Live Ground Radar Active</span>
            </Link>

            <div className="h-4 w-[1px] bg-slate-200 dark:bg-white/10 hidden sm:block" />

            <div className="flex items-center gap-1.5 text-slate-700 dark:text-white/80 font-bold text-[11px]">
              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
              <span>{(liveSummary?.averageRating ?? 4.95).toFixed(2)}★ Verified Rating</span>
            </div>

            <div className="h-4 w-[1px] bg-slate-200 dark:bg-white/10 hidden sm:block" />

            <div className="flex items-center gap-1.5 text-slate-700 dark:text-white/80 font-bold text-[11px]">
              <CheckCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>J&amp;K Tourism Approved</span>
            </div>

            <div className="h-4 w-[1px] bg-slate-200 dark:bg-white/10 hidden sm:block" />

            <Link
              to="/agent/landing"
              className="flex items-center gap-1.5 text-[#111439] dark:text-amber-400 font-bold text-[11px] hover:underline"
            >
              <Building2 className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
              <span>B2B Agency CRM →</span>
            </Link>
          </div>

          {/* Floating High-Fidelity Live Stats */}
          <div
            className="grid grid-cols-3 gap-3 sm:gap-6 md:gap-12 mt-10 md:mt-14 w-full max-w-4xl px-2 animate-fade-up"
            style={{ animationDelay: '400ms' }}
          >
            {hero.stats.map((stat) => (
              <div key={stat.label} className="text-center group cursor-default">
                <div className="font-display text-2xl sm:text-3xl md:text-4xl font-black text-[#111439] dark:text-white mb-1 md:mb-1.5 tracking-tight group-hover:text-amber-500 transition-colors duration-500 tabular-nums">
                  {stat.value}
                </div>
                <div className="text-[8px] sm:text-[9px] md:text-[10px] font-black uppercase tracking-[0.15em] sm:tracking-[0.28em] text-[#4A5568] dark:text-white/60 leading-tight">
                  {stat.label}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Scroll Indicator */}
      <div className="hidden md:flex absolute bottom-5 left-1/2 -translate-x-1/2 flex-col items-center gap-2 opacity-60 hover:opacity-100 transition-opacity duration-500">
        <span className="text-[9px] font-black uppercase tracking-[0.35em] text-[#4A5568] dark:text-white/50">Explore</span>
        <div className="w-[1.5px] h-10 bg-gradient-to-b from-[#111439] dark:from-amber-400 to-transparent" />
      </div>
    </section>
  );
}
