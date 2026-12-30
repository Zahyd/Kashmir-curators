import { isRefundEntry } from './paymentLedger';

export interface MinimalInquiry {
  id: string;
  leadStage?: string | null;
  netPrice?: number | null;
  budget?: string | number | null;
}

export interface MinimalBooking {
  id: string;
  status?: string | null;
  stage?: string | null;
  totalAmount?: number | null;
  details?: string | null;
}

export interface MinimalLedgerEntry {
  id?: string | null;
  paymentId?: string | null;
  bookingId: string;
  amount: number;
  type: string;
  description?: string | null;
}

export interface MinimalHotelReservation {
  id: string;
  status?: string | null;
  hotelDues?: number | null;
  contractRate?: number | null;
}

export interface AgentFinancialSummary {
  bookingRevenueInr: number;
  unlinkedConfirmedInquiryRevenueInr: number;
  deduplicatedInquiryCount: number;
  linkedBookingCount: number;
  pipelineValueInr: number;
  confirmedRevenue: number;
  totalRevenue: number;
  fulfilledRevenueInr: number;
  collectedPaymentsInr: number;
  refundedAmountInr: number;
  pendingSettlementsInr: number;
  supplierLiabilitiesInr: number;
  settledAmount: number;
  commissionPct: number;
  estimatedCommissionInr: number;
  commissionEarned: number;
  recognizedRevenueInr: number;
  revenueRecognitionBasis: 'FULFILLED_AND_COLLECTED';
}

export function getInquiryValueINR(inq: { netPrice?: number | null; budget?: string | number | null }): number {
  if (inq.netPrice && Number(inq.netPrice) > 0) return Number(inq.netPrice);
  const digits = String(inq.budget || '').replace(/[^0-9]/g, '');
  if (!digits) return 0;
  const parsed = parseInt(digits, 10);
  return Number.isNaN(parsed) || parsed < 500 ? 0 : parsed;
}

export function extractLinkedInquiryId(details: string | null | undefined): string | null {
  if (!details || typeof details !== 'string') return null;
  try {
    const parsed = JSON.parse(details);
    const id = parsed && typeof parsed === 'object' ? parsed.inquiryId : null;
    if (typeof id === 'string' && id.trim().length > 0) {
      return id.trim();
    }
    return null;
  } catch {
    return null;
  }
}

export function parseFirstImageUrl(raw: unknown): string | null {
  const isSafeUrl = (value: unknown): value is string => {
    if (typeof value !== 'string') return false;
    const trimmed = value.trim();
    if (!trimmed) return false;
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
      return false;
    }
  };

  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('[')) {
    try {
      const arr = JSON.parse(trimmed);
      if (Array.isArray(arr)) {
        const first = arr.find(isSafeUrl);
        return first ? first.trim() : null;
      }
      return null;
    } catch {
      return null;
    }
  }
  return isSafeUrl(trimmed) ? trimmed : null;
}

