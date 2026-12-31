import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { 
  Car, MapPin, Calendar, Clock, Users, Plane, MapIcon, Navigation,
  Loader2, CheckCircle, CheckCircle2, Shield, AlertCircle, ArrowRight, ArrowLeftRight, Briefcase, Minus, Plus, Smartphone, Sparkles, Send, IndianRupee, Sliders,
  MessageSquare, Star, User, Phone, Check, ShieldCheck, Map, ShoppingBag
} from 'lucide-react';
import { ResilientImage } from '@/components/dds/ResilientImage';
import ReviewSection from '@/components/reviews/ReviewSection';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import FloatingActions from '@/components/layout/FloatingActions';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Calendar as UICalendar } from '@/components/ui/calendar';
import { format } from 'date-fns';
import { toast } from 'sonner';
import { useCabs } from '@/hooks/useCMSData';
import { useQueryClient } from '@tanstack/react-query';
import { io } from 'socket.io-client';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import { cn } from '@/lib/utils';
import { dateKey, localDay, todayInMarket } from '@/lib/storefront';
import { API_BASE_URL, SOCKET_URL, DEFAULT_SOCKET_OPTIONS } from '@/lib/api';
import {
  AutoCabPopupCards,
  LiveCabMatch,
  LiveDispatchOffer,
} from '@/components/cabs/AutoCabPopupCards';

interface Cab {
  id: string;
  name: string;
  type: string;
  capacity: number;
  pricePerKm: number;
  basePrice: number;
  image: string | null;
  features: string[];
  isActive: boolean;
}

// Custom suggestions for fallback autocomplete
const popularLocations = [
  { name: "Srinagar Airport (SXR)", type: "airport" },
  { name: "Dal Lake Ghats, Srinagar", type: "sightseeing" },
  { name: "Lal Chowk, Srinagar", type: "city" },
  { name: "Nishat Mughal Gardens, Srinagar", type: "sightseeing" },
  { name: "Shalimar Mughal Gardens, Srinagar", type: "sightseeing" },
  { name: "Gulmarg Gondola Resort, Gulmarg", type: "sightseeing" },
  { name: "The Khyber Resort, Gulmarg", type: "hotel" },
  { name: "Pahalgam Main Market, Pahalgam", type: "city" },
  { name: "Betaab Valley, Pahalgam", type: "sightseeing" },
  { name: "Aru Valley, Pahalgam", type: "sightseeing" },
  { name: "Thajiwas Glacier, Sonamarg", type: "sightseeing" },
  { name: "Doodhpathri Meadows", type: "sightseeing" },
  { name: "Yousmarg Alpine Valley", type: "sightseeing" },
  { name: "Sopore Apple Town", type: "city" },
  { name: "Wular Lake, Bandipora", type: "sightseeing" },
  { name: "Gurez Valley (Dawar)", type: "sightseeing" },
  { name: "Lolab Valley, Kupwara", type: "sightseeing" },
];

function isBlockedFleetHeroUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.includes('photo-1549317661-bd32c8ce0db2')) return true;
  try {
    const parsed = new URL(trimmed, window.location.origin);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return true;
    const host = parsed.hostname.toLowerCase();
    return host === 'unsplash.com' || host.endsWith('.unsplash.com');
  } catch {
    return true;
  }
}

const RECENT_PLACES_KEY = 'kc_recent_cab_places';
const LUGGAGE_OPTIONS = [
  { id: 'cabin', label: 'Light / Cabin bags' },
  { id: 'standard', label: 'Standard suitcases' },
  { id: 'heavy', label: 'Heavy / Ski gear' },
] as const;

function formatVehicleType(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'Vehicle';
  return clean
    .replace(/_/g, ' ')
    .replace(/\bSuv\b/gi, 'SUV')
    .replace(/\bMuv\b/gi, 'MUV')
    .replace(/\bAc\b/gi, 'AC')
    .replace(/\b4x4\b/gi, '4x4')
    .replace(/\b[a-z]+/gi, (word) =>
      ['SUV', 'MUV', 'AC', '4x4'].includes(word.toUpperCase())
        ? word.toUpperCase()
        : word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    );
}

