import { Prisma } from '@prisma/client';
import type { InventoryAllotment, ListingSeasonalRate, SeasonalRate } from '@prisma/client';

export const DAY = 86_400_000;
export const IST_OFFSET = 330 * 60_000;
export const SLOT_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
export function serviceInstant(value: string | Date) {
  if (value instanceof Date && Number.isFinite(+value)) return value;
  if (typeof value !== 'string') throw new InventoryConflictError('Invalid service time.');
  normalizeUtcDate(value);
  const iso = value.includes('T') ? value : `${value}T00:00:00`;
  return new Date(/(Z|[+-]\d\d:\d\d)$/i.test(iso) ? iso : `${iso}+05:30`);
}

export function slotHasStarted(day: Date, time: string, now = Date.now()) {
  const [hours, minutes] = time.split(':').map(Number);
  return +day - IST_OFFSET + (hours * 60 + minutes) * 60_000 <= now;
}

export function blackoutDates(value?: string | null): string[] {
  if (!value) return [];
  let raw: unknown;
  try { raw = JSON.parse(value); }
  catch { raw = value.split(','); }
  return (Array.isArray(raw) ? raw : [raw]).map(value => {
    const date = String(value).trim();
    try { return normalizeUtcDate(date).toISOString().slice(0,10); }
    catch { return date.slice(0,10); }
  });
}
export const SERVICE_TYPES = ['HOTEL', 'HOUSEBOAT', 'CAB', 'PACKAGE', 'LISTING', 'SHIKARA', 'ADVENTURE', 'ACTIVITY', 'GUIDE'] as const;
export const INVENTORY_STATES = ['AVAILABLE', 'HELD', 'RESERVED', 'BLOCKED', 'SOLD_OUT', 'EXPIRED'] as const;
export type InventoryState = typeof INVENTORY_STATES[number];

export class InventoryConflictError extends Error {
  statusCode = 409;
  code = 'INVENTORY_CONFLICT';
  constructor(message: string, public details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'InventoryConflictError';
  }
}

export class InventoryForbiddenError extends Error {
  statusCode = 403;
  code = 'INVENTORY_FORBIDDEN';
  name = 'InventoryForbiddenError';
}

export function conflictBody(error: string, details: Record<string, unknown> = {}) {
  return {code:'INVENTORY_CONFLICT',error,details};
}

// Never forward driver error text, SQL or the unique constraint's values.
export function inventoryConflict(error: unknown) {
  if (error instanceof InventoryConflictError) return conflictBody(error.message,error.details);
  const e = error as {code?:string;message?:string;meta?:{code?:string}};
  if (['P2034','P2002','P2025'].includes(e?.code ?? '') || e?.meta?.code==='40P01' ||
      e?.message?.includes('INVENTORY_CONFLICT:') || /inventory_capacity|kc_tariffs|kc_service_day/.test(e?.message ?? '')) {
    return conflictBody('Inventory changed. Refresh availability and retry.');
  }
  return null;
}

export function validMoney(n:number) {
  return Number.isFinite(n) && n>=0 && n<=9999999999.99 && Number(n.toFixed(2))===n;
}

export function lastVerifiedAt(rows: Pick<InventoryAllotment,'updatedAt'>[]) {
  const latest = rows.reduce((time,row)=>Number.isFinite(+row.updatedAt) && row.updatedAt != null
    ? Math.max(time,+row.updatedAt) : time, -Infinity);
  return Number.isFinite(latest) ? new Date(latest).toISOString() : null;
}

export function freeUnits(rows: Pick<InventoryAllotment,'isBlocked'|'totalUnits'|'heldUnits'|'bookedUnits'>[],
  days: number, physical?: number, own = 0) {
  if (!rows.length) return physical ?? null;
  if (rows.length !== days) return 0;
  return Math.max(0, Math.min(physical ?? Infinity, ...rows.map(r =>
    r.isBlocked || r.heldUnits < own || r.bookedUnits < 0 ? 0 : r.totalUnits - r.bookedUnits - r.heldUnits + own)));
}

export function inventoryType(raw: string) {
  const type = typeof raw==='string' ? raw.trim().toUpperCase() : '';
  if (!SERVICE_TYPES.some(value => value === type)) throw new InventoryConflictError('Unknown inventory source.');
  if (type === 'HOUSEBOAT') return 'HOTEL';
  if (['SHIKARA','ADVENTURE','ACTIVITY','GUIDE'].includes(type)) return 'LISTING';
  return type;
}

// Store a service date as a UTC-midnight label. An instant belongs to its
// Asia/Kolkata day; a bare date already denotes that day, in any server TZ.
export function normalizeUtcDate(value: Date | string) {
  if (!(value instanceof Date) && typeof value!=='string') throw new InventoryConflictError('Invalid inventory date.');
  if (typeof value === 'string') {
    const day = value.split('T')[0];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0,10) !== day) throw new InventoryConflictError('Invalid calendar date.');
    if (value === day) return new Date(day);
    if (!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)?$/i.test(value)) {
      throw new InventoryConflictError('Invalid service time.');
    }
    if (!/(Z|[+-]\d\d:\d\d)$/i.test(value)) value += '+05:30';
  }
  const ms = new Date(value).getTime();
  if (!Number.isFinite(ms)) throw new InventoryConflictError('Invalid inventory date.');
  return new Date(Math.floor((ms + IST_OFFSET) / DAY) * DAY);
}

