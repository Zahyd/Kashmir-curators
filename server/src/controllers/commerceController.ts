import { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { canAccessTenantRecord, resolveWriteTenantId } from '../lib/tenant';
import {
  computeGstBreakdown,
  DEFAULT_SUPPLIER_STATE,
  formatInvoiceNumber,
  getIndianFinancialYear,
  isValidGstin,
  renderInvoiceHtml,
  resolveSacCode,
  type InvoiceLineItem,
} from '../services/commerce/gstInvoiceService';
import { computeCancellationQuote } from '../services/commerce/cancellationPolicyService';
import { evaluateCouponOffer, normalizeCouponCode } from '../services/commerce/couponService';

const couponBodySchema = z.object({
  code: z.string().trim().min(2).max(40),
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(400).optional().nullable(),
  discountType: z.enum(['PERCENTAGE', 'FLAT']),
  discountValue: z.coerce.number().finite().positive().max(1_000_000),
  maxDiscountInr: z.coerce.number().finite().min(0).max(1_000_000).optional().nullable(),
  minOrderInr: z.coerce.number().finite().min(0).max(10_000_000).optional().default(0),
  applicableCategories: z.array(z.enum(['HOTEL', 'CAB', 'PACKAGE', 'ACTIVITY'])).optional().nullable(),
  firstBookingOnly: z.boolean().optional().default(false),
  usageLimit: z.coerce.number().int().min(1).max(1_000_000).optional().nullable(),
  perUserLimit: z.coerce.number().int().min(1).max(1000).optional().default(1),
  validFrom: z.string().optional().nullable(),
  validUntil: z.string().optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

const cartItemAddSchema = z.object({
  itemType: z.enum(['HOTEL', 'CAB', 'PACKAGE', 'ACTIVITY']),
  itemId: z.string().trim().min(1).max(160),
  quantity: z.coerce.number().int().min(1).max(50).optional().default(1),
  guests: z.coerce.number().int().min(1).max(200).optional().default(2),
  checkIn: z.string().optional().nullable(),
  checkOut: z.string().optional().nullable(),
});

const cartItemPatchSchema = z.object({
  quantity: z.coerce.number().int().min(1).max(50).optional(),
  guests: z.coerce.number().int().min(1).max(200).optional(),
  checkIn: z.string().optional().nullable(),
  checkOut: z.string().optional().nullable(),
});

function parseOptionalDate(raw?: string | null): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function computeNightCount(checkIn?: Date | null, checkOut?: Date | null): number {
  if (!checkIn || !checkOut) return 1;
  const diffDays = Math.round((checkOut.getTime() - checkIn.getTime()) / (24 * 60 * 60 * 1000));
  return Math.max(1, Math.min(60, diffDays));
}

async function resolveAuthoritativeCatalogItem(itemType: string, itemId: string) {
  const p = prisma as any;
  if (itemType === 'HOTEL') {
    const h = await p.hotel.findUnique({ where: { id: itemId } });
    if (!h) return null;
    return {
      title: String(h.name),
      location: String(h.location || ''),
      imageUrl: h.image ? String(h.image) : null,
      unitPriceInr: Math.max(0, Number(h.pricePerNight || 0)),
      taxRatePct: Number(h.taxRatePct ?? 12),
      organizationId: h.organizationId || null,
      sacCode: resolveSacCode('HOTEL'),
      multipliesByNights: true,
    };
  }
  if (itemType === 'CAB') {
    const c = await p.cab.findUnique({ where: { id: itemId } });
    if (!c) return null;
    return {
      title: String(c.name),
      location: 'Kashmir Valley',
      imageUrl: c.image ? String(c.image) : null,
      unitPriceInr: Math.max(0, Number(c.basePrice || 0)),
      taxRatePct: 5,
      organizationId: c.organizationId || null,
      sacCode: resolveSacCode('CAB'),
      multipliesByNights: true,
    };
  }
  if (itemType === 'PACKAGE') {
    const pkg = await p.package.findUnique({ where: { id: itemId } });
    if (!pkg) return null;
    return {
      title: String(pkg.name),
      location: String(pkg.destination || 'Kashmir'),
      imageUrl: pkg.image ? String(pkg.image) : null,
      unitPriceInr: Math.max(0, Number(pkg.price || 0)),
      taxRatePct: Number(pkg.taxRatePct ?? 5),
      organizationId: pkg.organizationId || null,
      sacCode: resolveSacCode('PACKAGE'),
      multipliesByNights: false,
    };
  }
  if (itemType === 'ACTIVITY') {
    const v = await p.vendorListing.findUnique({ where: { id: itemId } });
    if (!v) return null;
    let firstImage: string | null = v.image ? String(v.image) : null;
    if (!firstImage && v.images) {
      try {
        const parsed = typeof v.images === 'string' ? JSON.parse(v.images) : v.images;
        if (Array.isArray(parsed) && typeof parsed[0] === 'string' && parsed[0].trim()) {
          firstImage = parsed[0].trim();
        }
      } catch {
        firstImage = null;
      }
    }
    return {
      title: String(v.title || v.name || 'Kashmir Experience'),
      location: String(v.location || 'Kashmir'),
      imageUrl: firstImage,
      unitPriceInr: Math.max(0, Number(v.pricePerUnit || v.basePrice || v.price || 0)),
      taxRatePct: 5,
      organizationId: v.organizationId || null,
      sacCode: resolveSacCode('ACTIVITY'),
      multipliesByNights: false,
    };
  }
  return null;
}

async function hydrateCartSummary(
  db: any,
  userId: string,
  billingState?: string | null
) {
  const cart = await db.cart.findUnique({
    where: { userId },
    include: { items: { orderBy: { createdAt: 'asc' } } },
  });

  if (!cart) {
    return {
      id: null,
      couponCode: null,
      currency: 'INR',
      items: [],
      subtotalInr: 0,
      discountInr: 0,
      couponStatus: null,
      tax: computeGstBreakdown({ subtotalInr: 0, discountInr: 0, taxRatePct: 5, customerState: billingState }),
    };
  }

  const hydratedItems: Array<Record<string, unknown>> = [];
  let subtotalP = 0;
  const categories = new Set<string>();
  let weightedTaxP = 0;

  for (const item of cart.items || []) {
    const catalog = await resolveAuthoritativeCatalogItem(item.itemType, item.itemId);
    const nights = catalog?.multipliesByNights ? computeNightCount(item.checkIn, item.checkOut) : 1;
    const unitPriceInr = catalog ? catalog.unitPriceInr : 0;
    const lineTotalP = Math.round(unitPriceInr * item.quantity * nights * 100);
    subtotalP += lineTotalP;
    const itemTaxRate = catalog?.taxRatePct ?? 5;
    weightedTaxP += Math.round(lineTotalP * (itemTaxRate / 100));
    categories.add(item.itemType);
    hydratedItems.push({
      id: item.id,
      itemType: item.itemType,
      itemId: item.itemId,
      title: catalog?.title || item.title,
      location: catalog?.location || item.location,
      imageUrl: catalog?.imageUrl || item.imageUrl,
      checkIn: item.checkIn,
      checkOut: item.checkOut,
      nights,
      quantity: item.quantity,
      guests: item.guests,
      unitPriceInr,
      lineTotalInr: lineTotalP / 100,
      sacCode: catalog?.sacCode || resolveSacCode(item.itemType),
      available: Boolean(catalog),
    });
  }

  const subtotalInr = subtotalP / 100;
  let couponStatus: { valid: boolean; code: string; title?: string; discountInr: number; reason?: string } | null = null;
  let discountInr = 0;

  if (cart.couponCode) {
    const coupon = await db.coupon.findUnique({ where: { code: normalizeCouponCode(cart.couponCode) } });
    const [priorRedemptions, confirmedBookings] = await Promise.all([
      coupon
        ? db.couponRedemption.count({ where: { couponId: coupon.id, userId, status: { in: ['RESERVED', 'REDEEMED'] } } })
        : 0,
      db.booking.count({ where: { userId, status: 'confirmed' } }),
    ]);
    const evalRes = evaluateCouponOffer({
      coupon,
      orderAmountInr: subtotalInr,
      categories: Array.from(categories),
      userPriorRedemptions: priorRedemptions,
      userConfirmedBookings: confirmedBookings,
    });
    couponStatus = evalRes;
    if (evalRes.valid) discountInr = evalRes.discountInr;
  }

  const effectiveTaxRatePct =
    subtotalP > 0 ? Math.round((weightedTaxP / subtotalP) * 10000) / 100 : 5;
  const tax = computeGstBreakdown({
    subtotalInr,
    discountInr,
    taxRatePct: effectiveTaxRatePct,
    customerState: billingState || DEFAULT_SUPPLIER_STATE,
    supplierState: DEFAULT_SUPPLIER_STATE,
  });

  return {
    id: cart.id,
    couponCode: cart.couponCode,
    currency: cart.currency || 'INR',
    items: hydratedItems,
    subtotalInr,
    discountInr,
    couponStatus,
    tax,
  };
}

// ============================================================================
// COUPONS (Admin CRUD + Public/Authenticated Validation)
// ============================================================================

export const listCoupons = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const rows = await p.coupon.findMany({
      orderBy: { createdAt: 'desc' },
    });
    const scoped = rows.filter((c: any) => !c.organizationId || canAccessTenantRecord(req as any, c.organizationId));
    return res.json(scoped);
  } catch (err: any) {
    console.error('[Commerce listCoupons]', err?.message);
    return res.status(500).json({ error: 'Failed to load coupons.' });
  }
};

export const createCoupon = async (req: Request, res: Response) => {
  const parsed = couponBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid coupon details.', details: parsed.error.flatten() });
  }
  const code = normalizeCouponCode(parsed.data.code);
  if (code.length < 2) {
    return res.status(400).json({ error: 'Coupon code must contain alphanumeric characters.' });
  }
  if (parsed.data.discountType === 'PERCENTAGE' && parsed.data.discountValue > 100) {
    return res.status(400).json({ error: 'Percentage discount cannot exceed 100%.' });
  }

  try {
    const p = prisma as any;
    const created = await p.coupon.create({
      data: {
        organizationId: resolveWriteTenantId(req as any),
        code,
        title: parsed.data.title,
        description: parsed.data.description || null,
        discountType: parsed.data.discountType,
        discountValue: parsed.data.discountValue,
        maxDiscountInr: parsed.data.maxDiscountInr ?? null,
        minOrderInr: parsed.data.minOrderInr ?? 0,
        applicableCategoriesJson: parsed.data.applicableCategories || null,
        firstBookingOnly: parsed.data.firstBookingOnly ?? false,
        usageLimit: parsed.data.usageLimit ?? null,
        perUserLimit: parsed.data.perUserLimit ?? 1,
        usedCount: 0,
        validFrom: parseOptionalDate(parsed.data.validFrom),
        validUntil: parseOptionalDate(parsed.data.validUntil),
        isActive: parsed.data.isActive ?? true,
      },
    });
    return res.status(201).json(created);
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return res.status(409).json({ error: `Coupon code ${code} already exists.` });
    }
    console.error('[Commerce createCoupon]', err?.message);
    return res.status(500).json({ error: 'Failed to create coupon.' });
  }
};

