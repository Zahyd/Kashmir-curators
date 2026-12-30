export type HospitalityRole =
  | 'admin'
  | 'operations'
  | 'hospitality'
  | 'finance'
  | 'sales'
  | 'unauthorized';

export interface HospitalitySession {
  id: string;
  portalKeyId?: string;
  accessKey: string;
  assignedName: string;
  assignedContact?: string;
  designation?: string;
  portalType: string;
  role?: string;
  propertyScope: string;
  organizationId?: string | null;
  loginTime: string;
}

export interface HospitalityKpiSummary {
  totalReservations: number;
  pendingHotelResponses: number;
  availabilityVerified: number;
  alternativeOffered: number;
  hotelConfirmed: number;
  guestVoucherDispatched: number;
  guestCheckedIn: number;
  cancelledReservations: number;
  upcomingCheckIns: number;
  todayCheckOuts: number;
  totalRevenue: number;
  outstandingHotelPayments: number;
}

export interface HotelOperationsDashboardSummary {
  hotel?: {
    id: string;
    name: string;
    location: string;
    starRating: number;
  } | null;
  totalHotels?: number;
  activeHotels?: number;
  totalRooms: number;
  occupiedRooms: number;
  availableRooms: number;
  reservedRooms?: number;
  dirtyRooms?: number;
  maintenanceRooms?: number;
  housekeepingPending?: number;
  activeMaintenance?: number;
  winterAlertsCount?: number;
  occupancyRate?: number;
  todayCheckIns?: number;
  todayCheckOuts?: number;
  pendingConfirmations?: number;
  revenueToday?: number;
  monthlyRevenue?: number;
  monthlyNetPayable?: number;
  commissionDue?: number;
  outstandingSettlement?: number;
  housekeeping?: {
    clean: number;
    dirty: number;
    inspected: number;
  };
  winterOps?: WinterOpsLogRecord | null;
  maintenanceRequests?: number;
  alertsCount?: number;
  [key: string]: unknown;
}

export type OperationsDashboardSummary = HotelOperationsDashboardSummary;

