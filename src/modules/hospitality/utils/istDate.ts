/**
 * Pure Asia/Kolkata (IST) date & stay-duration helpers for Hospitality CRS.
 * Prevents UTC drift around midnight (00:00–05:30 IST).
 */

export const IST_TIMEZONE = 'Asia/Kolkata';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Returns current calendar date in Asia/Kolkata as YYYY-MM-DD. */
export function getIstTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: IST_TIMEZONE }).format(now);
}

/** Converts any Date or ISO timestamp into an Asia/Kolkata YYYY-MM-DD key. */
export function toIstDateKey(raw?: string | Date | null): string {
  if (!raw) return '';
  if (typeof raw === 'string' && ISO_DATE_RE.test(raw.trim())) {
    return raw.trim();
  }
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('sv-SE', { timeZone: IST_TIMEZONE }).format(d);
}

/** Adds whole calendar days to a pure YYYY-MM-DD string without local/UTC drift. */
export function addIstDaysIso(isoDate: string, days: number): string {
  const key = toIstDateKey(isoDate) || getIstTodayIso();
  const base = new Date(`${key}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) return getIstTodayIso();
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function getIstTomorrowIso(now: Date = new Date()): string {
  return addIstDaysIso(getIstTodayIso(now), 1);
}

/** Builds an inclusive array of YYYY-MM-DD strings starting from startIso. */
export function buildIstDateWindow(startIso: string, dayCount: number): string[] {
  const safeStart = toIstDateKey(startIso) || getIstTodayIso();
  const safeCount = Math.max(1, Math.min(31, Math.floor(dayCount)));
  return Array.from({ length: safeCount }, (_, i) => addIstDaysIso(safeStart, i));
}

/** Exact integer stay nights between two YYYY-MM-DD (or ISO) dates; 0 if invalid or checkOut <= checkIn. */
export function calculateStayNights(checkIn?: string | Date | null, checkOut?: string | Date | null): number {
  const inKey = toIstDateKey(checkIn);
  const outKey = toIstDateKey(checkOut);
  if (!inKey || !outKey) return 0;
  const startMs = Date.parse(`${inKey}T00:00:00.000Z`);
  const endMs = Date.parse(`${outKey}T00:00:00.000Z`);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return 0;
  return Math.round((endMs - startMs) / 86_400_000);
}

export function isValidStayRange(checkIn?: string | null, checkOut?: string | null): boolean {
  return calculateStayNights(checkIn, checkOut) >= 1;
}

export function isDateRangeOverlapping(
  startA?: string | Date | null,
  endA?: string | Date | null,
  startB?: string | Date | null,
  endB?: string | Date | null,
  inclusive = true
): boolean {
  const a1 = toIstDateKey(startA);
  const a2 = toIstDateKey(endA);
  const b1 = toIstDateKey(startB);
  const b2 = toIstDateKey(endB);
  if (!a1 || !a2 || !b1 || !b2) return false;
  if (inclusive) {
    return a1 <= b2 && b1 <= a2;
  }
  return a1 < b2 && b1 < a2;
}

export function formatIstDate(
  raw?: string | Date | null,
  options: Intl.DateTimeFormatOptions = { day: '2-digit', month: 'short', year: 'numeric' }
): string {
  if (!raw) return '—';
  const str = typeof raw === 'string' && ISO_DATE_RE.test(raw.trim())
    ? `${raw.trim()}T12:00:00+05:30`
    : raw;
  const d = str instanceof Date ? str : new Date(str);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', { ...options, timeZone: IST_TIMEZONE });
}

export function formatIstDateTime(raw?: string | Date | null): string {
  if (!raw) return '—';
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: IST_TIMEZONE,
  });
}

export function formatIstTime(raw?: string | Date | null): string {
  if (!raw) return '—';
  const d = raw instanceof Date ? raw : new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: IST_TIMEZONE,
  });
}

export function formatDayHeaderParts(isoDate: string): { weekday: string; day: string; month: string } {
  const key = toIstDateKey(isoDate);
  if (!key) return { weekday: '', day: isoDate, month: '' };
  const d = new Date(`${key}T00:00:00.000Z`);
  return {
    weekday: d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' }),
    day: d.toLocaleDateString('en-IN', { day: '2-digit', timeZone: 'UTC' }),
    month: d.toLocaleDateString('en-IN', { month: 'short', timeZone: 'UTC' }),
  };
}

export function formatExpiryRelative(iso?: string | null, nowMs: number = Date.now()): {
  label: string;
  expired: boolean;
  urgent: boolean;
} | null {
  if (!iso) return null;
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return null;
  const diffMin = Math.round((ts - nowMs) / 60_000);
  if (diffMin <= 0) return { label: 'Expired', expired: true, urgent: true };
  if (diffMin < 60) return { label: `${diffMin}m left`, expired: false, urgent: diffMin <= 15 };
  const hrs = Math.floor(diffMin / 60);
  const mins = diffMin % 60;
  if (hrs < 24) return { label: mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`, expired: false, urgent: hrs < 2 };
  const days = Math.floor(hrs / 24);
  return { label: `${days}d left`, expired: false, urgent: false };
}

export function isTimestampPast(iso?: string | null, nowMs: number = Date.now()): boolean {
  if (!iso) return false;
  const ts = Date.parse(iso);
  return Number.isFinite(ts) && ts <= nowMs;
}