export const updateCoupon = async (req: Request, res: Response) => {
  const parsed = couponBodySchema.partial().safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid coupon update.', details: parsed.error.flatten() });
  }
  try {
    const p = prisma as any;
    const existing = await p.coupon.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Coupon not found.' });
    if (existing.organizationId && !canAccessTenantRecord(req as any, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    const updated = await p.coupon.update({
      where: { id: existing.id },
      data: {
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.description !== undefined ? { description: parsed.data.description || null } : {}),
        ...(parsed.data.discountType !== undefined ? { discountType: parsed.data.discountType } : {}),
        ...(parsed.data.discountValue !== undefined ? { discountValue: parsed.data.discountValue } : {}),
        ...(parsed.data.maxDiscountInr !== undefined ? { maxDiscountInr: parsed.data.maxDiscountInr } : {}),
        ...(parsed.data.minOrderInr !== undefined ? { minOrderInr: parsed.data.minOrderInr } : {}),
        ...(parsed.data.applicableCategories !== undefined ? { applicableCategoriesJson: parsed.data.applicableCategories } : {}),
        ...(parsed.data.firstBookingOnly !== undefined ? { firstBookingOnly: parsed.data.firstBookingOnly } : {}),
        ...(parsed.data.usageLimit !== undefined ? { usageLimit: parsed.data.usageLimit } : {}),
        ...(parsed.data.perUserLimit !== undefined ? { perUserLimit: parsed.data.perUserLimit } : {}),
        ...(parsed.data.validFrom !== undefined ? { validFrom: parseOptionalDate(parsed.data.validFrom) } : {}),
        ...(parsed.data.validUntil !== undefined ? { validUntil: parseOptionalDate(parsed.data.validUntil) } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      },
    });
    return res.json(updated);
  } catch (err: any) {
    console.error('[Commerce updateCoupon]', err?.message);
    return res.status(500).json({ error: 'Failed to update coupon.' });
  }
};

export const deleteCoupon = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const existing = await p.coupon.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Coupon not found.' });
    if (existing.organizationId && !canAccessTenantRecord(req as any, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    await p.coupon.delete({ where: { id: existing.id } });
    return res.json({ success: true });
  } catch (err: any) {
    console.error('[Commerce deleteCoupon]', err?.message);
    return res.status(500).json({ error: 'Failed to delete coupon.' });
  }
};

export const validateCoupon = async (req: Request, res: Response) => {
  const code = normalizeCouponCode(req.body?.code);
  const amount = Number(req.body?.orderAmountInr || 0);
  const categories = Array.isArray(req.body?.categories) ? req.body.categories : [];
  if (!code) return res.status(400).json({ error: 'Coupon code is required.' });

  try {
    const p = prisma as any;
    const coupon = await p.coupon.findUnique({ where: { code } });
    const userId = (req as any).user?.id ? String((req as any).user.id) : null;
    const [priorRedemptions, confirmedBookings] = userId && coupon
      ? await Promise.all([
          p.couponRedemption.count({ where: { couponId: coupon.id, userId, status: { in: ['RESERVED', 'REDEEMED'] } } }),
          prisma.booking.count({ where: { userId, status: 'confirmed' } }),
        ])
      : [0, 0];

    const result = evaluateCouponOffer({
      coupon,
      orderAmountInr: amount,
      categories,
      userPriorRedemptions: priorRedemptions,
      userConfirmedBookings: confirmedBookings,
    });
    return res.status(result.valid ? 200 : 400).json(result);
  } catch (err: any) {
    console.error('[Commerce validateCoupon]', err?.message);
    return res.status(500).json({ error: 'Failed to validate coupon.' });
  }
};

// ============================================================================
// UNIFIED CART & ATOMIC CHECKOUT
// ============================================================================

export const getCart = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const state = typeof req.query?.state === 'string' ? req.query.state : undefined;
    const summary = await hydrateCartSummary(prisma as any, userId, state);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(summary);
  } catch (err: any) {
    console.error('[Commerce getCart]', err?.message);
    return res.status(500).json({ error: 'Failed to load cart.' });
  }
};