export default function Cabs() {
  const navigate = useNavigate();
  const { isAuthenticated, user, token, refreshBookings } = useAuth();
  const { addItem } = useCart();
  const queryClient = useQueryClient();
  const { data: dbCabs = [], isLoading: isLoadingCabs } = useCabs();

  const [selectedCab, setSelectedCab] = useState<any>(null);
  const [showCheckout, setShowCheckout] = useState(false);
  const [checkoutStatus, setCheckoutStatus] = useState<'idle' | 'processing' | 'success'>('idle');
  const [bookingRefNo, setBookingRefNo] = useState('');
  const [boardingPin, setBoardingPin] = useState('');

  // Real-Time PostgreSQL Dispatch & Auto Pop-Up States
  const [liveMatches, setLiveMatches] = useState<LiveCabMatch[]>([]);
  const [onlineDriversCount, setOnlineDriversCount] = useState(0);
  const [liveEstimatedKm, setLiveEstimatedKm] = useState<number | null>(null);
  const matchesRequest = useRef<AbortController | null>(null);
  const [corridorAdvisory, setCorridorAdvisory] = useState<{
    title?: string;
    message?: string;
    location?: string;
  } | null>(null);
  const [showAutoPopup, setShowAutoPopup] = useState(false);
  const [popupDismissedManually, setPopupDismissedManually] = useState(false);

  const [activeReservationId, setActiveReservationId] = useState<string | null>(null);
  const [activeReservationStatus, setActiveReservationStatus] = useState<string | null>(null);
  const [liveDispatchOffers, setLiveDispatchOffers] = useState<LiveDispatchOffer[]>([]);

  // Broadcast & Negotiation States (mapped cleanly from real CabDispatchOffer[])
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [driverOffers, setDriverOffers] = useState<any[]>([]);
  const [selectedOffer, setSelectedOffer] = useState<any>(null);
  const [isNegotiatingMap, setIsNegotiatingMap] = useState<Record<string, boolean>>({});
  const [counterValues, setCounterValues] = useState<Record<string, string>>({});
  const [isDriverResponding, setIsDriverResponding] = useState<Record<string, boolean>>({});
  const [finalAgreedFare, setFinalAgreedFare] = useState<number>(0);
  const [allocatedDriver, setAllocatedDriver] = useState<any>(null);

  // Tracking timeline console state (synced from real DB status)
  const [isTracking, setIsTracking] = useState(false);
  const [trackingStep, setTrackingStep] = useState(0);

  // Form states
  const trip = new URLSearchParams(window.location.search);
  const initialPax = Math.max(1, Math.min(16, Number(trip.get('adults') || 2) + Number(trip.get('children') || 0) || 2));
  const [passengers, setPassengers] = useState<number>(initialPax);
  const [luggageTier, setLuggageTier] = useState<'cabin' | 'standard' | 'heavy'>('standard');
  const [recentPlaces, setRecentPlaces] = useState<string[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(RECENT_PLACES_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string').slice(0, 5) : [];
    } catch {
      return [];
    }
  });
  const airportDrop = /airport|\bsxr\b/i.test(trip.get('drop') || '');
  const [tripType, setTripType] = useState(trip.get('pickup') && !airportDrop && !/airport|\bsxr\b/i.test(trip.get('pickup')!) ? 'outstation' : 'airport');
  const [airportDirection, setAirportDirection] = useState(airportDrop ? 'departure' : 'arrival');

  const rememberPlace = (place: string) => {
    const clean = place.trim();
    if (!clean) return;
    setRecentPlaces((prev) => {
      const next = [clean, ...prev.filter((p) => p.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
      try {
        localStorage.setItem(RECENT_PLACES_KEY, JSON.stringify(next));
      } catch {
        // Ignore private-mode storage errors
      }
      return next;
    });
  };

  const handleSwapRoute = () => {
    if (tripType === 'airport') {
      setAirportDirection((prev) => (prev === 'arrival' ? 'departure' : 'arrival'));
    }
    const prevPickup = pickupInput;
    const prevPickupCoords = pickupCoords;
    setPickupInput(dropInput);
    setDropInput(prevPickup);
    setPickupCoords(dropCoords);
    setDropCoords(prevPickupCoords);
  };
  
  // Location Autocomplete states
  const [pickupInput, setPickupInput] = useState(trip.get('pickup') || '');
  const [dropInput, setDropInput] = useState(trip.get('drop') || '');
  const [showPickupSuggestions, setShowPickupSuggestions] = useState(false);
  const [showDropSuggestions, setShowDropSuggestions] = useState(false);
  
  const [bookingDate, setBookingDate] = useState(trip.get('checkIn') || trip.get('date') || '');
  const [bookingTime, setBookingTime] = useState(trip.get('scheduleTime') || '09:00');
  const [returnDate, setReturnDate] = useState('');

  const mapOfferToUiCard = (
    offer: LiveDispatchOffer,
    matchedCab?: {
      id: string;
      name: string;
      type: string;
      capacity: number;
      pricePerKm: number;
      basePrice: number;
      image: string | null;
      features: string[];
    }
  ) => {
    const statusMap: Record<string, string> = {
      OFFERED: 'received',
      DRIVER_ACCEPTED: 'accepted',
      COUNTERED_BY_DRIVER: 'countered',
      COUNTERED_BY_TOURIST: 'countered',
      ACCEPTED: 'accepted',
      DECLINED: 'rejected',
      CLOSED: 'rejected',
      EXPIRED: 'rejected',
    };
    return {
      id: offer.id,
      driverName: offer.driverName,
      driverPhone: offer.driverPhone || null,
      driverRating: offer.driverRating,
      driverTours: offer.driverTrips,
      vehicleName: offer.vehicleName,
      vehicleType: offer.vehicleType,
      vehicleImage: offer.vehicleImage || matchedCab?.image || '/images/tourist_innova.png',
      capacity: offer.capacity,
      luggage: offer.luggageCapacity,
      features: matchedCab?.features || [
        ...(offer.snowChains ? ['Snow Chains Equipped'] : []),
        ...(offer.fourWheelDrive ? ['4x4 Winter Drivetrain'] : []),
        ...(offer.unionVerified ? ['Taxi Union Verified'] : []),
      ],
      initialBid: offer.initialFare,
      currentBid: offer.driverFare,
      touristCounter: offer.touristCounter,
      status: statusMap[offer.status] || 'received',
      rawStatus: offer.status,
      driverMessage: offer.driverMessage,
      registrationNo: offer.vehicleRegNo,
      etaMinutes: offer.etaMinutes,
      cabObject: matchedCab || {
        id: offer.cabId,
        name: offer.vehicleName,
        type: offer.vehicleType,
        capacity: offer.capacity,
        image: offer.vehicleImage || '/images/tourist_innova.png',
        features: offer.snowChains ? ['Snow Chains Equipped'] : [],
      },
    };
  };

  const fetchLiveMatches = async () => {
    matchesRequest.current?.abort();
    const request = new AbortController();
    matchesRequest.current = request;
    try {
      const effectivePickup =
        tripType === 'airport' && airportDirection === 'arrival'
          ? 'Srinagar Airport (SXR)'
          : pickupInput.trim();
      const effectiveDrop =
        tripType === 'airport' && airportDirection === 'departure'
          ? 'Srinagar Airport (SXR)'
          : dropInput.trim();

      const qs = new URLSearchParams({
        pickup: effectivePickup,
        drop: effectiveDrop,
        tripType,
        pax: String(passengers),
      });
      const res = await fetch(`${API_BASE_URL}/cabs/live-matches?${qs.toString()}`,{signal:request.signal});
      if (!res.ok) return;
      const data = await res.json();
      if (request.signal.aborted) return;
      setLiveMatches(Array.isArray(data.matches) ? data.matches : []);
      setOnlineDriversCount(Number(data.onlineDriversCount || 0));
      setLiveEstimatedKm(data.estimatedKm > 0 ? Number(data.estimatedKm) : null);
      setCorridorAdvisory(data.corridorAdvisory || null);
    } catch {
      // Non-fatal; fallback to fleet cards
    }
  };

  const syncActiveReservation = async (resId: string) => {
    const authJwt = token || localStorage.getItem('auth_token');
    if (!authJwt || !resId) return;
    try {
      const res = await fetch(`${API_BASE_URL}/cabs/ride-requests/${resId}`, {
        headers: { Authorization: `Bearer ${authJwt}` },
      });
      if (!res.ok) return;
      const data = await res.json();
      setActiveReservationStatus(data.status || null);
      if (data.securityPin) setBoardingPin(data.securityPin);
      if (data.voucherReference) setBookingRefNo(data.voucherReference);

      const offers: LiveDispatchOffer[] = Array.isArray(data.offers) ? data.offers : [];
      setLiveDispatchOffers(offers);
      setDriverOffers(offers.map((o) => mapOfferToUiCard(o)));

      const upperStatus = String(data.status || '').toUpperCase();
      if (upperStatus === 'DISPATCHED') setTrackingStep(1);
      else if (upperStatus === 'AT_PICKUP') setTrackingStep(2);
      else if (upperStatus === 'ON_TRIP') setTrackingStep(3);
      else if (upperStatus === 'COMPLETED') setTrackingStep(4);

      if (['DISPATCHED', 'AT_PICKUP', 'ON_TRIP', 'COMPLETED'].includes(upperStatus) && data.driverName) {
        if (data.agreedFare > 0) setFinalAgreedFare(data.agreedFare);
        setAllocatedDriver({
          driverName: data.driverName,
          driverPhone: data.driverPhone || null,
          registrationNo: data.vehicleRegNo,
          driverRating: data.driverRating,
          driverTours: data.driverTours,
          currentBid: data.agreedFare || data.totalCost || finalAgreedFare,
        });
      }
    } catch {
      // Ignore transient poll errors
    }
  };

  const fetchLiveMatchesRef = useRef(fetchLiveMatches);
  fetchLiveMatchesRef.current = fetchLiveMatches;
  const syncActiveReservationRef = useRef(syncActiveReservation);
  syncActiveReservationRef.current = syncActiveReservation;
  const activeReservationIdRef = useRef(activeReservationId);
  activeReservationIdRef.current = activeReservationId;
  const popupDismissedRef = useRef(popupDismissedManually);
  popupDismissedRef.current = popupDismissedManually;

  useEffect(() => {
    setLiveMatches([]);
    setOnlineDriversCount(0);
    setLiveEstimatedKm(null);
    const timer = setTimeout(() => void fetchLiveMatchesRef.current(), 250);
    return () => { clearTimeout(timer); matchesRequest.current?.abort(); };
  }, [tripType, airportDirection, pickupInput, dropInput, passengers]);

  // Poll active reservation while searching / tracking for resilience
  useEffect(() => {
    if (!activeReservationId) return;
    const interval = setInterval(() => {
      void syncActiveReservationRef.current(activeReservationId);
    }, 4000);
    return () => clearInterval(interval);
  }, [activeReservationId, token]);

  // Real-time synchronization with Fleet, Live Drivers & Ride Dispatch
  useEffect(() => {
    const authJwt = token || localStorage.getItem('auth_token');
    const socket = io(SOCKET_URL, {
      ...DEFAULT_SOCKET_OPTIONS,
      ...(authJwt ? { auth: { token: authJwt } } : {}),
    });

    const refreshCabs = () => {
      queryClient.invalidateQueries({ queryKey: ['cms-cabs'] });
      void fetchLiveMatchesRef.current();
    };

    socket.on('connect', () => {
      socket.emit('join-room', 'cabs-public');
      if (user?.id) socket.emit('join-user', user.id);
    });

    socket.on('cabs-updated', refreshCabs);
    socket.on('fleet-updated', refreshCabs);
    socket.on('live-drivers-updated', refreshCabs);

    socket.on('driver-offer-accepted', (payload: { reservationId?: string; driverFare?: number }) => {
      toast.success('Chauffeur Accepted Your Ride Request!', {
        description: 'Review the agreed fare before confirming your booking.',
      });
      if (!popupDismissedRef.current) setShowAutoPopup(true);
      const nextId = payload?.reservationId || activeReservationIdRef.current;
      if (nextId) void syncActiveReservationRef.current(nextId);
    });

    socket.on('driver-counter-offer', (payload: { reservationId?: string; driverFare?: number; proposedFare?: number; driverName?: string }) => {
      toast.info('Driver Sent Live Counter-Offer', {
        description: 'Review the driver’s latest fare.',
      });
      if (!popupDismissedRef.current) setShowAutoPopup(true);
      const nextId = payload?.reservationId || activeReservationIdRef.current;
      if (nextId) void syncActiveReservationRef.current(nextId);
    });

    socket.on('cab-reservation-updated', (payload: { status?: string; reservation?: { id?: string; status?: string } }) => {
      const nextId = payload?.reservation?.id || activeReservationIdRef.current;
      if (nextId) void syncActiveReservationRef.current(nextId);
    });

    socket.on('trip-transitioned', (payload: { reservationId?: string; status?: string }) => {
      const nextId = payload?.reservationId || activeReservationIdRef.current;
      if (nextId) void syncActiveReservationRef.current(nextId);
    });

    socket.on('site-content-updated', (data: any) => {
      if (!data || !data.sectionKey || data.sectionKey === 'cabs') {
        refreshCabs();
      }
    });
    socket.on('new-system-event', (data: any) => {
      if (
        data?.booking?.entityType === 'cab' ||
        data?.message?.toLowerCase().includes('cab') ||
        data?.message?.toLowerCase().includes('fleet') ||
        data?.message?.toLowerCase().includes('vehicle')
      ) {
        refreshCabs();
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [queryClient, token, user?.id]);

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

  // Script loading
  const [googleMapsLoaded, setGoogleMapsLoaded] = useState(false);
  const [specialNotes, setSpecialNotes] = useState('');
  const pickupInputRef = useRef<HTMLInputElement>(null);
  const dropInputRef = useRef<HTMLInputElement>(null);

  // Leaflet map and geocoding states
  const [leafletLoaded, setLeafletLoaded] = useState(false);
  const [pickupCoords, setPickupCoords] = useState<{ lat: number; lon: number; name: string } | null>(null);
  const [dropCoords, setDropCoords] = useState<{ lat: number; lon: number; name: string } | null>(null);
  const [pickupSuggestions, setPickupSuggestions] = useState<any[]>([]);
  const [dropSuggestions, setDropSuggestions] = useState<any[]>([]);
  const [searchingPickup, setSearchingPickup] = useState(false);
  const [searchingDrop, setSearchingDrop] = useState(false);
  const [detectingGps, setDetectingGps] = useState(false);

  const mapRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);
  const pickupMarkerRef = useRef<any>(null);
  const dropMarkerRef = useRef<any>(null);
  const polylineRef = useRef<any>(null);

  // Dynamic Leaflet CSS and JS Script loader
  useEffect(() => {
    if ((window as any).L) {
      setLeafletLoaded(true);
      return;
    }

    const cssId = 'kc-leaflet-css';
    if (!document.getElementById(cssId)) {
      const cssLink = document.createElement('link');
      cssLink.id = cssId;
      cssLink.rel = 'stylesheet';
      cssLink.crossOrigin = 'anonymous';
      cssLink.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
      document.head.appendChild(cssLink);
    }

    const scriptId = 'kc-leaflet-js';
    const existingScript = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (existingScript) {
      const onExistingLoad = () => {
        const leafletApi = (window as unknown as { L?: { map?: unknown } }).L;
        if (leafletApi && typeof leafletApi.map === 'function') setLeafletLoaded(true);
      };
      existingScript.addEventListener('load', onExistingLoad, { once: true });
      return () => existingScript.removeEventListener('load', onExistingLoad);
    }

    const script = document.createElement('script');
    script.id = scriptId;
    script.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    script.crossOrigin = 'anonymous';
    script.async = true;
    script.onload = () => {
      const leafletApi = (window as unknown as { L?: { map?: unknown } }).L;
      if (leafletApi && typeof leafletApi.map === 'function') {
        setLeafletLoaded(true);
      }
    };
    script.onerror = () => {
      console.warn('[Cabs] Leaflet map library could not be loaded; route form remains available.');
    };
    document.head.appendChild(script);
  }, []);

  // Helper functions for GPS distance calculation
  const deg2rad = (deg: number) => deg * (Math.PI / 180);
  const getHaversineDistance = (c1: { lat: number; lon: number }, c2: { lat: number; lon: number }) => {
    const R = 6371; // Earth radius in km
    const dLat = deg2rad(c2.lat - c1.lat);
    const dLon = deg2rad(c2.lon - c1.lon);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(deg2rad(c1.lat)) * Math.cos(deg2rad(c2.lat)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  // Search autocomplete handler for Nominatim OpenStreetMap API
  const searchLocations = async (query: string, type: 'pickup' | 'drop') => {
    if (!query || query.length < 3) {
      if (type === 'pickup') setPickupSuggestions([]);
      else setDropSuggestions([]);
      return;
    }

    if (type === 'pickup') setSearchingPickup(true);
    else setSearchingDrop(true);

    try {
      // Bounding box constraint for J&K: [minLon, minLat, maxLon, maxLat]
      const viewbox = '73.5,32.0,76.5,35.0';
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(query + ', Jammu and Kashmir')}&format=json&addressdetails=1&limit=5&viewbox=${viewbox}&bounded=1`;
      
      const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
      if (res.ok) {
        const data = await res.json();
        const formatted = data.map((item: any) => {
          // Extract a shorter and cleaner display name
          const parts = item.display_name.split(',');
          const name = parts.slice(0, 3).join(',').trim();
          return {
            name,
            fullName: item.display_name,
            lat: parseFloat(item.lat),
            lon: parseFloat(item.lon)
          };
        });
        
        if (type === 'pickup') setPickupSuggestions(formatted);
        else setDropSuggestions(formatted);
      }
    } catch (err) {
      console.error('Nominatim search error:', err);
    } finally {
      if (type === 'pickup') setSearchingPickup(false);
      else setSearchingDrop(false);
    }
  };

  // Debounce effect for real-time geocoding search
  useEffect(() => {
    if (pickupInput && pickupInput !== (pickupCoords?.name || '')) {
      const delay = setTimeout(() => searchLocations(pickupInput, 'pickup'), 450);
      return () => {
        clearTimeout(delay);
      };
    } else {
      setPickupSuggestions([]);
    }
  }, [pickupInput]);

  useEffect(() => {
    if (dropInput && dropInput !== (dropCoords?.name || '')) {
      const delay = setTimeout(() => searchLocations(dropInput, 'drop'), 450);
      return () => {
        clearTimeout(delay);
      };
    } else {
      setDropSuggestions([]);
    }
  }, [dropInput]);

  // Geolocation detector
  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      toast.error('GPS Geolocation is not supported by your browser.');
      return;
    }

    setDetectingGps(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&addressdetails=1`);
          if (res.ok) {
            const data = await res.json();
            const addressParts = data.display_name.split(',');
            const cleanName = addressParts.slice(0, 3).join(',').trim();
            setPickupInput(cleanName);
            setPickupCoords({ lat, lon, name: cleanName });
            toast.success('Current location detected via GPS');
          } else {
            setPickupInput(`GPS Coordinate (${lat.toFixed(4)}, ${lon.toFixed(4)})`);
            setPickupCoords({ lat, lon, name: 'Current Location' });
          }
        } catch {
          setPickupInput(`GPS Coordinate (${lat.toFixed(4)}, ${lon.toFixed(4)})`);
          setPickupCoords({ lat, lon, name: 'Current Location' });
        } finally {
          setDetectingGps(false);
        }
      },
      () => {
        toast.error('Unable to fetch GPS location. Please enter manually.');
        setDetectingGps(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  // Hero section settings loaded dynamically
  const [heroTitle, setHeroTitle] = useState('Kashmir Fleet & Private Chauffeurs');
  const [heroSubtitle, setHeroSubtitle] = useState('Airport pickups, Mughal garden sightseeing, mountain passes, and North Kashmir routes with verified local drivers.');
  const [heroImage, setHeroImage] = useState('/images/kashmir/riverside-1280.webp');

  // Load Google Maps script dynamically
  useEffect(() => {
    if ((window as any).google && (window as any).google.maps) {
      setGoogleMapsLoaded(true);
      return;
    }
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
    if (!apiKey) return;

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${apiKey}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.onload = () => setGoogleMapsLoaded(true);
    document.head.appendChild(script);
  }, []);

  // Bind Google Maps Autocomplete if script is loaded successfully
  useEffect(() => {
    if (!googleMapsLoaded || !pickupInputRef.current || !dropInputRef.current) return;

    const options = {
      componentRestrictions: { country: 'in' },
      fields: ['address_components', 'geometry', 'formatted_address', 'name'],
    };

    const autocompletePickup = new (window as any).google.maps.places.Autocomplete(pickupInputRef.current, options);
    const autocompleteDrop = new (window as any).google.maps.places.Autocomplete(dropInputRef.current, options);

    autocompletePickup.addListener('place_changed', () => {
      const place = autocompletePickup.getPlace();
      setPickupInput(place.formatted_address || place.name || '');
    });

    autocompleteDrop.addListener('place_changed', () => {
      const place = autocompleteDrop.getPlace();
      setDropInput(place.formatted_address || place.name || '');
    });
  }, [googleMapsLoaded, tripType]);

  // Initialize Leaflet map
  useEffect(() => {
    if (!leafletLoaded || !mapRef.current || mapInstanceRef.current) return;

    const L = (window as any).L;
    if (!L || typeof L.map !== 'function') return;
    const map = L.map(mapRef.current, {
      zoomControl: false,
      attributionControl: false
    }).setView([34.0837, 74.7973], 12); // Centered on Srinagar

    // Theme-aware CartoDB basemap matching Kashmir Curators light/dark identity
    const isDark = document.documentElement.classList.contains('dark');
    const tileVariant = isDark ? 'dark_all' : 'rastertiles/voyager';
    L.tileLayer(`https://{s}.basemaps.cartocdn.com/${tileVariant}/{z}/{x}/{y}{r}.png`, {
      maxZoom: 20
    }).addTo(map);

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    mapInstanceRef.current = map;

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [leafletLoaded]);

  // Update Leaflet map markers and polyline route
  useEffect(() => {
    if (!leafletLoaded || !mapInstanceRef.current) return;

    const L = (window as any).L;
    if (!L || typeof L.divIcon !== 'function') return;
    const map = mapInstanceRef.current;

    // Remove existing layers
    if (pickupMarkerRef.current) {
      map.removeLayer(pickupMarkerRef.current);
      pickupMarkerRef.current = null;
    }
    if (dropMarkerRef.current) {
      map.removeLayer(dropMarkerRef.current);
      dropMarkerRef.current = null;
    }
    if (polylineRef.current) {
      map.removeLayer(polylineRef.current);
      polylineRef.current = null;
    }

    const markers: any[] = [];

    // Add Pickup Pin
    if (pickupCoords) {
      const pickupIcon = L.divIcon({
        html: `<div class="w-6 h-6 rounded-full bg-emerald-500 border-2 border-white flex items-center justify-center shadow-lg"><div class="w-2 h-2 rounded-full bg-white animate-pulse"></div></div>`,
        className: 'custom-pin-pickup',
        iconSize: [24, 24]
      });

      pickupMarkerRef.current = L.marker([pickupCoords.lat, pickupCoords.lon], { icon: pickupIcon })
        .addTo(map)
        .bindPopup(`<b>Pickup Location:</b><br/>${pickupCoords.name}`)
        .openPopup();

      markers.push([pickupCoords.lat, pickupCoords.lon]);
    }

    // Add Drop Pin
    if (dropCoords) {
      const dropIcon = L.divIcon({
        html: `<div class="w-6 h-6 rounded-full bg-red-500 border-2 border-white flex items-center justify-center shadow-lg"><div class="w-2 h-2 rounded-full bg-white"></div></div>`,
        className: 'custom-pin-drop',
        iconSize: [24, 24]
      });

      dropMarkerRef.current = L.marker([dropCoords.lat, dropCoords.lon], { icon: dropIcon })
        .addTo(map)
        .bindPopup(`<b>Drop Destination:</b><br/>${dropCoords.name}`);

      markers.push([dropCoords.lat, dropCoords.lon]);
    }

    // Paint Route Polyline
    if (markers.length === 2) {
      polylineRef.current = L.polyline(markers, {
        color: '#d4af37', // Kashmir Gold
        weight: 4,
        opacity: 0.8,
        dashArray: '10, 10'
      }).addTo(map);

      map.fitBounds(L.latLngBounds(markers), { padding: [50, 50] });
    } else if (markers.length === 1) {
      map.setView(markers[0], 14);
    }
  }, [leafletLoaded, pickupCoords, dropCoords]);

  // Fetch Page Configurations
  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/site-content`);
        if (res.ok) {
          const data = await res.json();
          if (data.fleetHero) {
            setHeroTitle(data.fleetHero.title || 'Kashmir Fleet & Private Chauffeurs');
            setHeroSubtitle(data.fleetHero.subtitle || 'Airport pickups, Mughal garden sightseeing, mountain passes, and North Kashmir routes.');
            const rawFleetImg = String(data.fleetHero.image_url || '');
            // Ignore known promotional/stock poster assets so hero stays authentic text-free Kashmir photography
            setHeroImage(
              isBlockedFleetHeroUrl(rawFleetImg)
                ? '/images/kashmir/riverside-1280.webp'
                : rawFleetImg.trim()
            );
          }
        }
      } catch (err) {
        console.error('Failed to load fleet configurations:', err);
      }
    };
    fetchSettings();
  }, []);

  // Airport coords auto-setter
  useEffect(() => {
    const airportCoords = { lat: 33.9930, lon: 74.7744, name: 'Srinagar Airport (SXR)' };
    if (tripType === 'airport') {
      if (airportDirection === 'arrival') {
        setPickupCoords(airportCoords);
        setPickupInput('Srinagar Airport (SXR)');
      } else {
        setDropCoords(airportCoords);
        setDropInput('Srinagar Airport (SXR)');
      }
    }
  }, [tripType, airportDirection]);

  useEffect(() => {
    setPickupCoords(prev => prev?.name === pickupInput || (prev?.name === 'Current Location' && pickupInput.startsWith('GPS Coordinate')) ? prev : null);
    setDropCoords(prev => prev?.name === dropInput ? prev : null);
  }, [pickupInput, dropInput]);

  const directDistance = pickupCoords && dropCoords ? getHaversineDistance(pickupCoords, dropCoords) : null;
  const distanceLabel = directDistance && Number.isFinite(directDistance) ? `${directDistance.toFixed(1)} km straight-line` : 'Check with driver';

  // Merge database items with standard UI categories
  const resolvedVehicles = dbCabs.length > 0 ? dbCabs.map(db => {
    // Determine intelligent fallback image ONLY if db.image is missing or empty
    let fallbackImagePath = "/images/tourist_innova.png";
    if (db.name?.toLowerCase().includes("sedan") || db.name?.toLowerCase().includes("etios") || db.name?.toLowerCase().includes("dzire")) {
      fallbackImagePath = "/images/tourist_sedan.png";
    } else if (db.name?.toLowerCase().includes("ertiga")) {
      fallbackImagePath = "/images/tourist_ertiga.png";
    } else if (db.name?.toLowerCase().includes("crysta") || (db.name?.toLowerCase().includes("innova") && db.name?.toLowerCase().includes("luxury"))) {
      fallbackImagePath = "/images/tourist_innova.png";
    } else if (db.name?.toLowerCase().includes("traveller") || db.name?.toLowerCase().includes("tempo") || db.name?.toLowerCase().includes("urbania")) {
      fallbackImagePath = "/images/tourist_tempo.png";
    }

    // Prioritize actual image URL uploaded/set in CMS
    const finalImage = (db.image && typeof db.image === 'string' && db.image.trim() !== '') 
      ? db.image.trim() 
      : fallbackImagePath;

    let parsedFeatures: string[] = [];
    if (Array.isArray(db.features)) {
      parsedFeatures = db.features;
    } else if (typeof db.features === 'string') {
      try {
        const parsed = JSON.parse(db.features);
        if (Array.isArray(parsed)) parsedFeatures = parsed;
      } catch {
        parsedFeatures = [];
      }
    }

    return {
      id: db.id,
      name: db.name,
      type: db.type,
      capacity: db.capacity,
      luggageCapacity: typeof db.luggageCapacity === 'number' && db.luggageCapacity > 0 ? db.luggageCapacity : null,
      snowChains: Boolean(db.snowChains),
      fourWheelDrive: Boolean(db.fourWheelDrive),
      unionVerified: Boolean(db.unionVerified),
      pricePerKm: db.pricePerKm,
      basePrice: db.basePrice,
      image: finalImage,
      features: parsedFeatures,
      availability: db.isActive !== false ? 'On request' : 'Maintenance'
    };
  }) : [];

  // Keep selectedCab synced in real-time when resolvedVehicles refreshes
  useEffect(() => {
    if (!selectedCab) {
      const id = new URLSearchParams(window.location.search).get('highlight');
      const match = resolvedVehicles.find(v=> v.id === id);
      if (match) setSelectedCab(match);
    }
    if (selectedCab && resolvedVehicles.length > 0) {
      const live = resolvedVehicles.find(v => v.id === selectedCab.id);
      if (live && (live.image !== selectedCab.image || live.name !== selectedCab.name || live.pricePerKm !== selectedCab.pricePerKm || live.basePrice !== selectedCab.basePrice)) {
        setSelectedCab(live);
      }
    }
  }, [resolvedVehicles, selectedCab]);

  // Submit real PostgreSQL ride request -> notifies live online drivers via Socket.IO & SSE
  const createLiveRideRequest = async (opts?: {
    preferredCab?: {
      id?: string;
      cabId?: string;
      type?: string;
      driverProfileId?: string | null;
      pricePerKm?: number;
      basePrice?: number;
      estimatedFare?: number | null;
    };
    preferredDriverProfileId?: string | null;
    customFare?: number;
    overridePickup?: string;
    overrideDrop?: string;
    overrideTripType?: string;
  }) => {
    if (!isAuthenticated) {
      toast.error('Please sign in to dispatch your live cab request');
      navigate(`/auth?redirect=${encodeURIComponent('/cabs'+window.location.search)}`);
      return;
    }

    const effectivePickup =
      opts?.overridePickup ||
      (tripType === 'airport' && airportDirection === 'arrival'
        ? 'Srinagar Airport (SXR)'
        : pickupInput.trim());
    const effectiveDrop =
      opts?.overrideDrop ||
      (tripType === 'airport' && airportDirection === 'departure'
        ? 'Srinagar Airport (SXR)'
        : dropInput.trim());

    const chosenCab = opts?.preferredCab || selectedCab;
    const startIso = `${bookingDate}T${bookingTime}:00+05:30`;
    const endIso = tripType === 'outstation' && returnDate ? `${returnDate}T18:00:00+05:30` : undefined;
    if (!chosenCab || !effectivePickup || !effectiveDrop || effectivePickup === effectiveDrop) {
      toast.error('Choose a vehicle, pickup and destination.');
      return;
    }
    if (!localDay(bookingDate) || !(Date.parse(startIso) > Date.now()) || (endIso && !(Date.parse(endIso) > Date.parse(startIso)))) {
      toast.error('Choose a future pickup time in Kashmir and a later return.');
      return;
    }
    if (chosenCab?.capacity && passengers > chosenCab.capacity) {
      toast.error('Choose a vehicle with enough seats for your group.');
      return;
    }

    setIsBroadcasting(true);
    setDriverOffers([]);
    setLiveDispatchOffers([]);
    setSelectedOffer(null);
    setTrackingStep(0);

    try {
      const authJwt = token || localStorage.getItem('auth_token') || '';
      const res = await fetch(`${API_BASE_URL}/cabs/ride-requests`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authJwt}`,
        },
        body: JSON.stringify({
          pickupLocation: effectivePickup,
          dropLocation: effectiveDrop,
          pickupLat: pickupCoords?.lat || undefined,
          pickupLng: pickupCoords?.lon || undefined,
          dropLat: dropCoords?.lat || undefined,
          dropLng: dropCoords?.lon || undefined,
          startDate: startIso,
          endDate: endIso,
          tripType: opts?.overrideTripType || tripType,
          requestedCabType: chosenCab?.type,
          preferredCabId: chosenCab?.cabId || chosenCab?.id,
          preferredDriverProfileId: opts?.preferredDriverProfileId || chosenCab?.driverProfileId || undefined,
          travelersCount: passengers,
          offeredFare: opts?.customFare,
          specialNotes: `${passengers} passenger${passengers === 1 ? '' : 's'}, luggage: ${luggageTier}. ${specialNotes || ''}`.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setIsBroadcasting(false);
        toast.error(data.error || 'Failed to dispatch cab request');
        return;
      }

      const reservation = data.rideRequest;
      const offers: LiveDispatchOffer[] = Array.isArray(data.offers) ? data.offers : [];

      setActiveReservationId(reservation.id);
      setActiveReservationStatus(reservation.status);
      setBookingRefNo(reservation.voucherReference || '');
      setLiveDispatchOffers(offers);
      setDriverOffers(
        offers.map((o) => mapOfferToUiCard(o, resolvedVehicles.find((v) => v.id === o.cabId)))
      );

      if (offers.length > 0) {
        toast.success(
          `Request Sent to ${offers.length} Live Chauffeur${offers.length > 1 ? 's' : ''}!`,
          { description: 'Live driver responses & counter-offers appear automatically below.' }
        );
      } else {
        toast.info('Ride request queued', {
          description: 'Waiting for an available driver.',
        });
      }
    } catch {
      setIsBroadcasting(false);
      toast.error('Network error dispatching live ride request');
    }
  };

  const handleStartBroadcast = () => {
    if (!isAuthenticated) {
      toast.error('Please login to request a ride');
      navigate(`/auth?redirect=${encodeURIComponent('/cabs'+window.location.search)}`);
      return;
    }
    if (!selectedCab) {
      toast.error('Please select a vehicle class from the fleet first');
      return;
    }
    if (tripType === 'airport' && airportDirection === 'arrival' && !dropInput) {
      toast.error('Please input Hotel / Drop-off location');
      return;
    }
    if (tripType === 'airport' && airportDirection === 'departure' && !pickupInput) {
      toast.error('Please input Hotel / Pickup location');
      return;
    }
    if (tripType !== 'airport' && (!pickupInput || !dropInput)) {
      toast.error('Please input pickup and drop destinations');
      return;
    }
    if (!bookingDate) {
      toast.error('Please select date');
      return;
    }

    void createLiveRideRequest({ preferredCab: selectedCab });
  };

  const handleNegotiatePrice = (offerId: string) => {
    setIsNegotiatingMap((prev) => ({ ...prev, [offerId]: true }));
    setCounterValues(prev => ({...prev,[offerId]:''}));
  };

  const sendTouristCounterToApi = async (offerId: string, counterVal: number) => {
    if (!activeReservationId || isNaN(counterVal) || counterVal < 400) return;
    setIsDriverResponding((prev) => ({ ...prev, [offerId]: true }));
    try {
      const authJwt = token || localStorage.getItem('auth_token') || '';
      const res = await fetch(
        `${API_BASE_URL}/cabs/ride-requests/${activeReservationId}/offers/${offerId}/counter`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authJwt}`,
          },
          body: JSON.stringify({ counterFare: counterVal }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Failed to transmit counter-offer');
        return;
      }
      toast.success(`Counter-offer ₹${counterVal.toLocaleString('en-IN')} sent to chauffeur`, {
        description: 'Driver can accept or reply with a live revised fare.',
      });
      setIsNegotiatingMap((prev) => ({ ...prev, [offerId]: false }));
      await syncActiveReservation(activeReservationId);
    } finally {
      setIsDriverResponding((prev) => ({ ...prev, [offerId]: false }));
    }
  };

  const handleSendCounter = (offerId: string) => {
    const counterVal = parseInt(counterValues[offerId], 10);
    void sendTouristCounterToApi(offerId, counterVal);
  };

  const handleAcceptOffer = (offer: any) => {
    if (!['DRIVER_ACCEPTED','COUNTERED_BY_DRIVER'].includes(offer.rawStatus) || !(offer.currentBid > 0)) {
      toast.info('Please wait for a fare from the driver.');
      return;
    }
    setSelectedOffer(offer);
    setSelectedCab(offer.cabObject || selectedCab);
    setFinalAgreedFare(offer.currentBid ?? offer.driverFare);
    setAllocatedDriver({
      driverName: offer.driverName,
      driverPhone: offer.driverPhone || null,
      registrationNo: offer.registrationNo || offer.vehicleRegNo,
      driverRating: offer.driverRating,
      driverTours: offer.driverTours ?? offer.driverTrips,
      currentBid: offer.currentBid ?? offer.driverFare,
    });
    setCheckoutStatus('idle');
    setShowCheckout(true);
  };

  // Atomic Confirm Ride & Create Booking on PostgreSQL
  const confirmOfferOnBackend = async (offerId: string) => {
    if (!activeReservationId) return null;
    const authJwt = token || localStorage.getItem('auth_token') || '';
    const res = await fetch(
      `${API_BASE_URL}/cabs/ride-requests/${activeReservationId}/offers/${offerId}/confirm`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authJwt}`,
        },
        body: JSON.stringify({ specialNotes, expectedFare: finalAgreedFare }),
      }
    );
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Failed to confirm chauffeur dispatch');
    }
    return data;
  };

  // Confirm booking & lock chauffeur atomically
  const handleConfirmPayment = async () => {
    if (!selectedOffer || !activeReservationId) return;
    setCheckoutStatus('processing');

    try {
      const result = await confirmOfferOnBackend(selectedOffer.id);
      if (!result) throw new Error('Confirmation response empty');

      setBookingRefNo(result.reservation?.voucherReference || result.booking.id);
      setFinalAgreedFare(result.booking.totalAmount);
      if (result.reservation?.securityPin) setBoardingPin(result.reservation.securityPin);
      if (result.confirmedOffer) {
        setAllocatedDriver({
          driverName: result.confirmedOffer.driverName,
          driverPhone: result.confirmedOffer.driverPhone,
          registrationNo: result.confirmedOffer.vehicleRegNo,
          driverRating: result.confirmedOffer.driverRating,
          driverTours: result.confirmedOffer.driverTrips,
          currentBid: result.booking?.totalAmount || finalAgreedFare,
        });
      }

      setTrackingStep(1);
      setCheckoutStatus('success');
      toast.success('Chauffeur Locked & Booking Confirmed!');
      await refreshBookings();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Booking confirmation failed. Please try again.';
      toast.error(msg);
      setCheckoutStatus('idle');
    }
  };

  return (
    <div className="min-h-screen bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] dds-transition font-sans">
      <Navbar />

      {!isTracking ? (
        <>
          {/* Cinematic Editorial Fleet Hero — single unified booking engine sits cleanly below */}
          <section className="relative overflow-hidden bg-[#0B332B] text-[#FAF9F6]">
            <div className="absolute inset-0">
              <img
                src={heroImage}
                alt="Scenic riverfront valley road in Kashmir"
                onError={(e) => {
                  const img = e.currentTarget;
                  if (!img.dataset.fallback) {
                    img.dataset.fallback = '1';
                    img.src = '/images/kashmir/riverside-1280.webp';
                  }
                }}
                className="w-full h-full object-cover object-center"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-t from-[#08241E]/95 via-[#0B332B]/55 to-[#08241E]/40"
              />
            </div>

            <div className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-16 sm:pt-16 sm:pb-20">
              <div className="max-w-3xl space-y-4">
                <p className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.18em] text-[#f3d8a7]">
                  <Car className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Verified Kashmir chauffeurs · Pickup times in IST</span>
                </p>
                <h1
                  className="text-[#FAF9F6] font-semibold leading-[1.0] tracking-[-0.04em]"
                  style={{ fontFamily: "'Bricolage Grotesque Variable', 'Geist Variable', sans-serif", fontSize: 'clamp(2.25rem, 4.6vw, 4.25rem)' }}
                >
                  Move across Kashmir{' '}
                  <em
                    className="font-normal text-[#f3d8a7]"
                    style={{ fontFamily: "'Instrument Serif', Georgia, serif" }}
                  >
                    comfortably.
                  </em>
                </h1>
                <p className="text-sm sm:text-base text-[#FAF9F6]/88 max-w-2xl leading-relaxed">
                  {heroSubtitle}
                </p>
              </div>

              <div className="mt-7 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#f3d8a7] mr-1">
                  Popular routes
                </span>
                {[
                  { label: 'SXR → Dal Lake', type: 'airport', pickup: 'Srinagar Airport (SXR)', drop: 'Dal Lake Ghats, Srinagar' },
                  { label: 'Srinagar → Gulmarg', type: 'outstation', pickup: 'Srinagar', drop: 'Gulmarg' },
                  { label: 'Srinagar → Pahalgam', type: 'outstation', pickup: 'Srinagar', drop: 'Pahalgam' },
                  { label: 'Srinagar → Sopore / Wular', type: 'outstation', pickup: 'Srinagar', drop: 'Wular Lake' },
                  { label: 'Srinagar → Gurez', type: 'outstation', pickup: 'Srinagar', drop: 'Gurez' },
                ].map((rt) => (
                  <button
                    key={rt.label}
                    type="button"
                    onClick={() => {
                      setTripType(rt.type);
                      if (rt.type === 'airport') setAirportDirection('arrival');
                      setPickupInput(rt.pickup);
                      setDropInput(rt.drop);
                      rememberPlace(rt.drop);
                    }}
                    className="min-h-[38px] px-3.5 rounded-full border border-white/25 bg-white/10 hover:bg-[#f3d8a7] hover:text-[#0B332B] hover:border-[#f3d8a7] text-[#FAF9F6] text-xs font-medium backdrop-blur-sm transition-all duration-200"
                  >
                    {rt.label}
                  </button>
                ))}
                <Link
                  to="/travel-status"
                  className="min-h-[38px] px-3.5 rounded-full border border-[#f3d8a7]/45 bg-[#08241E]/60 hover:bg-[#f3d8a7] hover:text-[#0B332B] text-[#f3d8a7] text-xs font-semibold inline-flex items-center gap-1.5 transition-all duration-200 ml-auto"
                >
                  <span>Check road advisories</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </section>

          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 -mt-8 relative z-20 pb-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

              {/* Form Input Side */}
              <div className="lg:col-span-8 space-y-8">

                {/* Single Unified Booking Engine */}
                <div className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-3xl p-4 sm:p-6 md:p-7 shadow-[var(--dds-shadow-floating)] relative">
                  <Tabs value={tripType} onValueChange={(val) => { setTripType(val); }}>
                    <TabsList className="grid grid-cols-2 sm:grid-cols-3 mb-6 bg-[var(--dds-bg-subtle)] p-1 rounded-2xl h-auto border dds-hairline gap-1">
                      <TabsTrigger value="airport" className="gap-2 py-2.5 rounded-xl text-[var(--dds-ink-secondary)] data-[state=active]:bg-[var(--dds-brand-primary)] data-[state=active]:text-[var(--dds-brand-on-primary)] font-semibold dds-transition text-xs">
                        <Plane className="h-4 w-4" aria-hidden="true" />
                        <span>Airport Transfer</span>
                      </TabsTrigger>
                      <TabsTrigger value="local" className="gap-2 py-2.5 rounded-xl text-[var(--dds-ink-secondary)] data-[state=active]:bg-[var(--dds-brand-primary)] data-[state=active]:text-[var(--dds-brand-on-primary)] font-semibold dds-transition text-xs">
                        <MapIcon className="h-4 w-4" aria-hidden="true" />
                        <span>Local Sightseeing</span>
                      </TabsTrigger>
                      <TabsTrigger value="outstation" className="col-span-2 sm:col-span-1 gap-2 py-2.5 rounded-xl text-[var(--dds-ink-secondary)] data-[state=active]:bg-[var(--dds-brand-primary)] data-[state=active]:text-[var(--dds-brand-on-primary)] font-semibold dds-transition text-xs">
                        <Navigation className="h-4 w-4" aria-hidden="true" />
                        <span>Outstation / Multi-day</span>
                      </TabsTrigger>
                    </TabsList>

                    <div className="space-y-5">

                      {/* Pick / Swap / Drop Inputs */}
                      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] gap-3 items-end">

                        {/* Pickup Input */}
                        <div className="space-y-1.5 relative">
                          <label htmlFor="cab-pickup-input" className="text-[11px] font-semibold text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-[var(--dds-brand-primary)]" aria-hidden="true" /> Pickup location
                          </label>
                          {tripType === 'airport' && airportDirection === 'arrival' ? (
                            <div className="w-full h-12 bg-[var(--dds-bg-subtle)] border dds-hairline rounded-xl flex items-center px-4 font-semibold text-[var(--dds-ink-primary)] text-sm">
                              Srinagar International Airport (SXR)
                            </div>
                          ) : (
                            <>
                              <div className="relative">
                                <Input
                                  id="cab-pickup-input"
                                  ref={pickupInputRef}
                                  className="h-12 bg-[var(--dds-bg-canvas)] border border-[var(--dds-border-strong)] rounded-xl text-[var(--dds-ink-primary)] pl-4 pr-11 font-medium focus:border-[var(--dds-brand-primary)] text-sm"
                                  value={pickupInput}
                                  onChange={(e) => {
                                    setPickupInput(e.target.value);
                                    setShowPickupSuggestions(true);
                                  }}
                                  onFocus={() => setShowPickupSuggestions(true)}
                                  onBlur={() => setTimeout(() => setShowPickupSuggestions(false), 200)}
                                  placeholder="Srinagar International Airport"
                                />
                                <button
                                  type="button"
                                  onClick={handleDetectGps}
                                  aria-label="Use current GPS location"
                                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg bg-[var(--dds-bg-subtle)] hover:bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)] dds-transition-fast"
                                  title="Use current GPS location"
                                >
                                  {detectingGps ? (
                                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Navigation className="w-4 h-4" aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                              {showPickupSuggestions && (
                                <div className="absolute top-[100%] left-0 right-0 z-50 bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] rounded-2xl mt-2 max-h-64 overflow-y-auto shadow-[var(--dds-shadow-floating)] p-2 space-y-1">
                                  {pickupSuggestions.length > 0 ? (
                                    pickupSuggestions.map((loc, i) => (
                                      <button
                                        key={i}
                                        type="button"
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => {
                                          setPickupInput(loc.name);
                                          setPickupCoords({ lat: loc.lat, lon: loc.lon, name: loc.name });
                                          rememberPlace(loc.name);
                                          setShowPickupSuggestions(false);
                                        }}
                                        className="w-full text-left px-3 py-2.5 hover:bg-[var(--dds-bg-subtle)] rounded-xl text-xs font-medium text-[var(--dds-ink-primary)] transition-colors flex items-center gap-2.5"
                                      >
                                        <MapPin className="w-3.5 h-3.5 text-[var(--dds-brand-primary)] shrink-0" aria-hidden="true" />
                                        <span className="flex flex-col min-w-0">
                                          <span className="truncate font-semibold">{loc.name}</span>
                                          <span className="text-[11px] text-[var(--dds-ink-muted)] truncate">{loc.fullName}</span>
                                        </span>
                                      </button>
                                    ))
                                  ) : searchingPickup ? (
                                    <div className="p-3 flex items-center justify-center gap-2 text-xs text-[var(--dds-ink-muted)]">
                                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                      <span>Searching locations…</span>
                                    </div>
                                  ) : (
                                    <>
                                      {recentPlaces.length > 0 && (
                                        <div className="px-3 pt-1 pb-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">
                                          Recent
                                        </div>
                                      )}
                                      {recentPlaces.map((name) => (
                                        <button
                                          key={`recent-p-${name}`}
                                          type="button"
                                          onMouseDown={(e) => e.preventDefault()}
                                          onClick={() => {
                                            setPickupInput(name);
                                            setShowPickupSuggestions(false);
                                          }}
                                          className="w-full text-left px-3 py-2 hover:bg-[var(--dds-bg-subtle)] rounded-xl text-xs font-medium text-[var(--dds-ink-primary)] flex items-center gap-2"
                                        >
                                          <Clock className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)] shrink-0" aria-hidden="true" />
                                          <span className="truncate">{name}</span>
                                        </button>
                                      ))}
                                      <div className="px-3 pt-2 pb-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">
                                        Popular Kashmir pickups
                                      </div>
                                      {popularLocations.slice(0, 6).map((loc) => (
                                        <button
                                          key={`pop-p-${loc.name}`}
                                          type="button"
                                          onMouseDown={(e) => e.preventDefault()}
                                          onClick={() => {
                                            setPickupInput(loc.name);
                                            rememberPlace(loc.name);
                                            setShowPickupSuggestions(false);
                                          }}
                                          className="w-full text-left px-3 py-2 hover:bg-[var(--dds-bg-subtle)] rounded-xl text-xs font-medium text-[var(--dds-ink-primary)] flex items-center gap-2"
                                        >
                                          <MapPin className="w-3.5 h-3.5 text-[var(--dds-ink-muted)] shrink-0" aria-hidden="true" />
                                          <span className="truncate">{loc.name}</span>
                                        </button>
                                      ))}
                                    </>
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        {/* Route Swap Control */}
                        <button
                          type="button"
                          onClick={handleSwapRoute}
                          aria-label="Swap pickup and drop-off locations"
                          title="Swap route"
                          className="h-10 w-10 mx-auto md:mb-1 rounded-full border border-[var(--dds-border-strong)] bg-[var(--dds-bg-surface)] hover:bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)] flex items-center justify-center dds-transition-fast dds-focus-ring active:scale-95"
                        >
                          <ArrowLeftRight className="w-4 h-4 rotate-90 md:rotate-0" aria-hidden="true" />
                        </button>

                        {/* Drop Input */}
                        <div className="space-y-1.5 relative">
                          <label htmlFor="cab-drop-input" className="text-[11px] font-semibold text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                            <MapPin className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" /> Drop-off destination
                          </label>
                          {tripType === 'airport' && airportDirection === 'departure' ? (
                            <div className="w-full h-12 bg-[var(--dds-bg-subtle)] border dds-hairline rounded-xl flex items-center px-4 font-semibold text-[var(--dds-ink-primary)] text-sm">
                              Srinagar International Airport (SXR)
                            </div>
                          ) : (
                            <>
                              <Input
                                id="cab-drop-input"
                                ref={dropInputRef}
                                className="h-12 bg-[var(--dds-bg-canvas)] border border-[var(--dds-border-strong)] rounded-xl text-[var(--dds-ink-primary)] px-4 font-medium focus:border-[var(--dds-brand-primary)] text-sm"
                                value={dropInput}
                                onChange={(e) => {
                                  setDropInput(e.target.value);
                                  setShowDropSuggestions(true);
                                }}
                                onFocus={() => setShowDropSuggestions(true)}
                                onBlur={() => setTimeout(() => setShowDropSuggestions(false), 200)}
                                placeholder="Where would you like to go?"
                              />
                              {showDropSuggestions && (
                                <div className="absolute top-[100%] left-0 right-0 z-50 bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] rounded-2xl mt-2 max-h-64 overflow-y-auto shadow-[var(--dds-shadow-floating)] p-2 space-y-1">
                                  {dropSuggestions.length > 0 ? (
                                    dropSuggestions.map((loc, i) => (
                                      <button
                                        key={i}
                                        type="button"
                                        onMouseDown={(e) => e.preventDefault()}
                                        onClick={() => {
                                          setDropInput(loc.name);
                                          setDropCoords({ lat: loc.lat, lon: loc.lon, name: loc.name });
                                          rememberPlace(loc.name);
                                          setShowDropSuggestions(false);
                                        }}
                                        className="w-full text-left px-3 py-2.5 hover:bg-[var(--dds-bg-subtle)] rounded-xl text-xs font-medium text-[var(--dds-ink-primary)] transition-colors flex items-center gap-2.5"
                                      >
                                        <MapPin className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)] shrink-0" aria-hidden="true" />
                                        <span className="flex flex-col min-w-0">
                                          <span className="truncate font-semibold">{loc.name}</span>
                                          <span className="text-[11px] text-[var(--dds-ink-muted)] truncate">{loc.fullName}</span>
                                        </span>
                                      </button>
                                    ))
                                  ) : searchingDrop ? (
                                    <div className="p-3 flex items-center justify-center gap-2 text-xs text-[var(--dds-ink-muted)]">
                                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                                      <span>Searching locations…</span>
                                    </div>
                                  ) : (
                                    <>
                                      {recentPlaces.length > 0 && (
                                        <div className="px-3 pt-1 pb-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">
                                          Recent
                                        </div>
                                      )}
                                      {recentPlaces.map((name) => (
                                        <button
                                          key={`recent-d-${name}`}
                                          type="button"
                                          onMouseDown={(e) => e.preventDefault()}
                                          onClick={() => {
                                            setDropInput(name);
                                            setShowDropSuggestions(false);
                                          }}
                                          className="w-full text-left px-3 py-2 hover:bg-[var(--dds-bg-subtle)] rounded-xl text-xs font-medium text-[var(--dds-ink-primary)] flex items-center gap-2"
                                        >
                                          <Clock className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)] shrink-0" aria-hidden="true" />
                                          <span className="truncate">{name}</span>
                                        </button>
                                      ))}
                                      <div className="px-3 pt-2 pb-0.5 text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">
                                        Popular destinations
                                      </div>
                                      {popularLocations.slice(0, 8).map((loc) => (
                                        <button
                                          key={`pop-d-${loc.name}`}
                                          type="button"
                                          onMouseDown={(e) => e.preventDefault()}
                                          onClick={() => {
                                            setDropInput(loc.name);
                                            rememberPlace(loc.name);
                                            setShowDropSuggestions(false);
                                          }}
                                          className="w-full text-left px-3 py-2 hover:bg-[var(--dds-bg-subtle)] rounded-xl text-xs font-medium text-[var(--dds-ink-primary)] flex items-center gap-2"
                                        >
                                          <MapPin className="w-3.5 h-3.5 text-[var(--dds-ink-muted)] shrink-0" aria-hidden="true" />
                                          <span className="truncate">{loc.name}</span>
                                        </button>
                                      ))}
                                    </>
                                  )}
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      </div>

                      {/* Transfer Direction + Passengers + Luggage */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t dds-hairline">
                        {tripType === 'airport' ? (
                          <div className="space-y-1.5">
                            <label htmlFor="cab-direction" className="text-[11px] font-semibold text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                              <Sliders className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" /> Direction
                            </label>
                            <select
                              id="cab-direction"
                              value={airportDirection}
                              onChange={(e) => setAirportDirection(e.target.value)}
                              className="w-full h-11 bg-[var(--dds-bg-canvas)] border border-[var(--dds-border-strong)] rounded-xl text-[var(--dds-ink-primary)] px-3.5 font-medium focus:outline-none focus:border-[var(--dds-brand-primary)] text-xs"
                            >
                              <option value="arrival">Arrival (SXR → Hotel)</option>
                              <option value="departure">Departure (Hotel → SXR)</option>
                            </select>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <span className="text-[11px] font-semibold text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                              <Briefcase className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" /> Luggage
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {LUGGAGE_OPTIONS.map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  aria-pressed={luggageTier === opt.id}
                                  onClick={() => setLuggageTier(opt.id)}
                                  className={cn(
                                    'h-9 px-2.5 rounded-lg border text-[11px] font-medium transition-colors',
                                    luggageTier === opt.id
                                      ? 'bg-[var(--dds-brand-primary)] text-[var(--dds-brand-on-primary)] border-[var(--dds-brand-primary)]'
                                      : 'bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-secondary)] dds-hairline hover:bg-[var(--dds-bg-subtle)]'
                                  )}
                                >
                                  {opt.id === 'cabin' ? 'Light' : opt.id === 'standard' ? 'Standard' : 'Ski / Heavy'}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <span className="text-[11px] font-semibold text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                            <Users className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" /> Passengers
                          </span>
                          <div className="h-11 px-2.5 rounded-xl border border-[var(--dds-border-strong)] bg-[var(--dds-bg-canvas)] flex items-center justify-between">
                            <button
                              type="button"
                              aria-label="Decrease passengers"
                              disabled={passengers <= 1}
                              onClick={() => setPassengers((p) => Math.max(1, p - 1))}
                              className="w-8 h-8 rounded-lg hover:bg-[var(--dds-bg-subtle)] flex items-center justify-center disabled:opacity-40 dds-focus-ring"
                            >
                              <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <span className="text-sm font-semibold dds-tabular text-[var(--dds-ink-primary)]">
                              {passengers} {passengers === 1 ? 'guest' : 'guests'}
                            </span>
                            <button
                              type="button"
                              aria-label="Increase passengers"
                              disabled={passengers >= 16}
                              onClick={() => setPassengers((p) => Math.min(16, p + 1))}
                              className="w-8 h-8 rounded-lg hover:bg-[var(--dds-bg-subtle)] flex items-center justify-center disabled:opacity-40 dds-focus-ring"
                            >
                              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        {tripType === 'airport' && (
                          <div className="space-y-1.5">
                            <span className="text-[11px] font-semibold text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                              <Briefcase className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" /> Luggage
                            </span>
                            <select
                              aria-label="Luggage preference"
                              value={luggageTier}
                              onChange={(e) => setLuggageTier(e.target.value as 'cabin' | 'standard' | 'heavy')}
                              className="w-full h-11 bg-[var(--dds-bg-canvas)] border border-[var(--dds-border-strong)] rounded-xl text-[var(--dds-ink-primary)] px-3.5 font-medium focus:outline-none focus:border-[var(--dds-brand-primary)] text-xs"
                            >
                              {LUGGAGE_OPTIONS.map((opt) => (
                                <option key={opt.id} value={opt.id}>{opt.label}</option>
                              ))}
                            </select>
                          </div>
                        )}
                      </div>

                      {/* Dates / Timing Selection */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t dds-hairline">
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-semibold text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                            <Calendar className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" /> Trip date
                          </label>
                          <Popover>
                            <PopoverTrigger asChild>
                              <Button
                                variant="outline"
                                className={cn(
                                  "w-full h-12 bg-[var(--dds-bg-canvas)] border border-[var(--dds-border-strong)] rounded-xl text-left font-medium text-[var(--dds-ink-primary)] px-4 justify-between hover:bg-[var(--dds-bg-subtle)] transition-all text-sm",
                                  !bookingDate && "text-[var(--dds-ink-muted)]"
                                )}
                              >
                                <span>{formatDisplayDate(bookingDate)}</span>
                                <Calendar className="h-4 w-4 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                              </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-auto p-0 bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] backdrop-blur-md rounded-2xl shadow-2xl" align="start">
                              <UICalendar
                                mode="single"
                                selected={parseDateString(bookingDate)}
                                onSelect={(date) => {
                                  const dateStr = formatDateToString(date);
                                  setBookingDate(dateStr);
                                  const retDate = parseDateString(returnDate);
                                  if (retDate && date && retDate < date) {
                                    setReturnDate('');
                                  }
                                }}
                                disabled={(date) => dateKey(date) < todayInMarket()}
                                initialFocus
                              />
                            </PopoverContent>
                          </Popover>
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-semibold text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                            <Clock className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" /> Pickup time (IST)
                          </label>
                          <Input
                            type="time"
                            aria-label="Pickup time in Kashmir (IST)"
                            value={bookingTime}
                            onChange={(e) => setBookingTime(e.target.value)}
                            className="h-12 bg-[var(--dds-bg-canvas)] border border-[var(--dds-border-strong)] rounded-xl text-[var(--dds-ink-primary)] px-4 font-medium focus:border-[var(--dds-brand-primary)] text-sm"
                          />
                        </div>
                        {tripType === 'outstation' && (
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-semibold text-[var(--dds-ink-secondary)] flex items-center gap-1.5">
                              <Calendar className="h-3.5 w-3.5 text-[var(--dds-brand-primary)]" aria-hidden="true" /> Return date (optional)
                            </label>
                            <Popover>
                              <PopoverTrigger asChild>
                                <Button
                                  variant="outline"
                                  className={cn(
                                    "w-full h-12 bg-[var(--dds-bg-canvas)] border border-[var(--dds-border-strong)] rounded-xl text-left font-medium text-[var(--dds-ink-primary)] px-4 justify-between hover:bg-[var(--dds-bg-subtle)] transition-all text-sm",
                                    !returnDate && "text-[var(--dds-ink-muted)]"
                                  )}
                                >
                                  <span>{formatDisplayDate(returnDate)}</span>
                                  <Calendar className="h-4 w-4 text-[var(--dds-brand-primary)]" aria-hidden="true" />
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-auto p-0 bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] backdrop-blur-md rounded-2xl shadow-2xl" align="start">
                                <UICalendar
                                  mode="single"
                                  selected={parseDateString(returnDate)}
                                  onSelect={(date) => setReturnDate(formatDateToString(date))}
                                  disabled={(date) => dateKey(date) < (bookingDate || todayInMarket())}
                                  initialFocus
                                />
                              </PopoverContent>
                            </Popover>
                          </div>
                        )}
                      </div>

                      {/* Interactive Map */}
                      <div className="relative w-full h-64 sm:h-80 rounded-2xl sm:rounded-xl overflow-hidden border border-[var(--dds-border-subtle)] bg-slate-100 dark:bg-[#0a0f12]/30 shadow-inner group mt-4">
                        {/* Leaflet Map Div */}
                        <div ref={mapRef} className="w-full h-full z-10" />
                        
                        {!leafletLoaded && (
                          <div className="absolute inset-0 bg-white/95 dark:bg-[#0a0f12]/95 flex flex-col items-center justify-center gap-3 z-20">
                            <Loader2 className="w-8 h-8 text-[var(--dds-accent-saffron-ink)] animate-spin" />
                            <p className="text-[10px] uppercase tracking-[0.25em] font-bold text-slate-500 dark:text-white/30">Initializing Secure GPS Mapping...</p>
                          </div>
                        )}
                        
                        {leafletLoaded && !pickupCoords && !dropCoords && (
                          <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6 bg-slate-950/20 dark:bg-black/50 backdrop-blur-[1px] z-20 transition-all duration-500">
                            <div className="bg-white/95 dark:bg-[#0a0f12]/95 border border-[var(--dds-border-subtle)] p-6 rounded-3xl flex flex-col items-center gap-2.5 max-w-xs text-center shadow-2xl pointer-events-auto">
                              <MapPin className="w-6 h-6 text-[var(--dds-accent-saffron-ink)] animate-bounce" />
                              <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-[var(--dds-ink-primary)]">Interactive GPS Routing</span>
                              <span className="text-[10px] font-bold text-[var(--dds-ink-muted)] leading-relaxed">Enter locations or use the GPS button to plot your chauffeur route.</span>
                            </div>
                          </div>
                        )}
                      </div>

                    </div>
                  </Tabs>
                </div>

                {/* Uber-Style Live Bids Dashboard or Standard Fleet */}
                {!isBroadcasting ? (
                  <div className="space-y-6 animate-in fade-in duration-500">
                    <div className="flex items-center gap-4 text-[10px] font-bold uppercase tracking-[0.25em] text-[var(--dds-ink-muted)]">
                      <div className="w-8 h-[1px] bg-slate-300 dark:bg-white/10" />
                      <span>Select Chauffeur Class Fleet</span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 sm:gap-8">
                      {resolvedVehicles.map((cab) => {
                        const estimatedFare = liveMatches.find(m => m.cabId === cab.id)?.estimatedFare;
                        return (
                          <div
                            key={cab.id}
                            onClick={() => setSelectedCab(cab)}
                            className={cn(
                              "rounded-2xl p-6 cursor-pointer transition-all duration-500 group relative overflow-hidden flex flex-col justify-between shadow-sm hover:shadow-xl hover:-translate-y-1",
                              selectedCab?.id === cab.id 
                                ? "border-2 border-amber-500 dark:border-amber-400 bg-amber-500/5 dark:bg-amber-400/5 shadow-amber-500/10" 
                                : "bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] hover:border-amber-400/40"
                            )}
                          >
                            <div className="space-y-5">
                              {/* Card Image with ResilientImage (zero broken icons) */}
                              <div className="relative h-44 overflow-hidden rounded-2xl border border-[var(--dds-border-subtle)] bg-[var(--dds-bg-subtle)] flex items-center justify-center">
                                <ResilientImage
                                  src={cab.image}
                                  alt={cab.name}
                                  category={`cab ${cab.type}`}
                                  objectFit="contain"
                                  optimizeWidth={640}
                                  imgClassName="p-2 transition-transform duration-300 ease-out group-hover:scale-105"
                                />
                                <Badge className="absolute top-3 right-3 bg-[#0B332B]/85 text-[#FAF9F6] border-none font-semibold text-[11px] px-2.5 py-1 backdrop-blur-sm">
                                  {formatVehicleType(cab.type)}
                                </Badge>
                                <Badge className={cn(
                                  "absolute bottom-3 left-3 border-none font-semibold text-[10px] px-2.5 py-1",
                                  cab.availability === "On request" ? "bg-[#0B332B] text-[#FAF9F6]" : "bg-[#B91C1C] text-[#FAF9F6]"
                                )}>
                                  {cab.availability}
                                </Badge>
                              </div>

                              {/* Details header */}
                              <div>
                                <div className="flex justify-between items-start gap-2">
                                  <h4 className="font-display text-2xl font-bold text-[var(--dds-ink-primary)] group-hover:text-amber-600 dark:group-hover:text-[#E4B169] transition-colors truncate">
                                    {cab.name}
                                  </h4>
                                  {selectedCab?.id === cab.id && (
                                    <div className="w-6 h-6 rounded-full bg-amber-500 flex items-center justify-center shadow-lg  shrink-0">
                                      <Check className="h-3.5 w-3.5 text-slate-950 stroke-[3px]" />
                                    </div>
                                  )}
                                </div>

                                {/* Specs */}
                                <div className="flex flex-wrap items-center gap-3 mt-3">
                                  <p className="text-[11px] font-semibold text-[var(--dds-ink-muted)] flex items-center gap-1.5">
                                    <Users className="h-3.5 w-3.5 text-[var(--dds-brand-primary)]" aria-hidden="true" />
                                    <span className="dds-tabular">{cab.capacity} seats</span>
                                  </p>
                                  {cab.luggageCapacity != null && (
                                    <p className="text-[11px] font-semibold text-[var(--dds-ink-muted)] flex items-center gap-1.5">
                                      <Briefcase className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
                                      <span className="dds-tabular">{cab.luggageCapacity} bags</span>
                                    </p>
                                  )}
                                  {cab.fourWheelDrive && (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--dds-brand-primary-soft)] text-[var(--dds-brand-primary)]">
                                      4x4
                                    </span>
                                  )}
                                  {cab.snowChains && (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--dds-status-info-bg)] text-[var(--dds-status-info)]">
                                      Snow chains
                                    </span>
                                  )}
                                  {cab.unionVerified && (
                                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] inline-flex items-center gap-1">
                                      <ShieldCheck className="w-3 h-3" aria-hidden="true" /> Union verified
                                    </span>
                                  )}
                                </div>

                                {/* Amenities list */}
                                <div className="flex flex-wrap gap-1.5 mt-4">
                                  {cab.features.map((feature: string) => (
                                    <span key={feature} className="text-[9px] font-bold uppercase tracking-wider px-2.5 py-1 bg-[var(--dds-bg-subtle)] rounded-xl text-slate-700 dark:text-white/60 border border-[var(--dds-border-strong)]">
                                      {feature}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>

                            {/* Choose Button */}
                            <div className="pt-5 border-t border-[var(--dds-border-subtle)] flex justify-between items-center mt-6">
                              <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--dds-status-success)] flex items-center gap-1">
                                <Sparkles className="w-3.5 h-3.5" />
                                {estimatedFare && !returnDate ? `Est. ₹${estimatedFare.toLocaleString('en-IN')}` : 'Request fare'}
                              </span>
                              <div className="flex items-center gap-2">
                                {Number(cab.basePrice) > 0 && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    aria-label={`Add ${cab.name} to trip cart`}
                                    title="Add to trip cart"
                                    className="h-10 w-10 p-0 rounded-xl border border-[var(--dds-border-strong)]"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void addItem({
                                        itemType: 'CAB',
                                        itemId: cab.id,
                                        guests: Math.max(1, Number(cab.capacity) || 4),
                                        checkIn: bookingDate || undefined,
                                        checkOut: returnDate || undefined,
                                        preview: {
                                          title: cab.name,
                                          location: 'Kashmir Valley',
                                          imageUrl: cab.image || null,
                                          unitPriceInr: Number(cab.basePrice) || 0,
                                        },
                                      });
                                    }}
                                  >
                                    <ShoppingBag className="w-4 h-4" aria-hidden="true" />
                                  </Button>
                                )}
                                <Button 
                                  size="sm"
                                  className={cn(
                                    "h-10 rounded-xl font-bold text-[10px] uppercase tracking-wider px-4 transition-all duration-300",
                                    selectedCab?.id === cab.id 
                                      ? "bg-[#C68B3C] text-[#090F0D] hover:bg-amber-600 shadow-md " 
                                      : "bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-primary)] hover:bg-slate-200 dark:hover:bg-white/10 border border-[var(--dds-border-strong)]"
                                  )}
                                >
                                  {selectedCab?.id === cab.id ? 'Selected' : 'Choose Vehicle'}
                                </Button>
                              </div>
                            </div>

                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-8 animate-in fade-in duration-500">
                    <div className="flex items-center justify-between border-b border-[var(--dds-border-subtle)] pb-6">
                      <div>
                        <Badge className="bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] border-amber-500/25 font-bold px-4 py-1.5 rounded-full text-[9px] uppercase tracking-[0.2em] mb-2 animate-pulse">
                          Live Dispatch Radar
                        </Badge>
                        <h3 className="text-2xl font-display font-bold text-[var(--dds-ink-primary)]">Incoming Driver Offers</h3>
                        <p className="text-xs text-[var(--dds-ink-muted)] mt-1 font-semibold">We found active chauffeur guides near your pickup location.</p>
                      </div>
                      <Button 
                        variant="ghost" 
                        onClick={() => setIsBroadcasting(false)}
                        className="text-slate-600 dark:text-white/40 hover:text-slate-900 dark:hover:text-white text-xs font-bold uppercase tracking-wider h-10 px-4 rounded-xl border border-[var(--dds-border-subtle)] bg-[var(--dds-bg-subtle)]"
                      >
                        Reset Search
                      </Button>
                    </div>

                    {driverOffers.length === 0 ? (
                      <div className="flex flex-col items-center justify-center py-20 bg-white dark:bg-white/[0.01] border border-[var(--dds-border-subtle)] rounded-2xl space-y-6">
                        <div className="relative w-24 h-24 flex items-center justify-center">
                          <div className="absolute inset-0 rounded-full border border-[#C68B3C]/25 animate-ping" />
                          <div className="absolute w-16 h-16 rounded-full border border-[#C68B3C]/40 animate-pulse" />
                          <div className="w-8 h-8 rounded-full bg-[#C68B3C]/20 flex items-center justify-center border border-[#C68B3C]/40">
                            <Car className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] animate-bounce" />
                          </div>
                        </div>
                        <div className="text-center space-y-2">
                          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[var(--dds-ink-primary)]">Pinging Chauffeur Grid...</p>
                          <p className="text-sm text-[var(--dds-ink-muted)] max-w-xs leading-normal">Waiting for a driver to respond to your route request.</p>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-6">
                        {driverOffers.map((offer) => {
                          const isNegotiating = isNegotiatingMap[offer.id];
                          const isResponding = isDriverResponding[offer.id];
                          
                          return (
                            <div 
                              key={offer.id}
                              className={cn(
                                "p-6 sm:p-8 rounded-2xl bg-white dark:bg-gradient-to-br dark:from-[#0c1215]/90 dark:to-[#070b0d]/90 border transition-all duration-500 flex flex-col justify-between gap-6 relative overflow-hidden backdrop-blur-3xl shadow-xl",
                                offer.status === 'accepted' ? "border-emerald-500/50 bg-emerald-500/5" : "border-[var(--dds-border-subtle)] hover:border-[#C68B3C]/30"
                              )}
                            >
                              <div className="flex flex-col md:flex-row gap-6 justify-between items-start md:items-center relative z-10">
                                <div className="flex items-center gap-5">
                                  <div className="w-16 h-16 rounded-2xl bg-[var(--dds-accent-saffron-soft)] border border-[#C68B3C]/25 flex items-center justify-center text-[var(--dds-accent-saffron-ink)] shrink-0 text-xl shadow-inner relative">
                                    <Shield className="w-6 h-6 text-[var(--dds-accent-saffron-ink)]" />
                                    <div className="absolute -bottom-1 -right-1 w-4 h-4 bg-white dark:bg-[#05080a] rounded-full flex items-center justify-center">
                                      <div className="w-2.5 h-2.5 bg-emerald-500 rounded-full relative flex items-center justify-center">
                                        <div className="absolute w-4 h-4 rounded-full bg-emerald-500/30 animate-ping" />
                                      </div>
                                    </div>
                                  </div>
                                  <div>
                                    <div className="flex items-center gap-2.5">
                                      <h4 className="font-display font-bold text-[var(--dds-ink-primary)] text-lg tracking-tight">{offer.driverName}</h4>
                                      <span className="flex items-center gap-1 text-[10px] font-bold text-[var(--dds-accent-saffron-ink)] bg-[var(--dds-accent-saffron-soft)] px-2.5 py-0.5 rounded-full border border-[#C68B3C]/25">
                                        {offer.driverRating ? `★ ${offer.driverRating}` : 'No ratings yet'}
                                      </span>
                                    </div>
                                    <div className="flex items-center gap-3 mt-1.5 text-xs text-[var(--dds-ink-muted)] font-medium">
                                      <span>{offer.driverTours} rides completed</span>
                                      <div className="w-1 h-1 rounded-full bg-slate-300 dark:bg-white/20" />
                                      <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--dds-accent-saffron-ink)]">{offer.registrationNo}</span>
                                    </div>
                                    <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-[var(--dds-ink-muted)] mt-2">Vehicle: {offer.vehicleName} ({offer.vehicleType})</p>
                                  </div>
                                </div>

                                <div className="relative w-44 h-24 rounded-2xl overflow-hidden bg-[var(--dds-bg-subtle)] flex items-center justify-center p-2 border border-[var(--dds-border-subtle)] shrink-0 self-center md:self-auto shadow-inner">
                                  <ResilientImage
                                    src={offer.vehicleImage}
                                    alt={offer.vehicleName}
                                    category={`cab ${offer.vehicleType}`}
                                    objectFit="contain"
                                    optimizeWidth={320}
                                  />
                                </div>

                                <div className="text-right self-stretch md:self-auto flex md:flex-col justify-between md:justify-center items-center md:items-end border-t md:border-t-0 border-[var(--dds-border-subtle)] pt-4 md:pt-0">
                                  <div>
                                    <span className="text-[9px] font-bold uppercase tracking-widest text-[var(--dds-ink-muted)] block mb-0.5">Estimated Fare</span>
                                    <span className={cn(
                                      "text-3xl font-bold tracking-tighter block",
                                      offer.status === 'accepted' ? "text-emerald-500" : "text-[var(--dds-ink-primary)]"
                                    )}>
                                      {offer.currentBid > 0 ? `₹${offer.currentBid.toLocaleString('en-IN')}` : 'Awaiting fare'}
                                    </span>
                                  </div>
                                  {offer.status === 'countered' && (
                                    <Badge className="bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] border border-[#C68B3C]/25 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 mt-2 rounded-md">
                                      Counter Offer
                                    </Badge>
                                  )}
                                  {offer.status === 'accepted' && (
                                    <Badge className="bg-emerald-500/10 text-[var(--dds-status-success)] border border-emerald-500/20 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 mt-2 rounded-md">
                                      Fare Confirmed
                                    </Badge>
                                  )}
                                  {offer.status === 'rejected' && (
                                    <Badge className="bg-red-500/10 text-red-500 border border-red-500/20 text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 mt-2 rounded-md">
                                      Fare Rejected
                                    </Badge>
                                  )}
                                </div>
                              </div>

                              {offer.driverMessage && (
                                <div className={cn(
                                  "p-4 rounded-2xl text-xs font-semibold leading-relaxed relative z-10",
                                  offer.status === 'accepted' ? "bg-emerald-500/10 text-[var(--dds-status-success)] border border-emerald-500/20" :
                                  offer.status === 'rejected' ? "bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20" :
                                  "bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] border border-[#C68B3C]/25"
                                )}>
                                  {offer.driverMessage}
                                </div>
                              )}

                              <div className="flex gap-4 border-t border-[var(--dds-border-subtle)] pt-4 relative z-10">
                                {offer.status !== 'accepted' && offer.status !== 'rejected' && (
                                  <>
                                    <Button
                                      onClick={() => handleAcceptOffer(offer)}
                                      disabled={isResponding || offer.rawStatus !== 'COUNTERED_BY_DRIVER'}
                                      className="flex-1 h-14 rounded-2xl bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] font-bold text-[10px] uppercase tracking-widest transition-all duration-300 shadow-lg"
                                    >
                                      {offer.rawStatus === 'COUNTERED_BY_DRIVER' ? `Review fare (₹${offer.currentBid})` : 'Waiting for driver'}
                                    </Button>
                                    <Button
                                      onClick={() => handleNegotiatePrice(offer.id)}
                                      disabled={isResponding || isNegotiating}
                                      variant="outline"
                                      className="flex-1 h-14 rounded-2xl border-[var(--dds-border-strong)] bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-primary)] hover:bg-slate-200 dark:hover:bg-white/10 font-bold text-[10px] uppercase tracking-widest transition-all"
                                    >
                                      Negotiate Fare
                                    </Button>
                                  </>
                                )}
                                {offer.status === 'accepted' && (
                                  <Button
                                    onClick={() => handleAcceptOffer(offer)}
                                    className="w-full h-14 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-[10px] uppercase tracking-widest transition-all duration-300 shadow-lg shadow-emerald-500/10"
                                  >
                                    Confirm booking at negotiated price
                                  </Button>
                                )}
                              </div>

                              {isNegotiating && offer.status !== 'accepted' && (
                                <div className="mt-4 p-5 rounded-2xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] space-y-4 animate-in slide-in-from-top-3 duration-300">
                                  <div className="flex items-center justify-between">
                                    <label className="text-[10px] font-bold uppercase tracking-wider text-[var(--dds-ink-muted)]">Enter Counter Offer (₹)</label>
                                  </div>
                                  <div className="flex gap-3">
                                    <Input
                                      type="number"
                                      value={counterValues[offer.id] || ''}
                                      onChange={(e) => setCounterValues(prev => ({ ...prev, [offer.id]: e.target.value }))}
                                      className="h-12 bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] rounded-xl text-[var(--dds-ink-primary)] font-bold px-4 focus:ring-amber-500/20"
                                      disabled={isResponding}
                                    />
                                    <Button
                                      onClick={() => handleSendCounter(offer.id)}
                                      disabled={isResponding || !counterValues[offer.id]}
                                      className="h-12 rounded-xl bg-[#C68B3C] text-[#090F0D] hover:bg-amber-600 font-bold text-[9px] uppercase tracking-widest px-6"
                                    >
                                      {isResponding ? (
                                        <Loader2 className="w-4 h-4 animate-spin" />
                                      ) : (
                                        'Send Counter'
                                      )}
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Live Summary Sidebar */}
              <div className="lg:col-span-4">
                <div className="bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] rounded-2xl p-6 md:p-8 backdrop-blur-xl sticky top-28 shadow-xl shadow-slate-200/40 dark:shadow-2xl relative overflow-hidden">
                  <div className="absolute top-0 left-0 w-32 h-32 bg-amber-400/[0.03] blur-3xl rounded-full pointer-events-none" />
                  
                  <h3 className="text-xl font-semibold text-[var(--dds-ink-primary)] mb-5 flex items-center gap-2 tracking-[-0.02em]">
                    <Car className="w-5 h-5 text-[var(--dds-brand-primary)]" aria-hidden="true" />
                    Your trip summary
                  </h3>

                  {!isBroadcasting ? (
                    pickupInput || dropInput ? (
                      <div className="space-y-6 animate-in fade-in duration-500">
                        {/* Route specs */}
                        <div className="space-y-5">
                          <div className="flex items-start gap-4">
                            <MapPin className="h-5 w-5 text-emerald-500 mt-0.5 shrink-0" />
                            <div>
                              <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--dds-ink-muted)] mb-0.5">Pickup Location</p>
                              <p className="font-bold text-[var(--dds-ink-primary)] capitalize text-xs">
                                {tripType === 'airport' && airportDirection === 'arrival' ? 'Srinagar Airport (SXR)' : (pickupInput || 'Not specified')}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-start gap-4">
                            <MapPin className="h-5 w-5 text-red-500 mt-0.5 shrink-0" />
                            <div>
                              <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--dds-ink-muted)] mb-0.5">Drop Destination</p>
                              <p className="font-bold text-[var(--dds-ink-primary)] capitalize text-xs">
                                {tripType === 'airport' && airportDirection === 'departure' ? 'Srinagar Airport (SXR)' : (dropInput || 'Not specified')}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-start gap-4">
                            <Calendar className="h-5 w-5 text-[var(--dds-accent-saffron-ink)] mt-0.5 shrink-0" />
                            <div>
                              <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--dds-ink-muted)] mb-0.5">Departure Schedule</p>
                              <p className="font-bold text-[var(--dds-ink-primary)] text-xs">
                                {formatDisplayDate(bookingDate)}
                                {bookingTime && ` at ${bookingTime} IST`}
                              </p>
                            </div>
                          </div>
                        </div>

                        {/* Route Stats */}
                        <div className="border-t border-[var(--dds-border-subtle)] pt-5 space-y-3">
                          <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest">
                            <span className="text-[var(--dds-ink-muted)]">Estimated Distance</span>
                            <span className="text-[var(--dds-ink-primary)]">{distanceLabel}</span>
                          </div>
                          <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest">
                            <span className="text-[var(--dds-ink-muted)]">Passengers &amp; Luggage</span>
                            <span className="text-[var(--dds-ink-primary)]">{passengers} · {luggageTier}</span>
                          </div>
                          <div className="flex justify-between text-[10px] font-bold uppercase tracking-widest">
                            <span className="text-[var(--dds-ink-muted)]">Tolls & Fuel</span>
                            <span>Check with driver</span>
                          </div>
                        </div>

                        <div className="p-4 rounded-2xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-strong)] flex gap-3 items-start text-left">
                          <Sparkles className="w-5 h-5 text-[var(--dds-accent-saffron-ink)] shrink-0 mt-0.5" />
                          <div>
                            <h5 className="text-[10px] font-bold text-[var(--dds-ink-primary)] uppercase tracking-wider mb-1">Direct Driver Dispatch</h5>
                            <p className="text-[10px] text-slate-600 dark:text-white/50 leading-relaxed font-semibold">
                              Broadcast your request to active chauffeur guides in Srinagar. You can negotiate and agree on the fare before locking it in.
                            </p>
                          </div>
                        </div>

                        <Button
                          onClick={handleStartBroadcast}
                          className="w-full h-14 rounded-2xl bg-[#C68B3C] text-[#090F0D] hover:bg-amber-600 font-bold text-[10px] uppercase tracking-[0.2em] shadow-xl  transition-all duration-300 active:scale-95 flex items-center justify-center gap-2"
                        >
                          <span>Broadcast Ride Request</span>
                          <Send className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      <div className="text-center py-16 opacity-40">
                        <Car className="w-12 h-12 mx-auto text-slate-600 dark:text-white mb-3 animate-pulse" />
                        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-slate-600 dark:text-white">Enter route to search available cabs</p>
                      </div>
                    )
                  ) : (
                    /* Broadcasting Sidebar State */
                    <div className="space-y-6 animate-in fade-in duration-500">
                      <div className="p-6 rounded-3xl bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] flex flex-col items-center justify-center text-center space-y-4">
                        <div className="w-12 h-12 rounded-full border-2 border-amber-500 border-t-transparent animate-spin flex items-center justify-center" />
                        <div>
                          <p className="text-xs font-bold uppercase tracking-wider text-[var(--dds-accent-saffron-ink)] animate-pulse">Broadcast Active</p>
                          <p className="text-[10px] text-[var(--dds-ink-muted)] mt-1">Review driver offers on the dashboard.</p>
                        </div>
                      </div>

                      <div className="space-y-3 text-xs">
                        <div className="flex justify-between border-b border-[var(--dds-border-subtle)] pb-2">
                          <span className="text-[var(--dds-ink-muted)]">Route</span>
                          <span className="font-bold text-[var(--dds-ink-primary)] capitalize">{pickupInput.split(',')[0]} ➔ {dropInput.split(',')[0]}</span>
                        </div>
                        <div className="flex justify-between border-b border-[var(--dds-border-subtle)] pb-2">
                          <span className="text-[var(--dds-ink-muted)]">Distance</span>
                          <span className="font-bold text-[var(--dds-ink-primary)]">{distanceLabel}</span>
                        </div>
                        <div className="flex justify-between border-b border-[var(--dds-border-subtle)] pb-2">
                          <span className="text-[var(--dds-ink-muted)]">Schedule</span>
                          <span className="font-bold text-[var(--dds-ink-primary)]">{bookingDate} @ {bookingTime}</span>
                        </div>
                      </div>

                      <p className="text-[10px] text-[var(--dds-ink-muted)] leading-relaxed font-semibold">
                        Driver offers will appear in real-time. You can select your preferred chauffeur guides and accept their offers, or choose "Negotiate" to counter-propose a different rate.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </>
      ) : (
        /* Real-time Live Tracking Panel */
        <div className="container mx-auto px-6 pt-36 pb-24 max-w-4xl space-y-10 animate-in fade-in zoom-in-95 duration-500">
          
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 border-b border-[var(--dds-border-subtle)] pb-6">
            <div>
              <Badge className="bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] border-amber-500/25 font-bold px-4 py-1.5 rounded-full text-[9px] uppercase tracking-[0.2em]">
                Live Dispatch Console
              </Badge>
              <h1 className="text-3xl sm:text-4xl font-display font-bold text-[var(--dds-ink-primary)] mt-3">Tracking Chauffeur Dispatch</h1>
              <p className="text-[var(--dds-ink-muted)] text-xs mt-1">Ref code: <span className="font-mono text-[var(--dds-accent-saffron-ink)] font-bold">{bookingRefNo}</span></p>
            </div>
            
            <div className="flex gap-4">
              <Button 
                onClick={() => setIsTracking(false)} 
                variant="outline" 
                className="rounded-xl border-[var(--dds-border-strong)] bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-primary)] text-[10px] font-bold uppercase tracking-wider px-5 h-12"
              >
                New Booking
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-8">
            
            {/* Tracking Map Visual */}
            <Card className="md:col-span-8 bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] p-6 sm:p-8 rounded-2xl space-y-8 relative overflow-hidden shadow-xl flex flex-col justify-between min-h-[450px]">
              {/* Heading */}
              <div className="flex justify-between items-center z-10">
                <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500 dark:text-white/30 flex items-center gap-2">
                  <Map className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" /> Dispatch Route
                </span>
                <Badge className="bg-[var(--dds-bg-subtle)] text-[var(--dds-ink-secondary)] border border-[var(--dds-border-subtle)] px-3 py-1 font-bold text-[9px] uppercase tracking-wider">
                  {allocatedDriver ? 'Route Preview' : 'Awaiting GPS Ping'}
                </Badge>
              </div>

              {/* Animated Map Trace Visual */}
              <div className="relative flex-1 flex items-center justify-center py-12 z-10">
                <svg viewBox="0 0 400 150" className="w-full max-w-lg overflow-visible">
                  <defs>
                    <linearGradient id="routeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                      <stop offset="0%" stopColor="#10b981" />
                      <stop offset="50%" stopColor="#f59e0b" />
                      <stop offset="100%" stopColor="#ef4444" />
                    </linearGradient>
                  </defs>

                  {/* Route Dash line */}
                  <path 
                    d="M 50 75 Q 200 10 350 75" 
                    fill="none" 
                    stroke="url(#routeGrad)" 
                    strokeWidth="3" 
                    strokeDasharray="8 6" 
                    opacity="0.3" 
                  />

                  {/* Dynamic Filled Line */}
                  <path 
                    d="M 50 75 Q 200 10 350 75" 
                    fill="none" 
                    stroke="url(#routeGrad)" 
                    strokeWidth="4.5" 
                    strokeLinecap="round"
                    strokeDasharray="400"
                    strokeDashoffset={Math.max(0, 400 - Math.min(trackingStep, 4) * 100)}
                    className="transition-all [transition-duration:4000ms] ease-in-out"
                  />

                  {/* Pickup Point */}
                  <circle cx="50" cy="75" r="7" fill="#10b981" />
                  <circle cx="50" cy="75" r="14" fill="#10b981" fillOpacity="0.15" className="animate-ping" />
                  <text x="50" y="105" fontFamily="sans-serif" fontSize="10" fontWeight="bold" fill="#0284c7" textAnchor="middle">
                    {pickupInput.split(',')[0]}
                  </text>

                  {/* Drop Point */}
                  <circle cx="350" cy="75" r="7" fill="#ef4444" />
                  <text x="350" y="105" fontFamily="sans-serif" fontSize="10" fontWeight="bold" fill="#ef4444" textAnchor="middle">
                    {dropInput.split(',')[0]}
                  </text>

                  {/* Active Vehicle Dot/Car */}
                  <g transform={`translate(${50 + Math.min(trackingStep, 4) * 75}, ${75 - (trackingStep > 0 && trackingStep < 4 ? (trackingStep === 2 ? 40 : 25) : 0)})`} className="transition-all [transition-duration:4000ms] ease-in-out">
                    <circle cx="0" cy="0" r="10" fill="#f59e0b" className="shadow-lg" />
                    <Car className="w-3.5 h-3.5 text-black absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 shrink-0 transform -translate-y-[7px] -translate-x-[7px]" />
                  </g>
                </svg>
              </div>

              {/* Footer info */}
              <div className="flex justify-between items-center text-xs border-t border-[var(--dds-border-subtle)] pt-6 z-10">
                <div className="text-left">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-white/20">Estimated Route</p>
                  <p className="font-bold text-[var(--dds-ink-primary)] mt-0.5">{distanceLabel}</p>
                </div>
                <div className="text-right">
                  <p className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-white/20">Ride status</p>
                  <p className="font-bold text-[var(--dds-accent-saffron-ink)] mt-0.5">
                    {trackingStep === 0 && 'Awaiting allocation...'}
                    {trackingStep === 1 && 'Chauffeur allocated & en route!'}
                    {trackingStep === 2 && 'Chauffeur arrived at pickup!'}
                    {trackingStep === 3 && 'On trip — heading to destination'}
                    {trackingStep >= 4 && 'Trip completed safely!'}
                  </p>
                </div>
              </div>

            </Card>

            {/* Stepper Timeline Panel & Driver Info */}
            <div className="md:col-span-4 space-y-6">
              
              {/* Stepper progress */}
              <Card className="bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] p-6 rounded-2xl space-y-6 shadow-xl">
                <h3 className="text-xs font-bold uppercase tracking-widest text-[var(--dds-ink-muted)]">Trip Progress</h3>
                
                <div className="space-y-6 relative pl-6 before:absolute before:left-[10px] before:top-2 before:bottom-2 before:w-[2px] before:bg-slate-200 dark:before:bg-white/5">
                  {/* Step 1 */}
                  <div className="relative flex gap-4">
                    <div className="absolute -left-[22px] w-4.5 h-4.5 rounded-full bg-emerald-500 border border-white dark:border-black flex items-center justify-center shadow-lg">
                      <Check className="w-3 h-3 text-white stroke-[3px]" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[var(--dds-ink-primary)]">Booking Confirmed</p>
                      <p className="text-[9px] text-[var(--dds-ink-muted)] mt-0.5">Ref generated: {bookingRefNo}</p>
                    </div>
                  </div>

                  {/* Step 2 */}
                  <div className="relative flex gap-4">
                    <div className={cn(
                      "absolute -left-[22px] w-4.5 h-4.5 rounded-full border border-white dark:border-black flex items-center justify-center shadow-lg transition-colors duration-500",
                      trackingStep >= 1 ? "bg-emerald-500" : "bg-[var(--dds-bg-subtle)]"
                    )}>
                      {trackingStep >= 1 ? <Check className="w-3 h-3 text-white stroke-[3px]" /> : <div className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-white/20" />}
                    </div>
                    <div>
                      <p className={cn("text-xs font-bold transition-colors duration-500", trackingStep >= 1 ? "text-[var(--dds-ink-primary)]" : "text-[var(--dds-ink-muted)]")}>Chauffeur Assigned & En Route</p>
                      <p className="text-[9px] text-[var(--dds-ink-muted)] mt-0.5">{trackingStep >= 1 ? `${allocatedDriver?.driverName || 'Assigned Chauffeur'} dispatched` : 'Locating nearest driver...'}</p>
                    </div>
                  </div>

                  {/* Step 3 */}
                  <div className="relative flex gap-4">
                    <div className={cn(
                      "absolute -left-[22px] w-4.5 h-4.5 rounded-full border border-white dark:border-black flex items-center justify-center shadow-lg transition-colors duration-500",
                      trackingStep >= 2 ? "bg-emerald-500" : "bg-[var(--dds-bg-subtle)]"
                    )}>
                      {trackingStep >= 2 ? <Check className="w-3 h-3 text-white stroke-[3px]" /> : <div className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-white/20" />}
                    </div>
                    <div>
                      <p className={cn("text-xs font-bold transition-colors duration-500", trackingStep >= 2 ? "text-[var(--dds-ink-primary)]" : "text-[var(--dds-ink-muted)]")}>Arrived at Pickup Point</p>
                      <p className="text-[9px] text-[var(--dds-ink-muted)] mt-0.5">{trackingStep >= 2 ? 'Chauffeur waiting at pickup' : 'En route to your pickup hub'}</p>
                    </div>
                  </div>

                  {/* Step 4 */}
                  <div className="relative flex gap-4">
                    <div className={cn(
                      "absolute -left-[22px] w-4.5 h-4.5 rounded-full border border-white dark:border-black flex items-center justify-center shadow-lg transition-colors duration-500",
                      trackingStep >= 3 ? "bg-emerald-500" : "bg-[var(--dds-bg-subtle)]"
                    )}>
                      {trackingStep >= 3 ? <Check className="w-3 h-3 text-white stroke-[3px]" /> : <div className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-white/20" />}
                    </div>
                    <div>
                      <p className={cn("text-xs font-bold transition-colors duration-500", trackingStep >= 3 ? "text-[var(--dds-ink-primary)]" : "text-[var(--dds-ink-muted)]")}>
                        {trackingStep >= 4 ? 'Trip Completed' : 'Journey In Progress'}
                      </p>
                      <p className="text-[9px] text-[var(--dds-ink-muted)] mt-0.5">
                        {trackingStep >= 4 ? 'Reached destination safely' : trackingStep >= 3 ? 'Passenger onboard — heading to drop-off' : 'Pending Boarding PIN check'}
                      </p>
                    </div>
                  </div>
                </div>
              </Card>

              {/* Chauffeur Card */}
              {trackingStep >= 1 ? (
                <Card className="bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] p-6 rounded-2xl space-y-6 shadow-xl animate-in slide-in-from-bottom-5 duration-500">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-[var(--dds-ink-muted)]">Allocated Chauffeur</h3>
                  
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl bg-[var(--dds-accent-saffron-soft)] border border-[#C68B3C]/25 flex items-center justify-center text-[var(--dds-accent-saffron-ink)] shrink-0 font-bold text-lg">
                      {(allocatedDriver?.driverName || 'Assigned Driver').split(' ').map((n: string) => n[0]).join('').slice(0, 2)}
                    </div>
                    <div>
                      <h4 className="font-bold text-[var(--dds-ink-primary)] text-base">{allocatedDriver?.driverName || 'Assigning Chauffeur…'}</h4>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-[var(--dds-ink-muted)] flex items-center gap-1.5 mt-1">
                        <Star className="h-3 w-3 text-[var(--dds-accent-saffron-ink)] fill-amber-500" />
                        <span>{allocatedDriver?.driverRating ? `${allocatedDriver.driverRating} rating` : 'No ratings yet'}</span>
                      </p>
                    </div>
                  </div>

                  <div className="space-y-3 pt-4 border-t border-[var(--dds-border-subtle)] text-xs">
                    {boardingPin && (
                      <div className="p-3 rounded-2xl bg-[var(--dds-accent-saffron-soft)] border border-[#C68B3C]/30 flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--dds-accent-saffron-ink)]">
                          Boarding Security PIN
                        </span>
                        <span
                          data-testid="tourist-boarding-pin"
                          className="font-mono font-bold text-lg text-[var(--dds-accent-saffron-ink)] tracking-widest"
                        >
                          {boardingPin}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span className="text-[var(--dds-ink-muted)]">Vehicle Model</span>
                      <span className="font-bold text-[var(--dds-ink-primary)]">{selectedCab?.name}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--dds-ink-muted)]">License Plate</span>
                      <span className="font-mono font-bold text-[var(--dds-accent-saffron-ink)] uppercase">{allocatedDriver?.registrationNo || 'To be assigned'}</span>
                    </div>
                    {allocatedDriver?.driverPhone && (
                      <div className="flex justify-between">
                        <span className="text-[var(--dds-ink-muted)]">Driver Phone</span>
                        <span className="font-bold text-[var(--dds-ink-primary)]">{allocatedDriver.driverPhone}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-[var(--dds-border-subtle)] pt-3">
                      <span className="text-[var(--dds-ink-muted)] font-bold">Confirmed Fare</span>
                      <span className="font-bold text-[var(--dds-status-success)]">{finalAgreedFare > 0 ? `₹${finalAgreedFare.toLocaleString('en-IN')}` : 'Check with driver'}</span>
                    </div>
                  </div>

                  {allocatedDriver?.driverPhone && (
                    <div className="pt-2">
                      <a 
                        href={`https://wa.me/${allocatedDriver.driverPhone.replace(/[^0-9]/g, '')}?text=Hi%20${encodeURIComponent(allocatedDriver.driverName || 'Pilot')},%20I%20am%20your%20guest%20for%20booking%20${bookingRefNo}.`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-full h-12 rounded-xl bg-[#25D366] hover:bg-[#128C7E] text-white font-bold text-[10px] uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg transition-all"
                      >
                        <MessageSquare className="w-4 h-4" />
                        <span>WhatsApp Chauffeur</span>
                      </a>
                    </div>
                  )}
                </Card>
              ) : (
                <Card className="bg-[var(--dds-bg-surface)] border border-[var(--dds-border-subtle)] p-6 rounded-2xl text-center py-12 opacity-50">
                  <Loader2 className="w-8 h-8 mx-auto text-[var(--dds-accent-saffron-ink)] animate-spin mb-3" />
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-white">Locating chauffeur close to you...</p>
                </Card>
              )}

              {selectedCab?.id && (
                <ReviewSection
                  entityType="CAB"
                  itemId={selectedCab.id}
                  itemName={selectedCab.name}
                  variant="light"
                  className="p-5 sm:p-6"
                />
              )}
              {allocatedDriver?.driverProfileId && (
                <ReviewSection
                  entityType="DRIVER"
                  itemId={allocatedDriver.driverProfileId}
                  itemName={allocatedDriver.driverName || 'Assigned Chauffeur'}
                  variant="light"
                  className="p-5 sm:p-6"
                />
              )}

            </div>
          </div>
        </div>
      )}

      {/* Checkout Gateway Dialog */}
      <Dialog open={showCheckout} onOpenChange={setShowCheckout}>
        <DialogContent className="kc-sheet max-w-md max-h-[90dvh] bg-[var(--dds-bg-surface)] border-[var(--dds-border-strong)] text-[var(--dds-ink-primary)] rounded-2xl overflow-y-auto p-6 sm:p-8">
          <DialogHeader className="mb-4">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--dds-accent-saffron-soft)] text-[var(--dds-accent-saffron-ink)] text-[10px] font-bold uppercase tracking-wider w-fit mb-2">
              <Shield className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" /> Driver offer
            </div>
            <DialogTitle className="text-2xl font-display font-bold text-[var(--dds-ink-primary)] uppercase leading-tight">
              Confirm Negotiated Ride
            </DialogTitle>
            <p className="text-[var(--dds-ink-muted)] text-xs">Review finalized ride details before locking in the dispatch.</p>
          </DialogHeader>

          {checkoutStatus === 'processing' && (
            <div className="py-16 flex flex-col items-center justify-center space-y-4">
              <Loader2 className="w-14 h-14 text-[var(--dds-accent-saffron-ink)] animate-spin" />
              <p className="text-xs font-bold uppercase tracking-widest text-[var(--dds-ink-muted)] animate-pulse">Confirming ride with chauffeur...</p>
            </div>
          )}

          {checkoutStatus === 'success' && (
            <div className="text-center space-y-6 py-6 animate-in fade-in duration-500">
              <div className="w-16 h-16 bg-emerald-500/10 border border-emerald-500/25 text-emerald-500 rounded-full flex items-center justify-center mx-auto shadow-lg">
                <CheckCircle className="w-8 h-8" />
              </div>
              <div>
                <h3 className="text-xl font-bold text-[var(--dds-ink-primary)] mb-2">Ride Booked Successfully!</h3>
                <p className="text-xs text-[var(--dds-ink-muted)] font-medium">Your chauffeur is confirmed at the negotiated price.</p>
                <div className="mt-4 p-4 bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] rounded-2xl space-y-2">
                  <div>
                    <span className="text-[9px] font-bold uppercase tracking-widest text-[var(--dds-ink-muted)]">Confirmation code</span>
                    <p className="font-mono text-sm font-bold text-[var(--dds-accent-saffron-ink)] mt-0.5">{bookingRefNo}</p>
                  </div>
                  {boardingPin && (
                    <div className="pt-2 border-t border-[var(--dds-border-strong)]">
                      <span className="text-[9px] font-bold uppercase tracking-widest text-[var(--dds-ink-muted)]">
                        4-Digit Boarding Security PIN
                      </span>
                      <p className="font-mono text-xl font-bold text-emerald-500 mt-0.5 tracking-widest">{boardingPin}</p>
                    </div>
                  )}
                </div>
              </div>
              <Button 
                onClick={() => { setShowCheckout(false); setIsTracking(true); }}
                className="w-full h-14 bg-[#C68B3C] text-[#090F0D] hover:bg-amber-600 font-bold rounded-2xl text-[10px] uppercase tracking-widest transition-all duration-300 shadow-xl "
              >
                Track Live Status
              </Button>
            </div>
          )}

          {checkoutStatus === 'idle' && (
            <div className="space-y-5">
              
              {/* Checkout details */}
              <div className="p-4 bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] rounded-2xl flex justify-between items-center">
                <div className="min-w-0">
                  <span className="text-[9px] font-bold uppercase tracking-widest text-[var(--dds-ink-muted)] block">Chauffeur Guide</span>
                  <span className="font-bold text-sm text-[var(--dds-ink-primary)] block truncate">{allocatedDriver?.driverName}</span>
                  <span className="text-[10px] text-[var(--dds-ink-muted)] block mt-0.5">{selectedCab?.name}</span>
                </div>
                <div className="text-right">
                  <span className="text-[9px] font-bold uppercase tracking-widest text-[var(--dds-ink-muted)] block">Agreed Fare</span>
                  <span className="font-bold text-xl text-[var(--dds-accent-saffron-ink)] block mt-0.5">₹{(finalAgreedFare || 0).toLocaleString()}</span>
                </div>
              </div>

              {/* Special notes textarea */}
              <div className="space-y-2">
                <label className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--dds-ink-muted)] block ml-1">Special Notes (Optional)</label>
                <textarea 
                  value={specialNotes}
                  onChange={(e) => setSpecialNotes(e.target.value)}
                  placeholder="e.g. child seats, excess luggage, custom stops..."
                  className="w-full h-20 p-3 bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-subtle)] rounded-2xl text-xs text-[var(--dds-ink-primary)] placeholder:text-slate-400 dark:placeholder-white/20 focus:outline-none focus:border-[#C68B3C] resize-none font-bold"
                />
              </div>

              <div className="space-y-4 pt-2">
                <div className="p-3.5 bg-[var(--dds-bg-subtle)] border border-[var(--dds-border-strong)] rounded-2xl flex gap-2.5 text-[var(--dds-ink-secondary)]">
                  <AlertCircle className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] shrink-0 mt-0.5" />
                  <p className="text-[11px] leading-normal font-medium">
                    Confirm this ride at the agreed fare of ₹{finalAgreedFare.toLocaleString('en-IN')}. No payment is taken here.
                  </p>
                </div>

                <Button 
                  onClick={handleConfirmPayment}
                  className="w-full h-14 bg-[#C68B3C] text-[#090F0D] hover:bg-amber-600 font-bold rounded-2xl text-[10px] uppercase tracking-widest shadow-xl "
                >
                  Confirm & Book Chauffeur
                </Button>
              </div>

            </div>
          )}

        </DialogContent>
      </Dialog>

      <AutoCabPopupCards
        open={showAutoPopup && !isTracking}
        onDismiss={() => {
          setShowAutoPopup(false);
          setPopupDismissedManually(true);
        }}
        onReopen={() => {
          setPopupDismissedManually(false);
          setShowAutoPopup(true);
          void fetchLiveMatches();
        }}
        matches={liveMatches}
        onlineDriversCount={onlineDriversCount}
        estimatedKm={liveEstimatedKm}
        pickupLabel={
          tripType === 'airport' && airportDirection === 'arrival'
            ? 'Srinagar Airport (SXR)'
            : pickupInput
        }
        dropLabel={
          tripType === 'airport' && airportDirection === 'departure'
            ? 'Srinagar Airport (SXR)'
            : dropInput
        }
        corridorAdvisory={corridorAdvisory}
        activeReservationId={activeReservationId}
        activeReservationStatus={activeReservationStatus}
        liveOffers={liveDispatchOffers}
        onSelectCorridor={(corridor) => {
          setTripType(corridor.tripType);
          setPickupInput(corridor.pickup);
          setDropInput(corridor.drop);
          if (corridor.tripType === 'airport') setAirportDirection('arrival');
        }}
        onRequestCab={async (match, customFare) => {
          const matchedUiCab = resolvedVehicles.find((v) => v.id === match.cabId);
          if (matchedUiCab) setSelectedCab(matchedUiCab);
          if (!bookingDate || !pickupInput || !dropInput) setShowAutoPopup(false);
          await createLiveRideRequest({
            preferredCab: match,
            preferredDriverProfileId: match.driverProfileId,
            customFare,
          });
        }}
        onCounterOffer={async (offerId, counterFare) => {
          await sendTouristCounterToApi(offerId, counterFare);
        }}
        onConfirmOffer={async (offer) => {
          const uiOffer = mapOfferToUiCard(offer, resolvedVehicles.find((v) => v.id === offer.cabId));
          handleAcceptOffer(uiOffer);
        }}
      />

      <Footer />
      <FloatingActions />
    </div>
  );
}
