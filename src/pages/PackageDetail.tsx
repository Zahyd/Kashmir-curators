import { useState, useEffect, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Star, Clock, MapPin, Check, X, ChevronLeft, ChevronRight, Calendar, Users, Building, Car, Loader2, ArrowLeft, ZoomIn, Crown, ShieldCheck } from 'lucide-react';
import { API_BASE_URL } from '@/lib/api';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import FloatingActions from '@/components/layout/FloatingActions';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { usePackage, usePackages } from '@/hooks/useCMSData';
import { useAuth } from '@/contexts/AuthContext';
import { cn } from '@/lib/utils';
import PaymentSimulator from '@/components/payment/PaymentSimulator';
import ReviewSection from '@/components/reviews/ReviewSection';
import SeoMeta from '@/components/SeoMeta';
import { ItineraryTimeline, ContextualActionBar } from '@/components/dds';

export default function PackageDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated, addBooking } = useAuth();
  const { data: pkg, isLoading } = usePackage(id || '');
  const { data: allPackages = [] } = usePackages();
  
  const [activeImage, setActiveImage] = useState(0);
  const [isBooking, setIsBooking] = useState(false);
  const [showPayment, setShowPayment] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [bookingData, setBookingData] = useState({
    date: '',
    travelers: '2',
    hotelCategory: 'standard',
    cabType: 'sedan',
  });
  const [curators, setCurators] = useState<any[]>([]);

  const recommendations = useMemo(() => {
    if (!pkg || !allPackages) return [];
    return allPackages
      .filter((p) => p && p.id !== pkg.id)
      .map((p) => {
        let score = 0;
        const pDest = (p.destination || '').toLowerCase();
        const pkgDest = (pkg.destination || '').toLowerCase();
        if (pDest && pkgDest) {
          if (pDest.includes(pkgDest) || pkgDest.includes(pDest)) {
            score += 2;
          }
        }
        if (p.rating >= 4.8) {
          score += 1;
        }
        return { pkg: p, score };
      })
      .sort((a, b) => b.score - a.score)
      .map((item) => item.pkg)
      .slice(0, 3);
  }, [pkg, allPackages]);

  useEffect(() => {
    const fetchCurators = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/curators`);
        if (res.ok) {
          const data = await res.json();
          setCurators(data);
        }
      } catch (err) {
        console.error('Failed to load curators:', err);
      }
    };
    fetchCurators();
  }, []);

  const curator = useMemo(() => {
    if (!pkg || curators.length === 0) return null;
    const dest = (pkg.destination || '').toLowerCase();
    if (!dest) return curators[0] || null;
    
    // 1. Match destination keywords with curator's role/bio
    const matched = curators.find(c => {
      if (!c) return false;
      const role = (c.role || '').toLowerCase();
      const bio = (c.bio || '').toLowerCase();
      const keywords = dest.split(/[\s,-]+/g).filter(k => k.length > 2);
      return keywords.some(kw => role.includes(kw) || bio.includes(kw));
    });
    
    if (matched) return matched;
    
    // 2. Hash package ID to assign different curators stably
    const pkgId = pkg.id || '';
    const hash = pkgId.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
    return curators[hash % curators.length] || null;
  }, [pkg, curators]);

  const highlights = useMemo(() => {
    return Array.isArray(pkg?.highlights) ? pkg.highlights.filter(Boolean) : [];
  }, [pkg]);

  const inclusions = useMemo(() => {
    return Array.isArray(pkg?.inclusions) ? pkg.inclusions.filter(Boolean) : [];
  }, [pkg]);

  const exclusions = useMemo(() => {
    return Array.isArray(pkg?.exclusions) ? pkg.exclusions.filter(Boolean) : [];
  }, [pkg]);

  const itinerary = useMemo(() => {
    return Array.isArray(pkg?.itinerary) ? pkg.itinerary.filter(Boolean) : [];
  }, [pkg]);

  const images = useMemo(() => {
    if (!pkg) return [];
    return [pkg.image];
  }, [pkg]);

  if (isLoading) {
    return (
      <div className="min-h-screen bg-[#F8F8F9] dark:bg-[#05080a] text-slate-900 dark:text-white transition-colors">
        <Navbar />
        <div className="container mx-auto px-4 pt-24 pb-12">
          <Skeleton className="h-8 w-24 mb-4 bg-white/5" />
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-8">
              <Skeleton className="aspect-video rounded-2xl bg-white/5" />
              <Skeleton className="h-96 rounded-2xl bg-white/5" />
            </div>
            <Skeleton className="h-[500px] rounded-2xl bg-white/5" />
          </div>
        </div>
        <Footer />
      </div>
    );
  }

  const handleBack = () => {
    if (window.history.state && window.history.state.idx > 0) {
      navigate(-1);
    } else {
      navigate('/packages');
    }
  };

  if (!pkg) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-4xl font-bold mb-4">Package Not Found</h1>
          <Link to="/packages">
            <Button variant="gold">Back to Packages</Button>
          </Link>
        </div>
      </div>
    );
  }

  const hotelPrices = { budget: 0, standard: 3000, luxury: 8000 };
  const cabPrices = { sedan: 0, suv: 1500, premium: 3000 };

  const calculateTotal = () => {
    const travelers = parseInt(bookingData.travelers);
    const base = pkg.price * travelers;
    const hotelExtra = hotelPrices[bookingData.hotelCategory as keyof typeof hotelPrices] * travelers;
    const cabExtra = cabPrices[bookingData.cabType as keyof typeof cabPrices];
    return base + hotelExtra + cabExtra;
  };

  const handlePaymentSuccess = () => {
    setShowPayment(false);
    toast.success("Payment completed successfully!");
    handleBooking();
  };

  const handlePaymentFailure = (error?: string) => {
    setShowPayment(false);
    toast.error(`Payment failed: ${error}`);
  };

  const handleBooking = async () => {
    if (!isAuthenticated) {
      toast.error('Please login to request a quote');
      navigate('/auth?redirect=/packages/' + id);
      return;
    }

    if (!bookingData.date) {
      toast.error('Please select a travel date');
      return;
    }

    setIsBooking(true);
    try {
      await addBooking({
        booking_type: 'package',
        item_name: pkg.name,
        booking_date: bookingData.date,
        status: 'pending',
        total_amount: 0, // Quote-based
        details: bookingData,
      });

      toast.success('Bespoke quote request submitted successfully!');
      navigate('/profile');
    } catch (err) {
      toast.error('Failed to submit quote request. Please try again.');
    } finally {
      setIsBooking(false);
    }
  };

  return (
    <div className="min-h-screen bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] dds-transition pb-24 lg:pb-0">
      <SeoMeta 
        title={`${pkg.name} - ${pkg.duration}`}
        description={`Explore ${pkg.name} in Kashmir. Tour destination ${pkg.destination} for ${pkg.duration}. Curated Kashmir Curators departure.`}
        keywords={`${pkg.name}, ${pkg.destination} trip, kashmir luxury tours, kashmir travel package`}
        schema={{
          "@context": "https://schema.org",
          "@type": "Product",
          "name": pkg.name,
          "description": pkg.description || `Bespoke travel package to ${pkg.destination} lasting ${pkg.duration}.`,
          "image": pkg.image,
          "offers": {
            "@type": "Offer",
            "priceCurrency": "INR",
            "price": pkg.price,
            "priceValidUntil": "2027-12-31",
            "itemCondition": "https://schema.org/NewCondition",
            "availability": "https://schema.org/InStock",
            "url": window.location.href
          },
          "aggregateRating": pkg.rating && pkg.reviewCount ? {
            "@type": "AggregateRating",
            "ratingValue": pkg.rating,
            "reviewCount": pkg.reviewCount
          } : undefined
        }}
      />
      <Navbar />

      {/* Back Navigation */}
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pt-24">
        <Button variant="ghost" onClick={handleBack} className="mb-4 text-[var(--dds-ink-muted)] hover:text-[var(--dds-ink-primary)] hover:bg-[var(--dds-bg-subtle)] rounded-xl px-3.5 py-2 text-xs font-semibold">
          <ArrowLeft className="h-4 w-4 mr-2 text-[var(--dds-accent-saffron-ink)]" />
          Back to packages
        </Button>
      </div>

      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 pb-20">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          {/* Main Content */}
          <div className="lg:col-span-2 space-y-6">
            {/* Image Gallery */}
            <div className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl overflow-hidden p-3 shadow-[var(--dds-shadow-raised)]">
              <div 
                className={cn(
                  "relative aspect-video rounded-2xl overflow-hidden",
                  images.length > 1 && "cursor-pointer group"
                )}
                onClick={images.length > 1 ? () => setLightboxOpen(true) : undefined}
              >
                <img
                  src={images[activeImage]}
                  alt={pkg.name}
                  className={cn(
                    "w-full h-full object-cover",
                    images.length > 1 && "transition-transform duration-1000 group-hover:scale-105"
                  )}
                />
                {images.length > 1 && (
                  <>
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/40 transition-colors flex items-center justify-center">
                      <ZoomIn className="h-10 w-10 text-white opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                    </div>
                    <button
                      onClick={(e) => { e.stopPropagation(); setActiveImage(prev => (prev - 1 + images.length) % images.length); }}
                      className="absolute left-4 top-1/2 -translate-y-1/2 p-3 bg-black/40 border border-white/10 text-white rounded-full hover:bg-black/60 transition-colors"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      onClick={(e) => { e.stopPropagation(); setActiveImage(prev => (prev + 1) % images.length); }}
                      className="absolute right-4 top-1/2 -translate-y-1/2 p-3 bg-black/40 border border-white/10 text-white rounded-full hover:bg-black/60 transition-colors"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}
              </div>
              {images.length > 1 && (
                <div className="flex gap-2 p-4 overflow-x-auto">
                  {images.slice(0, 5).map((img, i) => (
                    <button
                      key={i}
                      onClick={() => setActiveImage(i)}
                      className={cn(
                        "w-20 h-16 rounded-xl overflow-hidden shrink-0 border-2 transition-all duration-300",
                        i === activeImage ? "border-kashmir-gold scale-95" : "border-transparent opacity-60 hover:opacity-100"
                      )}
                    >
                      <img src={img} alt="" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Package Info */}
            <div className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-8 text-[var(--dds-ink-primary)] space-y-7 shadow-[var(--dds-shadow-raised)]">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h1 className="dds-editorial-title text-3xl sm:text-4xl lg:text-5xl text-[var(--dds-ink-primary)] mb-3 leading-tight">{pkg.name}</h1>
                  <div className="flex flex-wrap items-center gap-5 text-[var(--dds-ink-muted)] text-xs font-medium">
                    <span className="flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 text-[var(--dds-accent-saffron-ink)]" /> {pkg.destination}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Clock className="h-4 w-4 text-[var(--dds-accent-saffron-ink)]" /> {pkg.duration}
                    </span>
                    {pkg.reviewCount && pkg.reviewCount > 0 && pkg.rating ? (
                      <span className="flex items-center gap-1.5 font-semibold text-[var(--dds-ink-primary)]">
                        <Star className="h-4 w-4 fill-[#C68B3C] text-[#C68B3C]" />
                        {pkg.rating} ({pkg.reviewCount} reviews)
                      </span>
                    ) : (
                      <span className="text-[var(--dds-brand-primary)] font-semibold">Verified Local Departure</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Description */}
              {'description' in pkg && pkg.description && (
                <div className="border-t dds-hairline pt-6">
                  <h2 className="text-sm font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] font-semibold mb-3">About This Journey</h2>
                  <p className="text-[var(--dds-ink-secondary)] text-sm leading-relaxed">{pkg.description}</p>
                </div>
              )}

              {/* Highlights */}
              {highlights.length > 0 && (
                <div className="border-t dds-hairline pt-6">
                  <h2 className="text-sm font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] font-semibold mb-3">Key Highlights</h2>
                  <div className="flex flex-wrap gap-2">
                    {highlights.map((highlight, i) => (
                      <span key={i} className="px-3.5 py-1.5 bg-[var(--dds-bg-subtle)] border dds-hairline rounded-lg text-xs font-medium text-[var(--dds-ink-secondary)]">
                        {highlight}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Certified Local Curator Section */}
              {curator && (
                <div className="bg-[var(--dds-bg-subtle)] border dds-hairline rounded-2xl p-5 sm:p-6 flex flex-col md:flex-row gap-5 items-center">
                  <div className="w-20 h-20 rounded-xl overflow-hidden shrink-0 border dds-hairline">
                    <img src={curator.avatar} alt={curator.name} className="w-full h-full object-cover" />
                  </div>
                  <div className="text-center md:text-left flex-1">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-[var(--dds-brand-primary-soft)] text-[11px] font-semibold text-[var(--dds-brand-primary)] mb-2">
                      <Crown className="w-3 h-3" /> Assigned Local Curator
                    </div>
                    <h3 className="text-base font-semibold text-[var(--dds-ink-primary)]">{curator.name}</h3>
                    <p className="text-xs text-[var(--dds-accent-saffron-ink)] font-medium mb-2">{curator.role} · License: {curator.licenseNo}</p>
                    <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed max-w-xl">{curator.bio}</p>
                    <div className="mt-2.5 flex flex-wrap items-center justify-center md:justify-start gap-4 text-[11px] text-[var(--dds-ink-muted)]">
                      <span>Languages: {curator.languages}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Itinerary */}
              {itinerary.length > 0 && (
                <div className="border-t dds-hairline pt-6 space-y-4">
                  <h2 className="text-sm font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] font-semibold">Day-by-Day Itinerary</h2>
                  <ItineraryTimeline
                    days={itinerary.map((day: any, idx: number) => ({
                      day: day.day || idx + 1,
                      title: day.title,
                      description: day.description,
                      highlights: Array.isArray(day.activities) ? day.activities : [],
                    }))}
                  />
                </div>
              )}

              {/* Inclusions/Exclusions */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-8 border-t dds-hairline pt-6">
                {inclusions.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--dds-status-success)] mb-3 uppercase tracking-wider flex items-center gap-2">
                      <Check className="h-4 w-4" /> Inclusions
                    </h3>
                    <ul className="space-y-2.5">
                      {inclusions.map((item, i) => (
                        <li key={i} className="flex items-start gap-2.5 text-xs sm:text-sm text-[var(--dds-ink-secondary)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--dds-status-success)] mt-2 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {exclusions.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--dds-status-danger)] mb-3 uppercase tracking-wider flex items-center gap-2">
                      <X className="h-4 w-4" /> Exclusions
                    </h3>
                    <ul className="space-y-2.5">
                      {exclusions.map((item, i) => (
                        <li key={i} className="flex items-start gap-2.5 text-xs sm:text-sm text-[var(--dds-ink-secondary)]">
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--dds-status-danger)] mt-2 shrink-0" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>

            {/* Reviews Section */}
            <ReviewSection
              packageId={pkg.id}
              packageName={pkg.name}
              averageRating={pkg.rating}
              totalReviews={pkg.reviewCount}
            />
          </div>

          {/* Booking Card */}
          <div className="lg:col-span-1">
            <div className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-7 text-[var(--dds-ink-primary)] sticky top-24 space-y-5 shadow-[var(--dds-shadow-raised)]">
              <div className="pb-4 border-b dds-hairline">
                <span className="text-[11px] font-mono text-[var(--dds-ink-muted)] uppercase tracking-wider block mb-1">Estimated Tariff</span>
                <div className="font-mono text-2xl sm:text-3xl font-bold text-[var(--dds-brand-primary)]">
                  {pkg.price ? `₹${Number(pkg.price).toLocaleString('en-IN')}` : 'On Request'}
                </div>
              </div>

              <div className="space-y-4">
                <div>
                  <label className="text-[11px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] mb-1.5 block">
                    <span className="flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" /> Travel Date</span>
                  </label>
                  <Input
                    type="date"
                    value={bookingData.date}
                    onChange={(e) => setBookingData(prev => ({ ...prev, date: e.target.value }))}
                    min={new Date().toISOString().split('T')[0]}
                    className="bg-[var(--dds-bg-canvas)] border dds-hairline text-[var(--dds-ink-primary)] rounded-xl h-11 font-medium px-3.5"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] mb-1.5 block">
                    <span className="flex items-center gap-1.5"><Users className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" /> Travelers</span>
                  </label>
                  <Select value={bookingData.travelers} onValueChange={(value) => setBookingData(prev => ({ ...prev, travelers: value }))}>
                    <SelectTrigger className="h-11 bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl text-[var(--dds-ink-primary)] font-medium px-3.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-primary)] rounded-xl">
                      {[1, 2, 3, 4, 5, 6].map(n => (
                        <SelectItem key={n} value={n.toString()}>{n} {n === 1 ? 'Traveler' : 'Travelers'}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="text-[11px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] mb-1.5 block">
                    <span className="flex items-center gap-1.5"><Building className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" /> Stay Tier</span>
                  </label>
                  <Select value={bookingData.hotelCategory} onValueChange={(value) => setBookingData(prev => ({ ...prev, hotelCategory: value }))}>
                    <SelectTrigger className="h-11 bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl text-[var(--dds-ink-primary)] font-medium px-3.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-primary)] rounded-xl">
                      <SelectItem value="budget">Budget Category</SelectItem>
                      <SelectItem value="standard">Standard Upgrade</SelectItem>
                      <SelectItem value="luxury">Luxury Upgrade</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <label className="text-[11px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] mb-1.5 block">
                    <span className="flex items-center gap-1.5"><Car className="h-3.5 w-3.5 text-[var(--dds-accent-saffron-ink)]" /> Chauffeur Fleet</span>
                  </label>
                  <Select value={bookingData.cabType} onValueChange={(value) => setBookingData(prev => ({ ...prev, cabType: value }))}>
                    <SelectTrigger className="h-11 bg-[var(--dds-bg-canvas)] border dds-hairline rounded-xl text-[var(--dds-ink-primary)] font-medium px-3.5">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="bg-[var(--dds-bg-surface)] border dds-hairline text-[var(--dds-ink-primary)] rounded-xl">
                      <SelectItem value="sedan">Sedan Chauffeur</SelectItem>
                      <SelectItem value="suv">SUV Upgrade</SelectItem>
                      <SelectItem value="premium">Premium Cruiser Upgrade</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="border-t dds-hairline pt-4 space-y-2.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--dds-ink-muted)]">Travelers</span>
                  <span className="font-semibold text-[var(--dds-ink-primary)]">{bookingData.travelers} Persons</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--dds-ink-muted)]">Stay Plan</span>
                  <span className="font-semibold text-[var(--dds-ink-primary)] capitalize">{bookingData.hotelCategory}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--dds-ink-muted)]">Fleet</span>
                  <span className="font-semibold text-[var(--dds-ink-primary)] capitalize">{bookingData.cabType}</span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-3 border-t dds-hairline items-center">
                  <span className="text-[var(--dds-ink-muted)]">Estimated Total</span>
                  <span className="font-mono text-[var(--dds-brand-primary)] text-lg tabular-nums">
                    {calculateTotal() > 0 ? `₹${calculateTotal().toLocaleString('en-IN')}` : 'Quote Pending'}
                  </span>
                </div>
              </div>

              <Button
                size="lg"
                className="w-full h-12 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs sm:text-sm"
                onClick={handleBooking}
                disabled={isBooking}
              >
                {isBooking ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Submitting...
                  </>
                ) : (
                  'Request Custom Quote'
                )}
              </Button>

              <p className="text-[11px] text-[var(--dds-ink-muted)] text-center">
                Operator cancellation policy disclosed prior to advance deposit
              </p>

              <div className="p-4 rounded-xl bg-[var(--dds-bg-subtle)] border dds-hairline flex gap-3 items-start text-left">
                <ShieldCheck className="w-4 h-4 text-[var(--dds-brand-primary)] shrink-0 mt-0.5" />
                <div>
                  <h4 className="text-xs font-semibold text-[var(--dds-ink-primary)] mb-0.5">Transparent Tariff Guarantee</h4>
                  <p className="text-[11px] text-[var(--dds-ink-muted)] leading-relaxed">
                    Includes permit fees, driver allowances, tolls, fuel, and local houseboat levies without hidden markups.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Recommendations */}
        {recommendations.length > 0 && (
          <div className="mt-16 border-t dds-hairline pt-12">
            <h2 className="dds-editorial-title text-3xl text-[var(--dds-ink-primary)] mb-6">
              Similar Curated Journeys
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {recommendations.map((recPkg) => (
                <Link key={recPkg.id} to={`/packages/${recPkg.id}`} className="group block">
                  <div className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl overflow-hidden hover:border-[var(--dds-border-strong)] dds-transition shadow-xs">
                    <div className="relative h-52 overflow-hidden">
                      <img
                        src={recPkg.image}
                        alt={recPkg.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    </div>
                    <div className="p-4 space-y-1.5">
                      <p className="text-xs font-medium text-[var(--dds-accent-saffron-ink)] flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5" /> {recPkg.destination}
                      </p>
                      <h3 className="text-base font-semibold text-[var(--dds-ink-primary)] group-hover:text-[var(--dds-brand-primary)] line-clamp-1">
                        {recPkg.name}
                      </h3>
                      <p className="text-xs text-[var(--dds-ink-muted)] flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5" /> {recPkg.duration}
                      </p>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      <ContextualActionBar
        priceInr={Number(pkg.price) || 0}
        unitLabel={`${pkg.duration} · per person base`}
        actionLabel="Request Quote"
        onAction={handleBooking}
        disabled={isBooking}
      />

      {/* Image Lightbox */}
      <Dialog open={lightboxOpen} onOpenChange={setLightboxOpen}>
        <DialogContent className="max-w-4xl p-0 bg-transparent border-0 shadow-none">
          <div className="relative">
            <img
              src={images[activeImage]}
              alt={pkg.name}
              className="w-full h-auto max-h-[80vh] object-contain rounded-2xl"
            />
            {images.length > 1 && (
              <>
                <button
                  onClick={() => setActiveImage(prev => (prev - 1 + images.length) % images.length)}
                  className="absolute left-4 top-1/2 -translate-y-1/2 p-3 bg-black/40 border border-white/10 text-white rounded-full hover:bg-black/60 transition-colors"
                >
                  <ChevronLeft className="h-6 w-6" />
                </button>
                <button
                  onClick={() => setActiveImage(prev => (prev + 1) % images.length)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 p-3 bg-black/40 border border-white/10 text-white rounded-full hover:bg-black/60 transition-colors"
                >
                  <ChevronRight className="h-6 w-6" />
                </button>
                <div className="absolute bottom-4 left-1/2 -translate-x-1/2 flex gap-2">
                  {images.slice(0, 5).map((_, i) => (
                    <button
                      key={i}
                      onClick={() => setActiveImage(i)}
                      className={cn(
                        "w-2 h-2 rounded-full transition-colors",
                        i === activeImage ? "bg-kashmir-gold" : "bg-white/20"
                      )}
                    />
                  ))}
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Payment Simulator */}
      <PaymentSimulator
        isOpen={showPayment}
        onClose={() => setShowPayment(false)}
        amount={calculateTotal()}
        itemName={pkg.name}
        onSuccess={handlePaymentSuccess}
        onFailure={handlePaymentFailure}
      />

      <Footer />
      <FloatingActions />
    </div>
  );
}
