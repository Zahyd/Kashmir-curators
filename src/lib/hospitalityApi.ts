import { API_BASE_URL } from './api';
import { getHospitalityHeaders } from '../modules/hospitality/utils/hospitalityAuth';
import type {
  AiAgentActionLogRecord,
  AttendanceRecord,
  AttendanceStatusResponse,
  EmailDispatchRecord,
  HospitalityAnalyticsResponse,
  HospitalityKpiSummary,
  HospitalitySession,
  HotelOperationsDashboardSummary,
  HotelRecord,
  HotelRoomRecord,
  HousekeepingTaskRecord,
  LivePresenceResponse,
  MaintenanceRequestRecord,
  PublicReservationRecord,
  ReservationRecord,
  RoomCategoryRecord,
  SeasonalTariffRecord,
  SettlementLedgerResponse,
  SettlementRecord,
  WinterOpsLogRecord,
} from '../modules/hospitality/types/hospitality';

export class HospitalityApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'HospitalityApiError';
    this.status = status;
    this.details = details;
  }
}

type Payload = Record<string, unknown>;

function resolveHospitalityUrl(path: string): string {
  const base = API_BASE_URL.replace(/\/+$/, '');
  const cleanPath = base.endsWith('/api') && path.startsWith('/api/') ? path.slice(4) : path;
  return `${base}${cleanPath}`;
}

const REQUEST_TIMEOUT_MS = 15_000;

async function fetchWithTimeout(url: string, options: RequestInit): Promise<Response> {
  if (options.signal) {
    return fetch(url, options);
  }
  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err: unknown) {
    if ((err as { name?: string })?.name === 'AbortError') {
      throw new HospitalityApiError('Request timed out. The server may be busy — please retry.', 408);
    }
    throw err;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
}

function extractErrorMessage(data: unknown, status: number): string {
  if (data && typeof data === 'object') {
    const obj = data as { error?: unknown; detail?: unknown; message?: unknown };
    if (typeof obj.error === 'string' && obj.error) return obj.error;
    if (typeof obj.detail === 'string' && obj.detail) return obj.detail;
    if (typeof obj.message === 'string' && obj.message) return obj.message;
  }
  if (typeof data === 'string' && data) return data;
  return `Request failed (${status})`;
}

async function parseJsonSafe(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...getHospitalityHeaders(),
    ...((options.headers as Record<string, string>) || {}),
  };

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetchWithTimeout(resolveHospitalityUrl(path), {
    ...options,
    headers,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new HospitalityApiError(extractErrorMessage(data, res.status), res.status, data);
  }

  return data as T;
}

