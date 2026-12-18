import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { 
  Plane, CalendarDays, Wallet, Users, Loader2, Sparkles, Compass, 
  Building, CheckCircle2, ArrowRight, Camera, Video, Heart, Utensils,
  ChevronRight, ArrowLeft, ShieldCheck, MapPin, BadgePercent, Check,
  Headphones, Phone, MessageCircle, Car
} from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { ItineraryTimeline, PriceBreakdown } from '@/components/dds';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useLeadCapture } from '@/contexts/LeadCaptureContext';
import { API_BASE_URL } from '@/lib/api';
import { cn } from '@/lib/utils';

// Static Itinerary Curation Presets based on Territory
const ITINERARY_PRESETS: Record<string, { title: string; days: { title: string; desc: string; highlight: string }[] }> = {
  srinagar: {
    title: "Srinagar Central Curations",
    days: [
      { title: "Day 1: Arrival & Dal Lake Shikara Curation", desc: "Arrive at Srinagar airport. Experience a private, chauffeured transfer to your luxury estate. In the evening, step onto a hand-crafted shikara for a sunset cruise around Dal Lake's floating gardens.", highlight: "Private sunset Shikara ride" },
      { title: "Day 2: Shalimar & Nishat Mughal Gardens", desc: "Spend the day touring the historic Mughal Gardens built by Jahangir. Explore terraced lawns, cascading fountains, and ancient Chinar trees with a local heritage curator.", highlight: "Premium Mughal heritage tour" },
      { title: "Day 3: Heritage Artisans & Old City Excursion", desc: "Walk through the historic lanes of Old Srinagar. Visit landmark shrines like Jamia Masjid and Shah-e-Hamdan, followed by a private demonstration of silk-carpet weaving.", highlight: "Silk weaving masterclass" }
    ]
  },
  gulmarg: {
    title: "Gulmarg Alpine Meadows Odyssey",
    days: [
      { title: "Day 1: Transit to Gulmarg Alpine Slopes", desc: "Drive up the winding pine forests from Srinagar to Gulmarg. Check into your premium alpine estate with stunning views of the Affarwat mountain range.", highlight: "High altitude scenic drive" },
      { title: "Day 2: Gondola Expedition & Phase 2 Slopes", desc: "Board the Gulmarg Gondola (one of the highest cable cars in the world) to Phase 1 & 2. Enjoy guided snow walks or ski curations on premium powdery slopes.", highlight: "Gondola cable car Phase 2 access" },
      { title: "Day 3: Outer Circular Walk & Local Shrines", desc: "Take a walking tour of the local 19th-century St. Mary's Church and Shiva temple, followed by a cozy afternoon in a luxury wood-cabin tea lounge.", highlight: "Luxury alpine tea curation" }
    ]
  },
  pahalgam: {
    title: "Pahalgam Valley & Alpine Rivers Escape",
    days: [
      { title: "Day 1: Transit to Valley of Shepherds", desc: "Drive through saffron fields and apple orchards to Pahalgam. Enjoy a quiet evening strolling alongside the rushing turquoise waters of the Lidder River.", highlight: "Saffron territory transit" },
      { title: "Day 2: Aru & Betaab Valley Guided Excursions", desc: "Explore the picturesque Betaab Valley (named after the famous Bollywood movie) and the pristine meadows of Aru Valley in private luxury 4x4 vehicles.", highlight: "Private local valley tours" },
      { title: "Day 3: Baisaran Valley High-Meadows Trek", desc: "Ride ponies up the cedar-wood trails to Baisaran Meadow, affectionately known as the 'Mini Switzerland of India' for its endless pine lawns.", highlight: "Scenic horseback trail ride" }
    ]
  },
  sonamarg: {
    title: "Sonamarg Meadow of Gold Expedition",
    days: [
      { title: "Day 1: Srinagar to Sonamarg alpine valley drive", desc: "Transit to Sonamarg along the roaring Sindh River. Check in at your luxury riverside chalet and enjoy the crisp glacier breezes.", highlight: "Glacial river valley drive" },
      { title: "Day 2: Thajiwas Glacier Sledding & Horse Trek", desc: "Trek on horseback or take local snow-sleds up the slopes of the magnificent Thajiwas Glacier, surrounded by cascading alpine waterfalls.", highlight: "Guided Thajiwas glacier trek" },
      { title: "Day 3: High-Altitude Zero Point Exploration", desc: "Drive up the thrilling loops of Zojila Pass to reach Zero Point, a year-round snow wonderland bordering Ladakh. Enjoy tea amidst snow peaks.", highlight: "Zojila pass high altitude drive" }
    ]
  },
  "full-tour": {
    title: "Grand Kashmir Curators Curation",
    days: [
      { title: "Day 1: Srinagar Arrival & Shikara Cruise", desc: "Chauffeured arrival at Srinagar. Embark on a private sunset shikara ride around Dal Lake, staying on a premium heritage houseboat.", highlight: "Premium Houseboat check-in" },
      { title: "Day 2: Gulmarg Alpine Meadows & Gondola", desc: "Full-day excursion to Gulmarg. Experience the high-altitude Gondola cable car ride and stroll along the alpine golf course.", highlight: "Phase 1 Gondola ticket curation" },
      { title: "Day 3: Transit to Pahalgam via Saffron Fields", desc: "Drive to Pahalgam. Visit saffron farms and ruins of the ancient Avantiswami temple. Dine beside the Lidder River in the evening.", highlight: "Historic temple ruin excursion" },
      { title: "Day 4: Aru & Betaab Valleys Exploration", desc: "Excursion to the stunning local valleys of Pahalgam. Walk through coniferous forests and enjoy a luxury picnic on the banks of Aru brook.", highlight: "Artisan catered picnic" },
      { title: "Day 5: Return to Srinagar & Mughal Gardens Curation", desc: "Drive back to Srinagar. Tour Nishat and Shalimar gardens, followed by local shopping for hand-knit pashminas and organic saffron.", highlight: "Pashmina authenticity workshop" }
    ]
  }
};

