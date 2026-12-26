export type ProfileTabId =
  | 'home'
  | 'trips'
  | 'quotes'
  | 'explore'
  | 'saved'
  | 'updates'
  | 'payments'
  | 'documents'
  | 'rewards'
  | 'support'
  | 'account';

export type CustomerState =
  | 'new_traveler'
  | 'trip_planning'
  | 'active_journey'
  | 'completed_journey';

export interface CustomerBooking {
  id: string;
  type: 'package' | 'hotel' | 'cab' | 'listing';
  itemName: string;
  bookingDate: string;
  status: 'confirmed' | 'pending' | 'pending_payment' | 'cancelled' | 'completed' | 'refunded';
  stage?: string;
  paymentUnderReview?: boolean;
  totalAmount: number;
  details: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  createdAt: string;
  updatedAt?: string;
}

export interface CustomerInquiry {
  id: string;
  customerName: string;
  email: string;
  phone: string;
  destination: string;
  duration: string;
  travelers: string;
  budget: string;
  accommodation: string;
  status: string;
  leadStage?: string;
  assignedTo?: string;
  priority?: string;
  sentiment?: string;
  quoteData?: string;
  proposalUrl?: string;
  flightDetails?: string;
  feedback?: string;
  netPrice?: number;
  agentMarkup?: number;
  createdAt: string;
  updatedAt: string;
}

export interface UploadedDoc {
  id: string;
  name: string;
  url: string;
  type: 'Aadhaar Card' | 'Passport' | 'Flight Ticket' | 'Other' | string;
  uploadedAt: string;
}

export interface ProfilePreferences {
  notifyWhatsApp: boolean;
  notifySMS: boolean;
  notifyBiometrics: boolean;
  preferredPace: 'relaxed' | 'balanced' | 'active';
  dietary: string;
}

export interface ProfileVaultData {
  docs: UploadedDoc[];
  preferences: ProfilePreferences;
}

export interface LiveAdvisoryItem {
  id: string;
  location: string;
  status: string;
  message: string;
  severity?: string;
  category?: string;
  source?: string;
  sourceUrl?: string | null;
  recommendedAction?: string | null;
  emergencyModeActive?: boolean;
  isVerified?: boolean;
  lastUpdated?: string;
}

export interface SeasonalWeatherEstimate {
  destination: string;
  temperature: number;
  condition: string;
  isSnowing: boolean;
  marketingHook: string;
  dataSource: 'SEASONAL_ESTIMATE' | string;
  isLiveTelemetry: boolean;
}

export interface JourneyCountdown {
  daysRemaining: number;
  label: string;
  isToday: boolean;
  isInProgress: boolean;
  isPast: boolean;
}

export interface JourneySelection {
  customerState: CustomerState;
  primaryBooking: CustomerBooking | null;
  primaryReason: 'in_progress' | 'upcoming_confirmed' | 'action_required' | 'completed' | 'none';
  countdown: JourneyCountdown | null;
  activeBookings: CustomerBooking[];
  upcomingBookings: CustomerBooking[];
  pendingBookings: CustomerBooking[];
  completedBookings: CustomerBooking[];
  cancelledBookings: CustomerBooking[];
  actionableQuoteCount: number;
  outstandingBookingCount: number;
}

export interface TravelerNotification {
  id: string;
  userId: string | null;
  title: string;
  message: string;
  type: string;
  read: boolean;
  priority: string;
  link?: string | null;
  createdAt: string;
}

export interface ServerRewardItem {
  id: string;
  name: string;
  description: string;
  requirementLabel: string;
  eligible: boolean;
  claimed: boolean;
  code: string | null;
  claimedAt: string | null;
  expiresAt: string | null;
  status: string | null;
  serverIssued: boolean;
}

export interface TravelerRewardsResponse {
  stats: {
    countedTrips: number;
    completedTrips: number;
    activeOrCompletedTrips: number;
    totalSpendInr: number;
    loyaltyPoints: number;
    tier: 'Explorer' | 'Silver' | 'Gold' | 'Platinum';
  };
  wallet: {
    balance: number;
    currency: string;
    history: Array<{
      id: string;
      amount: number;
      type: 'CREDIT' | 'DEBIT' | string;
      source?: string;
      description: string;
      createdAt: string;
    }>;
  };
  rewards: ServerRewardItem[];
  redemptionHistory: Array<{
    rewardId: string;
    name: string;
    code: string;
    claimedAt: string | null;
    expiresAt: string | null;
    status: string;
    serverIssued: boolean;
  }>;
}