export function buildStayDates(startDate: Date | string, endDate: Date | string) {
  const first = +normalizeUtcDate(startDate);
  const nights = (+normalizeUtcDate(endDate) - first) / DAY;
  if (nights < 1 || nights > 60) throw new InventoryConflictError('Choose between 1 and 60 service days.');
  return Array.from({ length: nights }, (_, i) => new Date(first + i * DAY));
}

export function normalizeRoomCategoryKey(room?: string | null) {
  const normalized = String(room || 'STANDARD').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  let start = 0;
  let end = normalized.length;
  while (start < end && normalized[start] === '_') start++;
  while (end > start && normalized[end - 1] === '_') end--;
  return normalized.slice(start, end) || 'STANDARD';
}

export function buildResourceKey(raw: string, itemId: string, room?: string | null, slot?: string | null) {
  const type = inventoryType(raw);
  if (type === 'HOTEL') return `HOTEL:${itemId}:${normalizeRoomCategoryKey(room)}`;
  return `${type}:${itemId}${slot ? `:SLOT:${slot}` : ''}`;
}

export function holdState(status: string, expiresAt: Date, now = new Date()): InventoryState {
  if (status === 'CONVERTED') return 'RESERVED';
  if (status === 'RELEASED') return 'AVAILABLE';
  return status === 'ACTIVE' && expiresAt > now ? 'HELD' : 'EXPIRED';
}

export function holdMinutes(requested?: number) {
  const configured = Number(process.env.INVENTORY_HOLD_MINUTES || 30);
  const limit = Number.isInteger(configured) && configured >= 1 && configured <= 240 ? configured : 30;
  if (requested != null && (!Number.isInteger(requested) || requested < 1)) {
    throw new InventoryConflictError('Invalid hold duration.');
  }
  return Math.min(requested ?? limit, limit);
}

/**
 * Traveller Price-Freeze TTL policy (default 48h, clamped 1h..48h).
 * Separate from short-lived checkout/agency holds so checkout limits remain <= 240 min.
 */
export function freezeMinutes(requested?: number) {
  const configured = Number(process.env.PRICE_FREEZE_MAX_MINUTES || 2880);
  const limit = Number.isInteger(configured) && configured >= 60 && configured <= 2880 ? configured : 2880;
  if (requested != null && (!Number.isInteger(requested) || requested < 60)) {
    throw new InventoryConflictError('Price freeze duration must be at least 60 minutes.');
  }
  return Math.min(requested ?? limit, limit);
}

export function checkOccupancy(rows: InventoryAllotment[], party: number, units: number, ceiling?: number) {
  const min = Math.max(1, ...rows.map(row => row.minOccupancy ?? 1));
  const max = Math.min(ceiling ?? Infinity, ...rows.map(row => row.maxOccupancy ?? Infinity));
  if (!Number.isSafeInteger(party) || party>2147483647 || party < min * units || party > max * units) {
    throw new InventoryConflictError('Party size is outside the permitted occupancy.', { min, max: Number.isFinite(max) ? max : null });
  }
}

// Per-date, per-unit amounts are rounded in paise before multiplication.
// A negotiated B2B amount is already net and must never receive a second discount.
export function priceStay(dates: Date[], rows: InventoryAllotment[], base: number, quantity: number,
  seasons: (SeasonalRate | ListingSeasonalRate)[], buyer?: string | null) {
  const byDay = new Map(rows.map(row=>[+row.allotmentDate,row]));
  const days = dates.map(date => {
    const row = byDay.get(+date);
    const season = seasons.find(s => (!('isActive' in s) || s.isActive) &&
      normalizeUtcDate(s.startDate) <= date && normalizeUtcDate(s.endDate) >= date);
    const rates = row?.buyerRates;
    const negotiated = buyer && rates && typeof rates === 'object' && !Array.isArray(rates) &&
      Object.hasOwnProperty.call(rates, buyer) ? rates[buyer] : null;
    if (negotiated!=null && (typeof negotiated!=='number' || !validMoney(negotiated))) {
      throw new InventoryConflictError('Invalid negotiated tariff.');
    }
    const wholesale = buyer ? negotiated ?? row?.netRate : null;
    const amount = wholesale ?? row?.retailRate ?? season?.flatRate ?? new Prisma.Decimal(base).times(season?.multiplier ?? 1);
    const unitPaise = new Prisma.Decimal(String(amount)).times(100).toDecimalPlaces(0, Prisma.Decimal.ROUND_HALF_UP).toNumber();
    if (!Number.isSafeInteger(unitPaise) || unitPaise < 0) throw new InventoryConflictError('Invalid supplier tariff.');
    return { date: date.toISOString().slice(0,10), unitPaise };
  });
  const totalPaise = days.reduce((sum, day) => sum + day.unitPaise * quantity, 0);
  if (!Number.isSafeInteger(totalPaise)) throw new InventoryConflictError('Invalid total.');
  return { currency: 'INR', days, totalPaise };
}
