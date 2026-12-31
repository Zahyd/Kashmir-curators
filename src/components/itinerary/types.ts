export type VendorStatus = 'pending' | 'requested' | 'confirmed' | 'waitlist';

export type WhatsAppShareMode = 'FULL_SUMMARY' | 'QUICK_LINK' | 'PAYMENT_REMINDER';

export interface ItineraryDay {
  day: number;
  date?: string;
  time?: string;
  title: string;
  location?: string;
  activities: string;
  hotelId?: string;
  hotelName?: string;
  hotelImage?: string;
  roomType?: string;
  mealPlan?: string;
  bedCount?: string;
  transport?: string;
  paxCount?: string;
  inclusions: string[];
  exclusions: string[];
  tips?: string;
  showDateTime?: boolean;
  // Internal RBAC-protected commercial fields (stripped by server before public/WhatsApp output)
  hotelPrice?: number;
  transportPrice?: number;
  extraBedPrice?: number;
  activityPrice?: number;
  hotelNetCost?: number;
  transportNetCost?: number;
  extraNetCost?: number;
  vendorStatus?: VendorStatus;
  vendorReference?: string;
  internalNotes?: string;
}

export interface ItineraryEnvelope {
  version: 2;
  title: string;
  summary: string;
  travelStartDate?: string;
  travelEndDate?: string;
  adults?: number;
  children?: number;
  currency: string;
  inclusions: string[];
  exclusions: string[];
  cancellationPolicy: string;
  validityDays?: number;
  // Internal RBAC-protected commercial fields
  markupPct?: number;
  taxPct?: number;
  advancePct?: number;
  internalSummaryNote?: string;
  days: ItineraryDay[];
}

export interface ItineraryCapabilities {
  canViewInternalCosts: boolean;
  canEditItinerary: boolean;
  canEditInternalCosts: boolean;
  canShareWhatsApp: boolean;
  canSendProposal: boolean;
  canDelete: boolean;
}

export interface ItineraryApiResponse {
  inquiryId: string;
  leadId?: string | null;
  customerName: string;
  phone: string;
  email?: string | null;
  destination?: string | null;
  duration?: string | null;
  travelers?: string | null;
  netPrice: number;
  status: string;
  leadStage?: string | null;
  travelStartDate?: string | null;
  travelEndDate?: string | null;
  itinerary: ItineraryEnvelope;
  capabilities: ItineraryCapabilities;
}

export interface ShareWhatsAppResponse {
  success: boolean;
  delivered: boolean;
  status: 'SENT' | 'PENDING' | string;
  shareUrl: string;
  manualFallbackUrl: string;
  messageText: string;
  whatsappMessage?: {
    id: string;
    customerPhone?: string;
    direction?: string;
    status?: string;
    createdAt?: string;
  };
}

export interface FinancialSummary {
  hotelNetTotal: number;
  transportNetTotal: number;
  extraNetTotal: number;
  totalNetCost: number;
  hotelSellTotal: number;
  transportSellTotal: number;
  extraBedSellTotal: number;
  activitySellTotal: number;
  baseSellSubtotal: number;
  taxPct: number;
  taxAmount: number;
  grandTotalSelling: number;
  grossProfit: number;
  marginPct: number;
  advancePct: number;
  suggestedAdvanceInr: number;
  balanceOnArrivalInr: number;
  hasAnyNetCost: boolean;
  hasAnySellPrice: boolean;
}

export const DEFAULT_CAPABILITIES_EDITABLE: ItineraryCapabilities = {
  canViewInternalCosts: true,
  canEditItinerary: true,
  canEditInternalCosts: true,
  canShareWhatsApp: true,
  canSendProposal: true,
  canDelete: false,
};

export const KASHMIR_LOCATIONS = [
  'Srinagar',
  'Dal Lake',
  'Nigeen Lake',
  'Gulmarg',
  'Pahalgam',
  'Sonamarg',
  'Doodhpathri',
  'Yusmarg',
  'Gurez Valley',
  'Lolab Valley',
  'Bangus Valley',
  'Sopore & Wular Lake',
  'Baramulla',
  'Rafiabad / Watergam',
];

