export type InventoryEntityType = 'HOTEL' | 'HOUSEBOAT' | 'CAB' | 'PACKAGE' | 'LISTING';

export type InventoryCellStatus =
  | 'AVAILABLE'
  | 'LIMITED'
  | 'HELD'
  | 'RESERVED'
  | 'BLOCKED'
  | 'SOLD_OUT'
  | 'UNKNOWN';

export interface InventoryAllotmentRecord {
  id: string;
  resourceKey: string;
  entityType: InventoryEntityType | string;
  organizationId?: string | null;
  hotelId?: string | null;
  cabId?: string | null;
  packageId?: string | null;
  vendorListingId?: string | null;
  roomCategoryName?: string | null;
  allotmentDate: string; // ISO date or datetime
  totalUnits: number;
  bookedUnits: number;
  heldUnits: number;
  netRate?: number | null;
  /** Pending live_inventory_exchange migration fields */
  retailRate?: number | string | null;
  buyerRates?: Record<string, number> | null;
  minOccupancy?: number | null;
  maxOccupancy?: number | null;
  slotStart?: string | null;
  slotEnd?: string | null;
  isBlocked: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SaveAllotmentPayload {
  entityType: InventoryEntityType;
  itemId: string;
  roomCategory?: string | null;
  startDate: string; // yyyy-MM-dd
  endDate: string; // yyyy-MM-dd (inclusive for vendor bulk allotment endpoint)
  totalUnits: number;
  netRate?: number | null;
  retailRate?: number | null;
  minOccupancy?: number | null;
  maxOccupancy?: number | null;
  slotStart?: string | null;
  slotEnd?: string | null;
  isBlocked: boolean;
  /** Extended exchange fields */
  buyerRates?: Record<string, number> | null;
  expectedVersion?: string;
}

export interface InventoryPriceView {
  currency: string;
  days: Array<{ date: string; unitPaise: number }>;
  totalPaise: number;
}

export interface InventoryAvailabilityView {
  state: 'AVAILABLE' | 'BLOCKED' | 'SOLD_OUT' | null;
  availabilityStatus: 'AVAILABLE' | 'LIMITED' | 'BLOCKED' | 'SOLD_OUT' | 'ON_REQUEST';
  availableUnits: number | null;
  price: InventoryPriceView;
  version: string;
  lastVerifiedAt: string | null;
  stale: boolean;
  checkedAt: string;
  validUntil: string;
  canHold: boolean;
  bookingEligibility: 'REQUEST_TO_BOOK';
}

export interface InventorySyncBatch {
  reset: boolean;
  snapshotRequired: boolean;
  cursor: string;
  nextCursor: string;
  events: Array<{
    id: string;
    eventName: string;
    entityType: string;
    itemId: string;
    createdAt: string;
  }>;
  more: boolean;
  hasMore: boolean;
}

export interface InventoryResourceRow {
  rowKey: string;
  entityType: InventoryEntityType;
  itemId: string;
  roomCategory?: string | null;
  title: string;
  subtitle?: string;
  defaultTotalUnits?: number | null;
  defaultRate?: number | null;
  maxOccupancy?: number | null;
}

export interface InventoryHoldRecord {
  id: string;
  holdCode?: string;
  itemId: string;
  entityType?: string;
  roomCategory?: string | null;
  title: string;
  netRate: number;
  quantityHeld?: number;
  startDate?: string;
  endDate?: string;
  status?: string;
  expiresAt: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface InventoryChangeEvent {
  id?: string;
  organizationId?: string;
  entityType?: string;
  itemId?: string;
  eventName: string;
  receivedAt: string;
}

const IST_TIMEZONE = 'Asia/Kolkata';

export function formatIstIsoDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: IST_TIMEZONE }).format(date);
}

export function getIstTodayIso(): string {
  return formatIstIsoDate(new Date());
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(base.getTime())) return getIstTodayIso();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function getIstTomorrowIso(): string {
  return addDaysIso(getIstTodayIso(), 1);
}

export function buildDateWindow(startIso: string, dayCount: number): string[] {
  const safeCount = Math.max(1, Math.min(31, Math.floor(dayCount)));
  return Array.from({ length: safeCount }, (_, i) => addDaysIso(startIso, i));
}

export function normalizeDateKey(raw: string | Date): string {
  if (raw instanceof Date) return raw.toISOString().slice(0, 10);
  return String(raw || '').slice(0, 10);
}

export function normalizeCategoryKey(raw?: string | null): string {
  return (
    String(raw || 'STANDARD')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'STANDARD'
  );
}

export function computeFreeUnits(record?: InventoryAllotmentRecord | null): number | null {
  if (!record) return null;
  if (record.isBlocked) return 0;
  return Math.max(0, Number(record.totalUnits || 0) - Number(record.bookedUnits || 0) - Number(record.heldUnits || 0));
}

export function computeOccupancyPct(record?: InventoryAllotmentRecord | null): number | null {
  if (!record || record.totalUnits <= 0) return null;
  const committed = Math.max(0, Number(record.bookedUnits || 0) + Number(record.heldUnits || 0));
  return Math.min(100, Math.round((committed / Number(record.totalUnits)) * 100));
}

export function deriveCellStatus(record?: InventoryAllotmentRecord | null): InventoryCellStatus {
  if (!record) return 'UNKNOWN';
  if (record.isBlocked) return 'BLOCKED';
  const free = computeFreeUnits(record);
  if (free === null) return 'UNKNOWN';
  if (free <= 0) {
    return record.heldUnits > 0 && record.bookedUnits < record.totalUnits ? 'HELD' : 'SOLD_OUT';
  }
  if (free <= 2 || free / Math.max(1, record.totalUnits) <= 0.25) return 'LIMITED';
  return 'AVAILABLE';
}

export function parseInrNumber(val?: number | string | null): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export function formatShortDay(isoDate: string): { weekday: string; day: string; month: string } {
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime())) return { weekday: '', day: isoDate, month: '' };
  return {
    weekday: date.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }),
    day: date.toLocaleDateString('en-IN', { day: '2-digit', timeZone: 'UTC' }),
    month: date.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' }),
  };
}
