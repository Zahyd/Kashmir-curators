export interface CouponRecordLike {
  id: string;
  code: string;
  title: string;
  discountType: string;
  discountValue: unknown;
  maxDiscountInr?: unknown;
  minOrderInr?: unknown;
  applicableCategoriesJson?: unknown;
  firstBookingOnly?: boolean;
  usageLimit?: number | null;
  perUserLimit?: number;
  usedCount?: number;
  validFrom?: Date | string | null;
  validUntil?: Date | string | null;
  isActive?: boolean;
}

export interface CouponEvaluationResult {
  valid: boolean;
  reason?: string;
  code: string;
  title?: string;
  discountInr: number;
  finalSubtotalInr: number;
}

export function normalizeCouponCode(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '');
}

/**
 * Pure coupon evaluator using integer paise arithmetic.
 */
export function evaluateCouponOffer(input: {
  coupon: CouponRecordLike | null | undefined;
  orderAmountInr: number;
  categories?: string[];
  userPriorRedemptions?: number;
  userConfirmedBookings?: number;
  now?: Date;
}): CouponEvaluationResult {
  const { coupon, orderAmountInr } = input;
  const now = input.now || new Date();
  const orderP = Math.max(0, Math.round(Number(orderAmountInr || 0) * 100));
  const code = coupon ? coupon.code : '';

  if (!coupon) {
    return { valid: false, reason: 'Coupon code not found.', code, discountInr: 0, finalSubtotalInr: orderP / 100 };
  }
  if (coupon.isActive === false) {
    return { valid: false, reason: 'This coupon is currently inactive.', code, discountInr: 0, finalSubtotalInr: orderP / 100 };
  }
  if (coupon.validFrom && new Date(coupon.validFrom).getTime() > now.getTime()) {
    return { valid: false, reason: 'This coupon is not active yet.', code, discountInr: 0, finalSubtotalInr: orderP / 100 };
  }
  if (coupon.validUntil && new Date(coupon.validUntil).getTime() < now.getTime()) {
    return { valid: false, reason: 'This coupon has expired.', code, discountInr: 0, finalSubtotalInr: orderP / 100 };
  }
  if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && Number(coupon.usedCount || 0) >= coupon.usageLimit) {
    return { valid: false, reason: 'This coupon has reached its redemption limit.', code, discountInr: 0, finalSubtotalInr: orderP / 100 };
  }
  if (coupon.perUserLimit && Number(input.userPriorRedemptions || 0) >= coupon.perUserLimit) {
    return { valid: false, reason: 'You have already used this coupon the maximum number of times.', code, discountInr: 0, finalSubtotalInr: orderP / 100 };
  }
  if (coupon.firstBookingOnly && Number(input.userConfirmedBookings || 0) > 0) {
    return { valid: false, reason: 'This coupon is valid only on a traveler’s first booking.', code, discountInr: 0, finalSubtotalInr: orderP / 100 };
  }

  const minOrderP = Math.round(Number(coupon.minOrderInr || 0) * 100);
  if (orderP < minOrderP) {
    return {
      valid: false,
      reason: `Minimum order value of ₹${(minOrderP / 100).toLocaleString('en-IN')} is required.`,
      code,
      discountInr: 0,
      finalSubtotalInr: orderP / 100,
    };
  }

  const allowedCats = Array.isArray(coupon.applicableCategoriesJson)
    ? coupon.applicableCategoriesJson.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean)
    : [];
  if (allowedCats.length > 0 && Array.isArray(input.categories) && input.categories.length > 0) {
    const provided = input.categories.map((c) => String(c || '').trim().toUpperCase());
    if (!provided.some((c) => allowedCats.includes(c))) {
      return {
        valid: false,
        reason: `This coupon applies only to: ${allowedCats.join(', ')}.`,
        code,
        discountInr: 0,
        finalSubtotalInr: orderP / 100,
      };
    }
  }

  const val = Number(coupon.discountValue || 0);
  let discountP =
    coupon.discountType === 'FLAT'
      ? Math.round(val * 100)
      : Math.round(orderP * (Math.max(0, Math.min(100, val)) / 100));

  if (coupon.maxDiscountInr !== null && coupon.maxDiscountInr !== undefined) {
    const capP = Math.round(Number(coupon.maxDiscountInr) * 100);
    if (capP >= 0) discountP = Math.min(discountP, capP);
  }
  discountP = Math.min(Math.max(0, discountP), orderP);

  return {
    valid: true,
    code: coupon.code,
    title: coupon.title,
    discountInr: discountP / 100,
    finalSubtotalInr: (orderP - discountP) / 100,
  };
}