export const MEAL_PLAN_OPTIONS = [
  { value: 'EP', label: 'EP — Room Only' },
  { value: 'CP', label: 'CP — Breakfast Included' },
  { value: 'MAP', label: 'MAP — Breakfast & Dinner' },
  { value: 'AP', label: 'AP — All Meals' },
];

export const BED_CONFIG_OPTIONS = [
  'King Bed',
  'Twin Beds',
  'Suite + Extra Bed',
  'Family Interconnected',
  'Houseboat Master Deck',
];

export const VENDOR_STATUS_META: Record<
  VendorStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'Pending',
    badgeClass: 'bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)]',
  },
  requested: {
    label: 'Requested',
    badgeClass: 'bg-[var(--ws-info-bg)] text-[var(--ws-info-ink)]',
  },
  confirmed: {
    label: 'Confirmed',
    badgeClass: 'bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)]',
  },
  waitlist: {
    label: 'Waitlist',
    badgeClass: 'bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)]',
  },
};

/** Text-only Kashmiri experience suggestions — zero hardcoded prices. */
export const ACTIVITY_SUGGESTIONS = [
  'Sunset Shikara ride on Dal Lake',
  'Mughal Gardens (Nishat & Shalimar)',
  'Gulmarg Gondola Phase 1 & 2 excursion',
  'Betaab Valley & Aru Valley circuit',
  'Thajiwas Glacier walk in Sonamarg',
  'Old Srinagar Heritage Walk & Zaina Kadal',
  'Traditional Kashmiri Wazwan dinner',
  'Pampore saffron fields & Awantipora ruins',
  'Wular Lake birding & Watlab viewpoint',
  'North Kashmir apple orchard immersion',
];

export const DEFAULT_INCLUSIONS = [
  'Private dedicated vehicle with local chauffeur',
  'Daily breakfast & dinner (as per meal plan)',
  'Airport pickup & drop transfers (SXR)',
  'Driver allowance, tolls & parking',
];

export const DEFAULT_EXCLUSIONS = [
  'Airfare or train tickets',
  'Lunch unless specified',
  'Gondola tickets, pony rides & monument fees',
  'Personal expenses, tips & laundry',
  'Expenses arising from weather or road closures',
];

export function isSafeUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function sanitizeImageUrl(raw: unknown): string {
  return isSafeUrl(raw) ? raw.trim() : '';
}

export function formatInr(amount: number | null | undefined): string {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(Math.round(safe));
}

export function formatInrPlain(amount: number | null | undefined): string {
  const safe = Number.isFinite(Number(amount)) ? Number(amount) : 0;
  return Math.round(safe).toLocaleString('en-IN');
}

/**
 * Adds `offsetDays` to an ISO YYYY-MM-DD date purely in calendar space (no UTC shift).
 */
export function computeIstDateOffset(startIsoDate?: string | null, offsetDays = 0): string {
  if (!startIsoDate) return '';
  const match = String(startIsoDate).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month, day + offsetDays));
  const yy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function formatDisplayDateIst(dateStr?: string | null): string {
  if (!dateStr) return '';
  const match = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(dateStr);
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 6, 0, 0));
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDisplayTime12h(timeStr?: string | null): string {
  if (!timeStr || !/^\d{1,2}:\d{2}$/.test(timeStr.trim())) return '';
  const [hRaw, mRaw] = timeStr.trim().split(':');
  const h = Number(hRaw);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const displayHour = h % 12 || 12;
  return `${displayHour}:${mRaw} ${ampm} IST`;
}

export function toNonNegNumber(val: unknown): number | undefined {
  if (val === '' || val === null || val === undefined) return undefined;
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n * 100) / 100;
}

