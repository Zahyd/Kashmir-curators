import { z } from 'zod';

const SAFE_ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_TIME = /^\d{2}:\d{2}$/;

export function isSafeHttpOrRelativeUrl(raw: unknown): raw is string {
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

export function sanitizeImageUrl(raw: unknown): string | null {
  return isSafeHttpOrRelativeUrl(raw) ? raw.trim() : null;
}

const cleanStringArray = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter((s) => s.length > 0)
    .slice(0, 40);
};

const nonNegNum = z.coerce.number().finite().min(0).max(100_000_000).optional();

export const itineraryDaySchema = z
  .object({
    day: z.coerce.number().int().min(1).max(60),
    date: z.string().trim().regex(SAFE_ISO_DATE).optional().or(z.literal('')),
    time: z.string().trim().regex(SAFE_TIME).optional().or(z.literal('')),
    title: z.string().trim().max(180).default(''),
    location: z.string().trim().max(120).optional().default(''),
    activities: z.string().trim().max(4000).optional().default(''),
    description: z.string().trim().max(4000).optional(),
    hotelId: z.string().trim().max(120).optional().default(''),
    hotelName: z.string().trim().max(200).optional().default(''),
    hotelImage: z.string().trim().max(1000).optional().default(''),
    roomType: z.string().trim().max(160).optional().default(''),
    mealPlan: z.string().trim().max(120).optional().default(''),
    bedCount: z.string().trim().max(80).optional().default(''),
    transport: z.string().trim().max(200).optional().default(''),
    paxCount: z.string().trim().max(40).optional().default(''),
    inclusions: z.array(z.string().trim().max(200)).max(30).optional().default([]),
    exclusions: z.array(z.string().trim().max(200)).max(30).optional().default([]),
    tips: z.string().trim().max(600).optional().default(''),
    showDateTime: z.boolean().optional(),
    // Internal RBAC-protected commercial fields (never exposed publicly)
    hotelPrice: nonNegNum,
    transportPrice: nonNegNum,
    extraBedPrice: nonNegNum,
    activityPrice: nonNegNum,
    hotelNetCost: nonNegNum,
    transportNetCost: nonNegNum,
    extraNetCost: nonNegNum,
    vendorStatus: z.enum(['pending', 'requested', 'confirmed', 'waitlist']).optional(),
    vendorReference: z.string().trim().max(120).optional(),
    internalNotes: z.string().trim().max(1000).optional(),
  })
  .passthrough();

export const itineraryEnvelopeSchema = z.object({
  version: z.literal(2).default(2),
  title: z.string().trim().max(200).optional().default(''),
  summary: z.string().trim().max(1200).optional().default(''),
  travelStartDate: z.string().trim().regex(SAFE_ISO_DATE).optional().or(z.literal('')),
  travelEndDate: z.string().trim().regex(SAFE_ISO_DATE).optional().or(z.literal('')),
  adults: z.coerce.number().int().min(1).max(200).optional(),
  children: z.coerce.number().int().min(0).max(200).optional(),
  currency: z.string().trim().max(8).optional().default('INR'),
  inclusions: z.array(z.string().trim().max(240)).max(40).optional().default([]),
  exclusions: z.array(z.string().trim().max(240)).max(40).optional().default([]),
  cancellationPolicy: z.string().trim().max(1500).optional().default(''),
  validityDays: z.coerce.number().int().min(1).max(90).optional(),
  // Internal RBAC-protected pricing settings
  markupPct: z.coerce.number().finite().min(0).max(300).optional(),
  taxPct: z.coerce.number().finite().min(0).max(50).optional(),
  advancePct: z.coerce.number().finite().min(0).max(100).optional(),
  internalSummaryNote: z.string().trim().max(1500).optional(),
  days: z.array(itineraryDaySchema).max(60),
});

export type NormalizedItineraryDay = z.infer<typeof itineraryDaySchema>;
export type NormalizedItineraryEnvelope = z.infer<typeof itineraryEnvelopeSchema>;

export interface PublicItineraryDay {
  day: number;
  date?: string;
  time?: string;
  title: string;
  location?: string;
  activities: string;
  hotelName?: string;
  hotelImage?: string | null;
  roomType?: string;
  mealPlan?: string;
  bedCount?: string;
  transport?: string;
  inclusions: string[];
  exclusions: string[];
  tips?: string;
}

export interface PublicItineraryEnvelope {
  version: 2;
  title: string;
  summary: string;
  travelStartDate?: string;
  travelEndDate?: string;
  currency: string;
  inclusions: string[];
  exclusions: string[];
  cancellationPolicy: string;
  validityDays?: number;
  days: PublicItineraryDay[];
}

export interface ItineraryCapabilities {
  canViewInternalCosts: boolean;
  canEditItinerary: boolean;
  canEditInternalCosts: boolean;
  canShareWhatsApp: boolean;
  canSendProposal: boolean;
  canDelete: boolean;
}

