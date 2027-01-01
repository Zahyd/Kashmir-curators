import { useState, useMemo, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { 
  Star, MapPin, Search, Wifi, UtensilsCrossed, Dumbbell, Sparkles, 
  Calendar as CalendarIcon, Users, X, ArrowRight,
  Phone, MessageCircle, Eye, Waves, Mountain,
  RefreshCw, SlidersHorizontal, Compass, Check, Heart, Map as MapIcon, LayoutGrid, Minus, Plus, ShoppingBag
} from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import FloatingActions from '@/components/layout/FloatingActions';
import { ResilientImage, DateRangePicker, MapExplorer } from '@/components/dds';
import ReviewSection from '@/components/reviews/ReviewSection';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { useCart } from '@/contexts/CartContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from '@/components/ui/sheet';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { useHotels, useLocations, CMSHotel } from '@/hooks/useCMSData';
import { TripRequestWizard, type TripDraft } from '@/components/marketplace/TripRequestWizard';
import { dateKey,todayInMarket } from '@/lib/storefront';
import { useAuth } from '@/contexts/AuthContext';
import { useLeadCapture } from '@/contexts/LeadCaptureContext';
import { cn } from '@/lib/utils';
import { io } from 'socket.io-client';
import { API_BASE_URL, SOCKET_URL, DEFAULT_SOCKET_OPTIONS } from '@/lib/api';

const amenityIcons: Record<string, any> = {
  WiFi: Wifi,
  Restaurant: UtensilsCrossed,
  Gym: Dumbbell,
  Spa: Sparkles,
  Houseboat: Waves,
  Mountain: Mountain,
  Heating: Sparkles,
};

const getHotelCategory = (hotel: CMSHotel) => {
  const text = `${hotel.name} ${hotel.description || ''} ${hotel.location || ''}`.toLowerCase();
  if (text.includes('houseboat') || text.includes('lake') || text.includes('nigeen') || text.includes('dal')) {
    return { label: 'Cedar Houseboat', icon: '🌊', type: 'houseboat' };
  }
  if (text.includes('ski') || text.includes('gulmarg') || text.includes('gondola') || text.includes('snow') || text.includes('chalet')) {
    return { label: 'Alpine Ski Chalet', icon: '🏔️', type: 'chalet' };
  }
  if (text.includes('cottage') || text.includes('pine') || text.includes('pahalgam') || text.includes('lidder')) {
    return { label: 'Pine River Cottage', icon: '🌲', type: 'cottage' };
  }
  if (hotel.starRating >= 5) {
    return { label: 'Palatial 5-Star', icon: '👑', type: 'palatial' };
  }
  return { label: 'Boutique Estate', icon: '🏡', type: 'boutique' };
};

export default function Hotels() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { user } = useAuth();
  const [draft,setDraft] = useState<TripDraft | null>(null);
  const { openLeadModal, openCallbackModal, openWhatsAppLead } = useLeadCapture();
  const { data: hotels = [], isLoading, isError: hotelsError, refetch: refetchHotels } = useHotels();
  const { data: locations = [] } = useLocations();

  const [whatsappNudgePhone, setWhatsappNudgePhone] = useState('');
  const [isSubmittingNudge, setIsSubmittingNudge] = useState(false);

  const handleNudgeSubscription = async () => {
    if (!whatsappNudgePhone.trim()) {
      toast.error('Please enter your WhatsApp number.');
      return;
    }
    try {
      setIsSubmittingNudge(true);
      const res = await fetch(`${API_BASE_URL}/inquiries/track-search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerPhone: whatsappNudgePhone,
          customerName: (user as any)?.name || 'Valued Traveler',
          customerEmail: (user as any)?.email,
          searchType: 'HOTEL',
          searchedEntity: filters.search || (filters.location ? `${filters.location} Stays` : 'Kashmir Luxury Stays'),
          destination: filters.location || 'Kashmir Valley',
          checkIn: bookingData.checkIn || undefined,
          checkOut: bookingData.checkOut || undefined,
          delaySeconds: 1800 // 30 minutes
        })
      });
      if (res.ok) {
        toast.success('Request received. Our reservations desk will follow up with availability and rates on WhatsApp.');
        setWhatsappNudgePhone('');
      } else {
        toast.error('Could not activate concierge alerts.');
      }
    } catch (err) {
      toast.error('Failed to connect to AI concierge.');
    } finally {
      setIsSubmittingNudge(false);
    }
  };

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedAmenities, setSelectedAmenities] = useState<string[]>([]);
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list');
  const [previewHotel, setPreviewHotel] = useState<CMSHotel | null>(null);
  const { addItem } = useCart();
  const [bookingHotel, setBookingHotel] = useState<CMSHotel | null>(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const { isInWishlist, toggleWishlist } = useMarketplace();

  const [filters, setFilters] = useState({
    location: searchParams.get('destination') || searchParams.get('location') || '',
    search: '',
    priceRange: [0, 100000] as [number, number],
    starRating: '',
    sortBy: 'recommended',
  });

  const [bookingData, setBookingData] = useState({
    checkIn: searchParams.get('checkIn') || '',
    checkOut: searchParams.get('checkOut') || '',
    guests: String(Number(searchParams.get('adults') || 2) + Number(searchParams.get('children') || 0)),
    rooms:Number(searchParams.get('rooms') || 1),
    roomType: '',
    specialRequests: '',
  });

  useEffect(() => {
    const selected = hotels.find(h => h.id === searchParams.get('highlight'));
    if (selected) setPreviewHotel(selected);
  }, [hotels,searchParams]);

  useEffect(() => {
    const loc = searchParams.get('destination') || searchParams.get('location');
    const guests = searchParams.get('guests');
    if (loc) {
      setFilters(prev => ({ ...prev, location: loc }));
    }
    if (guests) {
      setBookingData(prev => ({ ...prev, guests }));
    }
  }, [searchParams]);

  const parseDateString = (dateStr: string) => {
    if (!dateStr) return undefined;
    const [year, month, day] = dateStr.split('-').map(Number);
    return new Date(year, month - 1, day);
  };

  const formatDateToString = (date: Date | undefined) => {
    if (!date) return '';
    return format(date, "yyyy-MM-dd");
  };

  const formatDisplayDate = (dateStr: string) => {
    if (!dateStr) return "Select Date";
    const date = parseDateString(dateStr);
    return date ? format(date, "dd MMM yyyy") : "Select Date";
  };

  // Dynamic Hotels Hero states
  const [heroTitle, setHeroTitle] = useState('Heritage retreats & private estates');
  const [heroSubtitle, setHeroSubtitle] = useState('Cedar houseboats on Nigeen Lake, alpine chalets in Gulmarg, riverside cottages in Pahalgam, and verified village stays across North Kashmir.');
  const [heroImage, setHeroImage] = useState('/images/kashmir/houseboats-1280.webp');

  useEffect(() => {
    const fetchHeroContent = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/site-content`);
        if (res.ok) {
          const data = await res.json();
          if (data.hotelsHero) {
            if (data.hotelsHero.title) setHeroTitle(data.hotelsHero.title);
            if (data.hotelsHero.subtitle) setHeroSubtitle(data.hotelsHero.subtitle);
            if (data.hotelsHero.image_url) setHeroImage(data.hotelsHero.image_url);
          }
        }
      } catch (err) {
        console.error('Failed to load real-time hotels hero data:', err);
      }
    };
    fetchHeroContent();

    const socket = io(SOCKET_URL, DEFAULT_SOCKET_OPTIONS);
    socket.on('site-content-updated', (payload) => {
      if (payload.sectionKey === 'hotelsHero' && payload.data) {
        if (payload.data.title) setHeroTitle(payload.data.title);
        if (payload.data.subtitle) setHeroSubtitle(payload.data.subtitle);
        if (payload.data.image_url) setHeroImage(payload.data.image_url);
      }
    });

    return () => {
      socket.disconnect();
    };
  }, []);

  const availableAmenities = useMemo(() => {
    const counts = new Map<string, number>();
    for (const h of hotels) {
      for (const am of h.amenities || []) {
        const clean = am.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([name]) => name);
  }, [hotels]);

  const countsByDestination = useMemo(() => {
    const map: Record<string, number> = {};
    for (const h of hotels) {
      const loc = h.location?.trim();
      if (!loc) continue;
      map[loc] = (map[loc] || 0) + 1;
    }
    return map;
  }, [hotels]);

  const filteredHotels = useMemo(() => {
    if (!hotels) return [];

    return hotels.filter(hotel => {
      if (filters.location && filters.location !== 'all' && !hotel.location.toLowerCase().includes(filters.location.toLowerCase()) && !hotel.name.toLowerCase().includes(filters.location.toLowerCase())) return false;
      if (filters.search && !hotel.name.toLowerCase().includes(filters.search.toLowerCase()) && !hotel.location.toLowerCase().includes(filters.search.toLowerCase())) return false;
      
      const price = hotel.pricePerNight || 0;
      if (price > 0 && (price < filters.priceRange[0] || price > filters.priceRange[1])) return false;
      
      if (filters.starRating && filters.starRating !== 'any' && hotel.starRating < parseInt(filters.starRating)) return false;

      if (selectedCategory !== 'all') {
        const cat = getHotelCategory(hotel);
        if (cat.type !== selectedCategory) return false;
      }

      if (selectedAmenities.length > 0) {
        const hotelAms = new Set((hotel.amenities || []).map((a) => a.toLowerCase().trim()));
        if (!selectedAmenities.every((req) => hotelAms.has(req.toLowerCase().trim()))) return false;
      }

      return true;
    }).sort((a, b) => {
      if (filters.sortBy === 'price-low') return (a.pricePerNight || 0) - (b.pricePerNight || 0);
      if (filters.sortBy === 'price-high') return (b.pricePerNight || 0) - (a.pricePerNight || 0);
      if (filters.sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
      return (b.starRating || 0) - (a.starRating || 0);
    });
  }, [hotels, filters, selectedCategory, selectedAmenities]);

  const clearFilters = () => {
    setFilters({
      location: '',
      search: '',
      priceRange: [0, 100000],
      starRating: '',
      sortBy: 'recommended',
    });
    setSelectedCategory('all');
    setSelectedAmenities([]);
    setSearchParams({});
  };

  const calculateNights = () => {
    if (!bookingData.checkIn || !bookingData.checkOut) return 0;
    const start = new Date(bookingData.checkIn);
    const end = new Date(bookingData.checkOut);
    const diff = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 0;
  };

  const calculateTotal = () => {
    if (!bookingHotel) return 0;
    const nights = calculateNights();
    if (nights <= 0) return 0;
    const room = bookingHotel.roomTypes?.find(r => r.id === bookingData.roomType);
    const rate = room?.price || bookingHotel.pricePerNight || 0;
    return rate * nights * bookingData.rooms;
  };

  const handleBooking = () => {
    if (!bookingHotel || bookingData.checkIn < todayInMarket() || !calculateNights() || calculateNights() > 60) {
      toast.error('Please select both Check-in and Check-out dates');
      return;
    }

    const room = bookingHotel.roomTypes?.find(r=>r.id === bookingData.roomType);
    const children = Math.min(Number(searchParams.get('children') || 0),Number(bookingData.guests)-1);
    setDraft({destination:bookingHotel.location,checkIn:bookingData.checkIn,checkOut:bookingData.checkOut,
      adults:Number(bookingData.guests)-children,children,rooms:bookingData.rooms,
      accommodation:bookingHotel.name,roomCategory:room?.name || 'Standard',
      notes:`${bookingHotel.name} · ${room?.name || 'Standard'}\n${bookingData.specialRequests}`,
      sourceItemType:'HOTEL',sourceItemId:bookingHotel.id});
    setBookingHotel(null);
  };

  return (
    <div className="min-h-screen bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] flex flex-col font-sans dds-transition">
      <Navbar />

      {/* Unified Editorial Stays Hero */}
      <section className="relative overflow-hidden bg-[#0B332B] text-[#FAF9F6]">
        <div className="absolute inset-0">
          <ResilientImage
            src={heroImage}
            fallbackSources={['/images/kashmir/houseboats-1280.webp']}
            alt="Kashmir houseboats and lakeside stays"
            category="houseboat"
            priority
            optimizeWidth={1600}
            sizes="100vw"
            imgClassName="object-center"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#08241E]/95 via-[#0B332B]/65 to-[#08241E]/45 pointer-events-none"
          />
        </div>

        <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-14 sm:pt-16 sm:pb-16 flex flex-col lg:flex-row lg:items-end justify-between gap-8">
          <div className="max-w-3xl space-y-3.5">
            <p className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-[#f3d8a7]">
              <span>Verified Kashmir stays · {isLoading ? 'Syncing…' : `${filteredHotels.length} listed`}</span>
            </p>
            <h1
              className="text-[#FAF9F6] font-semibold leading-[1.02] tracking-[-0.035em]"
              style={{ fontFamily: "'Bricolage Grotesque Variable', 'Geist Variable', sans-serif", fontSize: 'clamp(2.15rem, 4.4vw, 4rem)' }}
            >
              {heroTitle}{' '}
              <em
                className="font-normal text-[#f3d8a7]"
                style={{ fontFamily: "'Instrument Serif', Georgia, serif" }}
              >
                direct.
              </em>
            </h1>
            <p className="text-sm sm:text-base text-[#FAF9F6]/88 max-w-2xl leading-relaxed">
              {heroSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openCallbackModal({ destination: filters.location || 'Kashmir', sourceCta: 'Hotels Hero Desk' })}
              className="min-h-[44px] px-5 rounded-full bg-[#C99A54] hover:bg-[#D5AB68] text-[#151A17] text-xs font-semibold transition-all duration-200 active:scale-[0.98]"
            >
              Request group hold
            </button>
            <Link
              to="/community"
              className="min-h-[44px] px-4 rounded-full border border-white/30 bg-white/10 hover:bg-white/20 text-[#FAF9F6] text-xs font-semibold inline-flex items-center gap-1.5 backdrop-blur-sm transition-all duration-200"
            >
              <span>North Kashmir stays</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </div>
      </section>

      {/* Compact Sticky Search & View Engine */}
      <div className="sticky top-[71px] z-20 bg-[var(--dds-bg-canvas)]/95 backdrop-blur-md border-b dds-hairline shadow-sm">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[var(--dds-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <Input
              type="text"
              aria-label="Search stays by name or town"
              placeholder="Search houseboat, Gulmarg resort, Pahalgam cottage…"
              value={filters.search}
              onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
              className="h-10 pl-10 pr-8 rounded-xl bg-[var(--dds-bg-surface)] border dds-hairline text-xs sm:text-sm"
            />
            {filters.search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setFilters((prev) => ({ ...prev, search: '' }))}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center justify-between sm:justify-start gap-2">
            <DateRangePicker
              startDate={bookingData.checkIn}
              endDate={bookingData.checkOut}
              minDate={parseDateString(todayInMarket())}
              placeholder="Check-in – Check-out"
              ariaLabel="Check-in and check-out dates"
              onChange={({ startDate, endDate }) =>
                setBookingData((prev) => ({ ...prev, checkIn: startDate, checkOut: endDate }))
              }
              className="w-full sm:w-auto sm:min-w-[210px] h-10"
            />

            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 px-3 rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] text-xs font-medium gap-2 shrink-0"
                >
                  <Users className="w-4 h-4 text-[var(--dds-ink-muted)]" aria-hidden="true" />
                  <span className="dds-tabular">
                    {bookingData.guests} {Number(bookingData.guests) === 1 ? 'guest' : 'guests'} · {bookingData.rooms} {bookingData.rooms === 1 ? 'room' : 'rooms'}
                  </span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64 p-4 rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] shadow-[var(--dds-shadow-floating)] space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[var(--dds-ink-primary)]">Guests</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Decrease guests"
                      onClick={() => setBookingData((prev) => ({ ...prev, guests: String(Math.max(1, Number(prev.guests) - 1)) }))}
                      className="w-8 h-8 rounded-full border dds-hairline flex items-center justify-center hover:bg-[var(--dds-bg-subtle)]"
                    >
                      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <span className="w-5 text-center text-xs font-semibold dds-tabular">{bookingData.guests}</span>
                    <button
                      type="button"
                      aria-label="Increase guests"
                      onClick={() => setBookingData((prev) => ({ ...prev, guests: String(Math.min(60, Number(prev.guests) + 1)) }))}
                      className="w-8 h-8 rounded-full border dds-hairline flex items-center justify-center hover:bg-[var(--dds-bg-subtle)]"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t dds-hairline pt-3">
                  <span className="text-xs font-semibold text-[var(--dds-ink-primary)]">Rooms</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Decrease rooms"
                      onClick={() => setBookingData((prev) => ({ ...prev, rooms: Math.max(1, prev.rooms - 1) }))}
                      className="w-8 h-8 rounded-full border dds-hairline flex items-center justify-center hover:bg-[var(--dds-bg-subtle)]"
                    >
                      <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    <span className="w-5 text-center text-xs font-semibold dds-tabular">{bookingData.rooms}</span>
                    <button
                      type="button"
                      aria-label="Increase rooms"
                      onClick={() => setBookingData((prev) => ({ ...prev, rooms: Math.min(20, prev.rooms + 1) }))}
                      className="w-8 h-8 rounded-full border dds-hairline flex items-center justify-center hover:bg-[var(--dds-bg-subtle)]"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            <div className="inline-flex rounded-xl border dds-hairline bg-[var(--dds-bg-subtle)] p-0.5 shrink-0" role="group" aria-label="View mode">
              <button
                type="button"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
                className={cn(
                  'h-9 px-3 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors',
                  viewMode === 'list'
                    ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                    : 'text-[var(--dds-ink-secondary)] hover:text-[var(--dds-ink-primary)]'
                )}
              >
                <LayoutGrid className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">List</span>
              </button>
              <button
                type="button"
                aria-pressed={viewMode === 'map'}
                onClick={() => setViewMode('map')}
                className={cn(
                  'h-9 px-3 rounded-[10px] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors',
                  viewMode === 'map'
                    ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]'
                    : 'text-[var(--dds-ink-secondary)] hover:text-[var(--dds-ink-primary)]'
                )}
              >
                <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Map</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Workspace Layout */}
      <div className="container mx-auto px-4 sm:px-6 py-8 sm:py-12 flex-1">
        {/* Mobile Filter Toggle Header */}
        <div className="lg:hidden flex items-center justify-between p-4 rounded-2xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] mb-6 shadow-sm">
          <button 
            type="button"
            onClick={() => setShowMobileFilters(!showMobileFilters)}
            className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--dds-accent-saffron-ink)]"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>{showMobileFilters ? "Hide Filters" : "Filter & Search Stays"}</span>
          </button>
          <button
            type="button"
            onClick={clearFilters}
            className="text-[11px] font-bold text-slate-400 hover:text-slate-900 dark:hover:text-white"
          >
            Reset
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8 lg:gap-10">
          
          {/* Left Column: Filter Sidebar */}
          <div className={cn("lg:col-span-1", !showMobileFilters && "hidden lg:block")}>
            <div className="sticky top-28 p-6 md:p-8 rounded-2xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] shadow-[var(--dds-shadow-flat)] backdrop-blur-xl space-y-7">
              <div className="flex items-center justify-between pb-5 border-b border-[var(--dds-border-subtle)]">
                <span className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--dds-accent-saffron-ink)] flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5" /> Filter Stays
                </span>
                <button 
                  onClick={clearFilters} 
                  className="text-[11px] font-bold text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors"
                >
                  Reset All
                </button>
              </div>

              {/* Search by Name */}
              <div className="space-y-2">
                <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] flex items-center gap-1.5">
                  <Search className="w-3 h-3 text-[var(--dds-accent-saffron-ink)]" /> Search Property
                </label>
                <div className="relative">
                  <Input
                    placeholder="Search houseboat, chalet, villa..."
                    value={filters.search}
                    onChange={(e) => setFilters(prev => ({ ...prev, search: e.target.value }))}
                    className="h-12 bg-[var(--dds-bg-subtle)] border-[var(--dds-border-strong)] rounded-2xl text-[var(--dds-ink-primary)] placeholder:text-slate-400 dark:placeholder:text-white/20 font-medium text-sm focus-visible:ring-[#C68B3C]/50"
                  />
                  {filters.search && (
                    <button 
                      onClick={() => setFilters(prev => ({ ...prev, search: '' }))}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* Territory / Region */}
              <div className="space-y-2">
                <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] flex items-center gap-1.5">
                  <MapPin className="w-3 h-3 text-[var(--dds-accent-saffron-ink)]" /> Region / Valley
                </label>
                <Select 
                  value={filters.location || "all"} 
                  onValueChange={(val) => setFilters(prev => ({ ...prev, location: val === "all" ? "" : val }))}
                >
                  <SelectTrigger className="h-12 bg-[var(--dds-bg-subtle)] border-[var(--dds-border-strong)] rounded-2xl text-[var(--dds-ink-primary)] font-medium text-sm">
                    <SelectValue placeholder="All Kashmir Regions" />
                  </SelectTrigger>
                  <SelectContent className="bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)]">
                    <SelectItem value="all">All Kashmir Regions</SelectItem>
                    {locations?.map((loc) => (
                      <SelectItem key={loc} value={loc}>{loc}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Star Classification */}
              <div className="space-y-2">
                <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] flex items-center gap-1.5">
                  <Star className="w-3 h-3 text-[var(--dds-accent-saffron-ink)]" /> Classification
                </label>
                <Select 
                  value={filters.starRating || "any"} 
                  onValueChange={(val) => setFilters(prev => ({ ...prev, starRating: val === "any" ? "" : val }))}
                >
                  <SelectTrigger className="h-12 bg-[var(--dds-bg-subtle)] border-[var(--dds-border-strong)] rounded-2xl text-[var(--dds-ink-primary)] font-medium text-sm">
                    <SelectValue placeholder="All Star Ratings" />
                  </SelectTrigger>
                  <SelectContent className="bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)]">
                    <SelectItem value="any">All Star Ratings</SelectItem>
                    <SelectItem value="5">⭐⭐⭐⭐⭐ Palatial (5 Star)</SelectItem>
                    <SelectItem value="4">⭐⭐⭐⭐ Grand Heritage (4+ Star)</SelectItem>
                    <SelectItem value="3">⭐⭐⭐ Boutique Comfort (3+ Star)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Price Range Slider */}
              <div className="space-y-4 pt-2">
                <div className="flex justify-between items-end">
                  <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)]">Nightly Budget</label>
                  <span className="text-xs font-bold text-[var(--dds-accent-saffron-ink)]">
                    Up to ₹{filters.priceRange[1].toLocaleString()}
                  </span>
                </div>
                <Slider
                  value={filters.priceRange}
                  onValueChange={(val) => setFilters(prev => ({ ...prev, priceRange: val as [number, number] }))}
                  min={0}
                  max={100000}
                  step={2000}
                  className="py-1"
                />
                <div className="flex justify-between text-[10px] text-[var(--dds-ink-muted)] font-semibold">
                  <span>₹0</span>
                  <span>₹50,000</span>
                  <span>₹100,000+</span>
                </div>
              </div>

              {/* Sort By */}
              <div className="space-y-2 pt-2 border-t border-[var(--dds-border-subtle)]">
                <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)]">
                  Sort Properties
                </label>
                <Select 
                  value={filters.sortBy} 
                  onValueChange={(val) => setFilters(prev => ({ ...prev, sortBy: val }))}
                >
                  <SelectTrigger className="h-12 bg-[var(--dds-bg-subtle)] border-[var(--dds-border-strong)] rounded-2xl text-[var(--dds-ink-primary)] font-medium text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)]">
                    <SelectItem value="recommended">Curator Recommended</SelectItem>
                    <SelectItem value="rating">Highest Guest Rating</SelectItem>
                    <SelectItem value="price-low">Nightly Rate: Low to High</SelectItem>
                    <SelectItem value="price-high">Nightly Rate: High to Low</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Amenity Filter Chips (derived strictly from live hotel records) */}
              {availableAmenities.length > 0 && (
                <div className="space-y-2.5 pt-2 border-t border-[var(--dds-border-subtle)]">
                  <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] block">
                    Amenities
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {availableAmenities.map((amenity) => {
                      const active = selectedAmenities.includes(amenity);
                      return (
                        <button
                          key={amenity}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            setSelectedAmenities((prev) =>
                              active ? prev.filter((item) => item !== amenity) : [...prev, amenity]
                            )
                          }
                          className={cn(
                            'px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors',
                            active
                              ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                              : 'bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
                          )}
                        >
                          {amenity}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Concierge Assistance Card */}
              <div className="pt-4 border-t border-[var(--dds-border-subtle)]">
                <div className="p-5 rounded-2xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-strong)] space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-amber-500 flex items-center justify-center text-slate-950">
                      <Phone className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[var(--dds-ink-primary)] uppercase tracking-wider">Bespoke Curation?</p>
                      <p className="text-[10px] text-[var(--dds-ink-muted)]">Stay enquiries</p>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--dds-ink-secondary)] leading-relaxed">
                    Ask about a private houseboat or a chalet for your group.
                  </p>
                  <div className="pt-1 flex flex-col gap-2">
                    <Button 
                      onClick={() => openCallbackModal({ destination: filters.location || 'Kashmir', sourceCta: 'Hotels Sidebar' })}
                      className="w-full h-10 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs uppercase tracking-wider"
                    >
                      Request Callback
                    </Button>
                    <button 
                      onClick={() => openWhatsAppLead({ destination: filters.location || 'Kashmir', packageTitle: 'Hotels Curation' })}
                      className="text-[11px] font-bold text-[var(--dds-accent-saffron-ink)] hover:underline flex items-center justify-center gap-1.5 py-1"
                    >
                      <MessageCircle className="w-3.5 h-3.5" /> Chat via WhatsApp
                    </button>
                  </div>
                </div>

                {/* AI Concierge WhatsApp & Email Hold Alert */}
                <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/10 via-amber-500/5 to-transparent border border-amber-500/25 space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--dds-accent-saffron-ink)]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>AI Concierge Room Hold</span>
                  </div>
                  <p className="text-[11px] text-[var(--dds-ink-secondary)] leading-relaxed font-medium">
                    Get availability updates and seasonal quotation details for your selected dates.
                  </p>
                  <div className="space-y-1.5">
                    <Input
                      type="tel"
                      placeholder="Your WhatsApp (+91...)"
                      value={whatsappNudgePhone}
                      onChange={(e) => setWhatsappNudgePhone(e.target.value)}
                      className="h-9 text-xs bg-[var(--dds-bg-subtle)] border-[var(--dds-border-strong)] rounded-xl"
                    />
                    <Button
                      size="sm"
                      disabled={isSubmittingNudge || !whatsappNudgePhone.trim()}
                      onClick={handleNudgeSubscription}
                      className="w-full h-8 text-[11px] font-bold rounded-xl bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] flex items-center justify-center gap-1"
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>{isSubmittingNudge ? "Enqueuing..." : "Send Rates to WhatsApp"}</span>
                    </Button>
                  </div>
                </div>
              </div>

            </div>
          </div>

          {/* Right Column: Properties Workspace */}
          <div className="lg:col-span-3 space-y-8">
            
            {/* Category Quick Chips */}
            <div className="flex items-center gap-2 overflow-x-auto pb-2 no-scrollbar">
              {[
                { id: 'all', label: 'All Stays' },
                { id: 'houseboat', label: 'Cedar Houseboats' },
                { id: 'chalet', label: 'Alpine Ski Chalets' },
                { id: 'cottage', label: 'Pine Cottages' },
                { id: 'palatial', label: 'Palatial 5-Star' },
              ].map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setSelectedCategory(tab.id)}
                  className={cn(
                    "min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap dds-transition border",
                    selectedCategory === tab.id
                      ? "bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]"
                      : "bg-[var(--dds-bg-surface)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]"
                  )}
                >
                  <span>{tab.label}</span>
                </button>
              ))}
            </div>

            {/* Synchronized Map View */}
            {viewMode === 'map' && (
              <MapExplorer
                selectedDestination={filters.location}
                onSelectDestination={(destination) =>
                  setFilters((prev) => ({ ...prev, location: destination }))
                }
                countsByDestination={countsByDestination}
              />
            )}

            {/* Results Count Bar */}
            <div className="flex items-center justify-between pb-4 border-b border-[var(--dds-border-subtle)] text-xs font-semibold">
              <span className="text-[var(--dds-ink-muted)] dds-tabular">
                {isLoading ? 'Loading stays…' : `${filteredHotels.length} matching ${filteredHotels.length === 1 ? 'stay' : 'stays'}`}
                {filters.location ? ` in ${filters.location}` : ''}
              </span>
              {(filters.location || filters.search || filters.starRating || selectedCategory !== 'all' || selectedAmenities.length > 0) && (
                <button
                  onClick={clearFilters}
                  className="text-[var(--dds-accent-saffron-ink)] hover:underline flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> Clear filters
                </button>
              )}
            </div>

            {/* Loading Skeleton */}
            {isLoading && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="bg-[var(--dds-bg-surface)] border border-[var(--dds-border-subtle)] rounded-2xl p-5 space-y-5">
                    <Skeleton className="h-64 w-full rounded-3xl bg-[var(--dds-bg-subtle)]" />
                    <div className="space-y-3">
                      <Skeleton className="h-7 w-3/4 bg-[var(--dds-bg-subtle)]" />
                      <Skeleton className="h-4 w-1/2 bg-[var(--dds-bg-subtle)]" />
                      <div className="flex gap-2 pt-2">
                        <Skeleton className="h-8 w-20 bg-[var(--dds-bg-subtle)] rounded-xl" />
                        <Skeleton className="h-8 w-20 bg-[var(--dds-bg-subtle)] rounded-xl" />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Empty State */}
            {hotelsError && (
              <div role="alert" className="mb-6 rounded-2xl border border-destructive/40 bg-destructive/10 p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-destructive">
                <span>Unable to load live stays right now.</span>
                <Button type="button" size="sm" variant="outline" onClick={() => refetchHotels()}>
                  Retry
                </Button>
              </div>
            )}

            {!isLoading && !hotelsError && filteredHotels.length === 0 && (
              <div className="text-center py-24 px-6 rounded-2xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-subtle)] space-y-5">
                <div className="w-16 h-16 rounded-3xl bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] mx-auto flex items-center justify-center">
                  <Compass className="w-8 h-8" />
                </div>
                <h3 className="font-display text-2xl font-bold text-[var(--dds-ink-primary)]">No Stays Found</h3>
                <p className="text-sm text-[var(--dds-ink-muted)] max-w-md mx-auto">
                  No properties matched your current filter criteria. Try adjusting your price range or selecting another region.
                </p>
                <Button 
                  onClick={clearFilters}
                  className="rounded-xl bg-[#C68B3C] text-[#090F0D] font-bold text-xs uppercase tracking-wider px-6"
                >
                  Reset Filters
                </Button>
              </div>
            )}

            {/* Hotel Cards Grid */}
            {!isLoading && filteredHotels.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-7">
                {filteredHotels.map((hotel, index) => {
                  const category = getHotelCategory(hotel);
                  const startingPrice = hotel.pricePerNight || hotel.roomTypes?.[0]?.price;
                  const saved = isInWishlist('HOTEL', hotel.id);

                  return (
                    <article
                      key={hotel.id}
                      className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl overflow-hidden hover:border-[var(--dds-border-strong)] hover:shadow-[var(--dds-shadow-raised)] dds-transition flex flex-col justify-between group"
                      style={{ animationDelay: `${index * 40}ms` }}
                    >
                      {/* 4:3 Resilient Photography Surface */}
                      <div>
                        <div className="relative aspect-[4/3] overflow-hidden bg-[var(--dds-bg-subtle)]">
                          <ResilientImage
                            src={hotel.image}
                            fallbackSources={hotel.images || []}
                            alt={`${hotel.name} — ${hotel.location}`}
                            category={`${category.label} ${hotel.location}`}
                            optimizeWidth={720}
                            width={640}
                            height={480}
                            sizes="(max-width: 768px) 100vw, (max-width: 1280px) 50vw, 33vw"
                            imgClassName="transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                          />
                          <div
                            aria-hidden="true"
                            className="absolute inset-0 bg-gradient-to-t from-[#08241E]/65 via-transparent to-transparent pointer-events-none"
                          />

                          {/* Category & Wishlist */}
                          <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#0B332B]/80 backdrop-blur-sm border border-white/15 text-[11px] font-medium text-[#FAF9F6]">
                            {category.label}
                          </div>

                          <div className="absolute top-3 right-3 flex items-center gap-1.5">
                            {hotel.starRating > 0 && (
                              <span className="px-2 py-1 rounded-full bg-[#0B332B]/80 backdrop-blur-sm border border-white/15 inline-flex items-center gap-1 text-[11px] font-semibold text-[#f3d8a7] dds-tabular">
                                <Star className="w-3 h-3 fill-[#C99A54] text-[#C99A54]" aria-hidden="true" />
                                {hotel.starRating}★
                              </span>
                            )}
                            <button
                              type="button"
                              aria-label={saved ? `Remove ${hotel.name} from wishlist` : `Save ${hotel.name} to wishlist`}
                              aria-pressed={saved}
                              onClick={(e) => {
                                e.stopPropagation();
                                void toggleWishlist({
                                  itemType: 'HOTEL',
                                  id: hotel.id,
                                  title: hotel.name,
                                  priceInr: startingPrice || 0,
                                  image: hotel.image || '',
                                  organization: null,
                                });
                              }}
                              className={cn(
                                'w-9 h-9 rounded-full backdrop-blur-sm border flex items-center justify-center transition-all duration-200 active:scale-90 dds-focus-ring',
                                saved
                                  ? 'bg-[#C99A54] border-[#C99A54] text-[#151A17]'
                                  : 'bg-[#0B332B]/65 border-white/25 text-[#FAF9F6] hover:bg-[#0B332B]/90'
                              )}
                            >
                              <Heart className={cn('w-4 h-4', saved && 'fill-current')} aria-hidden="true" />
                            </button>
                          </div>

                          {/* Location Tag */}
                          <div className="absolute bottom-3 left-3 flex items-center gap-1.5 text-xs font-medium text-[#FAF9F6] drop-shadow-sm">
                            <MapPin className="h-3.5 w-3.5 text-[#f3d8a7] shrink-0" aria-hidden="true" />
                            <span>{hotel.location}</span>
                          </div>
                        </div>

                        {/* Card Content */}
                        <div className="p-5 pb-3 space-y-2.5">
                          <h3 className="font-semibold text-lg sm:text-xl text-[var(--dds-ink-primary)] leading-snug group-hover:text-[var(--dds-brand-primary)] transition-colors line-clamp-1 tracking-[-0.02em]">
                            {hotel.name}
                          </h3>

                          <p className="text-xs sm:text-[13px] text-[var(--dds-ink-secondary)] line-clamp-2 leading-relaxed">
                            {hotel.description}
                          </p>

                          {/* Amenities */}
                          {(hotel.amenities || []).length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {(hotel.amenities || []).slice(0, 3).map((amenity) => {
                                const Icon = amenityIcons[amenity] || Sparkles;
                                return (
                                  <span
                                    key={amenity}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--dds-bg-subtle)] text-[11px] font-medium text-[var(--dds-ink-secondary)]"
                                  >
                                    <Icon className="h-3 w-3 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                                    <span>{amenity}</span>
                                  </span>
                                );
                              })}
                            </div>
                          )}

                          {hotel.cancellationPolicy && (
                            <p className="text-[11px] text-[var(--dds-ink-muted)] line-clamp-1 pt-0.5">
                              {hotel.cancellationPolicy}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Card Footer */}
                      <div className="px-5 pb-5 pt-3 border-t dds-hairline mt-auto space-y-3.5">
                        <div className="flex items-end justify-between gap-2">
                          <div>
                            <span className="text-[11px] text-[var(--dds-ink-muted)] block">
                              {startingPrice ? 'From per night' : 'Rate'}
                            </span>
                            <div className="flex items-baseline gap-1.5">
                              <span className="text-xl font-semibold text-[var(--dds-ink-primary)] dds-tabular">
                                {startingPrice ? `₹${startingPrice.toLocaleString('en-IN')}` : 'On request'}
                              </span>
                              {startingPrice && (
                                <span className="text-[11px] text-[var(--dds-ink-muted)]">/ night</span>
                              )}
                            </div>
                            <span className="text-[11px] text-[var(--dds-status-success)] font-medium block">
                              {typeof hotel.taxRatePct === 'number' && hotel.taxRatePct > 0
                                ? `+ ${hotel.taxRatePct}% taxes · On request`
                                : 'Taxes confirmed in quote · On request'}
                            </span>
                          </div>

                          <div className="text-right shrink-0">
                            {hotel.reviewCount && hotel.reviewCount > 0 && hotel.rating ? (
                              <>
                                <div className="flex items-center gap-1 justify-end">
                                  <Star className="h-3.5 w-3.5 fill-[#C99A54] text-[#C99A54]" aria-hidden="true" />
                                  <span className="text-xs font-semibold text-[var(--dds-ink-primary)] dds-tabular">{hotel.rating.toFixed(1)}</span>
                                </div>
                                <span className="text-[11px] text-[var(--dds-ink-muted)] block">
                                  {hotel.reviewCount} {hotel.reviewCount === 1 ? 'review' : 'reviews'}
                                </span>
                              </>
                            ) : (
                              <span className="text-[11px] text-[var(--dds-ink-muted)]">
                                No reviews yet
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Dual Action Buttons */}
                        <div className="grid grid-cols-2 gap-2.5">
                          <Button
                            variant="outline"
                            onClick={() => setPreviewHotel(hotel)}
                            className="h-11 rounded-xl dds-hairline font-semibold text-xs flex items-center justify-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5 text-[var(--dds-brand-primary)]" aria-hidden="true" /> View stay
                          </Button>

                          <Button
                            onClick={() => {
                              setBookingHotel(hotel);
                              setBookingData(prev => ({
                                ...prev,
                                roomType: hotel.roomTypes?.[0]?.id || 'std',
                              }));
                            }}
                            className="h-11 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs flex items-center justify-center gap-1.5"
                          >
                            Check availability <ArrowRight className="w-3.5 h-3.5 text-[#f3d8a7]" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

          </div>
        </div>
      </div>

      {/* Quick Peek Drawer (Sheet) */}
      <Sheet open={!!previewHotel} onOpenChange={(open) => !open && setPreviewHotel(null)}>
        <SheetContent className="w-full sm:max-w-xl bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] p-0 overflow-y-auto">
          {previewHotel && (
            <div className="p-6 md:p-8 space-y-6">
              <div className="relative aspect-[4/3] max-h-72 w-full rounded-2xl overflow-hidden bg-[var(--dds-bg-subtle)]">
                <ResilientImage
                  src={previewHotel.image}
                  fallbackSources={previewHotel.images || []}
                  alt={previewHotel.name}
                  category={`${getHotelCategory(previewHotel).label} ${previewHotel.location}`}
                  optimizeWidth={800}
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#08241E]/85 via-transparent to-transparent pointer-events-none" />
                <div className="absolute bottom-4 left-4 right-4 text-[#FAF9F6]">
                  <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#f3d8a7] block mb-1">
                    {previewHotel.location}
                  </span>
                  <h3 className="text-2xl font-semibold tracking-[-0.025em]">{previewHotel.name}</h3>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between pb-4 border-b border-[var(--dds-border-subtle)]">
                  <div className="flex items-center gap-2">
                    <div className="flex items-center">
                      {[...Array(previewHotel.starRating || 0)].map((_, i) => (
                        <Star key={i} className="w-4 h-4 fill-amber-400 text-[#E4B169]" />
                      ))}
                    </div>
                    <span className="text-xs font-semibold text-[var(--dds-ink-muted)]">
                      {previewHotel.reviewCount && previewHotel.reviewCount > 0 && previewHotel.rating
                        ? `${previewHotel.rating.toFixed(1)} / 5 (${previewHotel.reviewCount} reviews)`
                        : 'No reviews yet'}
                    </span>
                  </div>
                  <Badge className="bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] border border-[#C68B3C]/25 font-bold">
                    On request
                  </Badge>
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dds-ink-muted)] mb-2">
                    About this stay
                  </h4>
                  <p className="text-sm text-[var(--dds-ink-secondary)] leading-relaxed">
                    {previewHotel.description || 'Ask the property for details.'}
                  </p>
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dds-ink-muted)] mb-2">
                    Featured Amenities & Inclusions
                  </h4>
                  <div className="grid grid-cols-2 gap-2">
                    {(previewHotel.amenities || []).map((amenity) => (
                      <div key={amenity} className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] text-xs font-bold text-[var(--dds-ink-primary)]">
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>{amenity}</span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Room Types Overview */}
                {previewHotel.roomTypes && previewHotel.roomTypes.length > 0 && (
                  <div>
                    <h4 className="text-xs font-semibold text-[var(--dds-ink-muted)] mb-3">
                      Room categories
                    </h4>
                    <div className="space-y-2">
                      {previewHotel.roomTypes.map(room => (
                        <div key={room.id} className="flex items-center justify-between p-3 rounded-2xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)]">
                          <div>
                            <p className="text-xs font-bold text-[var(--dds-ink-primary)]">{room.name}</p>
                            <p className="text-[10px] text-[var(--dds-ink-muted)]">Max Capacity: {room.capacity || 2} Adults</p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-bold text-[var(--dds-accent-saffron-ink)]">{room.price || previewHotel.pricePerNight ? `₹${(room.price || previewHotel.pricePerNight).toLocaleString()}` : 'On request'}</p>
                            <span className="text-[10px] text-[var(--dds-ink-muted)]">per night</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Peek Action */}
                <div className="pt-4 flex flex-col gap-3">
                  <Button
                    onClick={() => {
                      const h = previewHotel;
                      setPreviewHotel(null);
                      setBookingHotel(h);
                      setBookingData(prev => ({
                        ...prev,
                        roomType: h.roomTypes?.[0]?.id || 'std',
                      }));
                    }}
                    className="w-full h-14 rounded-2xl bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] font-bold text-xs uppercase tracking-wider shadow-xl "
                  >
                    Check dates and rooms
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => {
                      openWhatsAppLead({ 
                        destination: previewHotel.location, 
                        packageTitle: previewHotel.name 
                      });
                    }}
                    className="w-full h-12 rounded-2xl border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] font-bold text-xs"
                  >
                    <MessageCircle className="w-4 h-4 mr-2 text-emerald-500" /> Inquire via WhatsApp Concierge
                  </Button>
                </div>

                <ReviewSection
                  entityType="HOTEL"
                  itemId={previewHotel.id}
                  itemName={previewHotel.name}
                  variant="light"
                  className="mt-2 p-5 sm:p-6"
                />
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Reservation & Quote Dialog */}
      <Dialog open={!!bookingHotel} onOpenChange={(open) => !open && setBookingHotel(null)}>
        <DialogContent data-lenis-prevent className="kc-sheet max-w-xl max-h-[90dvh] overflow-auto bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] rounded-2xl p-6 sm:p-8">
          <DialogHeader className="mb-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] text-[10px] font-bold uppercase tracking-wider w-fit mb-2">
              <Sparkles className="w-3 h-3" /> Request a stay
            </div>
            <DialogTitle className="font-display text-2xl sm:text-3xl font-bold text-[var(--dds-ink-primary)] leading-tight">
              RESERVE <span className="text-[var(--dds-accent-saffron-ink)]">{bookingHotel?.name}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--dds-ink-muted)]">
              Select your travel dates and room preference to secure your booking quote.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5">
            {/* Check-in / Check-out Dates */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] ml-1">
                  Check-in Date
                </label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full h-12 bg-[var(--dds-bg-subtle)] border-[var(--dds-border-strong)] rounded-2xl text-left font-bold text-[var(--dds-ink-primary)] px-4 justify-between hover:bg-slate-100 dark:hover:bg-white/[0.08]",
                        !bookingData.checkIn && "text-[var(--dds-ink-muted)]"
                      )}
                    >
                      <span className="text-xs">{formatDisplayDate(bookingData.checkIn)}</span>
                      <CalendarIcon className="h-4 w-4 text-[var(--dds-accent-saffron-ink)]" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0 bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] rounded-2xl shadow-2xl" align="start">
                    <Calendar
                      mode="single"
                      selected={parseDateString(bookingData.checkIn)}
                      onSelect={(date) => {
                        const dateStr = formatDateToString(date);
                        setBookingData(prev => {
                          const updated = { ...prev, checkIn: dateStr };
                          const checkOutDate = parseDateString(prev.checkOut);
                          if (checkOutDate && date && checkOutDate <= date) {
                            updated.checkOut = '';
                          }
                          return updated;
                        });
                      }}
                      disabled={(date) => dateKey(date) < todayInMarket()}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] ml-1">
                  Check-out Date
                </label>
                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        "w-full h-12 bg-[var(--dds-bg-subtle)] border-[var(--dds-border-strong)] rounded-2xl text-left font-bold text-[var(--dds-ink-primary)] px-4 justify-between hover:bg-slate-100 dark:hover:bg-white/[0.08]",
                        !bookingData.checkOut && "text-[var(--dds-ink-muted)]"
                      )}
                    >
                      <span className="text-xs">{formatDisplayDate(bookingData.checkOut)}</span>
                      <CalendarIcon className="h-4 w-4 text-[var(--dds-accent-saffron-ink)]" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-auto p-0 bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] rounded-2xl shadow-2xl" align="start">
                    <Calendar
                      mode="single"
                      selected={parseDateString(bookingData.checkOut)}
                      onSelect={(date) => setBookingData(prev => ({ ...prev, checkOut: formatDateToString(date) }))}
                      disabled={(date) => {
                        const checkInDate = bookingData.checkIn ? parseDateString(bookingData.checkIn) : undefined;
                        const minDate = checkInDate || new Date();
                        minDate.setHours(0, 0, 0, 0);
                        return date <= minDate;
                      }}
                      initialFocus
                    />
                  </PopoverContent>
                </Popover>
              </div>
            </div>

            {/* Guests & Chamber Selection */}
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] ml-1">
                  Guest Count
                </label>
                <Select 
                  value={bookingData.guests} 
                  onValueChange={(val) => setBookingData(prev => ({ ...prev, guests: val }))}
                >
                  <SelectTrigger className="h-12 bg-[var(--dds-bg-subtle)] border-[var(--dds-border-strong)] rounded-2xl text-[var(--dds-ink-primary)] px-4 font-bold text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)]">
                    {Array.from({length:60},(_,i)=>i+1).map(n => (
                      <SelectItem key={n} value={n.toString()}>{n} Guest{n > 1 ? 's' : ''}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] ml-1">
                  Chamber Category
                </label>
                <Select 
                  value={bookingData.roomType} 
                  onValueChange={(val) => setBookingData(prev => ({ ...prev, roomType: val }))}
                >
                  <SelectTrigger className="h-12 bg-[var(--dds-bg-subtle)] border-[var(--dds-border-strong)] rounded-2xl text-[var(--dds-ink-primary)] px-4 font-bold text-xs">
                    <SelectValue placeholder="Select Chamber" />
                  </SelectTrigger>
                  <SelectContent className="bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)]">
                    {bookingHotel?.roomTypes && bookingHotel.roomTypes.length > 0 ? (
                      bookingHotel.roomTypes.map(room => (
                        <SelectItem key={room.id} value={room.id}>
                          {room.name} {room.price || bookingHotel.pricePerNight ? `(₹${(room.price || bookingHotel.pricePerNight).toLocaleString()}/night)` : ''}
                        </SelectItem>
                      ))
                    ) : (
                      <SelectItem value="std">
                        Standard {bookingHotel?.pricePerNight ? `(₹${bookingHotel.pricePerNight.toLocaleString()}/night)` : ''}
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <label>Rooms
              <input className="ml-4 rounded-lg bg-transparent border p-2" type="number" min={1} max={20} value={bookingData.rooms} onChange={e => setBookingData(prev=>({...prev,rooms:Number(e.target.value)}))}/>
            </label>
            {calculateTotal() > 0 ? (
              <div className="p-5 rounded-2xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-strong)] space-y-3">
                <div className="flex justify-between items-center text-xs text-[var(--dds-ink-secondary)]">
                  <span>Stay Duration</span>
                  <span className="font-bold text-[var(--dds-ink-primary)]">{calculateNights()} Nights</span>
                </div>
                <div className="flex justify-between items-center text-xs text-[var(--dds-ink-secondary)]">
                  <span>Estimated Rate</span>
                  <span className="font-bold text-[var(--dds-ink-primary)]">
                    ₹{((calculateTotal() / calculateNights()) || 0).toLocaleString()} / night
                  </span>
                </div>
                <div className="pt-2 border-t border-[var(--dds-border-strong)] flex justify-between items-center">
                  <span className="text-sm font-semibold text-[var(--dds-ink-primary)]">Estimated stay total</span>
                  <span className="text-lg font-semibold text-[var(--dds-accent-saffron-ink)] dds-tabular">
                    ₹{calculateTotal().toLocaleString('en-IN')}
                  </span>
                </div>
                <p className="text-[10px] text-[var(--dds-ink-muted)] leading-normal">
                  Base estimate for all rooms. The property confirms taxes, inclusions and availability in its quote.
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] text-center">
                <p className="text-xs text-[var(--dds-ink-muted)]">
                  Please pick Check-in and Check-out dates above to calculate estimated cost.
                </p>
              </div>
            )}

            {/* Submission Button */}
            <Button
              className="w-full h-14 rounded-2xl bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] font-bold text-xs uppercase tracking-[0.25em] shadow-xl  transition-all duration-300"
              onClick={handleBooking}
              disabled={calculateNights() <= 0 || bookingData.rooms < 1 || bookingData.rooms > 20}
            >
              Review reservation request
            </Button>
            {bookingHotel && Number(bookingHotel.pricePerNight) > 0 && (
              <Button
                type="button"
                variant="outline"
                className="w-full h-11 rounded-2xl dds-hairline font-semibold text-xs gap-2"
                onClick={async () => {
                  const ok = await addItem({
                    itemType: 'HOTEL',
                    itemId: bookingHotel.id,
                    quantity: Math.max(1, bookingData.rooms),
                    guests: Math.max(1, Number(bookingData.guests) || 2),
                    checkIn: bookingData.checkIn || undefined,
                    checkOut: bookingData.checkOut || undefined,
                    preview: {
                      title: bookingHotel.name,
                      location: bookingHotel.location,
                      imageUrl: bookingHotel.image || null,
                      unitPriceInr: Number(bookingHotel.pricePerNight) || 0,
                    },
                  });
                  if (ok) setBookingHotel(null);
                }}
              >
                <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                <span>Add stay to Trip Cart</span>
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <TripRequestWizard draft={draft || undefined} open={!!draft} onOpenChange={open=>!open && setDraft(null)} prefillOperatorSlug={searchParams.get('operatorSlug')}/>
      <Footer />
      <FloatingActions />
    </div>
  );
}