export interface TravelerTrackingPayload {
  available: boolean;
  reason: 'LIVE' | 'LOCATION_STALE' | 'LOCATION_UNAVAILABLE' | 'DRIVER_UNASSIGNED' | 'AWAITING_DISPATCH' | 'NO_CAB_LINKED';
  reservationId?: string;
  status: string;
  driver: {
    name: string | null;
    phone: string | null;
    vehicleName: string | null;
    vehicleRegNo: string | null;
  } | null;
  route: {
    pickupLocation: string | null;
    dropLocation: string | null;
    pickupLat: number | null;
    pickupLng: number | null;
    dropLat: number | null;
    dropLng: number | null;
  };
  location: {
    lat: number;
    lng: number;
    sector: string | null;
  } | null;
  isStale: boolean;
  lastUpdatedAt: string | null;
}

export interface TripCompanion {
  id?: string;
  name: string;
  relation?: string;
  ageGroup: 'ADULT' | 'CHILD' | 'INFANT' | 'SENIOR';
  phone?: string;
}

export interface TravelerTripDetails {
  booking: CustomerBooking;
  itineraryDays: Array<{
    day: number;
    title: string;
    activities?: string;
    description?: string;
    hotelName?: string;
    roomType?: string;
    mealPlan?: string;
    transport?: string;
  }>;
  acceptedQuote: {
    id: string;
    title: string;
    summary?: string | null;
    priceInr: number;
    inclusionsJson?: string[];
    cancellationPolicy?: string | null;
    organization?: {
      id: string;
      name: string;
      slug: string;
      city?: string | null;
      isMarketplaceVerified: boolean;
    } | null;
  } | null;
  hotelReservations: Array<{
    id: string;
    hotelName: string | null;
    location: string | null;
    address: string | null;
    hotelImage: string | null;
    receptionPhone: string | null;
    checkIn: string;
    checkOut: string;
    roomType: string;
    roomsCount: number;
    mealPlan: string;
    status: string;
    confirmationStage: string;
    lifecycleStatus: string;
    hotelConfirmationNumber: string | null;
    assignedRoomNumber: string | null;
    cancellationNotes: string | null;
  }>;
  cabReservations: Array<{
    id: string;
    status: string;
    tripType: string;
    pickupLocation: string;
    dropLocation: string;
    pickupLat: number | null;
    pickupLng: number | null;
    dropLat: number | null;
    dropLng: number | null;
    startDate: string;
    endDate: string;
    vehicleName: string | null;
    vehicleRegNo: string | null;
    snowChains: boolean | null;
    fourWheelDrive: boolean | null;
    driverName: string | null;
    driverPhone: string | null;
    driverStatus: string | null;
    securityPin: string | null;
    tracking: {
      available: boolean;
      isStale: boolean;
      lat: number | null;
      lng: number | null;
      sector: string | null;
      lastPingAt: string | null;
    };
  }>;
  payments: Array<{
    id: string;
    amount: number;
    type: string;
    paymentId: string;
    orderId: string;
    description: string | null;
    createdAt: string;
  }>;
  companions: TripCompanion[];
}

export interface TravelerLedgerItem {
  bookingId: string;
  itemName: string;
  type: string;
  status: string;
  paymentUnderReview: boolean;
  inquiryId: string | null;
  totalAmountInr: number;
  verifiedPaidInr: number;
  refundedInr: number;
  balanceDueInr: number;
  bookingDate: string;
  createdAt: string;
  transactions: Array<{
    id: string;
    amount: number;
    type: string;
    paymentId: string;
    orderId: string;
    description: string | null;
    createdAt: string;
  }>;
}

export interface TravelerLedgerResponse {
  summary: {
    totalBookedInr: number;
    totalVerifiedPaidInr: number;
    totalRefundedInr: number;
    totalOutstandingInr: number;
    pendingReviewCount: number;
    walletBalanceInr: number;
  };
  items: TravelerLedgerItem[];
  walletHistory: TravelerRewardsResponse['wallet']['history'];
}

export interface TravelerSupportMessage {
  id: string;
  sender: 'traveler' | 'desk';
  category: 'GENERAL' | 'BOOKING' | 'PAYMENT' | 'DRIVER' | 'SAFETY';
  bookingRef: string | null;
  message: string;
  status: string;
  createdAt: string;
}

export interface TravelerSessionItem {
  id: string;
  device: string;
  ipMasked: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  active: boolean;
}

export interface TravelerActivityItem {
  id: string;
  action: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface TravelerRecommendation {
  id: string;
  itemType: 'PACKAGE' | 'HOTEL' | 'LISTING' | 'CAB';
  title: string;
  category: string;
  destination: string;
  priceInr: number;
  priceUnitLabel: string;
  image: string;
  rating: number | null;
  operatorName: string | null;
  operatorSlug: string | null;
  organizationId: string | null;
  verifiedOperator: boolean;
  detailHref: string;
  reason: string;
}