export function resolveItineraryCapabilities(role?: string | null): ItineraryCapabilities {
  const r = String(role || '').toLowerCase();
  const isExecutiveOrOps = ['admin', 'director', 'operations'].includes(r);
  const isSalesOrAgent = ['sales', 'agent'].includes(r);
  const isFinance = r === 'finance';
  const isMarketing = r === 'marketing';

  return {
    canViewInternalCosts: isExecutiveOrOps || isSalesOrAgent || isFinance,
    canEditItinerary: isExecutiveOrOps || isSalesOrAgent,
    canEditInternalCosts: isExecutiveOrOps || isSalesOrAgent,
    canShareWhatsApp: isExecutiveOrOps || isSalesOrAgent,
    canSendProposal: isExecutiveOrOps || isSalesOrAgent,
    canDelete: isExecutiveOrOps && !isMarketing,
  };
}

/**
 * Parses either legacy array format (`[{ day, ... }]`) or v2 envelope (`{ version: 2, days: [...] }`).
 * Returns null if raw string is empty or malformed JSON.
 */
export function parseQuoteDataEnvelope(raw: unknown): NormalizedItineraryEnvelope | null {
  if (!raw) return null;
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }

  if (Array.isArray(parsed)) {
    const days: NormalizedItineraryDay[] = [];
    for (let i = 0; i < parsed.length; i++) {
      const candidate = parsed[i];
      if (!candidate || typeof candidate !== 'object') continue;
      const obj = candidate as Record<string, any>;
      const safe = itineraryDaySchema.safeParse({
        ...obj,
        day: Number(obj.day) > 0 ? Number(obj.day) : i + 1,
        activities: typeof obj.activities === 'string' ? obj.activities : typeof obj.description === 'string' ? obj.description : '',
        inclusions: cleanStringArray(obj.inclusions),
        exclusions: cleanStringArray(obj.exclusions),
      });
      if (safe.success) {
        days.push({
          ...safe.data,
          hotelImage: sanitizeImageUrl(safe.data.hotelImage) || '',
        });
      }
    }
    return {
      version: 2,
      title: '',
      summary: '',
      currency: 'INR',
      inclusions: [],
      exclusions: [],
      cancellationPolicy: '',
      days,
    };
  }

  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, any>;
    const rawDays = Array.isArray(obj.days) ? obj.days : [];
    const days: NormalizedItineraryDay[] = [];
    for (let i = 0; i < rawDays.length; i++) {
      const candidate = rawDays[i];
      if (!candidate || typeof candidate !== 'object') continue;
      const d = candidate as Record<string, any>;
      const safe = itineraryDaySchema.safeParse({
        ...d,
        day: Number(d.day) > 0 ? Number(d.day) : i + 1,
        activities: typeof d.activities === 'string' ? d.activities : typeof d.description === 'string' ? d.description : '',
        inclusions: cleanStringArray(d.inclusions),
        exclusions: cleanStringArray(d.exclusions),
      });
      if (safe.success) {
        days.push({
          ...safe.data,
          hotelImage: sanitizeImageUrl(safe.data.hotelImage) || '',
        });
      }
    }
    const env = itineraryEnvelopeSchema.safeParse({
      ...obj,
      version: 2,
      inclusions: cleanStringArray(obj.inclusions),
      exclusions: cleanStringArray(obj.exclusions),
      days,
    });
    if (env.success) {
      return env.data;
    }
  }

  return null;
}

/**
 * STRICT PUBLIC ALLOW-LIST SANITIZER.
 * Strips all supplier net costs, day selling breakdowns, markup %, taxes, margins,
 * vendor statuses, vendor references, and internal notes before public/tourist serialization.
 */
export function sanitizeQuoteDataForPublic(raw: unknown): PublicItineraryEnvelope {
  const envelope = parseQuoteDataEnvelope(raw);
  if (!envelope) {
    return {
      version: 2,
      title: '',
      summary: '',
      currency: 'INR',
      inclusions: [],
      exclusions: [],
      cancellationPolicy: '',
      days: [],
    };
  }

  return {
    version: 2,
    title: envelope.title || '',
    summary: envelope.summary || '',
    ...(envelope.travelStartDate ? { travelStartDate: envelope.travelStartDate } : {}),
    ...(envelope.travelEndDate ? { travelEndDate: envelope.travelEndDate } : {}),
    currency: envelope.currency || 'INR',
    inclusions: envelope.inclusions || [],
    exclusions: envelope.exclusions || [],
    cancellationPolicy: envelope.cancellationPolicy || '',
    ...(envelope.validityDays ? { validityDays: envelope.validityDays } : {}),
    days: envelope.days.map((d) => ({
      day: d.day,
      ...(d.date ? { date: d.date } : {}),
      ...(d.time ? { time: d.time } : {}),
      title: d.title || `Day ${d.day}`,
      ...(d.location ? { location: d.location } : {}),
      activities: d.activities || d.description || '',
      ...(d.hotelName ? { hotelName: d.hotelName } : {}),
      ...(sanitizeImageUrl(d.hotelImage) ? { hotelImage: sanitizeImageUrl(d.hotelImage) } : {}),
      ...(d.roomType ? { roomType: d.roomType } : {}),
      ...(d.mealPlan ? { mealPlan: d.mealPlan } : {}),
      ...(d.bedCount ? { bedCount: d.bedCount } : {}),
      ...(d.transport ? { transport: d.transport } : {}),
      inclusions: d.inclusions || [],
      exclusions: d.exclusions || [],
      ...(d.tips ? { tips: d.tips } : {}),
    })),
  };
}