async function requestPublic<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string>) || {}),
  };

  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetchWithTimeout(resolveHospitalityUrl(path), {
    ...options,
    headers,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const data = await parseJsonSafe(res);
  if (!res.ok) {
    throw new HospitalityApiError(extractErrorMessage(data, res.status), res.status, data);
  }

  return data as T;
}

const buildHotelQuery = (hotelId?: string, extra: Record<string, string | number | boolean | undefined> = {}) => {
  const params = new URLSearchParams();
  if (hotelId && hotelId !== 'ALL') {
    params.set('hotelId', hotelId);
  }
  for (const [k, v] of Object.entries(extra)) {
    if (v !== undefined && v !== null && String(v) !== '' && String(v) !== 'ALL') {
      params.set(k, String(v));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
};

export interface ReservationCreateResponse extends ReservationRecord {
  deliveryMessage?: string;
  receptionEmailSent?: boolean;
}

export interface EmailDispatchOutcome {
  success: boolean;
  message: string;
  simulated?: boolean;
  alreadySent?: boolean;
  publicUrl?: string;
  reservation?: ReservationRecord;
  result?: { alreadySent?: boolean; [key: string]: unknown };
  dispatchResult?: { alreadySent?: boolean; [key: string]: unknown };
}

export const hospitalityApi = {
  // Portal Access Auth
  verifyAccess: (accessKey: string, portalType = 'HOSPITALITY') =>
    request<{ success: boolean; token: string; session: HospitalitySession; message?: string }>(
      '/api/hospitality/verify-access',
      {
        method: 'POST',
        body: JSON.stringify({ accessKey, portalType }),
      }
    ),

  // Dashboard & KPIs
  getKpiSummary: (hotelId?: string, signal?: AbortSignal) =>
    request<HospitalityKpiSummary>(`/api/hospitality/operations/kpi-summary${buildHotelQuery(hotelId)}`, { signal }),

  getOperationsDashboard: (hotelId?: string, signal?: AbortSignal) =>
    request<HotelOperationsDashboardSummary>(`/api/hotels/operations/dashboard${buildHotelQuery(hotelId)}`, { signal }),

  getHospitalityAnalytics: (hotelId?: string, days: 7 | 14 | 30 = 14, signal?: AbortSignal) =>
    request<HospitalityAnalyticsResponse>(
      `/api/hotels/operations/analytics${buildHotelQuery(hotelId, { days: String(days) })}`,
      { signal }
    ),

  // Hotels Directory CRUD
  getHotels: (includeInactive = true, signal?: AbortSignal) =>
    request<HotelRecord[]>(`/api/hotels${includeInactive ? '?all=true' : ''}`, { signal }),

  getHotelById: (id: string) =>
    request<HotelRecord>(`/api/hotels/${encodeURIComponent(id)}`),

  createHotel: (payload: Payload) =>
    request<HotelRecord>('/api/hotels', { method: 'POST', body: JSON.stringify(payload) }),

  updateHotel: (id: string, payload: Payload) =>
    request<HotelRecord>(`/api/hotels/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateHotelBankDetails: (id: string, payload: Payload) =>
    request<{ success: boolean; hotel: HotelRecord }>(`/api/hotels/${encodeURIComponent(id)}/bank-details`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteHotel: (id: string) =>
    request<void>(`/api/hotels/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Room Categories CRUD
  getCategories: (hotelId?: string, signal?: AbortSignal) =>
    request<RoomCategoryRecord[]>(`/api/hotels/operations/categories${buildHotelQuery(hotelId)}`, { signal }),

  createCategory: (payload: Payload) =>
    request<RoomCategoryRecord>('/api/hotels/operations/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCategory: (id: string, payload: Payload) =>
    request<RoomCategoryRecord>(`/api/hotels/operations/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteCategory: (id: string) =>
    request<void>(`/api/hotels/operations/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Physical Hotel Rooms CRUD
  getRooms: (hotelId?: string, signal?: AbortSignal) =>
    request<HotelRoomRecord[]>(`/api/hotels/operations/rooms${buildHotelQuery(hotelId)}`, { signal }),

  createRoom: (payload: Payload) =>
    request<HotelRoomRecord>('/api/hotels/operations/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateRoom: (id: string, payload: Payload) =>
    request<HotelRoomRecord>(`/api/hotels/operations/rooms/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteRoom: (id: string) =>
    request<void>(`/api/hotels/operations/rooms/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Seasonal Tariffs CRUD
  getSeasonalTariffs: (hotelId?: string, categoryId?: string, signal?: AbortSignal) =>
    request<SeasonalTariffRecord[]>(`/api/hotels/operations/tariffs${buildHotelQuery(hotelId, { categoryId })}`, { signal }),

  createSeasonalTariff: (payload: Payload) =>
    request<SeasonalTariffRecord>('/api/hotels/operations/tariffs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSeasonalTariff: (id: string, payload: Payload) =>
    request<SeasonalTariffRecord>(`/api/hotels/operations/tariffs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteSeasonalTariff: (id: string) =>
    request<void>(`/api/hotels/operations/tariffs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Housekeeping CRUD
  getHousekeepingTasks: (hotelId?: string, filters: Record<string, string> = {}, signal?: AbortSignal) =>
    request<HousekeepingTaskRecord[]>(`/api/hotels/operations/housekeeping${buildHotelQuery(hotelId, filters)}`, { signal }),

  createHousekeepingTask: (payload: Payload) =>
    request<HousekeepingTaskRecord>('/api/hotels/operations/housekeeping', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateHousekeepingTask: (id: string, payload: Payload) =>
    request<HousekeepingTaskRecord>(`/api/hotels/operations/housekeeping/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteHousekeepingTask: (id: string) =>
    request<void>(`/api/hotels/operations/housekeeping/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Maintenance CRUD
  getMaintenanceRequests: (hotelId?: string, signal?: AbortSignal) =>
    request<MaintenanceRequestRecord[]>(`/api/hotels/operations/maintenance${buildHotelQuery(hotelId)}`, { signal }),

  createMaintenanceRequest: (payload: Payload) =>
    request<MaintenanceRequestRecord>('/api/hotels/operations/maintenance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMaintenanceRequest: (id: string, payload: Payload) =>
    request<MaintenanceRequestRecord>(`/api/hotels/operations/maintenance/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteMaintenanceRequest: (id: string) =>
    request<void>(`/api/hotels/operations/maintenance/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Winter Operations CRUD
  getWinterOpsStatus: (hotelId?: string, signal?: AbortSignal) =>
    request<WinterOpsLogRecord | null>(`/api/hotels/operations/winter-ops${buildHotelQuery(hotelId)}`, { signal }),

  getWinterOpsLogs: (hotelId?: string, signal?: AbortSignal) =>
    request<WinterOpsLogRecord[]>(`/api/hotels/operations/winter-ops/logs${buildHotelQuery(hotelId)}`, { signal }),

  logWinterOpsStatus: (payload: Payload) =>
    request<WinterOpsLogRecord>('/api/hotels/operations/winter-ops', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWinterOpsLog: (id: string, payload: Payload) =>
    request<WinterOpsLogRecord>(`/api/hotels/operations/winter-ops/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteWinterOpsLog: (id: string) =>
    request<void>(`/api/hotels/operations/winter-ops/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Settlements & Commissions CRUD
  getSettlementLedger: (hotelId?: string, signal?: AbortSignal) =>
    request<SettlementLedgerResponse>(`/api/hotels/operations/settlements/ledger${buildHotelQuery(hotelId)}`, { signal }),

  getSettlements: (hotelId?: string, signal?: AbortSignal) =>
    request<SettlementRecord[]>(`/api/hotels/operations/settlements${buildHotelQuery(hotelId)}`, { signal }),

  createSettlement: (payload: Payload) =>
    request<SettlementRecord>('/api/hotels/operations/settlements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSettlement: (id: string, payload: Payload) =>
    request<SettlementRecord>(`/api/hotels/operations/settlements/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteSettlement: (id: string) =>
    request<void>(`/api/hotels/operations/settlements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Reservations & Reception Lifecycle
  getReservations: (filters: Record<string, string | undefined> = {}, signal?: AbortSignal) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v && v !== 'ALL') params.set(k, v);
    }
    const qs = params.toString();
    return request<ReservationRecord[]>(`/api/hospitality/reservations${qs ? `?${qs}` : ''}`, { signal });
  },

  getReservationById: (id: string) =>
    request<ReservationRecord>(`/api/hospitality/reservations/${encodeURIComponent(id)}`),

  createReservation: (payload: Payload) =>
    request<ReservationCreateResponse>('/api/hospitality/reservations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateReservation: (id: string, payload: Payload) =>
    request<ReservationRecord>(`/api/hospitality/reservations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  confirmReservation: (
    id: string,
    payload?:
      | string
      | {
          bookingReference?: string;
          hotelConfirmationNumber?: string;
          confirmedRoomType?: string;
          confirmedRoomsCount?: number;
          confirmedTariff?: number;
          confirmedMealPlan?: string;
          receptionNotes?: string;
        }
  ) =>
    request<ReservationRecord>(`/api/hospitality/reservations/${encodeURIComponent(id)}/confirm`, {
      method: 'POST',
      body: JSON.stringify(typeof payload === 'string' ? { bookingReference: payload } : payload || {}),
    }),

  sendReservationQuote: (id: string, channel: 'email' | 'whatsapp' = 'email') =>
    request<EmailDispatchOutcome>(`/api/hospitality/reservations/${encodeURIComponent(id)}/send`, {
      method: 'POST',
      body: JSON.stringify({ channel }),
    }),

  sendReceptionEmail: (id: string, recipientEmail?: string) =>
    request<EmailDispatchOutcome>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/send-reception-email`,
      {
        method: 'POST',
        body: JSON.stringify({ recipientEmail }),
      }
    ),

  resendReservationEmail: (id: string, emailType: string, recipientEmail?: string) =>
    request<EmailDispatchOutcome>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/resend-email`,
      {
        method: 'POST',
        body: JSON.stringify({ emailType, recipientEmail }),
      }
    ),

  getReservationEmailLogs: (id: string) =>
    request<EmailDispatchRecord[]>(`/api/hospitality/reservations/${encodeURIComponent(id)}/email-logs`),

  releaseInterruptedEmail: (id: string, dispatchId: string, attempts: number) =>
    request<{ success: boolean }>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/email-logs/${encodeURIComponent(dispatchId)}/release`,
      {
        method: 'POST',
        body: JSON.stringify({ attempts, confirmedNotSent: true }),
      }
    ),

  dispatchGuestVoucher: (id: string, payload: { recipientEmail?: string; customNotes?: string }) =>
    request<EmailDispatchOutcome>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/dispatch-guest-voucher`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  checkInGuest: (
    id: string,
    payload: { assignedRoomNumber?: string; assignedRoomNumbers?: string[]; guestIdType?: string; guestIdNumber?: string }
  ) =>
    request<ReservationRecord>(`/api/hospitality/reservations/${encodeURIComponent(id)}/check-in`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  checkOutGuest: (id: string) =>
    request<ReservationRecord>(`/api/hospitality/reservations/${encodeURIComponent(id)}/check-out`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  assignRoom: (id: string, roomNumber: string) =>
    request<ReservationRecord>(`/api/hospitality/reservations/${encodeURIComponent(id)}/assign-room`, {
      method: 'POST',
      body: JSON.stringify({ roomNumber }),
    }),

  reassignRooms: (
    id: string,
    payload: { roomIds?: string[]; roomNumbers?: string[]; expectedUpdatedAt?: string }
  ) =>
    request<{ reservation: ReservationRecord; assignedRooms: Array<{ id: string; roomNumber: string }> }>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/reassign-rooms`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  acceptAlternative: (id: string) =>
    request<{ success: boolean; reservation: ReservationRecord }>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/accept-alternative`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    ),

  regenerateToken: (id: string, extendHours = 48) =>
    request<{ success: boolean; reservation: ReservationRecord }>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/regenerate-token`,
      {
        method: 'POST',
        body: JSON.stringify({ extendHours }),
      }
    ),

  overrideReservationStatus: (
    id: string,
    payload: { newStatus?: string; newLifecycleStatus?: string; newConfirmationStage?: string; reason: string }
  ) =>
    request<ReservationRecord>(`/api/hospitality/reservations/${encodeURIComponent(id)}/override-status`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteReservation: (id: string) =>
    request<{ success: boolean; id: string }>(`/api/hospitality/reservations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Public Reception Portal (Unauthenticated Partner Link via Secure Token)
  getPublicReservation: (tokenOrId: string) =>
    requestPublic<PublicReservationRecord>(`/api/hospitality/public/${encodeURIComponent(tokenOrId)}`),

  publicConfirmAvailability: (tokenOrId: string, payload: { receptionistName?: string; notes?: string } = {}) =>
    requestPublic<{ success: boolean; reservation: PublicReservationRecord }>(
      `/api/hospitality/public/${encodeURIComponent(tokenOrId)}/confirm-availability`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  publicConfirmBooking: (
    tokenOrId: string,
    payload: {
      hotelConfirmationNumber: string;
      confirmedRoomType?: string;
      confirmedRoomsCount?: number;
      confirmedTariff?: number;
      confirmedMealPlan?: string;
      receptionNotes?: string;
      respondedBy?: string;
    }
  ) =>
    requestPublic<{ success: boolean; message: string; reservation: PublicReservationRecord }>(
      `/api/hospitality/public/${encodeURIComponent(tokenOrId)}/confirm-booking`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  publicOfferAlternative: (
    tokenOrId: string,
    payload: {
      alternativeRoomType?: string;
      alternativeTariff?: number;
      alternativeDates?: string;
      alternativeNotes?: string;
      respondedBy?: string;
    }
  ) =>
    requestPublic<{ success: boolean; reservation: PublicReservationRecord }>(
      `/api/hospitality/public/${encodeURIComponent(tokenOrId)}/propose-alternative`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  publicRejectReservation: (tokenOrId: string, payload: { reason?: string; respondedBy?: string } = {}) =>
    requestPublic<{ success: boolean; reservation: PublicReservationRecord }>(
      `/api/hospitality/public/${encodeURIComponent(tokenOrId)}/reject`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  publicRequestClarification: (tokenOrId: string, payload: { question: string; respondedBy?: string }) =>
    requestPublic<{ success: boolean; reservation: PublicReservationRecord }>(
      `/api/hospitality/public/${encodeURIComponent(tokenOrId)}/clarification`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  // AI Agent & Reply Parsing
  getAiAgentLogs: (reservationId?: string) =>
    request<AiAgentActionLogRecord[]>(
      `/api/hospitality/ai/agent-logs${reservationId ? `?reservationId=${encodeURIComponent(reservationId)}` : ''}`
    ),

  parseInboundAiReply: (payload: { reservationId?: string; fromEmail?: string; subject?: string; rawBody: string }) =>
    request<{ success?: boolean; message?: string; [key: string]: unknown }>('/api/hospitality/ai/parse-reply', {
      method: 'POST',
      body: JSON.stringify({ reservationId: payload.reservationId, fromEmail: payload.fromEmail, rawText: payload.rawBody }),
    }),

  triggerSmartFollowUp: (reservationId: string) =>
    request<{ success?: boolean; message?: string; [key: string]: unknown }>(
      `/api/hospitality/ai/smart-followup/${encodeURIComponent(reservationId)}`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      }
    ),

  // Employee Attendance & Live Presence
  getMyAttendance: () => request<AttendanceStatusResponse>('/api/attendance/my'),

  clockIn: (assignedDesk?: string) =>
    request<{ success: boolean; attendance: AttendanceRecord }>('/api/attendance/clock-in', {
      method: 'POST',
      body: JSON.stringify({ assignedDesk }),
    }),

  recordAttendancePulse: () =>
    request<{ success?: boolean }>('/api/attendance/pulse', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  toggleAttendanceBreak: () =>
    request<{ success?: boolean; isOnBreak?: boolean }>('/api/attendance/break', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  clockOut: () =>
    request<{ success?: boolean }>('/api/attendance/clock-out', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  getLivePresence: (signal?: AbortSignal) => request<LivePresenceResponse>('/api/attendance/live-presence', { signal }),

  getAttendanceReports: (params: { startDate?: string; endDate?: string; role?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.startDate) qs.set('startDate', params.startDate);
    if (params.endDate) qs.set('endDate', params.endDate);
    if (params.role && params.role !== 'ALL') qs.set('role', params.role);
    const query = qs.toString();
    return request<AttendanceRecord[]>(`/api/attendance/reports${query ? `?${query}` : ''}`);
  },
};

export default hospitalityApi;