export function createEmptyDay(dayNumber: number, travelStartDate?: string | null): ItineraryDay {
  const computedDate = travelStartDate ? computeIstDateOffset(travelStartDate, dayNumber - 1) : '';
  return {
    day: dayNumber,
    date: computedDate || undefined,
    time: '',
    title: dayNumber === 1 ? 'Arrival in Srinagar & Lake Evening' : `Day ${dayNumber} Exploration`,
    location: dayNumber === 1 ? 'Srinagar' : '',
    activities: '',
    hotelId: '',
    hotelName: '',
    hotelImage: '',
    roomType: '',
    mealPlan: 'MAP',
    bedCount: '',
    transport: '',
    paxCount: '',
    inclusions: [],
    exclusions: [],
    tips: '',
    showDateTime: Boolean(computedDate),
    vendorStatus: 'pending',
  };
}

export function normalizeEnvelope(
  raw: unknown,
  fallback?: {
    destination?: string | null;
    travelStartDate?: string | null;
    travelEndDate?: string | null;
    adults?: number;
    children?: number;
  }
): ItineraryEnvelope {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed) {
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        parsed = null;
      }
    } else {
      parsed = null;
    }
  }

  const normalizeDay = (d: Record<string, unknown>, idx: number): ItineraryDay => {
    const safeInclusions = Array.isArray(d.inclusions)
      ? d.inclusions.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    const safeExclusions = Array.isArray(d.exclusions)
      ? d.exclusions.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
    const rawStatus = String(d.vendorStatus || 'pending').toLowerCase();
    const vendorStatus: VendorStatus =
      rawStatus === 'requested' || rawStatus === 'confirmed' || rawStatus === 'waitlist'
        ? rawStatus
        : 'pending';

    return {
      day: Number(d.day) > 0 ? Math.floor(Number(d.day)) : idx + 1,
      date: typeof d.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.date) ? d.date : undefined,
      time: typeof d.time === 'string' && /^\d{2}:\d{2}$/.test(d.time) ? d.time : '',
      title: typeof d.title === 'string' ? d.title : `Day ${idx + 1}`,
      location: typeof d.location === 'string' ? d.location : '',
      activities:
        typeof d.activities === 'string'
          ? d.activities
          : typeof d.description === 'string'
            ? d.description
            : '',
      hotelId: typeof d.hotelId === 'string' ? d.hotelId : '',
      hotelName: typeof d.hotelName === 'string' ? d.hotelName : '',
      hotelImage: sanitizeImageUrl(d.hotelImage),
      roomType: typeof d.roomType === 'string' ? d.roomType : '',
      mealPlan: typeof d.mealPlan === 'string' ? d.mealPlan : '',
      bedCount: typeof d.bedCount === 'string' ? d.bedCount : '',
      transport: typeof d.transport === 'string' ? d.transport : '',
      paxCount: typeof d.paxCount === 'string' ? d.paxCount : '',
      inclusions: safeInclusions,
      exclusions: safeExclusions,
      tips: typeof d.tips === 'string' ? d.tips : '',
      showDateTime: Boolean(d.showDateTime || d.date),
      hotelPrice: toNonNegNumber(d.hotelPrice),
      transportPrice: toNonNegNumber(d.transportPrice),
      extraBedPrice: toNonNegNumber(d.extraBedPrice),
      activityPrice: toNonNegNumber(d.activityPrice),
      hotelNetCost: toNonNegNumber(d.hotelNetCost),
      transportNetCost: toNonNegNumber(d.transportNetCost),
      extraNetCost: toNonNegNumber(d.extraNetCost),
      vendorStatus: d.vendorStatus !== undefined ? vendorStatus : undefined,
      vendorReference: typeof d.vendorReference === 'string' ? d.vendorReference : undefined,
      internalNotes: typeof d.internalNotes === 'string' ? d.internalNotes : undefined,
    };
  };

  if (Array.isArray(parsed)) {
    return {
      version: 2,
      title: fallback?.destination ? `${fallback.destination} Curated Itinerary` : 'Custom Kashmir Itinerary',
      summary: '',
      travelStartDate: fallback?.travelStartDate?.slice(0, 10) || undefined,
      travelEndDate: fallback?.travelEndDate?.slice(0, 10) || undefined,
      adults: fallback?.adults || 2,
      children: fallback?.children || 0,
      currency: 'INR',
      inclusions: [...DEFAULT_INCLUSIONS],
      exclusions: [...DEFAULT_EXCLUSIONS],
      cancellationPolicy: '',
      validityDays: 7,
      taxPct: 0,
      advancePct: 25,
      markupPct: 0,
      internalSummaryNote: '',
      days: parsed
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map(normalizeDay),
    };
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    const rawDays = Array.isArray(obj.days) ? obj.days : [];
    return {
      version: 2,
      title:
        typeof obj.title === 'string' && obj.title.trim()
          ? obj.title
          : fallback?.destination
            ? `${fallback.destination} Curated Itinerary`
            : 'Custom Kashmir Itinerary',
      summary: typeof obj.summary === 'string' ? obj.summary : '',
      travelStartDate:
        typeof obj.travelStartDate === 'string' && obj.travelStartDate
          ? obj.travelStartDate.slice(0, 10)
          : fallback?.travelStartDate?.slice(0, 10) || undefined,
      travelEndDate:
        typeof obj.travelEndDate === 'string' && obj.travelEndDate
          ? obj.travelEndDate.slice(0, 10)
          : fallback?.travelEndDate?.slice(0, 10) || undefined,
      adults: Number(obj.adults) > 0 ? Math.floor(Number(obj.adults)) : fallback?.adults || 2,
      children: Number(obj.children) >= 0 ? Math.floor(Number(obj.children)) : fallback?.children || 0,
      currency: typeof obj.currency === 'string' && obj.currency ? obj.currency : 'INR',
      inclusions: Array.isArray(obj.inclusions)
        ? obj.inclusions.map((x) => String(x || '').trim()).filter(Boolean)
        : [],
      exclusions: Array.isArray(obj.exclusions)
        ? obj.exclusions.map((x) => String(x || '').trim()).filter(Boolean)
        : [],
      cancellationPolicy: typeof obj.cancellationPolicy === 'string' ? obj.cancellationPolicy : '',
      validityDays: Number(obj.validityDays) > 0 ? Math.floor(Number(obj.validityDays)) : undefined,
      markupPct: toNonNegNumber(obj.markupPct),
      taxPct: toNonNegNumber(obj.taxPct),
      advancePct: toNonNegNumber(obj.advancePct),
      internalSummaryNote: typeof obj.internalSummaryNote === 'string' ? obj.internalSummaryNote : '',
      days: rawDays
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map(normalizeDay),
    };
  }

  return {
    version: 2,
    title: fallback?.destination ? `${fallback.destination} Curated Itinerary` : 'Custom Kashmir Itinerary',
    summary: '',
    travelStartDate: fallback?.travelStartDate?.slice(0, 10) || undefined,
    travelEndDate: fallback?.travelEndDate?.slice(0, 10) || undefined,
    adults: fallback?.adults || 2,
    children: fallback?.children || 0,
    currency: 'INR',
    inclusions: [...DEFAULT_INCLUSIONS],
    exclusions: [...DEFAULT_EXCLUSIONS],
    cancellationPolicy: '',
    validityDays: 7,
    taxPct: 0,
    advancePct: 25,
    markupPct: 0,
    internalSummaryNote: '',
    days: [],
  };
}