export interface HotelRecord {
  id: string;
  name: string;
  location: string;
  starRating: number;
  rating?: number;
  reviewCount?: number;
  pricePerNight: number;
  image?: string;
  description?: string;
  amenities?: string[] | string;
  roomTypes?: string[] | string;
  isActive?: boolean;
  category?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  receptionEmail?: string;
  reservationsEmail?: string;
  managerName?: string;
  whatsappNumber?: string;
  alternatePhone?: string;
  emergencyContact?: string;
  address?: string;
  cancellationPolicy?: string;
  taxRatePct?: number;
  bankName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankAccountName?: string;
  paymentTerms?: string;
  commissionStructure?: string;
  seasonalPricing?: string;
  organizationId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface RoomCategoryRecord {
  id: string;
  hotelId: string;
  name: string;
  basePrice: number;
  capacity: number;
  maxOccupancy: number;
  amenities?: string;
  imageUrl?: string;
  hotel?: { id: string; name: string; location?: string };
}

export interface HotelRoomRecord {
  id: string;
  hotelId: string;
  categoryId: string;
  roomNumber: string;
  floor?: string;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | string;
  operationalStatus?: string;
  housekeeping: 'CLEAN' | 'DIRTY' | 'INSPECTED' | string;
  bukhariActive?: boolean;
  currentReservationId?: string | null;
  category?: { id?: string; name: string; basePrice: number };
  hotel?: { id: string; name: string };
}

export interface SeasonalTariffRecord {
  id: string;
  categoryId: string;
  seasonName: string;
  name?: string;
  startDate: string;
  endDate: string;
  multiplier: number;
  flatRate?: number | null;
  fixedPrice?: number | null;
  isActive?: boolean;
  category?: {
    id: string;
    hotelId?: string;
    name: string;
    basePrice: number;
    hotel?: {
      id: string;
      name: string;
      location?: string;
    };
  };
}

export interface HousekeepingTaskRecord {
  id: string;
  hotelId: string;
  roomId?: string;
  roomNumber: string;
  taskType: string;
  priority: string;
  status: string;
  assignedTo?: string | null;
  notes?: string | null;
  linenChanged?: boolean;
  inspectedBy?: string | null;
  completedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  hotel?: { id: string; name: string };
  room?: { roomNumber?: string; floor?: string };
}

export interface MaintenanceRequestRecord {
  id: string;
  hotelId: string;
  roomId?: string | null;
  roomNumber: string;
  task: string;
  title?: string;
  description?: string | null;
  category?: string;
  priority: string;
  status: string;
  cost: number;
  loggedBy?: string | null;
  reportedBy?: string | null;
  assignedTo?: string | null;
  estimatedCost?: number | null;
  resolvedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  hotel?: { id: string; name: string };
  room?: { roomNumber?: string };
}

export interface WinterOpsLogRecord {
  id: string;
  hotelId: string;
  roomId?: string | null;
  bukhariStatus?: string;
  firewoodStockDays: number;
  generatorStatus: string;
  generatorFuelPct: number;
  generatorRuntimeHrs?: number;
  gridPowerStatus: string;
  boilerHotWater: string;
  snowRoadClearance: string;
  shikaraGhatStatus?: string | null;
  heatingFuelLevel?: string;
  pipeFreezeAlert?: boolean;
  generatorBackupOk?: boolean;
  temperatureCelsius?: number | null;
  notes?: string | null;
  updatedBy?: string | null;
  loggedBy?: string | null;
  createdAt: string;
  updatedAt?: string;
  verifiedAt?: string | null;
  expiresAt?: string | null;
  isStale?: boolean;
  verificationTtlHours?: number;
  hotel?: { id: string; name: string };
  room?: { roomNumber?: string };
}

export interface HospitalityAnalyticsResponse {
  hotelId: string;
  period: {
    startDate: string;
    endDate: string;
    days: number;
    timezone: 'Asia/Kolkata';
  };
  sellableRooms: number;
  totalAvailableRoomNights: number;
  totalSoldRoomNights: number;
  occupancyRatePct: number | null;
  authoritativeRoomRevenueInr: number | null;
  totalAllocatedRevenueInr: number | null;
  adrInr: number | null;
  revParInr: number | null;
  adrBasis: 'EXPLICIT_ROOM_TARIFF' | 'MIXED_TARIFF_DATA' | 'INSUFFICIENT_ROOM_TARIFF_DATA';
  hasCompleteRoomRevenue: boolean;
  mealPlanNote: string;
  dailySeries: Array<{
    date: string;
    availableRoomNights: number;
    soldRoomNights: number;
    occupancyPct: number | null;
    allocatedRevenueInr: number | null;
  }>;
}

export interface SettlementRecord {
  id: string;
  hotelId: string;
  amount: number;
  commissionDues: number;
  netPaid: number;
  payoutDate: string;
  status: string;
  transactionRef?: string | null;
  bankAccountName?: string | null;
  bankAccountNumber?: string | null;
  ifscCode?: string | null;
  notes?: string | null;
  hotel?: { id: string; name: string; location?: string };
}

export interface SettlementLedgerResponse {
  summary: {
    totalGrossRevenue: number;
    totalCommissions: number;
    totalHotelDues: number;
    totalSettled: number;
    outstandingDues: number;
    nextSettlementDate: string;
  };
  reservations: Array<{
    id: string;
    bookingRef: string;
    guestName: string;
    checkIn: string;
    checkOut: string;
    roomType: string;
    grossAmount: number;
    commissionRate: number;
    netPayable: number;
    status: string;
    paymentStatus: string;
  }>;
  settlements: SettlementRecord[];
  hotelBankDetails?: {
    hotelId?: string;
    hotelName?: string;
    bankName?: string | null;
    bankAccountName?: string | null;
    bankAccountNumber?: string | null;
    bankIfsc?: string | null;
    paymentTerms?: string | null;
    commissionStructure?: string | null;
  } | null;
}

export interface EmailDispatchRecord {
  id: string;
  attempts: number;
  lastAttemptAt?: string;
  reservationId?: string;
  emailType: string;
  recipientEmail: string;
  recipient?: string;
  subject?: string;
  status: string;
  provider?: string;
  sentAt?: string;
  createdAt: string;
  errorMessage?: string | null;
}

export interface ReservationRecord {
  id: string;
  hotelId: string;
  inquiryId?: string | null;
  guestName: string;
  guestEmail?: string | null;
  guestPhone?: string | null;
  receptionEmail?: string | null;
  receptionPhone?: string | null;
  receptionContact?: string | null;
  checkIn: string;
  checkOut: string;
  nights?: number;
  roomType: string;
  roomsCount: number;
  adults: number;
  children: number;
  childrenAges?: string | null;
  mealPlan: string;
  specialRequests?: string | null;
  status: string;
  lifecycleStatus?: string;
  confirmationStage?: string;
  paymentStatus: string;
  holdUntil?: string | null;
  contractRate: number;
  seasonalPricing?: number;
  commissionRate?: number;
  totalAmount: number;
  hotelDues?: number;
  profitMargin?: number;
  advanceReceived?: number;
  outstandingAmount?: number;
  bookingReference?: string | null;
  secureToken?: string | null;
  tokenExpiresAt?: string | null;
  confirmationDeadline?: string | null;
  agentName?: string | null;
  assignedEmployeeCode?: string | null;
  assignedEmployeeName?: string | null;
  destination?: string | null;
  travelAgent?: string | null;
  bookingSource?: string | null;
  idempotencyKey?: string | null;
  bedConfiguration?: string | null;
  requestedTariff?: number | null;
  agreedWholesaleRate?: number | null;
  taxGstRate?: number | null;
  extraBedPolicy?: string | null;
  internalNotes?: string | null;
  hotelConfirmationNumber?: string | null;
  confirmedRoomType?: string | null;
  confirmedRoomsCount?: number | null;
  confirmedTariff?: number | null;
  confirmedTaxes?: number | null;
  confirmedMealPlan?: string | null;
  confirmationVoucherUrl?: string | null;
  receptionNotes?: string | null;
  rejectionReason?: string | null;
  alternativeRoomType?: string | null;
  alternativeTariff?: number | null;
  alternativeDates?: string | null;
  alternativeNotes?: string | null;
  clarificationRequest?: string | null;
  clarificationResponse?: string | null;
  respondedAt?: string | null;
  respondedBy?: string | null;
  assignedRoomId?: string | null;
  assignedRoomNumber?: string | null;
  guestIdVerified?: boolean;
  guestIdType?: string | null;
  guestIdNumber?: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  guestVoucherDispatched?: boolean;
  auditLogs?: string | null;
  hasConflict?: boolean;
  organizationId?: string | null;
  createdAt: string;
  updatedAt?: string;
  hotel?: {
    id: string;
    name: string;
    location: string;
    starRating?: number;
    image?: string;
    contactName?: string | null;
    managerName?: string | null;
    contactPhone?: string;
    contactEmail?: string;
    receptionEmail?: string;
    whatsappNumber?: string;
    bankName?: string | null;
    bankAccountName?: string | null;
    bankAccountNumber?: string | null;
    bankIfsc?: string | null;
    paymentTerms?: string | null;
  };
  inquiry?: {
    id: string;
    customerName?: string;
    destination?: string;
  } | null;
  emailDispatches?: EmailDispatchRecord[];
}

export interface PublicReservationRecord {
  isExpired?: boolean;
  id: string;
  secureToken?: string;
  bookingReference?: string;
  hotelName: string;
  hotelLocation: string;
  hotelImage?: string;
  hotelContactName?: string;
  hotelContactEmail?: string;
  hotelContactPhone?: string;
  guestName: string;
  guestPhone?: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  roomType: string;
  roomsCount: number;
  adults: number;
  children: number;
  mealPlan: string;
  specialRequests?: string;
  contractRate?: number;
  estimatedNetTotal?: number;
  status: string;
  confirmationStage?: string;
  confirmationDeadline?: string;
  tokenExpiresAt?: string;
  receptionContact?: string;
  receptionEmail?: string;
  receptionPhone?: string;
  hotelConfirmationNumber?: string;
  confirmedRoomType?: string;
  confirmedRoomsCount?: number;
  confirmedTariff?: number;
  confirmedTaxes?: number;
  confirmedMealPlan?: string;
  confirmationVoucherUrl?: string;
  receptionNotes?: string;
  rejectionReason?: string;
  alternativeRoomType?: string;
  alternativeTariff?: number;
  alternativeDates?: string;
  alternativeNotes?: string;
  clarificationRequest?: string;
  clarificationResponse?: string;
  respondedAt?: string;
  respondedBy?: string;
  agentName?: string;
}

export interface AiAgentActionLogRecord {
  id: string;
  reservationId?: string | null;
  actionType: string;
  summary?: string;
  status?: string;
  confidence?: number | null;
  metadata?: unknown;
  createdAt: string;
}

export interface InboundEmailLogRecord {
  id: string;
  reservationId?: string | null;
  fromEmail: string;
  subject?: string;
  rawText?: string;
  parsedIntent?: string;
  createdAt: string;
}

export interface AiAgentLogsResponse {
  success?: boolean;
  actions: AiAgentActionLogRecord[];
  inbounds: InboundEmailLogRecord[];
}

export interface AttendanceRecord {
  id: string;
  employeeCode: string;
  employeeName: string;
  role: string;
  date: string;
  firstLoginAt: string;
  lastLogoutAt?: string | null;
  totalWorkMinutes: number;
  totalBreakMinutes: number;
  status: 'PRESENT' | 'HALF_DAY' | 'OVERTIME' | 'ON_BREAK' | 'CLOCKED_OUT' | string;
  shiftName: string;
}

export interface AttendanceSessionRecord {
  id: string;
  employeeCode: string;
  employeeName: string;
  role: string;
  portalType: string;
  loginAt: string;
  lastActivityAt: string;
  isActive: boolean;
  isOnBreak: boolean;
  breakMinutes: number;
  assignedDesk: string;
}

export interface AttendanceStatusResponse {
  attendance: AttendanceRecord | null;
  session: AttendanceSessionRecord | null;
  history: AttendanceRecord[];
  today?: string;
}

export interface LivePresenceMember {
  id: string;
  employeeCode: string;
  employeeName: string;
  role: string;
  portalType: string;
  loginAt: string;
  lastActivityAt: string;
  isOnBreak: boolean;
  breakMinutes: number;
  assignedDesk: string;
  totalWorkMinutes: number;
  status: 'ONLINE' | 'ON_BREAK' | 'CLOCKED_OUT' | string;
  activeReservationsCount: number;
}

export interface LivePresenceResponse {
  presenceList: LivePresenceMember[];
  totalActive: number;
  totalOnBreak: number;
  totalOnline: number;
}
