import { useState, useMemo, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Star, MapPin, Search, Wifi, UtensilsCrossed, Dumbbell, Sparkles, 
  Calendar as CalendarIcon, Users, Filter, X, ArrowRight, ShieldCheck, 
  CheckCircle2, Phone, MessageCircle, Eye, Bed, Waves, Mountain, Trees, 
  RefreshCw, ChevronRight, SlidersHorizontal, Info, Compass, Check
} from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import FloatingActions from '@/components/layout/FloatingActions';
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
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isAuthenticated, addBooking, user } = useAuth();
  const { openLeadModal, openCallbackModal, openWhatsAppLead } = useLeadCapture();
  const { data: hotels = [], isLoading } = useHotels();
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
        toast.success('AI Concierge Active! Exclusive rates & room hold alerts will be sent to your WhatsApp.');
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
  const [previewHotel, setPreviewHotel] = useState<CMSHotel | null>(null);
  const [bookingHotel, setBookingHotel] = useState<CMSHotel | null>(null);
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const [filters, setFilters] = useState({
    location: searchParams.get('destination') || searchParams.get('location') || '',
    search: '',
    priceRange: [0, 100000] as [number, number],
    starRating: '',
    sortBy: 'recommended',
  });

  const [bookingData, setBookingData] = useState({
    checkIn: '',
    checkOut: '',
    guests: '2',
    roomType: '',
    specialRequests: '',
  });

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
  const [heroTitle, setHeroTitle] = useState('HERITAGE RETREATS & PRIVATE ESTATES');
  const [heroSubtitle, setHeroSubtitle] = useState('Handcrafted cedar houseboats on Nigeen Lake, high-altitude alpine ski chalets in Gulmarg, and pine-scented luxury villas in Pahalgam.');
  const [heroImage, setHeroImage] = useState('https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?w=1600');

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

      return true;
    }).sort((a, b) => {
      if (filters.sortBy === 'price-low') return (a.pricePerNight || 0) - (b.pricePerNight || 0);
      if (filters.sortBy === 'price-high') return (b.pricePerNight || 0) - (a.pricePerNight || 0);
      if (filters.sortBy === 'rating') return (b.rating || 0) - (a.rating || 0);
      return (b.starRating || 0) - (a.starRating || 0);
    });
  }, [hotels, filters, selectedCategory]);

  const clearFilters = () => {
    setFilters({
      location: '',
      search: '',
      priceRange: [0, 100000],
      starRating: '',
      sortBy: 'recommended',
    });
    setSelectedCategory('all');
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
    const rate = room?.price || bookingHotel.pricePerNight || 6500;
    return rate * nights;
  };

  const handleBooking = async () => {
    if (!isAuthenticated) {
      toast.error('Please sign in to confirm your estate reservation enquiry');
      navigate('/auth?redirect=/hotels');
      return;
    }

    if (!bookingData.checkIn || !bookingData.checkOut) {
      toast.error('Please select both Check-in and Check-out dates');
      return;
    }

    try {
      const nights = calculateNights();
      const totalAmount = calculateTotal();
      const selectedRoom = bookingHotel?.roomTypes?.find(r => r.id === bookingData.roomType)?.name || 'Executive Sanctuary Suite';

      await addBooking({
        booking_type: 'hotel',
        item_name: bookingHotel?.name || 'Kashmir Luxury Stay',
        booking_date: bookingData.checkIn,
        status: 'pending',
        total_amount: totalAmount,
        details: {
          ...bookingData,
          roomTypeName: selectedRoom,
          nights,
          totalAmount,
          location: bookingHotel?.location,
        },
      });

      setBookingHotel(null);
      toast.success('Your reservation enquiry has been submitted. Our concierge desk will contact you within 15 minutes.');
      navigate('/profile');
    } catch (err) {
      toast.error('Failed to submit reservation. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] flex flex-col font-sans dds-transition">
      <Navbar />

      {/* Destination OS Asymmetric Stays Atlas Hero */}
      <section className="bg-[#090F0D] text-[#FAF9F6] pt-14 border-b border-white/10 dds-os-grid-bg">
        <div className="max-w-[1600px] mx-auto p-3 sm:p-4 lg:p-5 grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4">
          {/* Primary Full-Bleed Stays Viewport (8 Cols) */}
          <div className="lg:col-span-8 relative rounded-2xl overflow-hidden border border-white/15 bg-[#0D1613] flex flex-col justify-between min-h-[390px] sm:min-h-[430px]">
            <img
              src={heroImage}
              alt="Kashmir Luxury Stays & Houseboats"
              className="absolute inset-0 w-full h-full object-cover object-center"
            />
            <div aria-hidden="true" className="absolute inset-0 dds-hero-scrim pointer-events-none" />

            <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-5 sm:px-7 pt-5">
              <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#090F0D]/80 border border-white/15 backdrop-blur-md text-[10px] font-mono uppercase tracking-[0.18em] text-[#E4B169]">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                02 / Sanctuary Registry · Valley Stays
              </span>
              <span className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-md bg-[#090F0D]/80 border border-white/15 backdrop-blur-md text-[10px] font-mono uppercase tracking-[0.16em] text-white/80 tabular-nums">
                {isLoading ? 'SYNCING' : `${filteredHotels.length} LISTED PROPERTIES`}
              </span>
            </div>

            <div className="relative z-10 px-5 sm:px-7 pt-10 pb-6 space-y-3">
              <h1
                className="dds-os-display text-[#FAF9F6] uppercase leading-[0.92] tracking-[-0.04em] drop-shadow-[0_6px_28px_rgba(0,0,0,0.45)]"
                style={{ fontSize: 'clamp(2.3rem, 4.4vw + 0.5rem, 4.5rem)' }}
              >
                {heroTitle}
              </h1>
              <p className="text-sm sm:text-[15px] text-[#FAF9F6]/90 max-w-2xl leading-relaxed">
                {heroSubtitle}
              </p>
            </div>

            {/* Integrated Dark OS Quick Stay Bar */}
            <div className="relative z-10 dds-search-os border-t border-white/15 px-3 sm:px-5 py-3 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="flex-1 relative">
                <Search className="w-4 h-4 text-[#E4B169] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
                <input
                  type="text"
                  aria-label="Search stays in hero"
                  placeholder="Search Dal houseboat, Gulmarg chalet, Pahalgam villa…"
                  value={filters.search}
                  onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
                  className="w-full h-10 pl-9 pr-3 rounded-lg bg-white/10 border border-white/15 text-xs sm:text-sm text-[#FAF9F6] placeholder:text-white/55 focus:outline-none focus:border-[#E4B169]"
                />
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                {[
                  { id: 'all', label: 'All' },
                  { id: 'houseboat', label: 'Houseboats' },
                  { id: 'chalet', label: 'Chalets' },
                  { id: 'cottage', label: 'Cottages' },
                  { id: 'palatial', label: '5-Star' },
                ].map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    className={cn(
                      'h-10 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors',
                      selectedCategory === cat.id
                        ? 'bg-[#C68B3C] text-[#090F0D]'
                        : 'bg-white/10 text-white/85 hover:bg-white/20 border border-white/15'
                    )}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Live OS Stay Stack (4 Cols) */}
          <div className="lg:col-span-4 flex flex-col gap-3 sm:gap-4">
            <div className="flex-1 rounded-2xl border border-white/15 bg-[#101916] p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#E4B169] font-semibold">
                  Corridor Jump Rail
                </span>
                <span className="text-[10px] font-mono text-emerald-300 uppercase">KYC Checked</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {['Srinagar', 'Gulmarg', 'Pahalgam', 'Sonamarg'].map((valley) => {
                  const active = filters.location.toLowerCase().includes(valley.toLowerCase());
                  return (
                    <button
                      key={valley}
                      type="button"
                      onClick={() =>
                        setFilters((prev) => ({
                          ...prev,
                          location: active ? '' : valley,
                        }))
                      }
                      className={cn(
                        'p-3 rounded-xl border text-left transition-colors',
                        active
                          ? 'bg-[#C68B3C] border-[#C68B3C] text-[#090F0D]'
                          : 'bg-[#090F0D] border-white/15 text-[#FAF9F6] hover:border-[#C68B3C]/60'
                      )}
                    >
                      <p className="dds-os-display text-sm">{valley}</p>
                      <p className={cn('text-[10px] font-mono mt-0.5', active ? 'text-[#090F0D]/80' : 'text-white/60')}>
                        {active ? 'Selected' : 'Filter →'}
                      </p>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-white/10 text-[11px] font-mono text-white/70">
                <span>Active Matches</span>
                <span className="text-[#E4B169] font-bold tabular-nums">
                  {isLoading ? '…' : `${filteredHotels.length} Properties`}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-[#2A6B57]/60 bg-[#163D32] p-5 flex flex-col justify-between gap-3">
              <div>
                <p className="text-[10px] font-mono uppercase tracking-[0.18em] text-[#E4B169] font-semibold">
                  Private Estate Desk
                </p>
                <p className="dds-os-display text-xl text-[#FAF9F6] mt-1">
                  Need a Full Houseboat Wing or Heated Chalet?
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openCallbackModal({ destination: filters.location || 'Kashmir', sourceCta: 'Hotels Hero Desk' })}
                  className="flex-1 h-10 px-4 rounded-lg bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] text-xs font-bold"
                >
                  Request Hold
                </button>
                <button
                  type="button"
                  onClick={() => openWhatsAppLead({ destination: filters.location || 'Kashmir', packageTitle: 'Hotels Curation' })}
                  className="h-10 px-3.5 rounded-lg border border-white/25 hover:bg-white/10 text-[#FAF9F6] text-xs font-semibold"
                >
                  WhatsApp
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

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

              {/* Concierge Assistance Card */}
              <div className="pt-4 border-t border-[var(--dds-border-subtle)]">
                <div className="p-5 rounded-2xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-strong)] space-y-3">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-amber-500 flex items-center justify-center text-slate-950">
                      <Phone className="w-3.5 h-3.5" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[var(--dds-ink-primary)] uppercase tracking-wider">Bespoke Curation?</p>
                      <p className="text-[10px] text-[var(--dds-ink-muted)]">24/7 Srinagar Concierge Desk</p>
                    </div>
                  </div>
                  <p className="text-xs text-[var(--dds-ink-secondary)] leading-relaxed">
                    Looking for a private houseboat wing or an entire ski chalet for family? We provide direct estate access with complimentary Shikara rides.
                  </p>
                  <div className="pt-1 flex flex-col gap-2">
                    <Button 
                      onClick={() => openCallbackModal({ destination: filters.location || 'Kashmir', sourceCta: 'Hotels Sidebar' })}
                      className="w-full h-10 rounded-xl bg-[#090F0D] dark:bg-[#C68B3C] text-[#FAF9F6] dark:text-[#090F0D] hover:bg-[#163D32] dark:hover:bg-[#D59A49] font-bold text-xs uppercase tracking-wider"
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
                    Get instant WhatsApp availability alerts & secret winter wholesale rates for your selected dates.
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

            {/* Results Count Bar */}
            <div className="flex items-center justify-between pb-4 border-b border-[var(--dds-border-subtle)] text-xs font-bold">
              <span className="text-[var(--dds-ink-muted)] tracking-wider uppercase">
                {isLoading ? 'Scanning Sanctuaries...' : `${filteredHotels.length} Verified Properties Ready`}
              </span>
              {(filters.location || filters.search || filters.starRating || selectedCategory !== 'all') && (
                <button
                  onClick={clearFilters}
                  className="text-[var(--dds-accent-saffron-ink)] hover:underline flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" /> Clear Active Filters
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
            {!isLoading && filteredHotels.length === 0 && (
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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {filteredHotels.map((hotel, index) => {
                  const category = getHotelCategory(hotel);
                  const startingPrice = hotel.pricePerNight || (hotel.roomTypes?.[0]?.price) || 6500;

                  return (
                    <div
                      key={hotel.id}
                      className="bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] rounded-2xl overflow-hidden hover:border-[#C68B3C] hover:shadow-2xl hover:shadow-slate-200/50 dark:hover:shadow-black/50 transition-all duration-500 hover:-translate-y-1.5 flex flex-col justify-between group p-4"
                      style={{ animationDelay: `${index * 50}ms` }}
                    >
                      {/* Image Box */}
                      <div>
                        <div className="relative h-64 sm:h-72 rounded-xl overflow-hidden bg-[var(--dds-bg-subtle)]">
                          <img
                            src={hotel.image}
                            alt={hotel.name}
                            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-105"
                            loading="lazy"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/80 via-slate-950/20 to-transparent" />
                          
                          {/* Category Badge */}
                          <div className="absolute top-4 left-4 px-3 py-1.5 rounded-full bg-slate-950/70 backdrop-blur-md border border-white/10 text-[10px] font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                            <span>{category.icon}</span>
                            <span>{category.label}</span>
                          </div>

                          {/* Star Rating Badge */}
                          <div className="absolute top-4 right-4 px-3 py-1.5 rounded-full bg-slate-950/70 backdrop-blur-md border border-white/10 flex items-center gap-1">
                            {[...Array(hotel.starRating || 4)].map((_, i) => (
                              <Star key={i} className="h-3 w-3 fill-amber-400 text-[#E4B169]" />
                            ))}
                          </div>

                          {/* Location Tag */}
                          <div className="absolute bottom-4 left-4 flex items-center gap-2">
                            <div className="w-8 h-8 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center border border-white/20 text-white">
                              <MapPin className="h-4 w-4 text-[#E4B169]" />
                            </div>
                            <span className="text-xs font-bold text-white uppercase tracking-wider drop-shadow-md">
                              {hotel.location}
                            </span>
                          </div>

                          {/* Verified Pill */}
                          <div className="absolute bottom-4 right-4">
                            <span className="px-2.5 py-1 rounded-lg bg-emerald-500/90 text-white text-[10px] font-bold tracking-wider uppercase backdrop-blur-md flex items-center gap-1">
                              <ShieldCheck className="w-3 h-3" /> Verified
                            </span>
                          </div>
                        </div>

                        {/* Card Content */}
                        <div className="p-4 sm:p-5">
                          <div className="flex items-start justify-between gap-2 mb-3">
                            <h3 className="font-display text-2xl font-bold text-[var(--dds-ink-primary)] leading-snug group-hover:text-amber-600 dark:group-hover:text-[#E4B169] transition-colors line-clamp-1">
                              {hotel.name}
                            </h3>
                          </div>

                          <p className="text-xs text-[var(--dds-ink-secondary)] line-clamp-2 leading-relaxed mb-4">
                            {hotel.description || "An exclusive luxury retreat offering authentic Kashmiri hospitality, bespoke dining, and panoramic vistas."}
                          </p>

                          {/* Amenities Badges */}
                          <div className="flex flex-wrap gap-1.5 mb-6">
                            {(hotel.amenities || ['WiFi', 'Restaurant', 'Heating', 'Houseboat']).slice(0, 3).map((amenity) => {
                              const Icon = amenityIcons[amenity] || Sparkles;
                              return (
                                <div 
                                  key={amenity} 
                                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-strong)] text-[10px] font-bold text-[var(--dds-ink-secondary)]"
                                >
                                  <Icon className="h-3 w-3 text-[var(--dds-accent-saffron-ink)]" />
                                  <span>{amenity}</span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* Card Footer */}
                      <div className="p-4 sm:p-5 pt-0 border-t border-[var(--dds-border-subtle)] mt-auto">
                        <div className="flex items-center justify-between py-4">
                          <div>
                            <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] block">
                              Starting from
                            </span>
                            <div className="flex items-baseline gap-1">
                              <span className="text-xl font-bold text-[var(--dds-ink-primary)]">
                                ₹{startingPrice.toLocaleString()}
                              </span>
                              <span className="text-[11px] font-semibold text-[var(--dds-ink-muted)]">/ night</span>
                            </div>
                            <span className="text-[10px] text-[var(--dds-status-success)] font-bold block">
                              ✓ Breakfast Included
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <div className="text-right">
                              {hotel.reviewCount && hotel.reviewCount > 0 && hotel.rating ? (
                                <>
                                  <div className="flex items-center gap-1 justify-end">
                                    <Star className="h-3.5 w-3.5 fill-[#C68B3C] text-[#C68B3C]" />
                                    <span className="text-xs font-semibold text-[var(--dds-ink-primary)]">{hotel.rating.toFixed(1)}</span>
                                  </div>
                                  <span className="text-[10px] text-[var(--dds-ink-muted)] font-medium block">
                                    {hotel.reviewCount} reviews
                                  </span>
                                </>
                              ) : (
                                <span className="text-[11px] font-medium text-[var(--dds-brand-primary)]">
                                  Verified Sanctuary
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Dual Action Buttons */}
                        <div className="grid grid-cols-2 gap-3 pt-2">
                          <Button
                            variant="outline"
                            onClick={() => setPreviewHotel(hotel)}
                            className="h-11 rounded-xl dds-hairline font-semibold text-xs flex items-center justify-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" /> Quick Peek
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
                            Reserve Stay <ArrowRight className="w-3.5 h-3.5 text-[#E4B169]" />
                          </Button>
                        </div>
                      </div>
                    </div>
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
              <div className="relative h-64 rounded-3xl overflow-hidden">
                <img 
                  src={previewHotel.image} 
                  alt={previewHotel.name} 
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent" />
                <div className="absolute bottom-4 left-4 text-white">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-[#E4B169] block mb-1">
                    {previewHotel.location}
                  </span>
                  <h3 className="font-display text-2xl font-bold">{previewHotel.name}</h3>
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between pb-4 border-b border-[var(--dds-border-subtle)]">
                  <div className="flex items-center gap-2">
                    <div className="flex items-center">
                      {[...Array(previewHotel.starRating || 4)].map((_, i) => (
                        <Star key={i} className="w-4 h-4 fill-amber-400 text-[#E4B169]" />
                      ))}
                    </div>
                    <span className="text-xs font-semibold text-[var(--dds-ink-muted)]">
                      {previewHotel.reviewCount && previewHotel.reviewCount > 0 && previewHotel.rating
                        ? `${previewHotel.rating.toFixed(1)} / 5 (${previewHotel.reviewCount} verified stays)`
                        : 'Verified Partner Sanctuary'}
                    </span>
                  </div>
                  <Badge className="bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] border border-[#C68B3C]/25 font-bold">
                    Official Partner Stay
                  </Badge>
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dds-ink-muted)] mb-2">
                    Sanctuary Description
                  </h4>
                  <p className="text-sm text-[var(--dds-ink-secondary)] leading-relaxed">
                    {previewHotel.description || "A premier Kashmiri estate designed for discerning travelers. Immerse yourself in authentic cedar architecture, panoramic views of snow-clad peaks, and personalized hospitality."}
                  </p>
                </div>

                <div>
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dds-ink-muted)] mb-2">
                    Featured Amenities & Inclusions
                  </h4>
                  <div className="grid grid-cols-2 gap-2">
                    {(previewHotel.amenities || ['WiFi', 'Restaurant', 'Heating', 'Shikara Dock']).map((amenity) => (
                      <div key={amenity} className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] text-xs font-bold text-[var(--dds-ink-primary)]">
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                        <span>{amenity}</span>
                      </div>
                    ))}
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] text-xs font-bold text-[var(--dds-ink-primary)]">
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Complimentary Shikara</span>
                    </div>
                    <div className="flex items-center gap-2 p-2.5 rounded-xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] text-xs font-bold text-[var(--dds-ink-primary)]">
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>24/7 Power Backup</span>
                    </div>
                  </div>
                </div>

                {/* Room Types Overview */}
                {previewHotel.roomTypes && previewHotel.roomTypes.length > 0 && (
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--dds-ink-muted)] mb-3">
                      Available Chamber Categories
                    </h4>
                    <div className="space-y-2">
                      {previewHotel.roomTypes.map(room => (
                        <div key={room.id} className="flex items-center justify-between p-3 rounded-2xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)]">
                          <div>
                            <p className="text-xs font-bold text-[var(--dds-ink-primary)]">{room.name}</p>
                            <p className="text-[10px] text-[var(--dds-ink-muted)]">Max Capacity: {room.capacity || 2} Adults</p>
                          </div>
                          <div className="text-right">
                            <p className="text-sm font-bold text-[var(--dds-accent-saffron-ink)]">₹{room.price ? room.price.toLocaleString() : (previewHotel.pricePerNight || 6500).toLocaleString()}</p>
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
                    Proceed to Reserve This Sanctuary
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
              </div>
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* Reservation & Quote Dialog */}
      <Dialog open={!!bookingHotel} onOpenChange={(open) => !open && setBookingHotel(null)}>
        <DialogContent className="max-w-xl bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] rounded-2xl p-6 sm:p-8">
          <DialogHeader className="mb-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] text-[10px] font-bold uppercase tracking-wider w-fit mb-2">
              <Sparkles className="w-3 h-3" /> Guaranteed Estate Reservation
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
                      disabled={(date) => {
                        const today = new Date();
                        today.setHours(0, 0, 0, 0);
                        return date < today;
                      }}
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
                    {[1, 2, 3, 4, 5, 6].map(n => (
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
                          {room.name} (₹{room.price ? room.price.toLocaleString() : (bookingHotel.pricePerNight || 6500).toLocaleString()}/n)
                        </SelectItem>
                      ))
                    ) : (
                      <SelectItem value="std">
                        Luxury Sanctuary Suite (₹{(bookingHotel?.pricePerNight || 6500).toLocaleString()}/n)
                      </SelectItem>
                    )}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Price Breakdown Calculation */}
            {calculateNights() > 0 ? (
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
                  <span className="text-sm font-bold text-[var(--dds-ink-primary)]">Total Curation Estimate</span>
                  <span className="text-lg font-bold text-[var(--dds-accent-saffron-ink)]">
                    ₹{calculateTotal().toLocaleString()}
                  </span>
                </div>
                <p className="text-[10px] text-[var(--dds-ink-muted)] leading-normal">
                  *Includes complimentary breakfast, all applicable luxury taxes, and direct Shikara lake transit.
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
              disabled={calculateNights() <= 0}
            >
              Submit Reservation Enquiry
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Footer />
      <FloatingActions />
    </div>
  );
}