/** Integer-paise-rounded financial breakdown for internal RBAC summary. */
export function computeFinancialSummary(
  days: ItineraryDay[],
  envelope: Pick<ItineraryEnvelope, 'taxPct' | 'advancePct'>
): FinancialSummary {
  const sumPaise = (fn: (d: ItineraryDay) => number | undefined) =>
    days.reduce((acc, d) => acc + Math.round((Number(fn(d)) || 0) * 100), 0);

  const hotelNetP = sumPaise((d) => d.hotelNetCost);
  const transportNetP = sumPaise((d) => d.transportNetCost);
  const extraNetP = sumPaise((d) => d.extraNetCost);
  const totalNetP = hotelNetP + transportNetP + extraNetP;

  const hotelSellP = sumPaise((d) => d.hotelPrice);
  const transportSellP = sumPaise((d) => d.transportPrice);
  const extraBedSellP = sumPaise((d) => d.extraBedPrice);
  const activitySellP = sumPaise((d) => d.activityPrice);
  const baseSellP = hotelSellP + transportSellP + extraBedSellP + activitySellP;

  const taxPct = Math.max(0, Math.min(50, Number(envelope.taxPct) || 0));
  const taxP = Math.round(baseSellP * (taxPct / 100));
  const grandTotalP = baseSellP + taxP;

  const grossProfitP = baseSellP - totalNetP;
  const marginPct = baseSellP > 0 ? Math.round((grossProfitP / baseSellP) * 1000) / 10 : 0;

  const advancePct = Math.max(0, Math.min(100, Number(envelope.advancePct ?? 25)));
  const suggestedAdvanceP = Math.round(grandTotalP * (advancePct / 100));
  const balanceP = Math.max(0, grandTotalP - suggestedAdvanceP);

  return {
    hotelNetTotal: hotelNetP / 100,
    transportNetTotal: transportNetP / 100,
    extraNetTotal: extraNetP / 100,
    totalNetCost: totalNetP / 100,
    hotelSellTotal: hotelSellP / 100,
    transportSellTotal: transportSellP / 100,
    extraBedSellTotal: extraBedSellP / 100,
    activitySellTotal: activitySellP / 100,
    baseSellSubtotal: baseSellP / 100,
    taxPct,
    taxAmount: taxP / 100,
    grandTotalSelling: grandTotalP / 100,
    grossProfit: grossProfitP / 100,
    marginPct,
    advancePct,
    suggestedAdvanceInr: suggestedAdvanceP / 100,
    balanceOnArrivalInr: balanceP / 100,
    hasAnyNetCost: totalNetP > 0,
    hasAnySellPrice: baseSellP > 0,
  };
}