export const addCartItem = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  const parsed = cartItemAddSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid cart item.', details: parsed.error.flatten() });
  }

  try {
    const catalog = await resolveAuthoritativeCatalogItem(parsed.data.itemType, parsed.data.itemId);
    if (!catalog) {
      return res.status(404).json({ error: 'Catalog item not found.' });
    }
    const p = prisma as any;
    let cart = await p.cart.findUnique({ where: { userId } });
    if (!cart) {
      cart = await p.cart.create({
        data: { userId, organizationId: catalog.organizationId || resolveWriteTenantId(req as any) },
      });
    }
    const checkIn = parseOptionalDate(parsed.data.checkIn);
    const checkOut = parseOptionalDate(parsed.data.checkOut);
    await p.cartItem.create({
      data: {
        cartId: cart.id,
        itemType: parsed.data.itemType,
        itemId: parsed.data.itemId,
        title: catalog.title,
        location: catalog.location,
        imageUrl: catalog.imageUrl,
        checkIn,
        checkOut,
        quantity: parsed.data.quantity,
        guests: parsed.data.guests,
      },
    });
    const summary = await hydrateCartSummary(p, userId);
    return res.status(201).json(summary);
  } catch (err: any) {
    console.error('[Commerce addCartItem]', err?.message);
    return res.status(500).json({ error: 'Failed to add item to cart.' });
  }
};

