import type { TravelerTripRequest } from '@/lib/marketplaceApi';
import type {
  CustomerBooking,
  CustomerInquiry,
  CustomerState,
  JourneyCountdown,
  JourneySelection,
  ProfileTabId,
  ProfileVaultData,
  UploadedDoc,
} from './types';

const DAY_MS = 86_400_000;

const LEGACY_TAB_MAP: Record<string, ProfileTabId> = {
  overview: 'home',
  home: 'home',
  trips: 'trips',
  bookings: 'trips',
  proposals: 'quotes',
  itineraries: 'quotes',
  quotes: 'quotes',
  explore: 'explore',
  saved: 'saved',
  wishlist: 'saved',
  clearance: 'updates',
  updates: 'updates',
  advisories: 'updates',
  payments: 'payments',
  invoices: 'payments',
  documents: 'documents',
  vault: 'documents',
  loyalty: 'rewards',
  rewards: 'rewards',
  wallet: 'rewards',
  support: 'support',
  'ai-companion': 'support',
  concierge: 'support',
  settings: 'account',
  account: 'account',
};

export function resolveProfileTab(raw?: string | null): ProfileTabId {
  if (!raw) return 'home';
  return LEGACY_TAB_MAP[raw.trim().toLowerCase()] || 'home';
}

export function getBookingStartDate(booking: CustomerBooking): Date | null {
  const raw = booking.details?.checkIn || booking.details?.startDate || booking.bookingDate;
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

export function getBookingEndDate(booking: CustomerBooking): Date | null {
  const raw = booking.details?.checkOut || booking.details?.endDate;
  if (raw) {
    const parsed = new Date(raw);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  const start = getBookingStartDate(booking);
  if (!start) return null;
  if (booking.type === 'cab') {
    return new Date(start.getTime() + DAY_MS);
  }
  const nightsRaw = Number(booking.details?.nights);
  const durationMatch = String(booking.details?.duration || '').match(/(\d+)/);
  const spanDays = Number.isFinite(nightsRaw) && nightsRaw > 0
    ? nightsRaw
    : durationMatch
      ? Math.max(1, Number(durationMatch[1]))
      : 1;
  return new Date(start.getTime() + spanDays * DAY_MS);
}

function toIstDayNumber(date: Date): number {
  const ist = new Date(date.getTime() + 5.5 * 3600_000);
  return Math.floor(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) / DAY_MS);
}

export function computeJourneyCountdown(booking: CustomerBooking | null, now = new Date()): JourneyCountdown | null {
  if (!booking) return null;
  const isMarketplaceMissingDates = Boolean(booking.details?.quoteId && !booking.details?.checkIn && !booking.details?.startDate);
  if (isMarketplaceMissingDates) return null;

  const start = getBookingStartDate(booking);
  if (!start) return null;
  const end = getBookingEndDate(booking) || start;

  const todayDay = toIstDayNumber(now);
  const startDay = toIstDayNumber(start);
  const endDay = toIstDayNumber(end);

  if (todayDay >= startDay && todayDay <= endDay && booking.status === 'confirmed' && !booking.paymentUnderReview) {
    return { daysRemaining: 0, label: 'In progress now', isToday: startDay === todayDay, isInProgress: true, isPast: false };
  }
  const diff = startDay - todayDay;
  if (diff === 0) {
    return { daysRemaining: 0, label: 'Starts today', isToday: true, isInProgress: false, isPast: false };
  }
  if (diff === 1) {
    return { daysRemaining: 1, label: 'Starts tomorrow', isToday: false, isInProgress: false, isPast: false };
  }
  if (diff > 1) {
    return { daysRemaining: diff, label: `In ${diff} days`, isToday: false, isInProgress: false, isPast: false };
  }
  const ago = Math.abs(diff);
  return {
    daysRemaining: diff,
    label: ago === 1 ? 'Yesterday' : `${ago} days ago`,
    isToday: false,
    isInProgress: false,
    isPast: true,
  };
}

export function extractBookingDestination(booking: CustomerBooking): string {
  const explicit = booking.details?.destination || booking.details?.location;
  if (typeof explicit === 'string' && explicit.trim()) return explicit.trim();
  const hay = `${booking.itemName} ${booking.details?.pickupLocation || ''} ${booking.details?.dropLocation || ''}`;
  for (const hub of ['Gulmarg', 'Pahalgam', 'Sonamarg', 'Nigeen Lake', 'Dal Lake', 'Srinagar', 'Yusmarg', 'Doodhpathri']) {
    if (hay.toLowerCase().includes(hub.toLowerCase())) return hub;
  }
  return 'Kashmir';
}

export function getGreetingByHour(name?: string | null, now = new Date()): string {
  const istHour = new Date(now.getTime() + 5.5 * 3600_000).getUTCHours();
  const prefix = istHour < 12 ? 'Good morning' : istHour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = String(name || '').trim().split(/\s+/)[0];
  return firstName ? `${prefix}, ${firstName}` : prefix;
}

export function parseProfileVault(raw?: string | null): ProfileVaultData {
  const defaults: ProfileVaultData = {
    docs: [],
    preferences: {
      notifyWhatsApp: true,
      notifySMS: true,
      notifyBiometrics: false,
      preferredPace: 'balanced',
      dietary: 'Standard / Wazwan',
    },
  };
  if (!raw) return defaults;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return { ...defaults, docs: parsed as UploadedDoc[] };
    }
    return {
      docs: Array.isArray(parsed?.docs) ? (parsed.docs as UploadedDoc[]) : [],
      preferences: { ...defaults.preferences, ...(parsed?.preferences || {}) },
    };
  } catch {
    return defaults;
  }
}