/**
 * Applies a chosen markup % explicitly onto day selling prices derived from entered net costs.
 * Leaves any day without a net cost untouched (zero fabricated numbers).
 */
export function applyMarkupPctToDays(days: ItineraryDay[], markupPct: number): ItineraryDay[] {
  const safePct = Math.max(0, Math.min(300, Number(markupPct) || 0));
  const factor = 1 + safePct / 100;
  return days.map((day) => {
    const next = { ...day };
    if ((Number(day.hotelNetCost) || 0) > 0) {
      next.hotelPrice = Math.round(Number(day.hotelNetCost) * factor);
    }
    if ((Number(day.transportNetCost) || 0) > 0) {
      next.transportPrice = Math.round(Number(day.transportNetCost) * factor);
    }
    if ((Number(day.extraNetCost) || 0) > 0) {
      next.activityPrice = Math.round(Number(day.extraNetCost) * factor);
    }
    return next;
  });
}

/**
 * Strips all internal RBAC commercial fields client-side for Customer Preview and WhatsApp Preview.
 * Note: the server ALWAYS performs its own authoritative allow-list stripping before sending publicly.
 */
export function stripInternalFieldsForPreview(envelope: ItineraryEnvelope): ItineraryEnvelope {
  return {
    version: 2,
    title: envelope.title,
    summary: envelope.summary,
    travelStartDate: envelope.travelStartDate,
    travelEndDate: envelope.travelEndDate,
    adults: envelope.adults,
    children: envelope.children,
    currency: envelope.currency,
    inclusions: envelope.inclusions,
    exclusions: envelope.exclusions,
    cancellationPolicy: envelope.cancellationPolicy,
    validityDays: envelope.validityDays,
    days: envelope.days.map((d) => ({
      day: d.day,
      date: d.date,
      time: d.time,
      title: d.title,
      location: d.location,
      activities: d.activities,
      hotelName: d.hotelName,
      hotelImage: sanitizeImageUrl(d.hotelImage),
      roomType: d.roomType,
      mealPlan: d.mealPlan,
      bedCount: d.bedCount,
      transport: d.transport,
      paxCount: d.paxCount,
      inclusions: d.inclusions,
      exclusions: d.exclusions,
      tips: d.tips,
      showDateTime: d.showDateTime,
    })),
  };
}

