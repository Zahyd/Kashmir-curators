import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Building,
  Car,
  Compass,
  Sparkles,
  Plus,
  CheckCircle2,
  AlertTriangle,
  DollarSign,
  Calendar,
  Clock,
  ShieldCheck,
  Loader2,
  UtensilsCrossed,
  MapPin,
  LogOut,
  Phone,
  ShieldAlert,
  TrendingUp,
  CreditCard,
  Sun,
  Moon,
  ArrowLeft,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Logo } from '@/components/ui/Logo';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { API_BASE_URL } from '@/lib/api';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';
import {
  KASHMIR_LOCATIONS,
  PARTNER_CATEGORIES,
} from '@/modules/vendor/constants/partnerCategories';
import { PartnerHubPage } from '@/modules/vendor/components/PartnerHubPage';
import type { PartnerApplicationRecord } from '@/modules/vendor/components/ApplicationStatusCard';

const VENDOR_CATEGORIES = [
  { id: 'HOTEL', label: PARTNER_CATEGORIES[0].label, icon: Building, desc: PARTNER_CATEGORIES[0].summary },
  { id: 'HOMESTAY', label: PARTNER_CATEGORIES[1].label, icon: Building, desc: PARTNER_CATEGORIES[1].summary },
  { id: 'CAB', label: PARTNER_CATEGORIES[2].label, icon: Car, desc: PARTNER_CATEGORIES[2].summary },
  { id: 'GUIDE', label: PARTNER_CATEGORIES[3].label, icon: Compass, desc: PARTNER_CATEGORIES[3].summary },
  { id: 'ACTIVITY', label: PARTNER_CATEGORIES[4].label, icon: Sparkles, desc: PARTNER_CATEGORIES[4].summary },
  { id: 'RESTAURANT', label: PARTNER_CATEGORIES[5].label, icon: UtensilsCrossed, desc: PARTNER_CATEGORIES[5].summary },
];

type DashboardTab = 'overview' | 'listings' | 'bookings' | 'calendar' | 'financials' | 'disruptions' | 'kyc';

interface VendorListingItem {
  id: string;
  title: string;
  category: string;
  location: string;
  description?: string;
  basePrice?: number;
  inventoryCount?: number;
  isActive?: boolean;
  amenitiesOrFeatures?: string;
  verificationStatus?: string;
}

interface VendorBookingItem {
  id: string;
  bookingReference?: string;
  guestName?: string;
  customerName?: string;
  status?: string;
  totalAmount?: number;
  checkIn?: string;
  hotel?: { name?: string };
  user?: { name?: string; email?: string; phone?: string };
}

interface VendorSettlementItem {
  id: string;
  amount?: number;
  commissionDues?: number;
  netPaid?: number;
  status?: string;
  notes?: string;
  payoutDate?: string;
  createdAt?: string;
}

interface VendorStatsSummary {
  activeListings?: number;
  totalPayoutsCompleted?: number;
  pendingSettlements?: number;
  settlementBalance?: number;
  settlements?: VendorSettlementItem[];
  recentBookings?: VendorBookingItem[];
}