export const updateCartItem = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  const parsed = cartItemPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: 'Invalid cart update.', details: parsed.error.flatten() });
  }

  try {
    const p = prisma as any;
    const item = await p.cartItem.findUnique({
      where: { id: req.params.id },
      include: { cart: { select: { userId: true } } },
    });
    if (!item || item.cart?.userId !== userId) {
      return res.status(404).json({ error: 'Cart item not found.' });
    }
    await p.cartItem.update({
      where: { id: item.id },
      data: {
        ...(parsed.data.quantity !== undefined ? { quantity: parsed.data.quantity } : {}),
        ...(parsed.data.guests !== undefined ? { guests: parsed.data.guests } : {}),
        ...(parsed.data.checkIn !== undefined ? { checkIn: parseOptionalDate(parsed.data.checkIn) } : {}),
        ...(parsed.data.checkOut !== undefined ? { checkOut: parseOptionalDate(parsed.data.checkOut) } : {}),
      },
    });
    return res.json(await hydrateCartSummary(p, userId));
  } catch (err: any) {
    console.error('[Commerce updateCartItem]', err?.message);
    return res.status(500).json({ error: 'Failed to update cart item.' });
  }
};

export const removeCartItem = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const p = prisma as any;
    const item = await p.cartItem.findUnique({
      where: { id: req.params.id },
      include: { cart: { select: { userId: true } } },
    });
    if (!item || item.cart?.userId !== userId) {
      return res.status(404).json({ error: 'Cart item not found.' });
    }
    await p.cartItem.delete({ where: { id: item.id } });
    return res.json(await hydrateCartSummary(p, userId));
  } catch (err: any) {
    console.error('[Commerce removeCartItem]', err?.message);
    return res.status(500).json({ error: 'Failed to remove cart item.' });
  }
};