export function buildLocalWhatsAppPreviewText(input: {
  agencyName: string;
  customerName: string;
  destination: string;
  duration: string;
  travelers: string;
  sellingPriceInr: number;
  depositInr?: number | null;
  envelope: ItineraryEnvelope;
  shareUrl: string;
  mode: WhatsAppShareMode;
  customNote?: string;
}): string {
  const pub = stripInternalFieldsForPreview(input.envelope);
  const guest = input.customerName.trim() || 'Traveler';
  const title = pub.title?.trim() || `${input.destination} Curated Itinerary`;
  const intro = input.customNote?.trim();
  const priceLine = input.sellingPriceInr > 0 ? `₹${formatInrPlain(input.sellingPriceInr)}` : null;

  if (input.mode === 'PAYMENT_REMINDER') {
    const due = input.depositInr && input.depositInr > 0 ? `₹${formatInrPlain(input.depositInr)}` : priceLine;
    return [
      `*${input.agencyName} — Reservation Update*`,
      '',
      `Hi ${guest},`,
      intro || `Your customized *${title}* proposal is ready to confirm.`,
      '',
      due ? `*Amount to hold booking:* ${due}` : '',
      priceLine ? `*Total package quote:* ${priceLine}` : '',
      '',
      `Review full day-wise schedule & complete secure payment here:`,
      input.shareUrl,
      '',
      `Reply here if you'd like any adjustment before confirming.`,
    ]
      .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''))
      .join('\n');
  }

  if (input.mode === 'QUICK_LINK') {
    return [
      `*${input.agencyName}*`,
      '',
      `Hi ${guest},`,
      intro || `Here is your personalized *${title}* (${input.duration} · ${input.travelers}).`,
      priceLine ? `*Total Quote:* ${priceLine}` : '',
      '',
      `View your interactive day-wise itinerary:`,
      input.shareUrl,
      '',
      `Let us know if you'd like to customize any stay, vehicle, or day plan.`,
    ]
      .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''))
      .join('\n');
  }

  const dayLines = pub.days.slice(0, 12).map((d) => {
    const details = [d.hotelName, d.mealPlan, d.transport].filter(Boolean).join(' · ');
    return `*Day ${d.day}:* ${d.title}${details ? `\n  ${details}` : ''}`;
  });
  const moreCount = Math.max(0, pub.days.length - 12);

  return [
    `*${input.agencyName} — Custom Itinerary Proposal*`,
    '',
    `Hi ${guest},`,
    intro || `We have prepared your personalized *${title}* plan.`,
    '',
    `*Route:* ${input.destination}`,
    `*Duration:* ${input.duration} · *Travelers:* ${input.travelers}`,
    priceLine ? `*Total Package Quote:* ${priceLine}` : '',
    ...(pub.validityDays ? [`*Quote Validity:* ${pub.validityDays} days`] : []),
    '',
    ...(dayLines.length > 0 ? ['*Day-by-Day Highlights*', ...dayLines] : []),
    ...(moreCount > 0 ? [`_…plus ${moreCount} more day(s) in the link below._`] : []),
    '',
    ...(pub.inclusions.length > 0 ? [`*Key Inclusions:* ${pub.inclusions.slice(0, 5).join(', ')}`, ''] : []),
    `Open full proposal with photos & terms:`,
    input.shareUrl,
    '',
    `Reply to confirm or request changes.`,
  ]
    .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''))
    .join('\n');
}