/**
 * Merges incoming public edits over existing internal cost fields when a user
 * lacks permission to edit internal commercial rates (e.g., marketing role).
 */
export function mergePreservingInternalCosts(
  existingRaw: unknown,
  incoming: NormalizedItineraryEnvelope
): NormalizedItineraryEnvelope {
  const prev = parseQuoteDataEnvelope(existingRaw);
  const prevByDay = new Map((prev?.days || []).map((d) => [d.day, d]));

  return {
    ...incoming,
    markupPct: prev?.markupPct,
    taxPct: prev?.taxPct,
    advancePct: prev?.advancePct,
    internalSummaryNote: prev?.internalSummaryNote,
    days: incoming.days.map((day) => {
      const old = prevByDay.get(day.day);
      return {
        ...day,
        hotelPrice: old?.hotelPrice,
        transportPrice: old?.transportPrice,
        extraBedPrice: old?.extraBedPrice,
        activityPrice: old?.activityPrice,
        hotelNetCost: old?.hotelNetCost,
        transportNetCost: old?.transportNetCost,
        extraNetCost: old?.extraNetCost,
        vendorStatus: old?.vendorStatus,
        vendorReference: old?.vendorReference,
        internalNotes: old?.internalNotes,
      };
    }),
  };
}

export type WhatsAppShareMode = 'FULL_SUMMARY' | 'QUICK_LINK' | 'PAYMENT_REMINDER';

function formatInrPlain(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

/**
 * Builds a polished, strictly customer-safe WhatsApp proposal message.
 * NEVER includes supplier net costs, margins, markup %, vendor references, or internal notes.
 */
export function buildCustomerWhatsAppSummary(input: {
  customerName: string;
  destination: string;
  duration: string;
  travelers: string;
  sellingPriceInr: number;
  depositInr?: number | null;
  publicItinerary: PublicItineraryEnvelope;
  shareUrl: string;
  agencyName: string;
  mode: WhatsAppShareMode;
  customNote?: string;
}): string {
  const guest = input.customerName.trim() || 'Traveler';
  const title = input.publicItinerary.title?.trim() || `${input.destination} Curated Itinerary`;
  const intro = input.customNote?.trim();
  const priceLine = input.sellingPriceInr > 0 ? formatInrPlain(input.sellingPriceInr) : null;

  if (input.mode === 'PAYMENT_REMINDER') {
    const due = input.depositInr && input.depositInr > 0 ? formatInrPlain(input.depositInr) : priceLine;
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

  const dayLines = input.publicItinerary.days.slice(0, 12).map((d) => {
    const details = [d.hotelName, d.mealPlan, d.transport].filter(Boolean).join(' · ');
    return `*Day ${d.day}:* ${d.title}${details ? `\n  ${details}` : ''}`;
  });
  const moreCount = Math.max(0, input.publicItinerary.days.length - 12);

  return [
    `*${input.agencyName} — Custom Itinerary Proposal*`,
    '',
    `Hi ${guest},`,
    intro || `We have prepared your personalized *${title}* plan.`,
    '',
    `*Route:* ${input.destination}`,
    `*Duration:* ${input.duration} · *Travelers:* ${input.travelers}`,
    priceLine ? `*Total Package Quote:* ${priceLine}` : '',
    ...(input.publicItinerary.validityDays ? [`*Quote Validity:* ${input.publicItinerary.validityDays} days`] : []),
    '',
    ...(dayLines.length > 0 ? ['*Day-by-Day Highlights*', ...dayLines] : []),
    ...(moreCount > 0 ? [`_…plus ${moreCount} more day(s) in the link below._`] : []),
    '',
    ...(input.publicItinerary.inclusions.length > 0
      ? [`*Key Inclusions:* ${input.publicItinerary.inclusions.slice(0, 5).join(', ')}`, '']
      : []),
    `Open full proposal with photos & terms:`,
    input.shareUrl,
    '',
    `Reply to confirm or request changes.`,
  ]
    .filter((l, i, arr) => l !== '' || (i > 0 && arr[i - 1] !== ''))
    .join('\n');
}