export default function VendorPortal() {
  const navigate = useNavigate();
  const { user, token, isAuthenticated, portalAccess, logout } = useAuth();
  const { isDark, toggleTheme } = useTheme();

  const [dashboardTab, setDashboardTab] = useState<DashboardTab>('overview');

  // Vendor Data State
  const [listings, setListings] = useState<VendorListingItem[]>([]);
  const [bookings, setBookings] = useState<VendorBookingItem[]>([]);
  const [stats, setStats] = useState<VendorStatsSummary | null>(null);
  const [application, setApplication] = useState<PartnerApplicationRecord | null>(null);
  const [, setLoadingData] = useState(false);

  // New Listing Modal State
  const [isAddListingOpen, setIsAddListingOpen] = useState(false);
  const [isSubmittingListing, setIsSubmittingListing] = useState(false);
  const [newListing, setNewListing] = useState({
    title: '',
    category: 'HOTEL',
    location: 'Srinagar',
    description: '',
    basePrice: '',
    inventoryCount: '2',
    amenities: 'High-speed WiFi, Central Heating, Mountain View, Breakfast Included'
  });

  // Payout Request Modal State
  const [isPayoutOpen, setIsPayoutOpen] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('25000');
  const [payoutUpi, setPayoutUpi] = useState('');
  const [isRequestingPayout, setIsRequestingPayout] = useState(false);

  // On-ground Disruption Report State
  const [disruptionLocation, setDisruptionLocation] = useState('Sonamarg');
  const [disruptionCondition, setDisruptionCondition] = useState('Caution');
  const [disruptionMessage, setDisruptionMessage] = useState('');
  const [isReportingDisruption, setIsReportingDisruption] = useState(false);

  // Blackout Date state
  const [blackoutAssetId, setBlackoutAssetId] = useState('');
  const [blackoutDateRange, setBlackoutDateRange] = useState('');

  // Enforce centralized permission resolution (never grant console access to driver/unverified user)
  const portalResolution = resolvePortalRouting({ authUser: user, portalAccess });
  const isVendor = isAuthenticated && portalResolution.resolvePortal('vendor').allowed;

  const fetchVendorData = useCallback(async () => {
    if (!token) return;
    setLoadingData(true);
    try {
      const [listRes, statsRes, bookRes, appRes] = await Promise.all([
        fetch(`${API_BASE_URL}/vendors/my-listings`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_BASE_URL}/vendors/stats`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_BASE_URL}/vendors/bookings`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
        fetch(`${API_BASE_URL}/vendors/my-application`, {
          headers: { Authorization: `Bearer ${token}` },
        }),
      ]);

      if (listRes.ok) {
        const listData = await listRes.json();
        setListings(Array.isArray(listData) ? listData : []);
      }

      if (statsRes.ok) {
        const statsData = await statsRes.json();
        setStats(statsData);
      }

      if (bookRes.ok) {
        const bookData = await bookRes.json();
        const combined = Array.isArray(bookData)
          ? bookData
          : [...(bookData?.reservations || []), ...(bookData?.bookings || [])];
        setBookings(combined);
      }

      if (appRes.ok) {
        const appData = await appRes.json();
        setApplication(appData.application || null);
        if (appData.application?.payoutUpiOrBank) {
          setPayoutUpi((prev) => prev || appData.application.payoutUpiOrBank);
        }
      }
    } catch (err) {
      console.error('fetchVendorData error:', err);
    } finally {
      setLoadingData(false);
    }
  }, [token]);

  useEffect(() => {
    if (isVendor && token) {
      void fetchVendorData();
    }
  }, [isVendor, token, fetchVendorData]);

  const handleCreateListing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newListing.title || !newListing.basePrice) {
      toast.error('Please provide a listing title and base price.');
      return;
    }

    setIsSubmittingListing(true);
    try {
      const res = await fetch(`${API_BASE_URL}/vendors/listings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          ...newListing,
          amenitiesOrFeatures: newListing.amenities.split(',').map(s => s.trim())
        })
      });

      if (res.ok) {
        toast.success('Listing Published Live on Kashmir Marketplace!');
        setIsAddListingOpen(false);
        setNewListing({
          title: '',
          category: 'HOTEL',
          location: 'Srinagar',
          description: '',
          basePrice: '',
          inventoryCount: '2',
          amenities: 'High-speed WiFi, Central Heating, Mountain View, Breakfast Included'
        });
        fetchVendorData();
      } else {
        const errData = await res.json();
        toast.error(errData.error || 'Failed to publish listing.');
      }
    } catch (err: unknown) {
      toast.error('Error creating listing: ' + (err instanceof Error ? err.message : 'Unknown error'));
    } finally {
      setIsSubmittingListing(false);
    }
  };

  const handleToggleListingActive = async (id: string, currentStatus: boolean) => {
    try {
      const res = await fetch(`${API_BASE_URL}/vendors/listings/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ isActive: !currentStatus })
      });

      if (res.ok) {
        toast.success(`Listing ${!currentStatus ? 'Activated' : 'Paused'}`);
        fetchVendorData();
      }
    } catch (err) {
      toast.error('Failed to update listing status');
    }
  };

  const handleDeleteListing = async (id: string) => {
    if (!confirm('Are you sure you want to remove this listing?')) return;
    try {
      const res = await fetch(`${API_BASE_URL}/vendors/listings/${id}`, {
        method: 'DELETE',
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        toast.success('Listing removed.');
        fetchVendorData();
      }
    } catch (err) {
      toast.error('Failed to delete listing');
    }
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsRequestingPayout(true);
    try {
      const res = await fetch(`${API_BASE_URL}/vendors/payout-request`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          amount: parseFloat(payoutAmount),
          upiOrBankNotes: payoutUpi
        })
      });

      const data = await res.json();
      if (res.ok) {
        toast.success(data.message || 'Payout request registered.');
        setIsPayoutOpen(false);
        fetchVendorData();
      } else {
        toast.error(data.error || 'Payout request failed.');
      }
    } catch (err: unknown) {
      toast.error('Error requesting payout: ' + (err instanceof Error ? err.message : 'Unknown error'));
    } finally {
      setIsRequestingPayout(false);
    }
  };

  const handleReportDisruption = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disruptionMessage) {
      toast.error('Please enter disruption details.');
      return;
    }

    setIsReportingDisruption(true);
    try {
      const res = await fetch(`${API_BASE_URL}/vendors/report-disruption`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          location: disruptionLocation,
          condition: disruptionCondition,
          message: disruptionMessage
        })
      });

      if (res.ok) {
        toast.success('On-ground alert broadcasted to Central Operations Desk!');
        setDisruptionMessage('');
      } else {
        toast.error('Failed to submit ground alert');
      }
    } catch (err: unknown) {
      toast.error('Error reporting alert: ' + (err instanceof Error ? err.message : 'Unknown error'));
    } finally {
      setIsReportingDisruption(false);
    }
  };

  // ==========================================
  // VIEW 1: PARTNER HUB ONBOARDING, SIGN IN & STATUS
  // ==========================================
  if (!isVendor) {
    return <PartnerHubPage />;
  }

  // ==========================================
  // VIEW 2: COMPLETE VENDOR OPERATIONS DASHBOARD
  // ==========================================
  const handleApplyBlackout = async () => {
    if (!blackoutAssetId || !blackoutDateRange.trim()) {
      toast.error('Select an asset and enter a blackout date range.');
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/vendors/listings/${blackoutAssetId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ blackoutDates: [blackoutDateRange.trim()] }),
      });
      if (res.ok) {
        toast.success('Selected dates marked as Blackout. Bookings suspended for this period.');
        setBlackoutDateRange('');
        void fetchVendorData();
      } else {
        toast.error('Failed to update blackout dates.');
      }
    } catch {
      toast.error('Network error updating blackout dates.');
    }
  };

  const overviewBookings = bookings.length > 0 ? bookings : stats?.recentBookings || [];
  const settlementRows = stats?.settlements || [];
  const inputSurfaceClass =
    'bg-white dark:bg-[#080c11] border-slate-300 dark:border-white/15 text-[#111439] dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 rounded-xl h-11 text-xs';
  const selectContentClass =
    'bg-white dark:bg-[#0c1218] border-slate-200 dark:border-white/15 text-[#111439] dark:text-white';
  const cardSurfaceClass =
    'rounded-2xl bg-white dark:bg-[#0c1218] border border-slate-200 dark:border-white/10 shadow-sm';

  return (
    <div className="min-h-screen bg-[#F8F8F9] dark:bg-[#05080a] text-[#111439] dark:text-white flex flex-col font-sans transition-colors selection:bg-amber-500 selection:text-black">
      {/* Top Operations Header */}
      <header className="px-4 sm:px-6 md:px-10 py-4 bg-white/90 dark:bg-[#090e13]/90 border-b border-slate-200 dark:border-white/10 backdrop-blur-xl sticky top-0 z-50 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <Link to="/" aria-label="Kashmir Curators Home" className="shrink-0">
            <Logo isDarkBg={isDark} className="h-8 w-auto sm:h-9" />
          </Link>
          <div className="h-6 w-px bg-slate-200 dark:bg-white/10 hidden sm:block" aria-hidden="true" />
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display font-bold text-sm sm:text-base text-[#111439] dark:text-white tracking-wide">
                {application?.companyName || user?.name || 'Kashmir Partner'} Console
              </h2>
              <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25 text-[9px] font-mono uppercase tracking-widest">
                VERIFIED PARTNER
              </Badge>
            </div>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tracking-widest uppercase">
              Partner Console • Kashmir Curators
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link
            to="/"
            className="hidden md:inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.04] px-3 h-10 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Traveler Site</span>
          </Link>

          <Button
            type="button"
            variant="ghost"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 p-0 text-slate-700 dark:text-amber-400 hover:bg-slate-100 dark:hover:bg-white/10"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={() => setIsPayoutOpen(true)}
            className="border-emerald-600/35 dark:border-emerald-500/35 bg-transparent text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10 text-xs font-bold rounded-xl h-10 px-4 hidden sm:flex items-center gap-2"
          >
            <CreditCard className="w-4 h-4" />
            <span>Instant Payout (₹{(stats?.settlementBalance ?? 0).toLocaleString()})</span>
          </Button>

          <Button
            type="button"
            onClick={() => setIsAddListingOpen(true)}
            className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold uppercase tracking-wider rounded-xl h-10 px-4 shadow-sm shadow-amber-500/15"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            <span>New Asset</span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              logout();
              navigate('/vendor', { replace: true });
            }}
            className="w-10 h-10 rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 p-0 text-slate-600 dark:text-slate-300 hover:text-[#111439] dark:hover:text-white"
            title="Sign out"
            aria-label="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      </header>

      {/* Main Container */}
      <div className="container mx-auto px-4 md:px-8 py-8 flex-1 max-w-7xl">
        {/* Metric Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className={`${cardSurfaceClass} p-5 relative overflow-hidden`}>
            <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest block mb-1">
              Live Listings
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-[#111439] dark:text-white">{listings.length}</span>
              <span className="text-xs text-emerald-700 dark:text-emerald-400 font-bold">
                {listings.filter((l) => l.isActive !== false).length} Active
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">Available across traveler search</p>
          </div>

          <div className={`${cardSurfaceClass} p-5 relative overflow-hidden`}>
            <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest block mb-1">
              Assigned Reservations
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-amber-600 dark:text-amber-400">{overviewBookings.length}</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">Records</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">Synced platform bookings</p>
          </div>

          <div className={`${cardSurfaceClass} p-5 relative overflow-hidden`}>
            <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest block mb-1">
              Gross Settled Earnings
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-emerald-700 dark:text-emerald-400">
                ₹{(stats?.totalPayoutsCompleted ?? 0).toLocaleString()}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">Net settled disbursements</p>
          </div>

          <div className={`${cardSurfaceClass} p-5 relative overflow-hidden`}>
            <span className="text-[10px] font-black uppercase text-slate-500 dark:text-slate-400 tracking-widest block mb-1">
              Pending Settlement
            </span>
            <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
              <span className="text-2xl sm:text-3xl font-black text-[#111439] dark:text-white">
                ₹{(stats?.settlementBalance ?? 0).toLocaleString()}
              </span>
              <button
                type="button"
                onClick={() => setIsPayoutOpen(true)}
                className="text-xs text-amber-700 dark:text-amber-400 font-bold hover:underline"
              >
                Withdraw
              </button>
            </div>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-2">Ready for UPI / IMPS payout request</p>
          </div>
        </div>

        {/* Dashboard Navigation Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-3 mb-8 border-b border-slate-200 dark:border-white/10 scrollbar-none">
          {(
            [
              { id: 'overview', label: 'Overview', icon: TrendingUp },
              { id: 'listings', label: 'Listings & Assets', icon: Building, count: listings.length },
              { id: 'bookings', label: 'Guest Bookings', icon: Calendar, count: overviewBookings.length },
              { id: 'calendar', label: 'Blackout Dates', icon: Clock },
              { id: 'financials', label: 'Payouts & GST', icon: DollarSign },
              { id: 'disruptions', label: 'Report Ground Disruption', icon: AlertTriangle, badge: 'Live' },
              { id: 'kyc', label: 'Business & KYC', icon: ShieldCheck },
            ] as Array<{
              id: 'overview' | 'listings' | 'bookings' | 'calendar' | 'financials' | 'disruptions' | 'kyc';
              label: string;
              icon: React.ComponentType<{ className?: string }>;
              count?: number;
              badge?: string;
            }>
          ).map((tab) => {
            const Icon = tab.icon;
            const isActive = dashboardTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setDashboardTab(tab.id)}
                className={`flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-bold uppercase tracking-wider whitespace-nowrap transition ${
                  isActive
                    ? 'bg-amber-500 text-slate-950 shadow-sm shadow-amber-500/20'
                    : 'bg-white dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-[#111439] dark:hover:text-white hover:bg-slate-50 dark:hover:bg-white/[0.07]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
                {tab.count !== undefined && tab.count > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[9px] ${
                      isActive
                        ? 'bg-slate-950 text-amber-400 font-bold'
                        : 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-white'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
                {tab.badge && (
                  <span className="px-1.5 py-0.5 rounded-md text-[9px] bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ======================================================== */}
        {/* TAB 1: OVERVIEW */}
        {/* ======================================================== */}
        {dashboardTab === 'overview' && (
          <div className="space-y-8 animate-in fade-in duration-300">
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Left 2 Cols: Recent Bookings & Ground Alert Banner */}
              <div className="lg:col-span-2 space-y-6">
                <div className={`${cardSurfaceClass} p-6`}>
                  <div className="flex items-center justify-between mb-6">
                    <div>
                      <h3 className="text-base font-bold text-[#111439] dark:text-white">
                        Upcoming Guest Check-Ins
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Verified travelers assigned to your properties/cabs
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setDashboardTab('bookings')}
                      className="text-xs text-amber-700 dark:text-amber-400 font-bold hover:text-amber-600 dark:hover:text-amber-300"
                    >
                      View All Bookings &rarr;
                    </Button>
                  </div>

                  {overviewBookings.length === 0 ? (
                    <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-white/10 text-center">
                      <p className="text-sm font-semibold text-[#111439] dark:text-white">
                        No upcoming guest reservations yet
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        Confirmed bookings assigned to your assets will appear here automatically.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {overviewBookings.slice(0, 5).map((b) => {
                        const guestName = b.guestName || b.customerName || b.user?.name || 'Guest Reservation';
                        const itemLabel = b.hotel?.name || b.bookingReference || 'Kashmir Curators Booking';
                        const dateLabel = b.checkIn ? new Date(b.checkIn).toLocaleDateString() : 'Scheduled';
                        return (
                          <div
                            key={b.id}
                            className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/10 flex items-center justify-between"
                          >
                            <div className="flex items-center gap-3">
                              <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-800 dark:text-amber-300 flex items-center justify-center font-bold text-sm border border-amber-500/30">
                                {guestName.slice(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <h4 className="font-bold text-sm text-[#111439] dark:text-white">{guestName}</h4>
                                <p className="text-xs text-slate-500 dark:text-slate-400">
                                  {itemLabel} • {dateLabel}
                                </p>
                              </div>
                            </div>

                            <div className="text-right">
                              <span className="font-bold text-emerald-700 dark:text-emerald-400 text-sm block">
                                ₹{(b.totalAmount ?? 0).toLocaleString()}
                              </span>
                              <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400">
                                {b.status || 'CONFIRMED'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Ground Alert Quick Banner */}
                <div className="p-6 rounded-2xl bg-rose-50 dark:bg-[#190c10] dark:bg-none border border-rose-200 dark:border-rose-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0 border border-rose-500/25">
                      <ShieldAlert className="w-6 h-6" />
                    </div>
                    <div>
                      <h4 className="font-bold text-[#111439] dark:text-white text-sm">
                        Have Live Road or Pass Updates?
                      </h4>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        Report sudden snow, avalanche clearance or taxi advisories directly to central dispatch.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    onClick={() => setDashboardTab('disruptions')}
                    className="bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs uppercase tracking-wider rounded-xl h-10 px-4 shrink-0"
                  >
                    Report Ground Alert
                  </Button>
                </div>
              </div>

              {/* Right Column: Operations Health */}
              <div className="space-y-6">
                <div className={`${cardSurfaceClass} p-6`}>
                  <h3 className="text-base font-bold text-[#111439] dark:text-white mb-4">Operations Health</h3>

                  <div className="space-y-4 text-xs">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10">
                      <span className="text-slate-600 dark:text-slate-300">KYC Status</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" /> {application?.verificationStatus || 'VERIFIED'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10">
                      <span className="text-slate-600 dark:text-slate-300">Published Assets</span>
                      <span className="font-bold text-amber-700 dark:text-amber-400">{listings.length} Listed</span>
                    </div>

                    <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10">
                      <span className="text-slate-600 dark:text-slate-300">Pending Payouts</span>
                      <span className="font-bold text-[#111439] dark:text-white">
                        {stats?.pendingSettlements ?? 0} Batch(es)
                      </span>
                    </div>

                    <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-white/10">
                      <span className="text-slate-600 dark:text-slate-300">Commission Tier</span>
                      <span className="font-bold text-amber-700 dark:text-amber-400">10% Platform Facilitation</span>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-slate-300">Emergency SOS Dispatch</span>
                      <span className="font-bold text-emerald-700 dark:text-emerald-400">Enabled</span>
                    </div>
                  </div>
                </div>

                <div className={`${cardSurfaceClass} p-6`}>
                  <h3 className="text-base font-bold text-[#111439] dark:text-white mb-2">
                    Need Chauffeur or Guide Support?
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mb-4">
                    Our 24/7 Srinagar Operations Command handles ground rerouting and transit assistance.
                  </p>
                  <a href="tel:+919103798448" className="block">
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full border-slate-300 dark:border-white/15 hover:border-amber-500/60 text-[#111439] dark:text-white text-xs font-bold h-11 rounded-xl"
                    >
                      Call Operations Desk (+91 91037 98448)
                    </Button>
                  </a>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 2: LISTINGS & ASSETS */}
        {/* ======================================================== */}
        {dashboardTab === 'listings' && (
          <div className="space-y-6 animate-in fade-in duration-300">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-xl font-bold text-[#111439] dark:text-white">Your Marketplace Assets</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Manage rates, active status and inventory counts
                </p>
              </div>
              <Button
                type="button"
                onClick={() => setIsAddListingOpen(true)}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold uppercase tracking-wider rounded-xl h-11 px-5 shadow-sm shadow-amber-500/20"
              >
                <Plus className="w-4 h-4 mr-1.5" />
                <span>Add Listing</span>
              </Button>
            </div>

            {listings.length === 0 ? (
              <div className={`${cardSurfaceClass} p-12 border-dashed text-center`}>
                <Building className="w-12 h-12 text-slate-300 dark:text-white/20 mx-auto mb-3" />
                <h4 className="font-bold text-lg text-[#111439] dark:text-white">No Listings Created Yet</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto mt-1 mb-6">
                  Add your hotel rooms, homestays, private cabs, or tour guide packages to start receiving bookings.
                </p>
                <Button
                  type="button"
                  onClick={() => setIsAddListingOpen(true)}
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl"
                >
                  Create First Listing
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {listings.map((item) => (
                  <div
                    key={item.id}
                    className={`${cardSurfaceClass} overflow-hidden hover:border-amber-500/40 transition flex flex-col justify-between`}
                  >
                    <div className="p-6">
                      <div className="flex items-center justify-between mb-4">
                        <Badge className="bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25 text-[10px] font-mono uppercase tracking-widest">
                          {item.category}
                        </Badge>
                        <Badge
                          className={`text-[10px] font-bold uppercase ${
                            item.isActive !== false
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                              : 'bg-slate-100 dark:bg-white/5 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-white/10'
                          }`}
                        >
                          {item.isActive !== false ? 'Active Live' : 'Paused'}
                        </Badge>
                      </div>

                      <h4 className="text-lg font-bold text-[#111439] dark:text-white mb-1 line-clamp-1">{item.title}</h4>
                      <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1 mb-4">
                        <MapPin className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span>{item.location}</span>
                      </p>

                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 mb-6">
                        {item.description || 'Verified property or service on Kashmir Curators.'}
                      </p>

                      <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-xs">
                        <div>
                          <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">Base Rate</span>
                          <span className="font-bold text-amber-700 dark:text-amber-400 text-sm">
                            ₹{(item.basePrice ?? 0).toLocaleString()}/unit
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">Allotment</span>
                          <span className="font-bold text-[#111439] dark:text-white">
                            {item.inventoryCount ?? 1} units
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="px-6 py-4 bg-slate-50/70 dark:bg-white/[0.02] border-t border-slate-200 dark:border-white/10 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => handleToggleListingActive(item.id, Boolean(item.isActive))}
                        className="text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#111439] dark:hover:text-white transition"
                      >
                        {item.isActive !== false ? 'Pause Asset' : 'Activate Live'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteListing(item.id)}
                        className="text-xs font-bold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 transition"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 3: BOOKINGS & RESERVATIONS */}
        {/* ======================================================== */}
        {dashboardTab === 'bookings' && (
          <div className="space-y-6 animate-in fade-in duration-300">
            <div>
              <h3 className="text-xl font-bold text-[#111439] dark:text-white">Assigned Guest Reservations</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Manage confirmed bookings, room allocations and chauffeur pickups
              </p>
            </div>

            <div className={`${cardSurfaceClass} overflow-hidden`}>
              {overviewBookings.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-semibold text-[#111439] dark:text-white">
                    No assigned guest reservations found yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Confirmed reservations synced with your account will list here.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs text-slate-700 dark:text-slate-200">
                    <thead className="bg-slate-50 dark:bg-white/[0.03] text-slate-500 dark:text-slate-400 uppercase text-[10px] font-black tracking-wider border-b border-slate-200 dark:border-white/10">
                      <tr>
                        <th className="px-6 py-4">Guest Name</th>
                        <th className="px-6 py-4">Service &amp; Date</th>
                        <th className="px-6 py-4">Contact</th>
                        <th className="px-6 py-4">Amount</th>
                        <th className="px-6 py-4">Status</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-white/10">
                      {overviewBookings.map((res) => {
                        const guestName = res.guestName || res.customerName || res.user?.name || 'Guest';
                        const guestPhone = res.user?.phone;
                        const serviceLabel = res.hotel?.name || 'Kashmir Curators Reservation';
                        const dateLabel = res.checkIn ? new Date(res.checkIn).toLocaleDateString() : 'Scheduled';
                        const statusLabel = String(res.status || 'CONFIRMED').toUpperCase();
                        return (
                          <tr key={res.id} className="hover:bg-slate-50/80 dark:hover:bg-white/[0.02] transition">
                            <td className="px-6 py-4">
                              <span className="font-bold text-[#111439] dark:text-white block">{guestName}</span>
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                                Ref: {res.bookingReference || res.id.slice(0, 8)}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <span className="font-medium text-[#111439] dark:text-white block">{serviceLabel}</span>
                              <span className="text-[11px] text-amber-700 dark:text-amber-400">{dateLabel}</span>
                            </td>
                            <td className="px-6 py-4">
                              {guestPhone ? (
                                <a
                                  href={`tel:${guestPhone}`}
                                  className="text-amber-700 dark:text-amber-400 hover:underline flex items-center gap-1 font-mono"
                                >
                                  <Phone className="w-3 h-3" />
                                  <span>{guestPhone}</span>
                                </a>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-6 py-4 font-bold text-emerald-700 dark:text-emerald-400">
                              ₹{(res.totalAmount ?? 0).toLocaleString()}
                            </td>
                            <td className="px-6 py-4">
                              <Badge
                                className={`text-[9px] font-bold ${
                                  statusLabel === 'COMPLETED'
                                    ? 'bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-slate-300'
                                    : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                                }`}
                              >
                                {statusLabel}
                              </Badge>
                            </td>
                            <td className="px-6 py-4 text-right">
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => toast.success(`Reservation reviewed for ${guestName}`)}
                                className="h-8 px-3 text-[11px] rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-[#111439] dark:text-white font-bold"
                              >
                                Verify Details
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 4: CALENDAR & BLACKOUT DATES */}
        {/* ======================================================== */}
        {dashboardTab === 'calendar' && (
          <div className="space-y-6 animate-in fade-in duration-300">
            <div>
              <h3 className="text-xl font-bold text-[#111439] dark:text-white">Weather &amp; Blackout Date Control</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Freeze availability during unseasonal snowfall, road repairs or private reservations
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className={`${cardSurfaceClass} p-6 space-y-4`}>
                <h4 className="text-sm font-bold text-[#111439] dark:text-white">Block Asset Dates</h4>
                <div>
                  <span className="text-xs text-slate-600 dark:text-slate-300 block mb-1">Target Asset</span>
                  <Select value={blackoutAssetId} onValueChange={setBlackoutAssetId}>
                    <SelectTrigger className={inputSurfaceClass}>
                      <SelectValue placeholder="Choose property / fleet" />
                    </SelectTrigger>
                    <SelectContent className={selectContentClass}>
                      {listings.map((l) => (
                        <SelectItem key={l.id} value={l.id}>
                          {l.title}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div>
                  <span className="text-xs text-slate-600 dark:text-slate-300 block mb-1">Date Range to Freeze</span>
                  <Input
                    placeholder="e.g. 15 Dec 2026 - 20 Dec 2026"
                    value={blackoutDateRange}
                    onChange={(e) => setBlackoutDateRange(e.target.value)}
                    className={inputSurfaceClass}
                  />
                </div>

                <Button
                  type="button"
                  onClick={() => void handleApplyBlackout()}
                  className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-xl h-11"
                >
                  Apply Blackout Lock
                </Button>
              </div>

              <div className={`${cardSurfaceClass} lg:col-span-2 p-6`}>
                <h4 className="text-sm font-bold text-[#111439] dark:text-white mb-3">Peak Season Surge Windows</h4>
                <p className="text-xs text-slate-600 dark:text-slate-300 mb-6">
                  Regional seasonal demand multipliers configured with central rate cards (Winter Snow, Tulip Festival, Autumn Foliage).
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {[
                    { season: 'Winter Snow Peak', months: 'Dec - Feb', surge: '1.35x', active: true },
                    { season: 'Tulip Garden Season', months: 'Mar - Apr', surge: '1.25x', active: false },
                    { season: 'Autumn Chinar Foliage', months: 'Oct - Nov', surge: '1.15x', active: false },
                  ].map((s) => (
                    <div
                      key={s.season}
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 flex flex-col justify-between"
                    >
                      <div>
                        <span className="text-xs font-bold text-[#111439] dark:text-white block">{s.season}</span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block mt-0.5">{s.months}</span>
                      </div>
                      <div className="mt-4 flex items-center justify-between">
                        <span className="font-bold text-amber-700 dark:text-amber-400 text-base">{s.surge}</span>
                        <Badge
                          className={`text-[9px] ${
                            s.active
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                              : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {s.active ? 'Enabled' : 'Disabled'}
                        </Badge>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 5: FINANCIALS & PAYOUTS */}
        {/* ======================================================== */}
        {dashboardTab === 'financials' && (
          <div className="space-y-6 animate-in fade-in duration-300">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="text-xl font-bold text-[#111439] dark:text-white">Financial Ledger &amp; Settlements</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Direct bank &amp; UPI disbursements with transparent 10% platform commission
                </p>
              </div>

              <Button
                type="button"
                onClick={() => setIsPayoutOpen(true)}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl h-11 px-5 shadow-sm shadow-emerald-600/20"
              >
                <DollarSign className="w-4 h-4 mr-1" />
                <span>Request Instant Payout</span>
              </Button>
            </div>

            <div className={`${cardSurfaceClass} p-6`}>
              <h4 className="text-sm font-bold text-[#111439] dark:text-white mb-4">
                Recent Settlements &amp; Transferred Batches
              </h4>
              {settlementRows.length === 0 ? (
                <div className="p-8 rounded-2xl border border-dashed border-slate-200 dark:border-white/10 text-center">
                  <p className="text-sm font-semibold text-[#111439] dark:text-white">No payout batches recorded yet</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Use Request Instant Payout above to initiate a settlement transfer to your verified UPI or bank account.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {settlementRows.map((p) => {
                    const gross = Number(p.amount) || 0;
                    const fee = Number(p.commissionDues) || 0;
                    const net = Number(p.netPaid) || gross - fee;
                    return (
                      <div
                        key={p.id}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/10 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-[#111439] dark:text-white">
                              PAY-{p.id.slice(0, 8).toUpperCase()}
                            </span>
                            <Badge className="bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25 text-[9px]">
                              {p.status || 'PENDING'}
                            </Badge>
                          </div>
                          <p className="text-slate-500 dark:text-slate-400 mt-1">
                            {p.payoutDate ? new Date(p.payoutDate).toLocaleDateString() : 'Scheduled'} • {p.notes || 'Settlement batch'}
                          </p>
                        </div>

                        <div className="flex items-center gap-6 text-right">
                          <div>
                            <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">Gross</span>
                            <span className="font-bold text-[#111439] dark:text-white">₹{gross.toLocaleString()}</span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase text-slate-500 dark:text-slate-400 block">Platform Fee</span>
                            <span className="text-rose-600 dark:text-rose-400 font-bold">-₹{fee.toLocaleString()}</span>
                          </div>
                          <div>
                            <span className="text-[10px] uppercase text-emerald-700 dark:text-emerald-400 font-bold block">
                              Net Payable
                            </span>
                            <span className="font-black text-emerald-700 dark:text-emerald-400 text-sm">
                              ₹{net.toLocaleString()}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 6: DISRUPTIONS */}
        {/* ======================================================== */}
        {dashboardTab === 'disruptions' && (
          <div className="space-y-6 animate-in fade-in duration-300">
            <div>
              <h3 className="text-xl font-bold text-[#111439] dark:text-white">
                Ground Disruption &amp; Road Warning Reporter
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Direct operational broadcast link to Kashmir Curators Central Command &amp; Traveler Safety Desks
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className={`${cardSurfaceClass} p-6 border-rose-200 dark:border-rose-500/25`}>
                <h4 className="text-sm font-bold text-[#111439] dark:text-white mb-4 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                  <span>Submit Live On-Ground Alert</span>
                </h4>

                <form onSubmit={handleReportDisruption} className="space-y-4">
                  <div>
                    <span className="text-xs text-slate-600 dark:text-slate-300 block mb-1">
                      Affected Corridor / Pass *
                    </span>
                    <Select value={disruptionLocation} onValueChange={setDisruptionLocation}>
                      <SelectTrigger className={inputSurfaceClass}>
                        <SelectValue placeholder="Select location" />
                      </SelectTrigger>
                      <SelectContent className={selectContentClass}>
                        {KASHMIR_LOCATIONS.map((loc) => (
                          <SelectItem key={loc} value={loc}>
                            {loc}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <span className="text-xs text-slate-600 dark:text-slate-300 block mb-1">Transit Condition *</span>
                    <Select value={disruptionCondition} onValueChange={setDisruptionCondition}>
                      <SelectTrigger className={inputSurfaceClass}>
                        <SelectValue placeholder="Condition" />
                      </SelectTrigger>
                      <SelectContent className={selectContentClass}>
                        <SelectItem value="Caution">Caution - Slow Moving / Snow Chains Required</SelectItem>
                        <SelectItem value="Closed">Closed - Traffic Halted / Avalanche Clearing</SelectItem>
                        <SelectItem value="Open">Clear &amp; Open - Normal Transit</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <span className="text-xs text-slate-600 dark:text-slate-300 block mb-1">
                      Ground Observations &amp; Guidance *
                    </span>
                    <Textarea
                      required
                      placeholder="e.g. Unseasonal snow on Zojila Pass. Light vehicles requiring snow chains above Tangmarg..."
                      value={disruptionMessage}
                      onChange={(e) => setDisruptionMessage(e.target.value)}
                      className="bg-white dark:bg-[#080c11] border-slate-300 dark:border-white/15 rounded-xl text-[#111439] dark:text-white placeholder:text-slate-400 text-xs min-h-[90px]"
                    />
                  </div>

                  <Button
                    type="submit"
                    disabled={isReportingDisruption}
                    className="w-full bg-rose-600 hover:bg-rose-700 text-white font-bold uppercase text-xs tracking-wider h-11 rounded-xl shadow-sm shadow-rose-600/20"
                  >
                    {isReportingDisruption ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      'Broadcast Alert to Command'
                    )}
                  </Button>
                </form>
              </div>

              <div className={`${cardSurfaceClass} lg:col-span-2 p-6`}>
                <h4 className="text-sm font-bold text-[#111439] dark:text-white mb-4">
                  How Kashmir Curators Disruption Protocols Protect You
                </h4>
                <div className="space-y-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/10">
                    <h5 className="font-bold text-amber-700 dark:text-amber-400 text-sm mb-1">
                      1. Zero Cancellation Penalties on Weather Closures
                    </h5>
                    <p>
                      When you or the district administration report a corridor closure, impacted travelers are offered alternative nearby destinations with zero penalty to your property or fleet.
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/10">
                    <h5 className="font-bold text-amber-700 dark:text-amber-400 text-sm mb-1">
                      2. Kashmir Flex Disruption Credits
                    </h5>
                    <p>
                      Instead of contentious refund disputes, travelers receive instant Kashmir Flex credits while verified partners receive fair settlement protection for prepared logistics.
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-white/[0.02] border border-slate-200 dark:border-white/10">
                    <h5 className="font-bold text-amber-700 dark:text-amber-400 text-sm mb-1">
                      3. Automated Traveler Safety Cards
                    </h5>
                    <p>
                      Your verified partner desk and chauffeur emergency contacts synchronize automatically to the traveler’s offline-ready Trip Safety Card.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ======================================================== */}
        {/* TAB 7: KYC & BUSINESS SETTINGS */}
        {/* ======================================================== */}
        {dashboardTab === 'kyc' && (
          <div className="space-y-6 animate-in fade-in duration-300 max-w-2xl">
            <div>
              <h3 className="text-xl font-bold text-[#111439] dark:text-white">Business Profile &amp; Verification</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Official operator registration, settlement banking details and emergency contacts
              </p>
            </div>

            <div className={`${cardSurfaceClass} p-6 space-y-4 text-xs`}>
              <div>
                <span className="text-slate-600 dark:text-slate-300 block mb-1">Business Legal Name</span>
                <Input
                  value={application?.companyName || user?.name || 'Kashmir Partner'}
                  readOnly
                  className={inputSurfaceClass}
                />
              </div>

              <div>
                <span className="text-slate-600 dark:text-slate-300 block mb-1">Contact Phone</span>
                <Input
                  value={application?.phone || user?.phone || 'Not provided'}
                  readOnly
                  className={inputSurfaceClass}
                />
              </div>

              <div>
                <span className="text-slate-600 dark:text-slate-300 block mb-1">Settlement Bank Account / UPI ID</span>
                <Input
                  value={payoutUpi}
                  onChange={(e) => setPayoutUpi(e.target.value)}
                  placeholder="Enter payout UPI ID or bank reference"
                  className={inputSurfaceClass}
                />
              </div>

              <div>
                <span className="text-slate-600 dark:text-slate-300 block mb-1">
                  Tourism / Tax Registration Status
                </span>
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    <span className="font-bold">
                      {application?.gstin || 'Verified Kashmir Curators Partner Record'}
                    </span>
                  </div>
                  <Badge className="bg-emerald-500/20 text-emerald-700 dark:text-emerald-300">
                    {application?.verificationStatus || 'VERIFIED'}
                  </Badge>
                </div>
              </div>

              <Button
                type="button"
                onClick={() => toast.success('Settlement UPI preference saved for next payout request.')}
                className="bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs h-11 rounded-xl w-full mt-4"
              >
                Save Changes
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: ADD NEW ASSET */}
      <Dialog open={isAddListingOpen} onOpenChange={setIsAddListingOpen}>
        <DialogContent className="rounded-2xl bg-white dark:bg-[#0c1218] text-[#111439] dark:text-white border-slate-200 dark:border-white/15 p-6 md:p-8 max-w-lg shadow-2xl">
          <DialogHeader className="text-left border-b border-slate-200 dark:border-white/10 pb-4">
            <DialogTitle className="text-xl font-bold text-[#111439] dark:text-white flex items-center gap-2">
              <Plus className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <span>Publish New Asset to Marketplace</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCreateListing} className="space-y-4 py-4 text-xs">
            <div>
              <span className="text-slate-600 dark:text-slate-300 block mb-1">Asset Title *</span>
              <Input
                required
                placeholder="e.g. Deluxe Himalayan Pine Chalet"
                value={newListing.title}
                onChange={(e) => setNewListing({ ...newListing, title: e.target.value })}
                className={inputSurfaceClass}
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <span className="text-slate-600 dark:text-slate-300 block mb-1">Category *</span>
                <Select
                  value={newListing.category}
                  onValueChange={(val) => setNewListing({ ...newListing, category: val })}
                >
                  <SelectTrigger className={inputSurfaceClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className={selectContentClass}>
                    {VENDOR_CATEGORIES.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <span className="text-slate-600 dark:text-slate-300 block mb-1">Location *</span>
                <Select
                  value={newListing.location}
                  onValueChange={(val) => setNewListing({ ...newListing, location: val })}
                >
                  <SelectTrigger className={inputSurfaceClass}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className={selectContentClass}>
                    {KASHMIR_LOCATIONS.map((loc) => (
                      <SelectItem key={loc} value={loc}>
                        {loc}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <span className="text-slate-600 dark:text-slate-300 block mb-1">Base Price / Night (₹) *</span>
                <Input
                  required
                  type="number"
                  placeholder="e.g. 6500"
                  value={newListing.basePrice}
                  onChange={(e) => setNewListing({ ...newListing, basePrice: e.target.value })}
                  className={inputSurfaceClass}
                />
              </div>

              <div>
                <span className="text-slate-600 dark:text-slate-300 block mb-1">Available Units</span>
                <Input
                  type="number"
                  value={newListing.inventoryCount}
                  onChange={(e) => setNewListing({ ...newListing, inventoryCount: e.target.value })}
                  className={inputSurfaceClass}
                />
              </div>
            </div>

            <div>
              <span className="text-slate-600 dark:text-slate-300 block mb-1">
                Amenities / Inclusions (Comma separated)
              </span>
              <Input
                value={newListing.amenities}
                onChange={(e) => setNewListing({ ...newListing, amenities: e.target.value })}
                className={inputSurfaceClass}
              />
            </div>

            <div>
              <span className="text-slate-600 dark:text-slate-300 block mb-1">Short Description</span>
              <Textarea
                placeholder="Describe views, cedar wood aroma, 4x4 capability or specialized itinerary..."
                value={newListing.description}
                onChange={(e) => setNewListing({ ...newListing, description: e.target.value })}
                className="bg-white dark:bg-[#080c11] border-slate-300 dark:border-white/15 rounded-xl text-[#111439] dark:text-white text-xs min-h-[70px]"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="submit"
                disabled={isSubmittingListing}
                className="w-full bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold uppercase tracking-wider text-xs h-11 rounded-xl shadow-sm shadow-amber-500/20"
              >
                {isSubmittingListing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  'Publish Asset to Live Marketplace'
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: REQUEST INSTANT PAYOUT */}
      <Dialog open={isPayoutOpen} onOpenChange={setIsPayoutOpen}>
        <DialogContent className="rounded-2xl bg-white dark:bg-[#0c1218] text-[#111439] dark:text-white border-slate-200 dark:border-white/15 p-6 max-w-sm shadow-2xl">
          <DialogHeader className="text-left border-b border-slate-200 dark:border-white/10 pb-3">
            <DialogTitle className="text-lg font-bold text-[#111439] dark:text-white flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              <span>Request Vendor Payout</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleRequestPayout} className="space-y-4 py-4 text-xs">
            <div>
              <span className="text-slate-600 dark:text-slate-300 block mb-1">Withdrawal Amount (₹)</span>
              <Input
                required
                type="number"
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                className={`${inputSurfaceClass} font-bold`}
              />
              <span className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 block">
                Pending settlement balance: ₹{(stats?.settlementBalance ?? 0).toLocaleString()}
              </span>
            </div>

            <div>
              <span className="text-slate-600 dark:text-slate-300 block mb-1">Disbursement UPI ID or Account</span>
              <Input
                required
                placeholder="e.g. business@icici"
                value={payoutUpi}
                onChange={(e) => setPayoutUpi(e.target.value)}
                className={inputSurfaceClass}
              />
            </div>

            <div className="p-3 rounded-xl bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 text-[11px] text-slate-600 dark:text-slate-300">
              Disbursements process via automated IMPS/UPI gateway within 2 to 4 business hours.
            </div>

            <Button
              type="submit"
              disabled={isRequestingPayout}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-11 rounded-xl"
            >
              {isRequestingPayout ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Confirm Instant Transfer'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