export function getBookingImage(booking: CustomerBooking): string {
  const explicit = booking.details?.image || booking.details?.hotelImage;
  if (typeof explicit === 'string' && /^https?:\/\//i.test(explicit)) return explicit;
  const hay = `${booking.itemName} ${booking.type}`.toLowerCase();
  if (hay.includes('houseboat') || hay.includes('nigeen')) return '/images/kashmir/moored-1280.webp';
  if (hay.includes('gulmarg') || hay.includes('ski') || hay.includes('gondola')) return '/images/kashmir/gulmarg-1280.webp';
  if (hay.includes('pahalgam') || hay.includes('lidder') || hay.includes('aru')) return '/images/kashmir/riverside-1280.webp';
  if (hay.includes('sonamarg') || hay.includes('meadow')) return '/images/kashmir/meadow-1280.webp';
  if (booking.type === 'cab') return '/images/kashmir/dusk-1280.webp';
  if (booking.type === 'hotel') return '/images/kashmir/lounge-1280.webp';
  return '/images/kashmir/dal-1280.webp';
}

export function getBookingDestinationImage(destination: string): string {
  const d = destination.toLowerCase();
  if (d.includes('gulmarg')) return '/images/kashmir/gulmarg-1280.webp';
  if (d.includes('pahalgam') || d.includes('aru')) return '/images/kashmir/hillside-1280.webp';
  if (d.includes('sonamarg')) return '/images/kashmir/meadow-1280.webp';
  if (d.includes('houseboat') || d.includes('nigeen')) return '/images/kashmir/moored-1280.webp';
  if (d.includes('tulip')) return '/images/kashmir/tulips-1280.webp';
  if (d.includes('chinar')) return '/images/kashmir/chinar-1280.webp';
  return '/images/kashmir/sunrise-1280.webp';
}

/**
 * Centralized journey selection engine shared across Overview, Hero, and My Trips.
 * Priorities:
 *  1. Currently in-progress confirmed booking (not under payment review)
 *  2. Chronologically nearest upcoming confirmed booking
 *  3. Actionable pending booking / payment under review
 *  4. Most recently completed booking
 *  5. null
 */
export function selectPrimaryJourney(
  bookings: CustomerBooking[],
  inquiries: Array<CustomerInquiry | TravelerTripRequest> = [],
  now = new Date()
): JourneySelection {
  const todayDay = toIstDayNumber(now);

  const cancelledBookings: CustomerBooking[] = [];
  const completedBookings: CustomerBooking[] = [];
  const pendingBookings: CustomerBooking[] = [];
  const inProgressConfirmed: CustomerBooking[] = [];
  const upcomingConfirmed: CustomerBooking[] = [];

  for (const b of bookings) {
    const status = String(b.status || '').toLowerCase();
    if (status === 'cancelled' || status === 'refunded') {
      cancelledBookings.push(b);
      continue;
    }
    if (status === 'completed') {
      completedBookings.push(b);
      continue;
    }
    if (status === 'pending' || status === 'pending_payment' || b.paymentUnderReview) {
      pendingBookings.push(b);
      continue;
    }
    if (status === 'confirmed') {
      const start = getBookingStartDate(b);
      const end = getBookingEndDate(b) || start;
      if (!start) {
        upcomingConfirmed.push(b);
        continue;
      }
      const startDay = toIstDayNumber(start);
      const endDay = toIstDayNumber(end || start);
      if (todayDay >= startDay && todayDay <= endDay) {
        inProgressConfirmed.push(b);
      } else if (startDay > todayDay) {
        upcomingConfirmed.push(b);
      } else {
        completedBookings.push(b);
      }
    }
  }

  const byStartAsc = (a: CustomerBooking, b: CustomerBooking) => {
    const aT = getBookingStartDate(a)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const bT = getBookingStartDate(b)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return aT - bT;
  };
  const byStartDesc = (a: CustomerBooking, b: CustomerBooking) => {
    const aT = getBookingStartDate(a)?.getTime() ?? 0;
    const bT = getBookingStartDate(b)?.getTime() ?? 0;
    return bT - aT;
  };

  inProgressConfirmed.sort(byStartAsc);
  upcomingConfirmed.sort(byStartAsc);
  pendingBookings.sort(byStartAsc);
  completedBookings.sort(byStartDesc);

  const actionableQuoteCount = inquiries.filter((inq) => {
    const stage = String((inq as TravelerTripRequest).leadStage || '').toUpperCase();
    if (['LOST', 'CANCELLED', 'CONFIRMED', 'COMPLETED'].includes(stage)) return false;
    if ('quotes' in inq && Array.isArray(inq.quotes)) {
      return inq.quotes.some((q) => ['SUBMITTED', 'ACCEPTED'].includes(q.status)) || stage === 'PAYMENT_PENDING';
    }
    return ['Ready for Review', 'New', 'Pending Curation'].includes(String(inq.status || ''));
  }).length;

  const activeBookings = [...inProgressConfirmed, ...upcomingConfirmed, ...pendingBookings];
  const outstandingBookingCount = bookings.filter((b) => {
    if (['cancelled', 'refunded'].includes(b.status)) return false;
    if (b.status === 'pending_payment') return true;
    const paid = Number(b.details?.amountReceived || 0) - Number(b.details?.amountRefunded || 0);
    return Boolean(b.details?.quoteId && b.totalAmount > paid);
  }).length;

  let primaryBooking: CustomerBooking | null = null;
  let primaryReason: JourneySelection['primaryReason'] = 'none';

  if (inProgressConfirmed.length > 0) {
    primaryBooking = inProgressConfirmed[0];
    primaryReason = 'in_progress';
  } else if (upcomingConfirmed.length > 0) {
    primaryBooking = upcomingConfirmed[0];
    primaryReason = 'upcoming_confirmed';
  } else if (pendingBookings.length > 0) {
    primaryBooking = pendingBookings[0];
    primaryReason = 'action_required';
  } else if (completedBookings.length > 0) {
    primaryBooking = completedBookings[0];
    primaryReason = 'completed';
  }

  let customerState: CustomerState = 'new_traveler';
  if (inProgressConfirmed.length > 0 || upcomingConfirmed.length > 0) {
    customerState = 'active_journey';
  } else if (pendingBookings.length > 0 || actionableQuoteCount > 0 || inquiries.length > 0) {
    customerState = 'trip_planning';
  } else if (completedBookings.length > 0) {
    customerState = 'completed_journey';
  }

  return {
    customerState,
    primaryBooking,
    primaryReason,
    countdown: computeJourneyCountdown(primaryBooking, now),
    activeBookings,
    upcomingBookings: upcomingConfirmed,
    pendingBookings,
    completedBookings,
    cancelledBookings,
    actionableQuoteCount,
    outstandingBookingCount,
  };
}

export function formatInr(amount: number): string {
  return `₹${Math.round(Number(amount || 0)).toLocaleString('en-IN')}`;
}

export function formatShortIstDate(iso?: string | null): string {
  if (!iso) return 'Dates pending';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return 'Dates pending';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatIstTimestamp(iso?: string | null): string {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return 'Unknown';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