export default function TripPlanner() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, isAuthenticated, token } = useAuth();
  const { openLeadModal, openCallbackModal } = useLeadCapture();

  const flightsRequested = searchParams.get('flights') === 'true';
  const initialOrigin = (searchParams.get('origin') || 'DEL').toUpperCase();
  const defaultFutureDate = new Date(Date.now() + 7 * 86400_000).toISOString().split('T')[0];
  const initialFlightDate = searchParams.get('date') || defaultFutureDate;
  const initialTravelersParam = searchParams.get('travelers') || '2';

  const [flightOrigin, setFlightOrigin] = useState(initialOrigin);
  const flightDate = initialFlightDate;
  const [flightOffers, setFlightOffers] = useState<any[]>([]);
  const [flightSimulated, setFlightSimulated] = useState(false);
  const [flightsLoading, setFlightsLoading] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isBooking, setIsBooking] = useState(false);
  const [activeTab, setActiveTab] = useState<'itinerary' | 'hotels' | 'cabs' | 'addons'>('itinerary');
  const [showItinerary, setShowItinerary] = useState(false);

  const fetchInboundFlights = useCallback(async (originCode: string, dateStr: string, adultsStr: string) => {
    setFlightsLoading(true);
    try {
      const adultsNum = Math.max(1, parseInt(adultsStr, 10) || 2);
      const res = await fetch(
        `${API_BASE_URL}/flights/search?origin=${encodeURIComponent(originCode)}&destination=SXR&date=${encodeURIComponent(dateStr)}&adults=${adultsNum}`
      );
      if (res.ok) {
        const data = await res.json();
        setFlightOffers(Array.isArray(data?.offers) ? data.offers : []);
        setFlightSimulated(Boolean(data?.isSimulation));
      }
    } catch {
      toast.error('Failed to retrieve flight schedules');
    } finally {
      setFlightsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (flightsRequested) {
      fetchInboundFlights(initialOrigin, initialFlightDate, initialTravelersParam);
    }
  }, [flightsRequested, initialOrigin, initialFlightDate, initialTravelersParam, fetchInboundFlights]);

  // Selection States (initialized from query params when navigated from Hero)
  const [formData, setFormData] = useState(() => {
    const destParam = (searchParams.get('destination') || '').toLowerCase();
    const mappedDest = ['srinagar', 'gulmarg', 'pahalgam', 'sonamarg'].includes(destParam)
      ? destParam
      : 'full-tour';
    const pax = parseInt(initialTravelersParam, 10) || 2;
    const mappedTravelers = pax === 1 ? 'Solo' : pax === 2 ? 'Couple' : pax <= 5 ? 'Family' : 'Group';
    return {
      destination: mappedDest,
      duration: '5',
      accommodation: '4-star',
      budget: 'Luxury',
      travelers: mappedTravelers,
    };
  });

  // Customizer selections
  const [hotelTier, setHotelTier] = useState<'3-star' | '4-star' | '5-star' | 'houseboat'>('4-star');
  const [cabTier, setCabTier] = useState<'sedan' | 'suv' | 'crysta' | 'coach'>('suv');
  const [addons, setAddons] = useState<Record<string, boolean>>({
    photographer: false,
    drone: false,
    decor: false,
    dinner: false,
  });

  // Keep customize options synced when user changes initial form inputs
  useEffect(() => {
    if (formData.accommodation === '3-star') setHotelTier('3-star');
    if (formData.accommodation === '4-star') setHotelTier('4-star');
    if (formData.accommodation === '5-star') setHotelTier('5-star');
    if (formData.accommodation === 'houseboat') setHotelTier('houseboat');
  }, [formData.accommodation]);

  // Pricing Logic
  const getCalculatedPrice = () => {
    const days = parseInt(formData.duration) || 3;
    let basePricePerDay = 5000;
    
    if (formData.travelers === 'Solo') basePricePerDay = 5000;
    if (formData.travelers === 'Couple') basePricePerDay = 8000;
    if (formData.travelers === 'Family') basePricePerDay = 12000;
    if (formData.travelers === 'Group') basePricePerDay = 18000;

    let hotelCost = 0;
    if (hotelTier === '3-star') hotelCost = 2500 * days;
    if (hotelTier === '4-star') hotelCost = 5000 * days;
    if (hotelTier === '5-star') hotelCost = 11000 * days;
    if (hotelTier === 'houseboat') hotelCost = 7500 * days;

    let cabCost = 0;
    if (cabTier === 'sedan') cabCost = 2500 * days;
    if (cabTier === 'suv') cabCost = 4000 * days;
    if (cabTier === 'crysta') cabCost = 6000 * days;
    if (cabTier === 'coach') cabCost = 9500 * days;

    let addonCost = 0;
    if (addons.photographer) addonCost += 5000;
    if (addons.drone) addonCost += 8000;
    if (addons.decor) addonCost += 3000;
    if (addons.dinner) addonCost += 4500;

    const netPrice = (basePricePerDay * days) + hotelCost + cabCost + addonCost;
    return {
      netPrice,
      taxes: Math.round(netPrice * 0.05), // GST 5%
      total: Math.round(netPrice * 1.05)
    };
  };

  const currentPrices = getCalculatedPrice();

  const handleGenerate = async () => {
    setIsSubmitting(true);
    // Simulate complex AI Curation engine compilation
    await new Promise(resolve => setTimeout(resolve, 1500));
    setIsSubmitting(false);
    setShowItinerary(true);
    toast.success('Your premium package curation is ready for review!');
  };

  const handleBookPackage = async () => {
    const selectedPreset = ITINERARY_PRESETS[formData.destination] || ITINERARY_PRESETS['full-tour'];

    if (!isAuthenticated) {
      // Capture lead smoothly with progressive profiling prefilled with their customized journey
      openLeadModal({
        destination: formData.destination,
        packageTitle: `Custom ${formData.duration}-Day ${selectedPreset.title}`,
        sourceCta: 'TRIP_PLANNER_CAPTURE'
      });
      return;
    }

    setIsBooking(true);
    try {
      const response = await fetch(`${API_BASE_URL}/bookings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          type: 'package',
          itemName: `Custom ${formData.duration}-Day ${selectedPreset.title}`,
          bookingDate: new Date().toISOString(),
          totalAmount: currentPrices.total,
          details: {
            destination: formData.destination,
            duration: formData.duration,
            hotelTier,
            cabTier,
            addons,
            travelers: formData.travelers,
            itinerary: selectedPreset.days,
            pricingBreakdown: currentPrices
          }
        })
      });

      if (response.ok) {
        toast.success('Package secured! Opening your liaison dashboard...');
        navigate('/profile');
      } else {
        const err = await response.json();
        toast.error(err.error || 'Failed to process booking.');
      }
    } catch (error) {
      console.error('Booking submission error:', error);
      toast.error('Network failure while registering curation.');
    } finally {
      setIsBooking(false);
    }
  };

  const selectedPreset = ITINERARY_PRESETS[formData.destination] || ITINERARY_PRESETS['full-tour'];

  return (
    <div className="min-h-screen flex flex-col bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] dds-transition">
      <Navbar />

      <main className="flex-1 pt-24 pb-20">
        
        {/* Inbound Flight Search Results Panel */}
        {(flightsRequested || flightOffers.length > 0) && (
          <div className="container mx-auto px-4 sm:px-6 max-w-5xl mb-10">
            <div className="rounded-2xl bg-[var(--dds-bg-surface)] border dds-hairline p-6 sm:p-8 shadow-[var(--dds-shadow-raised)]">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b dds-hairline">
                <div>
                  <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[var(--dds-accent-saffron-ink)] font-semibold">
                    <Plane className="w-4 h-4" />
                    <span>Srinagar (SXR) Inbound Flight Results</span>
                    {flightSimulated && (
                      <span className="px-2 py-0.5 rounded bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] text-[10px]">
                        Estimated Schedule
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--dds-ink-muted)] mt-1">
                    Route: <strong>{flightOrigin} → SXR</strong> on <strong>{flightDate}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Select
                    value={flightOrigin}
                    onValueChange={(val) => {
                      setFlightOrigin(val);
                      fetchInboundFlights(val, flightDate, initialTravelersParam);
                    }}
                  >
                    <SelectTrigger className="w-36 h-9 text-xs font-semibold rounded-lg dds-hairline">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {['DEL', 'BOM', 'BLR', 'HYD', 'MAA', 'CCU', 'ATQ'].map((code) => (
                        <SelectItem key={code} value={code}>
                          From {code}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={flightsLoading}
                    onClick={() => fetchInboundFlights(flightOrigin, flightDate, initialTravelersParam)}
                    className="h-9 text-xs font-semibold rounded-lg dds-hairline"
                  >
                    {flightsLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Refresh'}
                  </Button>
                </div>
              </div>

              {flightsLoading ? (
                <div className="py-10 text-center text-xs text-[var(--dds-ink-muted)] flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--dds-accent-saffron-ink)]" />
                  <span>Querying inbound routes to Srinagar (SXR)...</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 pt-5">
                  {flightOffers.slice(0, 6).map((offer) => (
                    <div
                      key={offer.offerId}
                      className="p-4 rounded-xl bg-[var(--dds-bg-subtle)]/65 border dds-hairline flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-[var(--dds-ink-primary)]">{offer.airlineName}</span>
                        <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-secondary)]">
                          {offer.stops === 0 ? 'Non-Stop' : `${offer.stops} Stop`}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-[var(--dds-ink-muted)]">
                        {String(offer.departureTime || '').slice(11, 16)} {offer.originCode} →{' '}
                        {String(offer.arrivalTime || '').slice(11, 16)} {offer.destinationCode}
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t dds-hairline">
                        <span className="font-mono font-bold text-[var(--dds-brand-primary)]">
                          ₹{Number(offer.totalAmount || 0).toLocaleString('en-IN')}
                        </span>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            openLeadModal({
                              sourceCta: 'FLIGHT_PLANNER_BUNDLE',
                              intent: `Bundle ${offer.airlineName} (${offer.originCode}→SXR on ${flightDate}) with Kashmir Tour`,
                            })
                          }
                          className="h-8 px-2.5 text-xs font-semibold text-[var(--dds-brand-primary)]"
                        >
                          Bundle Trip →
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Step 1: Initial Parameters intake */}
        {!showItinerary ? (
          <div className="container mx-auto px-4 sm:px-6 max-w-5xl">
            <div className="text-center mb-12 space-y-4">
              <p className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.2em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                <Compass className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Bespoke Curation Console</span>
              </p>
              <h1 className="dds-editorial-title text-4xl sm:text-5xl md:text-6xl text-[var(--dds-ink-primary)] tracking-tight">
                Curate Your Kashmir Journey
              </h1>
              <p className="text-[var(--dds-ink-secondary)] text-sm sm:text-base max-w-2xl mx-auto leading-relaxed">
                Select your valley corridor, stay class, and pace below to assemble a real-time day-by-day itinerary with transparent taxes.
              </p>
            </div>

            <div className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-8 md:p-10 shadow-[var(--dds-shadow-raised)] space-y-8">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {/* Territory */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">Territory</label>
                  <Select value={formData.destination} onValueChange={(v) => setFormData({...formData, destination: v})}>
                    <SelectTrigger className="h-12 bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl text-[var(--dds-ink-primary)] px-4 font-semibold">
                      <SelectValue placeholder="Destination" />
                    </SelectTrigger>
                    <SelectContent className="bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-primary)] rounded-xl">
                      <SelectItem value="srinagar">Srinagar Central</SelectItem>
                      <SelectItem value="gulmarg">Gulmarg Resort Town</SelectItem>
                      <SelectItem value="pahalgam">Pahalgam Valley</SelectItem>
                      <SelectItem value="sonamarg">Sonamarg Alpine Valley</SelectItem>
                      <SelectItem value="full-tour">Complete Kashmir Tour</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Duration */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">Duration</label>
                  <Select value={formData.duration} onValueChange={(v) => setFormData({...formData, duration: v})}>
                    <SelectTrigger className="h-12 bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl text-[var(--dds-ink-primary)] px-4 font-semibold">
                      <SelectValue placeholder="Duration" />
                    </SelectTrigger>
                    <SelectContent className="bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-primary)] rounded-xl">
                      <SelectItem value="3">3 Days (Highlights)</SelectItem>
                      <SelectItem value="5">5 Days (Standard)</SelectItem>
                      <SelectItem value="7">7 Days (Exhaustive)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Initial Hotel preference */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">Stay Tier</label>
                  <Select value={formData.accommodation} onValueChange={(v) => setFormData({...formData, accommodation: v})}>
                    <SelectTrigger className="h-12 bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl text-[var(--dds-ink-primary)] px-4 font-semibold">
                      <SelectValue placeholder="Estate Class" />
                    </SelectTrigger>
                    <SelectContent className="bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-primary)] rounded-xl">
                      <SelectItem value="3-star">Standard Estates</SelectItem>
                      <SelectItem value="4-star">Premium Estates</SelectItem>
                      <SelectItem value="5-star">Palatial VIP Estates</SelectItem>
                      <SelectItem value="houseboat">Heritage Houseboats</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Travelers */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">Travelers</label>
                  <Select value={formData.travelers} onValueChange={(v) => setFormData({...formData, travelers: v})}>
                    <SelectTrigger className="h-12 bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl text-[var(--dds-ink-primary)] px-4 font-semibold">
                      <SelectValue placeholder="Party Size" />
                    </SelectTrigger>
                    <SelectContent className="bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-primary)] rounded-xl">
                      <SelectItem value="Solo">Solo Traveler</SelectItem>
                      <SelectItem value="Couple">Couple (2 Guests)</SelectItem>
                      <SelectItem value="Family">Small Group (3-5)</SelectItem>
                      <SelectItem value="Group">Corporate / Large Group (6+)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Vibe */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)]">Travel Style</label>
                  <Select value={formData.budget} onValueChange={(v) => setFormData({...formData, budget: v})}>
                    <SelectTrigger className="h-12 bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl text-[var(--dds-ink-primary)] px-4 font-semibold">
                      <SelectValue placeholder="Style" />
                    </SelectTrigger>
                    <SelectContent className="bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-primary)] rounded-xl">
                      <SelectItem value="Standard">Balanced Comfort</SelectItem>
                      <SelectItem value="Luxury">Premium Curation</SelectItem>
                      <SelectItem value="Adventure">Active Trekking</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Generate Action */}
                <div className="flex items-end">
                  <Button 
                    onClick={handleGenerate}
                    disabled={isSubmitting}
                    className="w-full h-12 bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs sm:text-sm rounded-xl dds-transition"
                  >
                    {isSubmitting ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" /> Curating...
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        <Sparkles className="w-4 h-4 text-[#E4B169]" /> Compile Itinerary
                      </span>
                    )}
                  </Button>
                </div>
              </div>

              <div className="p-5 rounded-xl bg-[var(--dds-bg-subtle)] border dds-hairline flex items-start gap-4 text-left">
                <ShieldCheck className="w-6 h-6 text-[var(--dds-brand-primary)] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-[var(--dds-ink-primary)]">Transparent Tariff & Operator Matching</h2>
                  <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed mt-1">
                    Pricing displays verified base stay, chauffeur allowances, and 5% GST without hidden markups. Adjust tiers or addons anytime once compiled.
                  </p>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Step 2: Interactive results & dynamic customization panel */
          <div className="container mx-auto px-4 sm:px-6 max-w-7xl">
            <button 
              type="button"
              onClick={() => setShowItinerary(false)}
              className="inline-flex items-center gap-2 text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)] mb-6 dds-transition text-xs font-semibold uppercase tracking-wider"
            >
              <ArrowLeft className="w-4 h-4" /> Adjust parameters
            </button>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              
              {/* Left Column: Itinerary Details (7 Cols) */}
              <div className="lg:col-span-7 space-y-6">
                <div className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-8 shadow-[var(--dds-shadow-raised)] text-left space-y-6">
                  <div className="flex items-center justify-between border-b dds-hairline pb-4">
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
                        Compiled Curation
                      </p>
                      <h2 className="dds-editorial-title text-2xl sm:text-3xl text-[var(--dds-ink-primary)] mt-0.5">
                        {selectedPreset.title}
                      </h2>
                    </div>
                    <BadgePercent className="w-7 h-7 text-[var(--dds-brand-primary)]" />
                  </div>

                  <ItineraryTimeline
                    days={selectedPreset.days.slice(0, parseInt(formData.duration)).map((day, idx) => ({
                      day: idx + 1,
                      title: day.title,
                      description: day.desc,
                      highlights: day.highlight ? [day.highlight] : [],
                    }))}
                  />
                </div>
              </div>

              {/* Right Column: Customizer Controls & Pricing (5 Cols) */}
              <div className="lg:col-span-5 space-y-6">
                
                {/* Switcher Command Console */}
                <div className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-7 shadow-[var(--dds-shadow-raised)] text-left">
                  <h3 className="text-base font-semibold text-[var(--dds-ink-primary)] mb-5 border-b dds-hairline pb-3">
                    Customize Stay, Fleet & Add-ons
                  </h3>
                  
                  {/* Tab Selector */}
                  <div className="grid grid-cols-3 gap-1 mb-6 bg-[var(--dds-bg-subtle)] rounded-xl p-1 border dds-hairline">
                    {(['hotels', 'cabs', 'addons'] as const).map(tab => (
                      <button
                        key={tab}
                        type="button"
                        onClick={() => setActiveTab(tab)}
                        className={cn(
                          "py-2 rounded-lg text-xs font-semibold uppercase tracking-wider dds-transition",
                          activeTab === tab 
                            ? "bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)]" 
                            : "text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)]"
                        )}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>

                  {/* Tab: Hotels */}
                  {activeTab === 'hotels' && (
                    <div className="space-y-3">
                      <p className="text-xs text-[var(--dds-ink-muted)] mb-3 leading-relaxed">Select stay tier; total updates immediately.</p>
                      {[
                        { id: '3-star', label: 'Standard Estates', desc: 'AC Deluxe rooms with valley views.', price: '₹2,500/night' },
                        { id: '4-star', label: 'Premium Estates', desc: 'Walnut woodwork, heating & balconies.', price: '₹5,000/night' },
                        { id: '5-star', label: 'Palatial VIP Resorts', desc: 'Luxury spas & premier alpine access.', price: '₹11,000/night' },
                        { id: 'houseboat', label: 'Heritage Houseboat', desc: 'Cedar houseboats on Dal or Nigeen.', price: '₹7,500/night' }
                      ].map(h => (
                        <button
                          key={h.id}
                          type="button"
                          onClick={() => setHotelTier(h.id as any)}
                          className={cn(
                            "w-full p-4 rounded-xl border text-left flex items-start gap-3.5 dds-transition",
                            hotelTier === h.id 
                              ? "border-[var(--dds-brand-primary)] bg-[var(--dds-brand-primary-soft)] text-[var(--dds-ink-primary)]" 
                              : "dds-hairline bg-[var(--dds-bg-canvas)] hover:bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-secondary)]"
                          )}
                        >
                          <Building className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] shrink-0 mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between items-center gap-2 mb-0.5">
                              <span className="text-xs font-semibold text-[var(--dds-ink-primary)]">{h.label}</span>
                              <span className="text-[11px] font-mono font-semibold text-[var(--dds-brand-primary)]">{h.price}</span>
                            </div>
                            <p className="text-xs text-[var(--dds-ink-muted)] leading-snug">{h.desc}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Tab: Cabs */}
                  {activeTab === 'cabs' && (
                    <div className="space-y-3">
                      <p className="text-xs text-[var(--dds-ink-muted)] mb-3 leading-relaxed">Includes fuel, tolls & chauffeur allowance.</p>
                      {[
                        { id: 'sedan', label: 'Premium Sedan', desc: 'Dzire / Etios for up to 3 travellers.', price: '₹2,500/day' },
                        { id: 'suv', label: 'SUV Comfort', desc: 'Ertiga / SUV cruiser for families.', price: '₹4,000/day' },
                        { id: 'crysta', label: 'Innova Crysta VIP', desc: 'Captain seats & snow-capable clearance.', price: '₹6,000/day' },
                        { id: 'coach', label: 'Luxury Urbania', desc: '12-seater luxury mountain coach.', price: '₹9,500/day' }
                      ].map(c => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setCabTier(c.id as any)}
                          className={cn(
                            "w-full p-4 rounded-xl border text-left flex items-start gap-3.5 dds-transition",
                            cabTier === c.id 
                              ? "border-[var(--dds-brand-primary)] bg-[var(--dds-brand-primary-soft)] text-[var(--dds-ink-primary)]" 
                              : "dds-hairline bg-[var(--dds-bg-canvas)] hover:bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-secondary)]"
                          )}
                        >
                          <Car className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] shrink-0 mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between items-center gap-2 mb-0.5">
                              <span className="text-xs font-semibold text-[var(--dds-ink-primary)]">{c.label}</span>
                              <span className="text-[11px] font-mono font-semibold text-[var(--dds-brand-primary)]">{c.price}</span>
                            </div>
                            <p className="text-xs text-[var(--dds-ink-muted)] leading-snug">{c.desc}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Tab: Add-ons */}
                  {activeTab === 'addons' && (
                    <div className="space-y-3">
                      <p className="text-xs text-[var(--dds-ink-muted)] mb-3 leading-relaxed">Optional experiences added cleanly to your tariff.</p>
                      {[
                        { id: 'photographer', label: 'Documentary Photographer', icon: Camera, desc: 'Full-day sightseeing portrait coverage.', price: '₹5,000' },
                        { id: 'drone', label: 'Alpine Aerial Footage', icon: Video, desc: 'Stabilized 4K mountain clips where permitted.', price: '₹8,000' },
                        { id: 'decor', label: 'Honeymoon Suite Setup', icon: Heart, desc: 'Fresh flowers & Kahwa arrival curation.', price: '₹3,000' },
                        { id: 'dinner', label: 'Lidder Riverside Dinner', icon: Utensils, desc: 'Private 3-course Wazwan / Continental table.', price: '₹4,500' }
                      ].map(a => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setAddons(prev => ({ ...prev, [a.id]: !prev[a.id] }))}
                          className={cn(
                            "w-full p-4 rounded-xl border text-left flex items-start gap-3.5 dds-transition",
                            addons[a.id] 
                              ? "border-[var(--dds-brand-primary)] bg-[var(--dds-brand-primary-soft)] text-[var(--dds-ink-primary)]" 
                              : "dds-hairline bg-[var(--dds-bg-canvas)] hover:bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-secondary)]"
                          )}
                        >
                          <a.icon className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] shrink-0 mt-0.5" />
                          <div className="flex-1 min-w-0">
                            <div className="flex justify-between items-center gap-2 mb-0.5">
                              <span className="text-xs font-semibold text-[var(--dds-ink-primary)]">{a.label}</span>
                              <span className="text-[11px] font-mono font-semibold text-[var(--dds-brand-primary)]">{a.price}</span>
                            </div>
                            <p className="text-xs text-[var(--dds-ink-muted)] leading-snug">{a.desc}</p>
                          </div>
                          {addons[a.id] && (
                            <Check className="w-4 h-4 text-[var(--dds-brand-primary)] ml-auto self-center shrink-0" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Invoice Pricing Summary block */}
                <div className="space-y-4">
                  <PriceBreakdown
                    baseAmountInr={currentPrices.netPrice}
                    quantity={1}
                    unitLabel={`${formData.duration}-day curation`}
                    taxRatePct={5}
                    totalOverrideInr={currentPrices.total}
                    cancellationSummary="Operator cancellation schedule applies prior to final booking lock-in."
                  />

                  <div className="space-y-2.5">
                    <Button
                      onClick={handleBookPackage}
                      disabled={isBooking}
                      className="w-full h-12 bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-sm rounded-xl flex items-center justify-center gap-2"
                    >
                      {isBooking ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" /> Securing Package...
                        </>
                      ) : (
                        <>
                          Secure Curation & Book <ArrowRight className="w-4 h-4 text-[#E4B169]" />
                        </>
                      )}
                    </Button>

                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => openLeadModal({
                        destination: formData.destination,
                        packageTitle: `Custom ${formData.duration}-Day ${selectedPreset.title}`,
                        sourceCta: 'PLANNER_GET_CUSTOM_PKG'
                      })}
                      className="w-full h-11 dds-hairline font-semibold text-xs rounded-xl flex items-center justify-center gap-2"
                    >
                      <Sparkles className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
                      <span>Get Custom Operator Quotes</span>
                    </Button>

                    <button
                      type="button"
                      onClick={() => openCallbackModal({ sourceCta: 'PLANNER_EXPERT_TALK' })}
                      className="w-full text-center text-xs font-medium text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)] pt-1 dds-transition flex items-center justify-center gap-2"
                    >
                      <Headphones className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" />
                      <span>Talk to a Srinagar Concierge</span>
                    </button>
                  </div>
                </div>
              </div>

            </div>
          </div>
        )}
      </main>

      <Footer />
    </div>
  );
}