export const applyCartCoupon = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  const rawCode = req.body?.code;

  try {
    const p = prisma as any;
    const cart = await p.cart.findUnique({ where: { userId } });
    if (!cart) return res.status(404).json({ error: 'Cart is empty.' });

    if (!rawCode) {
      await p.cart.update({ where: { id: cart.id }, data: { couponCode: null } });
      return res.json(await hydrateCartSummary(p, userId));
    }

    const code = normalizeCouponCode(rawCode);
    await p.cart.update({ where: { id: cart.id }, data: { couponCode: code } });
    const summary = await hydrateCartSummary(p, userId);
    if (summary.couponStatus && !summary.couponStatus.valid) {
      await p.cart.update({ where: { id: cart.id }, data: { couponCode: null } });
      return res.status(400).json({ error: summary.couponStatus.reason || 'Coupon cannot be applied.', cart: await hydrateCartSummary(p, userId) });
    }
    return res.json(summary);
  } catch (err: any) {
    console.error('[Commerce applyCartCoupon]', err?.message);
    return res.status(500).json({ error: 'Failed to apply coupon.' });
  }
};

export const checkoutCart = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  const customerState = typeof req.body?.customerState === 'string' ? req.body.customerState.trim() : DEFAULT_SUPPLIER_STATE;
  const rawGstin = typeof req.body?.customerGstin === 'string' ? req.body.customerGstin.trim().toUpperCase() : '';
  if (rawGstin && !isValidGstin(rawGstin)) {
    return res.status(400).json({ error: 'Invalid GSTIN format. Expected 15-character Indian GSTIN.' });
  }

  try {
    const result = await prisma.$transaction(async (tx: any) => {
      const summary = await hydrateCartSummary(tx, userId, customerState);
      if (!summary.id || summary.items.length === 0) {
        return { error: 'Your cart is empty.', status: 400 };
      }
      if (summary.items.some((i: any) => !i.available)) {
        return { error: 'One or more items in your cart are no longer available.', status: 409 };
      }

      let appliedDiscountInr = 0;
      let appliedCouponCode: string | null = null;
      const bookingId = require('crypto').randomUUID();

      if (summary.couponCode && summary.couponStatus?.valid) {
        const coupon = await tx.coupon.findUnique({ where: { code: normalizeCouponCode(summary.couponCode) } });
        if (!coupon) {
          return { error: 'Coupon no longer exists.', status: 409 };
        }
        // Atomic usageLimit enforcement inside the checkout transaction
        const updated = await tx.coupon.updateMany({
          where: {
            id: coupon.id,
            isActive: true,
            ...(coupon.usageLimit !== null && coupon.usageLimit !== undefined
              ? { usedCount: { lt: coupon.usageLimit } }
              : {}),
          },
          data: { usedCount: { increment: 1 } },
        });
        if (!updated.count) {
          return { error: 'This coupon just reached its redemption limit.', status: 409 };
        }
        appliedDiscountInr = summary.couponStatus.discountInr;
        appliedCouponCode = coupon.code;
        await tx.couponRedemption.create({
          data: {
            couponId: coupon.id,
            userId,
            organizationId: coupon.organizationId || resolveWriteTenantId(req as any),
            referenceType: 'BOOKING',
            referenceId: bookingId,
            discountInr: appliedDiscountInr,
            orderAmountInr: summary.subtotalInr,
            status: 'RESERVED',
          },
        });
      }

      const firstItem = summary.items[0] as any;
      const booking = await tx.booking.create({
        data: {
          id: bookingId,
          userId,
          organizationId: resolveWriteTenantId(req as any),
          type: summary.items.length > 1 ? 'package' : String(firstItem.itemType).toLowerCase(),
          itemName:
            summary.items.length > 1
              ? `${firstItem.title} + ${summary.items.length - 1} more`
              : String(firstItem.title),
          bookingDate: firstItem.checkIn ? new Date(firstItem.checkIn) : new Date(),
          status: 'pending_payment',
          stage: 'PAYMENT_PENDING',
          totalAmount: summary.tax.grandTotalInr,
          details: JSON.stringify({
            source: 'UNIFIED_CART',
            couponCode: appliedCouponCode,
            discountInr: appliedDiscountInr,
            customerState,
            customerGstin: rawGstin || null,
            tax: summary.tax,
            items: summary.items,
          }),
        },
      });

      await tx.cartItem.deleteMany({ where: { cartId: summary.id } });
      await tx.cart.update({ where: { id: summary.id }, data: { couponCode: null } });

      return { booking, tax: summary.tax, discountInr: appliedDiscountInr, couponCode: appliedCouponCode };
    });

    if ('error' in result) {
      return res.status(result.status || 400).json({ error: result.error });
    }
    return res.status(201).json(result);
  } catch (err: any) {
    console.error('[Commerce checkoutCart]', err?.message);
    return res.status(500).json({ error: 'Failed to process cart checkout.' });
  }
};

