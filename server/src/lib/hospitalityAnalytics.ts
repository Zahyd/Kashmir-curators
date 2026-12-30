export const IST_TIMEZONE = 'Asia/Kolkata';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function getIstTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: IST_TIMEZONE }).format(now);
}

export function toIstDateKey(raw?: string | Date | null): string {
  if (!raw) return '';
  if (typeof raw === 'string' && ISO_DATE_RE.test(raw.trim())) {
    return raw.trim();
  }
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('sv-SE', { timeZone: IST_TIMEZONE }).format(d);
}

export function addIstDaysIso(isoDate: string, days: number): string {
  const key = toIstDateKey(isoDate) || getIstTodayIso();
  const base = new Date(`${key}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) return getIstTodayIso();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function buildIstDateWindow(endIso: string, dayCount: number): string[] {
  const safeCount = Math.max(1, Math.min(90, Math.floor(dayCount)));
  const safeEnd = toIstDateKey(endIso) || getIstTodayIso();
  const startIso = addIstDaysIso(safeEnd, -(safeCount - 1));
  return Array.from({ length: safeCount }, (_, i) => addIstDaysIso(startIso, i));
}

function daysBetweenKeys(startKey: string, endKey: string): number {
  const s = Date.parse(`${startKey}T00:00:00.000Z`);
  const e = Date.parse(`${endKey}T00:00:00.000Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 0;
  return Math.round((e - s) / 86_400_000);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface AnalyticsReservationInput {
  id: string;
  checkIn: Date | string;
  checkOut: Date | string;
  status?: string | null;
  roomsCount?: number | null;
  confirmedTariff?: number | null;
  contractRate?: number | null;
  confirmedTaxes?: number | null;
  totalAmount?: number | null;
  mealPlan?: string | null;
}

export interface DailyAnalyticsPoint {
  date: string;
  availableRoomNights: number;
  soldRoomNights: number;
  occupancyPct: number | null;
  allocatedRevenueInr: number | null;
}

export interface HospitalityAnalyticsResult {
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
  dailySeries: DailyAnalyticsPoint[];
}

const ACTIVE_ANALYTICS_STATUSES = new Set(['Confirmed', 'Checked-In', 'Checked-Out']);

/**
 * Computes strictly period-aligned occupancy trends, ADR, and RevPAR in Asia/Kolkata.
 * Uses paise-rounded nightly allocations and returns null (never fabricated 0s)
 * when denominators or room-only tariff inputs are unavailable.
 */
export function computeHospitalityAnalytics(input: {
  reservations: AnalyticsReservationInput[];
  sellableRooms: number;
  days?: number;
  endDate?: string | Date | null;
  includeFinancials?: boolean;
}): HospitalityAnalyticsResult {
  const days = Math.max(1, Math.min(90, Math.floor(Number(input.days) || 14)));
  const endIso = toIstDateKey(input.endDate) || getIstTodayIso();
  const windowDates = buildIstDateWindow(endIso, days);
  const startIso = windowDates[0];
  const windowEndExclusive = addIstDaysIso(endIso, 1);
  const sellableRooms = Math.max(0, Math.floor(Number(input.sellableRooms) || 0));
  const includeFinancials = input.includeFinancials !== false;

  const soldByDay = new Map<string, number>();
  const authRevenuePaiseByDay = new Map<string, number>();
  const totalRevenuePaiseByDay = new Map<string, number>();
  let soldRoomNightsWithTariff = 0;
  let staysMissingTariff = 0;
  let staysWithTariff = 0;

  for (const d of windowDates) {
    soldByDay.set(d, 0);
    authRevenuePaiseByDay.set(d, 0);
    totalRevenuePaiseByDay.set(d, 0);
  }

  for (const res of input.reservations) {
    if (!ACTIVE_ANALYTICS_STATUSES.has(String(res.status || ''))) continue;
    const inKey = toIstDateKey(res.checkIn);
    const outKey = toIstDateKey(res.checkOut);
    if (!inKey || !outKey || outKey <= inKey) continue;
    if (inKey >= windowEndExclusive || outKey <= startIso) continue;

    const totalStayNights = Math.max(1, daysBetweenKeys(inKey, outKey));
    const rooms = Math.max(1, Math.floor(Number(res.roomsCount) || 1));

    const explicitTariff =
      Number(res.confirmedTariff) > 0
        ? Number(res.confirmedTariff)
        : Number(res.contractRate) > 0
          ? Number(res.contractRate)
          : 0;

    const hasExplicitTariff = explicitTariff > 0;
    if (hasExplicitTariff) {
      staysWithTariff += 1;
    } else {
      staysMissingTariff += 1;
    }

    const totalMinusTax = Math.max(0, Number(res.totalAmount || 0) - Math.max(0, Number(res.confirmedTaxes || 0)));
    const nightlyAuthPaise = hasExplicitTariff ? Math.round(explicitTariff * rooms * 100) : 0;
    const nightlyFallbackPaise = hasExplicitTariff
      ? nightlyAuthPaise
      : Math.round((totalMinusTax / totalStayNights) * 100);

    for (const day of windowDates) {
      if (day >= inKey && day < outKey) {
        soldByDay.set(day, (soldByDay.get(day) || 0) + rooms);
        totalRevenuePaiseByDay.set(day, (totalRevenuePaiseByDay.get(day) || 0) + nightlyFallbackPaise);
        if (hasExplicitTariff) {
          authRevenuePaiseByDay.set(day, (authRevenuePaiseByDay.get(day) || 0) + nightlyAuthPaise);
          soldRoomNightsWithTariff += rooms;
        }
      }
    }
  }

  let totalSoldRoomNights = 0;
  let totalAuthPaise = 0;
  let totalAllocatedPaise = 0;
  const totalAvailableRoomNights = sellableRooms * days;

  const dailySeries: DailyAnalyticsPoint[] = windowDates.map((date) => {
    const sold = soldByDay.get(date) || 0;
    const dayAllocatedPaise = totalRevenuePaiseByDay.get(date) || 0;
    const dayAuthPaise = authRevenuePaiseByDay.get(date) || 0;
    totalSoldRoomNights += sold;
    totalAuthPaise += dayAuthPaise;
    totalAllocatedPaise += dayAllocatedPaise;

    return {
      date,
      availableRoomNights: sellableRooms,
      soldRoomNights: sold,
      occupancyPct: sellableRooms > 0 ? Math.min(100, Math.round((sold / sellableRooms) * 1000) / 10) : null,
      allocatedRevenueInr: includeFinancials ? round2(dayAllocatedPaise / 100) : null,
    };
  });

  const hasCompleteRoomRevenue = staysWithTariff > 0 && staysMissingTariff === 0;
  const adrBasis: HospitalityAnalyticsResult['adrBasis'] =
    staysWithTariff === 0
      ? 'INSUFFICIENT_ROOM_TARIFF_DATA'
      : staysMissingTariff === 0
        ? 'EXPLICIT_ROOM_TARIFF'
        : 'MIXED_TARIFF_DATA';

  const occupancyRatePct =
    totalAvailableRoomNights > 0
      ? Math.min(100, Math.round((totalSoldRoomNights / totalAvailableRoomNights) * 1000) / 10)
      : null;

  const authRevenueInr = round2(totalAuthPaise / 100);
  const adrInr =
    includeFinancials && soldRoomNightsWithTariff > 0 ? round2(authRevenueInr / soldRoomNightsWithTariff) : null;
  const revParInr =
    includeFinancials && totalAvailableRoomNights > 0 && hasCompleteRoomRevenue
      ? round2(authRevenueInr / totalAvailableRoomNights)
      : null;

  return {
    period: {
      startDate: startIso,
      endDate: endIso,
      days,
      timezone: IST_TIMEZONE,
    },
    sellableRooms,
    totalAvailableRoomNights,
    totalSoldRoomNights,
    occupancyRatePct,
    authoritativeRoomRevenueInr: includeFinancials ? authRevenueInr : null,
    totalAllocatedRevenueInr: includeFinancials ? round2(totalAllocatedPaise / 100) : null,
    adrInr,
    revParInr,
    adrBasis,
    hasCompleteRoomRevenue,
    mealPlanNote: 'Bundled meal plans (CP/MAP/AP) included in flat contract tariffs where not invoiced separately.',
    dailySeries,
  };
}

export interface WinterVerificationMeta {
  verifiedAt: string | null;
  expiresAt: string | null;
  isStale: boolean;
  verificationTtlHours: number;
}

export function attachWinterVerificationMeta<
  T extends { createdAt?: Date | string | null; updatedAt?: Date | string | null }
>(log: T, ttlHours = 12, now: Date = new Date()): T & WinterVerificationMeta {
  const rawTs = log.updatedAt || log.createdAt;
  const tsMs = rawTs instanceof Date ? rawTs.getTime() : rawTs ? Date.parse(String(rawTs)) : NaN;
  if (!Number.isFinite(tsMs)) {
    return { ...log, verifiedAt: null, expiresAt: null, isStale: true, verificationTtlHours: ttlHours };
  }
  const expiresMs = tsMs + ttlHours * 3_600_000;
  return {
    ...log,
    verifiedAt: new Date(tsMs).toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    isStale: now.getTime() > expiresMs,
    verificationTtlHours: ttlHours,
  };
}

export type NormalizedEmailDeliveryStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'BOUNCED' | 'FAILED';

export interface NormalizedEmailStatusEvent {
  messageId: string;
  status: NormalizedEmailDeliveryStatus;
  providerEvent: string;
  eventTimestamp: string;
  reason: string | null;
}

const STATUS_RANK: Record<string, number> = {
  PENDING: 0,
  RETRYING: 1,
  QUEUED: 1,
  SENT: 2,
  DELIVERY_UNKNOWN: 2,
  DELIVERED: 3,
  BOUNCED: 4,
  FAILED: 4,
};

export function canTransitionEmailStatus(currentStatus: string, nextStatus: NormalizedEmailDeliveryStatus): boolean {
  const cur = String(currentStatus || 'PENDING').toUpperCase();
  // Never downgrade DELIVERED back to QUEUED/SENT, or overwrite BOUNCED with SENT
  if (cur === 'DELIVERED' && (nextStatus === 'QUEUED' || nextStatus === 'SENT')) return false;
  if (cur === 'BOUNCED' && nextStatus !== 'BOUNCED') return false;
  return (STATUS_RANK[nextStatus] ?? 0) >= (STATUS_RANK[cur] ?? 0) || (cur === 'FAILED' && nextStatus === 'DELIVERED');
}

export function normalizeEmailStatusWebhook(payload: unknown): NormalizedEmailStatusEvent | null {
  if (!payload || typeof payload !== 'object') return null;
  const body = payload as Record<string, any>;
  const data = body.data && typeof body.data === 'object' ? (body.data as Record<string, any>) : body;

  const messageId = String(
    data.email_id || data.messageId || data.message_id || data.sg_message_id || body.messageId || ''
  ).trim();
  if (!messageId) return null;

  const rawEvent = String(body.type || body.event || data.status || '').trim().toLowerCase();
  let status: NormalizedEmailDeliveryStatus | null = null;
  if (rawEvent.includes('deliver') && !rawEvent.includes('delay')) status = 'DELIVERED';
  else if (rawEvent.includes('bounc')) status = 'BOUNCED';
  else if (rawEvent.includes('delay') || rawEvent.includes('defer') || rawEvent.includes('queue')) status = 'QUEUED';
  else if (rawEvent.includes('complain') || rawEvent.includes('fail') || rawEvent.includes('drop')) status = 'FAILED';
  else if (rawEvent.includes('sent') || rawEvent.includes('accept')) status = 'SENT';

  if (!status) return null;

  const tsRaw = body.created_at || data.created_at || body.timestamp || data.timestamp;
  const parsedTs = tsRaw ? new Date(tsRaw) : new Date();
  const eventTimestamp = Number.isNaN(parsedTs.getTime()) ? new Date().toISOString() : parsedTs.toISOString();
  const reason =
    typeof data.bounce?.message === 'string'
      ? data.bounce.message
      : typeof data.reason === 'string'
        ? data.reason
        : typeof data.error === 'string'
          ? data.error
          : null;

  return {
    messageId,
    status,
    providerEvent: rawEvent,
    eventTimestamp,
    reason,
  };
}
