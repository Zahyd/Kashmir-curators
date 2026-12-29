import { API_BASE_URL } from '@/lib/api';
import { getAgentToken, getPrimaryAuthToken } from '@/lib/authSession';
import { getHospitalityHeaders } from '@/modules/hospitality/utils/hospitalityAuth';
import type {
  InventoryAllotmentRecord,
  InventoryEntityType,
  SaveAllotmentPayload,
} from './types';

export class InventoryApiError extends Error {
  status: number;
  code?: string;
  details?: Record<string, unknown>;

  constructor(message: string, status: number, code?: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'InventoryApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  get isConflict(): boolean {
    return this.status === 409 || this.code === 'INVENTORY_CONFLICT';
  }

  get isForbidden(): boolean {
    return this.status === 403 || this.code === 'INVENTORY_FORBIDDEN';
  }
}

export type InventoryAuthContext = 'hospitality' | 'vendor' | 'agent' | 'auto';

function buildHeaders(context: InventoryAuthContext, explicitToken?: string | null): Record<string, string> {
  if (explicitToken) {
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${explicitToken}`,
    };
  }
  if (context === 'hospitality') {
    return {
      'Content-Type': 'application/json',
      ...getHospitalityHeaders(),
    };
  }
  if (context === 'agent') {
    const token = getAgentToken();
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  }
  const primary = getPrimaryAuthToken();
  return {
    'Content-Type': 'application/json',
    ...(primary ? { Authorization: `Bearer ${primary}` } : {}),
  };
}

async function inventoryRequest<T>(
  path: string,
  options: RequestInit & { authContext?: InventoryAuthContext; token?: string | null } = {}
): Promise<T> {
  const { authContext = 'auto', token, ...fetchOpts } = options;
  const url = `${API_BASE_URL.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
  const headers: Record<string, string> = {
    ...buildHeaders(authContext, token),
    ...((fetchOpts.headers as Record<string, string>) || {}),
  };

  const res = await fetch(url, {
    ...fetchOpts,
    headers,
    cache: 'no-store',
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!res.ok) {
    const body = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>;
    const msg =
      (typeof body.error === 'string' && body.error) ||
      (typeof body.message === 'string' && body.message) ||
      `Inventory request failed (${res.status})`;
    const code = typeof body.code === 'string' ? body.code : undefined;
    const details =
      body.details && typeof body.details === 'object'
        ? (body.details as Record<string, unknown>)
        : undefined;
    throw new InventoryApiError(msg, res.status, code, details);
  }

  return parsed as T;
}

export const inventoryApi = {
  getAllotments: (
    params: {
      entityType?: InventoryEntityType | string;
      itemId?: string;
      /** Inclusive yyyy-MM-dd */
      startDate?: string;
      /** Exclusive yyyy-MM-dd (matches backend `lt` range filter) */
      endDate?: string;
    } = {},
    authContext: InventoryAuthContext = 'auto',
    token?: string | null
  ) => {
    const qs = new URLSearchParams();
    if (params.entityType) qs.set('entityType', String(params.entityType).toUpperCase());
    if (params.itemId && params.itemId !== 'ALL') qs.set('itemId', params.itemId);
    if (params.startDate) qs.set('startDate', params.startDate);
    if (params.endDate) qs.set('endDate', params.endDate);
    const query = qs.toString();
    return inventoryRequest<InventoryAllotmentRecord[]>(
      `/vendors/allotments${query ? `?${query}` : ''}`,
      { authContext, token }
    );
  },

  saveAllotments: (
    payload: SaveAllotmentPayload,
    authContext: InventoryAuthContext = 'auto',
    token?: string | null
  ) =>
    inventoryRequest<{ success: boolean; allotments: InventoryAllotmentRecord[] }>(
      '/vendors/allotments',
      {
        method: 'POST',
        body: JSON.stringify({
          entityType: payload.entityType,
          itemId: payload.itemId,
          roomCategory: payload.roomCategory || undefined,
          startDate: payload.startDate,
          endDate: payload.endDate,
          totalUnits: payload.totalUnits,
          netRate: payload.netRate ?? undefined,
          retailRate: payload.retailRate ?? undefined,
          minOccupancy: payload.minOccupancy ?? undefined,
          maxOccupancy: payload.maxOccupancy ?? undefined,
          slotStart: payload.slotStart || undefined,
          slotEnd: payload.slotEnd || undefined,
          isBlocked: payload.isBlocked,
        }),
        authContext,
        token,
      }
    ),

  checkAvailability: (
    payload: {
      entityType: string;
      itemId: string;
      roomCategory?: string;
      slotStart?: string;
      startDate: string;
      endDate?: string;
      quantityHeld?: number;
      partySize?: number;
      expectedVersion?: string;
    },
    authContext: InventoryAuthContext = 'auto',
    token?: string | null
  ) =>
    inventoryRequest<import('./types').InventoryAvailabilityView>('/inventory/availability', {
      method: 'POST',
      body: JSON.stringify(payload),
      authContext,
      token,
    }),

  createIdempotentHold: (
    payload: {
      entityType: string;
      itemId: string;
      roomCategory?: string;
      slotStart?: string;
      startDate: string;
      endDate?: string;
      quantityHeld?: number;
      partySize?: number;
      ttlMinutes?: number;
      expectedVersion?: string;
    },
    idempotencyKey: string,
    token?: string | null
  ) =>
    inventoryRequest<{ hold: Record<string, unknown> }>('/inventory/holds', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(payload),
      authContext: 'agent',
      token,
    }),

  releaseInventoryHold: (holdCode: string, token?: string | null) =>
    inventoryRequest<{ hold: Record<string, unknown> }>(
      `/inventory/holds/${encodeURIComponent(holdCode)}`,
      { method: 'DELETE', authContext: 'agent', token }
    ),

  syncEvents: (
    params: { after?: string; limit?: number } = {},
    authContext: InventoryAuthContext = 'auto',
    token?: string | null
  ) => {
    const qs = new URLSearchParams();
    if (params.after !== undefined) qs.set('after', params.after);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    const query = qs.toString();
    return inventoryRequest<import('./types').InventorySyncBatch>(
      `/inventory/events${query ? `?${query}` : ''}`,
      { authContext, token }
    );
  },
};