// ============================================================================
// GST TAX INVOICES & CREDIT NOTES
// ============================================================================

async function nextSequence(tx: any, kind: 'TAX_INVOICE' | 'CREDIT_NOTE', financialYear: string): Promise<number> {
  const latest = await tx.invoice.findFirst({
    where: { kind, financialYear },
    orderBy: { sequenceNo: 'desc' },
    select: { sequenceNo: true },
  });
  return (latest?.sequenceNo || 0) + 1;
}

export const listMyInvoices = async (req: Request, res: Response) => {
  const userId = String((req as any).user?.id || '');
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  try {
    const rows = await (prisma as any).invoice.findMany({
      where: { userId },
      orderBy: { issuedAt: 'desc' },
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(rows);
  } catch (err: any) {
    console.error('[Commerce listMyInvoices]', err?.message);
    return res.status(500).json({ error: 'Failed to load invoices.' });
  }
};

export const listInvoicesAdmin = async (req: Request, res: Response) => {
  try {
    const rows = await (prisma as any).invoice.findMany({
      orderBy: { issuedAt: 'desc' },
    });
    const scoped = rows.filter((inv: any) => !inv.organizationId || canAccessTenantRecord(req as any, inv.organizationId));
    return res.json(scoped);
  } catch (err: any) {
    console.error('[Commerce listInvoicesAdmin]', err?.message);
    return res.status(500).json({ error: 'Failed to load invoices.' });
  }
};

export const issueBookingInvoice = async (req: Request, res: Response) => {
  const { bookingId } = req.params;
  const authUser = (req as any).user;
  const isStaff = ['admin', 'director', 'finance'].includes(String(authUser?.role || '').toLowerCase());

  try {
    const p = prisma as any;
    const booking = await p.booking.findUnique({
      where: { id: bookingId },
      include: { user: { select: { id: true, name: true, email: true } } },
    });
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });
    if (!isStaff && booking.userId !== authUser?.id) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    if (isStaff && booking.organizationId && !canAccessTenantRecord(req as any, booking.organizationId)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }

    // Idempotent: return existing TAX_INVOICE if already issued for this booking
    const existing = await p.invoice.findFirst({
      where: { bookingId: booking.id, kind: 'TAX_INVOICE' },
    });
    if (existing) {
      return res.status(200).json(existing);
    }

    let parsedDetails: Record<string, any> = {};
    try {
      parsedDetails = booking.details ? JSON.parse(booking.details) : {};
    } catch {
      parsedDetails = {};
    }

    const customerState = String(req.body?.customerState || parsedDetails.customerState || DEFAULT_SUPPLIER_STATE);
    const rawGstin = String(req.body?.customerGstin || parsedDetails.customerGstin || '').trim().toUpperCase();
    if (rawGstin && !isValidGstin(rawGstin)) {
      return res.status(400).json({ error: 'Invalid GSTIN format.' });
    }

    const lineItems: InvoiceLineItem[] = Array.isArray(parsedDetails.items) && parsedDetails.items.length > 0
      ? parsedDetails.items.map((it: any) => ({
          description: String(it.title || booking.itemName),
          sacCode: String(it.sacCode || resolveSacCode(it.itemType || booking.type)),
          quantity: Math.max(1, Number(it.quantity || 1)),
          unitPriceInr: Number(it.unitPriceInr || 0),
          amountInr: Number(it.lineTotalInr || 0),
        }))
      : [
          {
            description: String(booking.itemName),
            sacCode: resolveSacCode(booking.type),
            quantity: 1,
            unitPriceInr: Number(booking.totalAmount || 0),
            amountInr: Number(booking.totalAmount || 0),
          },
        ];

    const subtotalInr = lineItems.reduce((sum, li) => sum + li.amountInr, 0);
    const discountInr = Number(parsedDetails.discountInr || 0);
    const taxRatePct = Number(parsedDetails.tax?.taxRatePct ?? 5);
    const tax = computeGstBreakdown({
      subtotalInr,
      discountInr,
      taxRatePct,
      customerState,
      supplierState: DEFAULT_SUPPLIER_STATE,
    });

    const created = await prisma.$transaction(async (tx: any) => {
      const fy = getIndianFinancialYear();
      const seq = await nextSequence(tx, 'TAX_INVOICE', fy);
      const invoiceNumber = formatInvoiceNumber('TAX_INVOICE', fy, seq);
      return tx.invoice.create({
        data: {
          invoiceNumber,
          kind: 'TAX_INVOICE',
          financialYear: fy,
          sequenceNo: seq,
          organizationId: booking.organizationId || null,
          userId: booking.userId,
          bookingId: booking.id,
          customerName: booking.user?.name || 'Traveler',
          customerEmail: booking.user?.email || null,
          customerState,
          customerGstin: rawGstin || null,
          supplierName: process.env.LEGAL_ENTITY_NAME || 'Kashmir Curators',
          supplierGstin: process.env.COMPANY_GSTIN || null,
          supplierState: DEFAULT_SUPPLIER_STATE,
          sacCode: lineItems[0]?.sacCode || '998551',
          taxableInr: tax.taxableInr,
          discountInr: tax.discountInr,
          cgstInr: tax.cgstInr,
          sgstInr: tax.sgstInr,
          igstInr: tax.igstInr,
          totalGstInr: tax.totalGstInr,
          grandTotalInr: tax.grandTotalInr,
          taxRatePct: tax.taxRatePct,
          lineItemsJson: lineItems,
          status: 'ISSUED',
          issuedAt: new Date(),
        },
      });
    });

    return res.status(201).json(created);
  } catch (err: any) {
    console.error('[Commerce issueBookingInvoice]', err?.message);
    return res.status(500).json({ error: 'Failed to issue tax invoice.' });
  }
};