function toPaise(value: unknown): number {
  const num = Number(value ?? 0);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

function isPendingCreditEntry(entry: { type?: string | null; description?: string | null }): boolean {
  return String(entry.type || '').toUpperCase() === 'CREDIT' && /^pending/i.test(String(entry.description || '').trim());
}

/**
 * Pure, paise-exact financial reconciliation for a travel agency workspace.
 * - Deduplicates confirmed/completed inquiries linked to confirmed/completed bookings via Booking.details.inquiryId.
 * - Separates active pipeline, confirmed booking value, captured collections, refunds, pending settlements,
 *   supplier liabilities, estimated commission (pre-fulfilment), earned commission (fulfilled only, net of refunds),
 *   and recognized revenue (fulfilled AND net collected).
 */
export function computeAgentFinancialSummary(input: {
  inquiries: MinimalInquiry[];
  bookings: MinimalBooking[];
  ledgerRows: MinimalLedgerEntry[];
  hotelReservations?: MinimalHotelReservation[];
  commissionPct: number;
}): AgentFinancialSummary {
  const safePct = Number.isFinite(input.commissionPct) && input.commissionPct > 0 ? input.commissionPct : 0;
  const inquiryIds = new Set(input.inquiries.map((i) => i.id));
  const bookingIds = new Set(input.bookings.map((b) => b.id));

  const confirmedBookings = input.bookings.filter((b) => {
    const status = String(b.status || '').toLowerCase();
    return status === 'confirmed' || status === 'completed';
  });
  const fulfilledBookings = input.bookings.filter((b) => {
    const status = String(b.status || '').toLowerCase();
    const stage = String(b.stage || '').toUpperCase();
    return status === 'completed' || stage === 'COMPLETED';
  });

  const linkedConfirmedInquiryIds = new Set<string>();
  const inquiryToCanonicalTripKey = new Map<string, string>();
  const tripValuePaiseByKey = new Map<string, number>();
  const fulfilledKeys = new Set<string>();

  for (const booking of confirmedBookings) {
    const valuePaise = toPaise(booking.totalAmount);
    tripValuePaiseByKey.set(booking.id, valuePaise);
    const linkedInqId = extractLinkedInquiryId(booking.details);
    if (linkedInqId) {
      linkedConfirmedInquiryIds.add(linkedInqId);
      inquiryToCanonicalTripKey.set(linkedInqId, booking.id);
    }
  }
  for (const booking of fulfilledBookings) {
    fulfilledKeys.add(booking.id);
    if (!tripValuePaiseByKey.has(booking.id)) {
      tripValuePaiseByKey.set(booking.id, toPaise(booking.totalAmount));
    }
  }

  let confirmedBookingPaise = 0;
  for (const b of confirmedBookings) confirmedBookingPaise += toPaise(b.totalAmount);

  let fulfilledBookingPaise = 0;
  for (const b of fulfilledBookings) fulfilledBookingPaise += toPaise(b.totalAmount);

  const confirmedInquiryStages = new Set(['CONFIRMED', 'COMPLETED']);
  const closedInquiryStages = new Set(['CONFIRMED', 'COMPLETED', 'CANCELLED', 'LOST']);

  let deduplicatedInquiryCount = 0;
  let unlinkedConfirmedInquiryPaise = 0;
  let unlinkedFulfilledInquiryPaise = 0;
  let pipelineValuePaise = 0;

  for (const inq of input.inquiries) {
    const stage = String(inq.leadStage || '').toUpperCase();
    const valPaise = toPaise(getInquiryValueINR(inq));

    if (confirmedInquiryStages.has(stage)) {
      if (linkedConfirmedInquiryIds.has(inq.id)) {
        deduplicatedInquiryCount += 1;
      } else {
        unlinkedConfirmedInquiryPaise += valPaise;
        tripValuePaiseByKey.set(inq.id, valPaise);
        if (stage === 'COMPLETED') {
          unlinkedFulfilledInquiryPaise += valPaise;
          fulfilledKeys.add(inq.id);
        }
      }
    } else if (!closedInquiryStages.has(stage) && !linkedConfirmedInquiryIds.has(inq.id)) {
      pipelineValuePaise += valPaise;
    }
  }

  const confirmedRevenuePaise = confirmedBookingPaise + unlinkedConfirmedInquiryPaise;
  const fulfilledValuePaise = fulfilledBookingPaise + unlinkedFulfilledInquiryPaise;

  // Deduplicate ledger rows by paymentId / id and classify in paise
  const seenLedgerKeys = new Set<string>();
  let capturedCreditsPaise = 0;
  let refundedPaise = 0;
  let pendingSettlementsPaise = 0;
  const netCollectedByTripKey = new Map<string, number>();
  const refundedByTripKey = new Map<string, number>();

  for (const tx of input.ledgerRows) {
    const dedupeKey = String(tx.paymentId || tx.id || `${tx.bookingId}:${tx.type}:${tx.amount}:${tx.description || ''}`);
    if (seenLedgerKeys.has(dedupeKey)) continue;
    seenLedgerKeys.add(dedupeKey);

    const amountPaise = toPaise(tx.amount);
    if (amountPaise <= 0) continue;

    const canonicalKey = bookingIds.has(tx.bookingId)
      ? tx.bookingId
      : inquiryToCanonicalTripKey.get(tx.bookingId) || (inquiryIds.has(tx.bookingId) ? tx.bookingId : tx.bookingId);

    const type = String(tx.type || '').toUpperCase();
    if (isRefundEntry({ type, description: tx.description })) {
      refundedPaise += amountPaise;
      netCollectedByTripKey.set(canonicalKey, (netCollectedByTripKey.get(canonicalKey) || 0) - amountPaise);
      refundedByTripKey.set(canonicalKey, (refundedByTripKey.get(canonicalKey) || 0) + amountPaise);
    } else if (isPendingCreditEntry({ type, description: tx.description })) {
      pendingSettlementsPaise += amountPaise;
    } else if (type === 'CREDIT') {
      capturedCreditsPaise += amountPaise;
      netCollectedByTripKey.set(canonicalKey, (netCollectedByTripKey.get(canonicalKey) || 0) + amountPaise);
    }
  }

  const collectedPaise = Math.max(0, capturedCreditsPaise - refundedPaise);

  // Recognized revenue: sum over fulfilled trips of min(trip value, net collected for that trip)
  let recognizedRevenuePaise = 0;
  let fulfilledRefundPaise = 0;
  for (const key of fulfilledKeys) {
    const tripVal = tripValuePaiseByKey.get(key) || 0;
    const netTripCollected = Math.max(0, netCollectedByTripKey.get(key) || 0);
    recognizedRevenuePaise += Math.min(tripVal, netTripCollected);
    fulfilledRefundPaise += refundedByTripKey.get(key) || 0;
  }

  const netFulfilledValuePaise = Math.max(0, fulfilledValuePaise - fulfilledRefundPaise);

  // Supplier liabilities from active hotel reservations
  const seenResIds = new Set<string>();
  let supplierLiabilitiesPaise = 0;
  for (const res of input.hotelReservations || []) {
    if (seenResIds.has(res.id)) continue;
    seenResIds.add(res.id);
    const status = String(res.status || '').toLowerCase();
    if (status === 'cancelled' || status === 'rejected') continue;
    const dues = res.hotelDues != null ? res.hotelDues : res.contractRate;
    if (dues != null && Number(dues) > 0) {
      supplierLiabilitiesPaise += toPaise(dues);
    }
  }

  const confirmedRevenue = confirmedRevenuePaise / 100;
  const estimatedCommissionInr = Math.round((confirmedRevenue * safePct) / 100);
  const commissionEarned = Math.round(((netFulfilledValuePaise / 100) * safePct) / 100);

  return {
    bookingRevenueInr: confirmedBookingPaise / 100,
    unlinkedConfirmedInquiryRevenueInr: unlinkedConfirmedInquiryPaise / 100,
    deduplicatedInquiryCount,
    linkedBookingCount: linkedConfirmedInquiryIds.size,
    pipelineValueInr: pipelineValuePaise / 100,
    confirmedRevenue,
    totalRevenue: confirmedRevenue,
    fulfilledRevenueInr: fulfilledValuePaise / 100,
    collectedPaymentsInr: collectedPaise / 100,
    refundedAmountInr: refundedPaise / 100,
    pendingSettlementsInr: pendingSettlementsPaise / 100,
    supplierLiabilitiesInr: supplierLiabilitiesPaise / 100,
    settledAmount: collectedPaise / 100,
    commissionPct: safePct,
    estimatedCommissionInr,
    commissionEarned,
    recognizedRevenueInr: recognizedRevenuePaise / 100,
    revenueRecognitionBasis: 'FULFILLED_AND_COLLECTED',
  };
}
