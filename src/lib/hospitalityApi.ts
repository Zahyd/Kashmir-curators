import { API_BASE_URL } from './api';
import { getHospitalityHeaders } from '../modules/hospitality/utils/hospitalityAuth';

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

  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const errMsg =
      (data && typeof data === 'object' && (data.error || data.detail || data.message)) ||
      (typeof data === 'string' && data) ||
      `Request failed (${res.status})`;
    throw new HospitalityApiError(errMsg, res.status, data);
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

  const text = await res.text();
  let data: any = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!res.ok) {
    const errMsg =
      (data && typeof data === 'object' && (data.error || data.detail || data.message)) ||
      (typeof data === 'string' && data) ||
      `Request failed (${res.status})`;
    throw new HospitalityApiError(errMsg, res.status, data);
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

export const hospitalityApi = {
  // Portal Access Auth
  verifyAccess: (accessKey: string, portalType = 'HOSPITALITY') =>
    request<{ success: boolean; token: string; session: any; message?: string }>('/api/hospitality/verify-access', {
      method: 'POST',
      body: JSON.stringify({ accessKey, portalType }),
    }),

  // Dashboard & KPIs
  getKpiSummary: (hotelId?: string) =>
    request<any>(`/api/hospitality/operations/kpi-summary${buildHotelQuery(hotelId)}`),

  getOperationsDashboard: (hotelId?: string) =>
    request<any>(`/api/hotels/operations/dashboard${buildHotelQuery(hotelId)}`),

  // Hotels Directory CRUD
  getHotels: (includeInactive = true) =>
    request<any[]>(`/api/hotels${includeInactive ? '?all=true' : ''}`),

  getHotelById: (id: string) =>
    request<any>(`/api/hotels/${encodeURIComponent(id)}`),

  createHotel: (payload: Record<string, any>) =>
    request<any>('/api/hotels', { method: 'POST', body: JSON.stringify(payload) }),

  updateHotel: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hotels/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  updateHotelBankDetails: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hotels/${encodeURIComponent(id)}/bank-details`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteHotel: (id: string) =>
    request<void>(`/api/hotels/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Room Categories CRUD
  getCategories: (hotelId?: string) =>
    request<any[]>(`/api/hotels/operations/categories${buildHotelQuery(hotelId)}`),

  createCategory: (payload: Record<string, any>) =>
    request<any>('/api/hotels/operations/categories', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCategory: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hotels/operations/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteCategory: (id: string) =>
    request<void>(`/api/hotels/operations/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Physical Hotel Rooms CRUD
  getRooms: (hotelId?: string) =>
    request<any[]>(`/api/hotels/operations/rooms${buildHotelQuery(hotelId)}`),

  createRoom: (payload: Record<string, any>) =>
    request<any>('/api/hotels/operations/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateRoom: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hotels/operations/rooms/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteRoom: (id: string) =>
    request<void>(`/api/hotels/operations/rooms/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Seasonal Tariffs CRUD
  getSeasonalTariffs: (hotelId?: string, categoryId?: string) =>
    request<any[]>(`/api/hotels/operations/tariffs${buildHotelQuery(hotelId, { categoryId })}`),

  createSeasonalTariff: (payload: Record<string, any>) =>
    request<any>('/api/hotels/operations/tariffs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSeasonalTariff: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hotels/operations/tariffs/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteSeasonalTariff: (id: string) =>
    request<void>(`/api/hotels/operations/tariffs/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Housekeeping CRUD
  getHousekeepingTasks: (hotelId?: string, filters: Record<string, string> = {}) =>
    request<any[]>(`/api/hotels/operations/housekeeping${buildHotelQuery(hotelId, filters)}`),

  createHousekeepingTask: (payload: Record<string, any>) =>
    request<any>('/api/hotels/operations/housekeeping', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateHousekeepingTask: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hotels/operations/housekeeping/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteHousekeepingTask: (id: string) =>
    request<void>(`/api/hotels/operations/housekeeping/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Maintenance CRUD
  getMaintenanceRequests: (hotelId?: string) =>
    request<any[]>(`/api/hotels/operations/maintenance${buildHotelQuery(hotelId)}`),

  createMaintenanceRequest: (payload: Record<string, any>) =>
    request<any>('/api/hotels/operations/maintenance', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateMaintenanceRequest: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hotels/operations/maintenance/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteMaintenanceRequest: (id: string) =>
    request<void>(`/api/hotels/operations/maintenance/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Winter Operations CRUD
  getWinterOpsStatus: (hotelId?: string) =>
    request<any | null>(`/api/hotels/operations/winter-ops${buildHotelQuery(hotelId)}`),

  getWinterOpsLogs: (hotelId?: string) =>
    request<any[]>(`/api/hotels/operations/winter-ops/logs${buildHotelQuery(hotelId)}`),

  logWinterOpsStatus: (payload: Record<string, any>) =>
    request<any>('/api/hotels/operations/winter-ops', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateWinterOpsLog: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hotels/operations/winter-ops/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteWinterOpsLog: (id: string) =>
    request<void>(`/api/hotels/operations/winter-ops/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Settlements & Commissions CRUD
  getSettlementLedger: (hotelId?: string) =>
    request<any>(`/api/hotels/operations/settlements/ledger${buildHotelQuery(hotelId)}`),

  getSettlements: (hotelId?: string) =>
    request<any[]>(`/api/hotels/operations/settlements${buildHotelQuery(hotelId)}`),

  createSettlement: (payload: Record<string, any>) =>
    request<any>('/api/hotels/operations/settlements', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateSettlement: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hotels/operations/settlements/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteSettlement: (id: string) =>
    request<void>(`/api/hotels/operations/settlements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Reservations & Reception Lifecycle
  getReservations: (filters: Record<string, string | undefined> = {}) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v && v !== 'ALL') params.set(k, v);
    }
    const qs = params.toString();
    return request<any[]>(`/api/hospitality/reservations${qs ? `?${qs}` : ''}`);
  },

  getReservationById: (id: string) =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}`),

  createReservation: (payload: Record<string, any>) =>
    request<any>('/api/hospitality/reservations', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateReservation: (id: string, payload: Record<string, any>) =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}`, {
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
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}/confirm`, {
      method: 'POST',
      body: JSON.stringify(typeof payload === 'string' ? { bookingReference: payload } : payload || {}),
    }),

  sendReservationQuote: (id: string, channel: 'email' | 'whatsapp' = 'email') =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}/send`, {
      method: 'POST',
      body: JSON.stringify({ channel }),
    }),

  sendReceptionEmail: (id: string, recipientEmail?: string) =>
    request<{ success: boolean; message: string; simulated?: boolean; alreadySent?: boolean; reservation?: any; publicUrl?: string }>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/send-reception-email`,
      {
        method: 'POST',
        body: JSON.stringify({ recipientEmail }),
      }
    ),

  resendReservationEmail: (id: string, emailType: string, recipientEmail?: string) =>
    request<{ success: boolean; message: string; simulated?: boolean; result?: { alreadySent?: boolean } }>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/resend-email`,
      {
        method: 'POST',
        body: JSON.stringify({ emailType, recipientEmail }),
      }
    ),

  getReservationEmailLogs: (id: string) =>
    request<any[]>(`/api/hospitality/reservations/${encodeURIComponent(id)}/email-logs`),

  releaseInterruptedEmail: (id: string, dispatchId: string, attempts: number) =>
    request<{ success: boolean }>(`/api/hospitality/reservations/${encodeURIComponent(id)}/email-logs/${encodeURIComponent(dispatchId)}/release`, {
      method: 'POST',
      body: JSON.stringify({ attempts, confirmedNotSent: true }),
    }),

  dispatchGuestVoucher: (id: string, payload: { recipientEmail?: string; customNotes?: string }) =>
    request<{ success: boolean; message: string; simulated?: boolean; dispatchResult?: { alreadySent?: boolean }; reservation?: any }>(
      `/api/hospitality/reservations/${encodeURIComponent(id)}/dispatch-guest-voucher`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  checkInGuest: (id: string, payload: { assignedRoomNumber?: string; assignedRoomNumbers?: string[]; guestIdType?: string; guestIdNumber?: string }) =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}/check-in`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  checkOutGuest: (id: string) =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}/check-out`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  assignRoom: (id: string, roomNumber: string) =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}/assign-room`, {
      method: 'POST',
      body: JSON.stringify({ roomNumber }),
    }),

  acceptAlternative: (id: string) =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}/accept-alternative`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  regenerateToken: (id: string, extendHours = 48) =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}/regenerate-token`, {
      method: 'POST',
      body: JSON.stringify({ extendHours }),
    }),

  overrideReservationStatus: (
    id: string,
    payload: { newStatus?: string; newLifecycleStatus?: string; newConfirmationStage?: string; reason: string }
  ) =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}/override-status`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteReservation: (id: string) =>
    request<any>(`/api/hospitality/reservations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  // Public Reception Portal (Unauthenticated Partner Link via Secure Token)
  getPublicReservation: (tokenOrId: string) =>
    requestPublic<any>(`/api/hospitality/public/${encodeURIComponent(tokenOrId)}`),

  publicConfirmAvailability: (tokenOrId: string, payload: { receptionistName?: string; notes?: string } = {}) =>
    requestPublic<any>(`/api/hospitality/public/${encodeURIComponent(tokenOrId)}/confirm-availability`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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
    requestPublic<any>(`/api/hospitality/public/${encodeURIComponent(tokenOrId)}/confirm-booking`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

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
    requestPublic<any>(`/api/hospitality/public/${encodeURIComponent(tokenOrId)}/propose-alternative`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  publicRejectReservation: (tokenOrId: string, payload: { reason?: string; respondedBy?: string } = {}) =>
    requestPublic<any>(`/api/hospitality/public/${encodeURIComponent(tokenOrId)}/reject`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  publicRequestClarification: (tokenOrId: string, payload: { question: string; respondedBy?: string }) =>
    requestPublic<any>(`/api/hospitality/public/${encodeURIComponent(tokenOrId)}/clarification`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // AI Agent & Reply Parsing
  getAiAgentLogs: (reservationId?: string) =>
    request<any[]>(`/api/hospitality/ai/agent-logs${reservationId ? `?reservationId=${encodeURIComponent(reservationId)}` : ''}`),

  parseInboundAiReply: (payload: { reservationId?: string; fromEmail?: string; subject?: string; rawBody: string }) =>
    request<any>('/api/hospitality/ai/parse-reply', {
      method: 'POST',
      body: JSON.stringify({ reservationId: payload.reservationId, fromEmail: payload.fromEmail, rawText: payload.rawBody }),
    }),

  triggerSmartFollowUp: (reservationId: string) =>
    request<any>(`/api/hospitality/ai/smart-followup/${encodeURIComponent(reservationId)}`, {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  // Employee Attendance & Live Presence
  getMyAttendance: () => request<any>('/api/attendance/my'),

  clockIn: (assignedDesk?: string) =>
    request<any>('/api/attendance/clock-in', {
      method: 'POST',
      body: JSON.stringify({ assignedDesk }),
    }),

  recordAttendancePulse: () =>
    request<any>('/api/attendance/pulse', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  toggleAttendanceBreak: () =>
    request<any>('/api/attendance/break', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  clockOut: () =>
    request<any>('/api/attendance/clock-out', {
      method: 'POST',
      body: JSON.stringify({}),
    }),

  getLivePresence: () => request<any>('/api/attendance/live-presence'),

  getAttendanceReports: (params: { startDate?: string; endDate?: string; role?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.startDate) qs.set('startDate', params.startDate);
    if (params.endDate) qs.set('endDate', params.endDate);
    if (params.role && params.role !== 'ALL') qs.set('role', params.role);
    const query = qs.toString();
    return request<any[]>(`/api/attendance/reports${query ? `?${query}` : ''}`);
  },
};

export default hospitalityApi;