export const issueCreditNote = async (req: Request, res: Response) => {
  const { id } = req.params;
  const amountInr = Number(req.body?.refundAmountInr);
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 300) : 'Booking cancellation refund';

  if (!Number.isFinite(amountInr) || amountInr <= 0) {
    return res.status(400).json({ error: 'Positive refundAmountInr is required.' });
  }

  try {
    const p = prisma as any;
    const parent = await p.invoice.findUnique({ where: { id } });
    if (!parent || parent.kind !== 'TAX_INVOICE') {
      return res.status(404).json({ error: 'Original tax invoice not found.' });
    }
    if (parent.organizationId && !canAccessTenantRecord(req as any, parent.organizationId)) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    if (amountInr > Number(parent.grandTotalInr)) {
      return res.status(409).json({ error: 'Credit note amount cannot exceed original invoice grand total.' });
    }

    const rate = Number(parent.taxRatePct || 0);
    const divisor = 1 + rate / 100;
    const taxableBackCalc = Math.round((amountInr / divisor) * 100) / 100;
    const tax = computeGstBreakdown({
      subtotalInr: taxableBackCalc,
      taxRatePct: rate,
      customerState: parent.customerState,
      supplierState: parent.supplierState,
    });

    const note = await prisma.$transaction(async (tx: any) => {
      const fy = getIndianFinancialYear();
      const seq = await nextSequence(tx, 'CREDIT_NOTE', fy);
      const invoiceNumber = formatInvoiceNumber('CREDIT_NOTE', fy, seq);
      const created = await tx.invoice.create({
        data: {
          invoiceNumber,
          kind: 'CREDIT_NOTE',
          financialYear: fy,
          sequenceNo: seq,
          organizationId: parent.organizationId,
          userId: parent.userId,
          bookingId: parent.bookingId,
          parentInvoiceId: parent.id,
          customerName: parent.customerName,
          customerEmail: parent.customerEmail,
          customerState: parent.customerState,
          customerGstin: parent.customerGstin,
          supplierName: parent.supplierName,
          supplierGstin: parent.supplierGstin,
          supplierState: parent.supplierState,
          sacCode: parent.sacCode,
          taxableInr: tax.taxableInr,
          discountInr: 0,
          cgstInr: tax.cgstInr,
          sgstInr: tax.sgstInr,
          igstInr: tax.igstInr,
          totalGstInr: tax.totalGstInr,
          grandTotalInr: amountInr,
          taxRatePct: rate,
          lineItemsJson: [
            {
              description: `Credit Note against ${parent.invoiceNumber}: ${reason}`,
              sacCode: parent.sacCode,
              quantity: 1,
              unitPriceInr: tax.taxableInr,
              amountInr: tax.taxableInr,
            },
          ],
          status: 'ISSUED',
          notes: reason,
          issuedAt: new Date(),
        },
      });
      await tx.invoice.update({ where: { id: parent.id }, data: { status: 'REFUNDED' } });
      return created;
    });

    return res.status(201).json(note);
  } catch (err: any) {
    console.error('[Commerce issueCreditNote]', err?.message);
    return res.status(500).json({ error: 'Failed to issue credit note.' });
  }
};

