import { API_BASE_URL } from '@/lib/api';
import { getPrimaryAuthToken, getTeamAuthToken } from '@/lib/authSession';

export interface CouponRecord {
  id: string;
  code: string;
  title: string;
  description?: string | null;
  discountType: 'PERCENTAGE' | 'FLAT';
  discountValue: number | string;
  maxDiscountInr?: number | string | null;
  minOrderInr: number | string;
  applicableCategoriesJson?: string[] | null;
  firstBookingOnly: boolean;
  usageLimit?: number | null;
  perUserLimit: number;
  usedCount: number;
  validFrom?: string | null;
  validUntil?: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface GstBreakdown {
  taxableInr: number;
  discountInr: number;
  cgstInr: number;
  sgstInr: number;
  igstInr: number;
  totalGstInr: number;
  grandTotalInr: number;
  taxRatePct: number;
  isIntraState: boolean;
}

export interface CartItemHydrated {
  id: string;
  itemType: 'HOTEL' | 'CAB' | 'PACKAGE' | 'ACTIVITY';
  itemId: string;
  title: string;
  location?: string | null;
  imageUrl?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  nights: number;
  quantity: number;
  guests: number;
  unitPriceInr: number;
  lineTotalInr: number;
  sacCode: string;
  available: boolean;
}

export interface CartSummary {
  id: string | null;
  couponCode: string | null;
  currency: string;
  items: CartItemHydrated[];
  subtotalInr: number;
  discountInr: number;
  couponStatus: {
    valid: boolean;
    code: string;
    title?: string;
    discountInr: number;
    reason?: string;
  } | null;
  tax: GstBreakdown;
}

export interface InvoiceRecord {
  id: string;
  invoiceNumber: string;
  kind: 'TAX_INVOICE' | 'CREDIT_NOTE';
  financialYear: string;
  sequenceNo: number;
  bookingId?: string | null;
  parentInvoiceId?: string | null;
  customerName: string;
  customerEmail?: string | null;
  customerState?: string | null;
  customerGstin?: string | null;
  sacCode: string;
  taxableInr: number | string;
  discountInr: number | string;
  cgstInr: number | string;
  sgstInr: number | string;
  igstInr: number | string;
  totalGstInr: number | string;
  grandTotalInr: number | string;
  taxRatePct: number | string;
  status: string;
  issuedAt: string;
}

export interface CancellationPreview {
  bookingId: string;
  status: string;
  serviceStartAt: string;
  hoursUntilStart: number;
  daysUntilStart: number;
  appliedSlab: { minHoursBefore: number; refundPct: number; label: string };
  totalAmountInr: number;
  refundPct: number;
  refundAmountInr: number;
  cancellationFeeInr: number;
  slabs: Array<{ minHoursBefore: number; refundPct: number; label: string }>;
}

function authHeaders(): Record<string, string> {
  const token = getPrimaryAuthToken() || getTeamAuthToken() || '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function adminAuthHeaders(): Record<string, string> {
  const token = getTeamAuthToken() || getPrimaryAuthToken() || '';
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function reqJson<T>(path: string, init: RequestInit = {}, useAdmin = false): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      ...(useAdmin ? adminAuthHeaders() : authHeaders()),
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const commerceApi = {
  // Cart
  getCart: (state?: string) =>
    reqJson<CartSummary>(`/commerce/cart${state ? `?state=${encodeURIComponent(state)}` : ''}`),
  addCartItem: (payload: {
    itemType: 'HOTEL' | 'CAB' | 'PACKAGE' | 'ACTIVITY';
    itemId: string;
    quantity?: number;
    guests?: number;
    checkIn?: string;
    checkOut?: string;
  }) => reqJson<CartSummary>('/commerce/cart/items', { method: 'POST', body: JSON.stringify(payload) }),
  updateCartItem: (id: string, patch: { quantity?: number; guests?: number; checkIn?: string; checkOut?: string }) =>
    reqJson<CartSummary>(`/commerce/cart/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  removeCartItem: (id: string) =>
    reqJson<CartSummary>(`/commerce/cart/items/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  applyCoupon: (code: string | null) =>
    reqJson<CartSummary>('/commerce/cart/coupon', { method: 'POST', body: JSON.stringify({ code }) }),
  checkoutCart: (payload: { customerState: string; customerGstin?: string }) =>
    reqJson<{ booking: { id: string; totalAmount: number; status: string }; tax: GstBreakdown }>(
      '/commerce/cart/checkout',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // Admin Coupons
  listCoupons: () => reqJson<CouponRecord[]>('/commerce/coupons', {}, true),
  createCoupon: (payload: Record<string, unknown>) =>
    reqJson<CouponRecord>('/commerce/coupons', { method: 'POST', body: JSON.stringify(payload) }, true),
  updateCoupon: (id: string, payload: Record<string, unknown>) =>
    reqJson<CouponRecord>(`/commerce/coupons/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(payload) }, true),
  deleteCoupon: (id: string) =>
    reqJson<{ success: boolean }>(`/commerce/coupons/${encodeURIComponent(id)}`, { method: 'DELETE' }, true),

  // GST Invoices & Credit Notes
  listMyInvoices: () => reqJson<InvoiceRecord[]>('/commerce/invoices/my'),
  listInvoicesAdmin: () => reqJson<InvoiceRecord[]>('/commerce/invoices', {}, true),
  issueBookingInvoice: (bookingId: string, payload: { customerState?: string; customerGstin?: string } = {}) =>
    reqJson<InvoiceRecord>(`/commerce/invoices/booking/${encodeURIComponent(bookingId)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  issueCreditNote: (invoiceId: string, payload: { refundAmountInr: number; reason?: string }) =>
    reqJson<InvoiceRecord>(`/commerce/invoices/${encodeURIComponent(invoiceId)}/credit-note`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, true),
  fetchInvoiceHtml: async (invoiceId: string, useAdmin = false) => {
    const res = await fetch(`${API_BASE_URL}/commerce/invoices/${encodeURIComponent(invoiceId)}/html`, {
      headers: useAdmin ? adminAuthHeaders() : authHeaders(),
    });
    if (!res.ok) throw new Error('Failed to load printable invoice.');
    return res.text();
  },

  // Tiered Cancellation Preview
  previewCancellation: (bookingId: string) =>
    reqJson<CancellationPreview>(`/commerce/bookings/${encodeURIComponent(bookingId)}/cancellation-preview`),
};