export const getInvoiceHtml = async (req: Request, res: Response) => {
  const authUser = (req as any).user;
  const isStaff = ['admin', 'director', 'finance'].includes(String(authUser?.role || '').toLowerCase());
  try {
    const invoice = await (prisma as any).invoice.findUnique({ where: { id: req.params.id } });
    if (!invoice) return res.status(404).json({ error: 'Invoice not found.' });
    if (!isStaff && invoice.userId !== authUser?.id) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline';");
    return res.status(200).send(renderInvoiceHtml(invoice));
  } catch (err: any) {
    console.error('[Commerce getInvoiceHtml]', err?.message);
    return res.status(500).json({ error: 'Failed to render invoice.' });
  }
};

// ============================================================================
// TIERED CANCELLATION PREVIEW
// ============================================================================

export const previewBookingCancellation = async (req: Request, res: Response) => {
  const authUser = (req as any).user;
  const isStaff = ['admin', 'director', 'operations', 'finance', 'sales'].includes(String(authUser?.role || '').toLowerCase());
  try {
    const booking = await prisma.booking.findUnique({ where: { id: String(req.params.bookingId) } });
    if (!booking) return res.status(404).json({ error: 'Booking not found.' });
    if (!isStaff && booking.userId !== authUser?.id) {
      return res.status(403).json({ error: 'Forbidden.' });
    }
    const quote = computeCancellationQuote({
      totalAmountInr: Number(booking.totalAmount || 0),
      serviceStartDate: booking.bookingDate,
    });
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ bookingId: booking.id, status: booking.status, ...quote });
  } catch (err: any) {
    console.error('[Commerce previewBookingCancellation]', err?.message);
    return res.status(500).json({ error: 'Failed to compute cancellation preview.' });
  }
};
