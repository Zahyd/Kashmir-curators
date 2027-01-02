import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { authenticateToken, type AuthRequest } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import prisma from '../lib/prisma';
import { canAccessTenantRecord } from '../lib/tenant';
import { storefrontUrl } from '../lib/storefrontUrl';
import { whatsappService } from '../services/whatsappService';
import { realtimeBus } from '../lib/realtimeBus';
import { BRAND_CONFIG } from '../config/brand';

const router = Router();
const issueRoles = authorizeRoles('admin', 'director', 'operations', 'sales', 'agent');
const staffRoles = new Set(['admin', 'director', 'operations', 'sales', 'marketing']);

const issueSchema = z
  .object({
    entityType: z.enum(['HOTEL_RESERVATION', 'BOOKING', 'CAB_RESERVATION']),
    entityId: z.string().trim().min(1).max(160),
    supplierName: z.string().trim().min(1).max(160).optional(),
    supplierPhone: z.string().trim().max(40).optional(),
    ttlHours: z.number().int().min(1).max(168).default(48),
  })
  .strict();

const respondSchema = z
  .object({
    action: z.enum(['CONFIRM', 'DECLINE']),
    confirmationRef: z.string().trim().max(120).optional(),
    reason: z.string().trim().max(400).optional(),
  })
  .strict();

function sha256(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function maskGuestName(name?: string | null): string {
  const parts = String(name || 'Guest').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Guest';
  if (parts.length === 1) return parts[0].slice(0, 24);
  return `${parts[0].slice(0, 24)} ${parts[parts.length - 1][0].toUpperCase()}.`;
}

function digitsOnlyPhone(phone?: string | null): string {
  return String(phone || '').replace(/[^0-9]/g, '');
}

function buildWaUrl(phone: string | null | undefined, message: string): string {
  const clean = digitsOnlyPhone(phone);
  const encoded = encodeURIComponent(message);
  return clean ? `https://wa.me/${clean}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

function buildSupplierMessage(params: {
  supplierName: string;
  itemTitle: string;
  guestLabel: string;
  scheduleLabel: string;
  link: string;
  expiresAt: Date;
}): string {
  const expIst = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(params.expiresAt);
  return [
    `*${BRAND_CONFIG.name} — Confirmation Request*`,
    `Assalamu Alaikum / Hello ${params.supplierName},`,
    '',
    `Please confirm availability for:`,
    `• Service: ${params.itemTitle}`,
    `• Guest: ${params.guestLabel}`,
    `• Dates: ${params.scheduleLabel}`,
    '',
    `Tap below to confirm or decline in 3 seconds (no login needed):`,
    params.link,
    '',
    `Link expires: ${expIst} IST`,
  ].join('\n');
}

function safeFormatDate(date?: Date | string | null): string {
  if (!date) return 'TBD';
  const d = new Date(date);
  if (!Number.isFinite(d.getTime())) return 'TBD';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
  }).format(d);
}

router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store, no-transform');
  next();
});

/**
 * POST /api/supplier-confirm/links
 * Issues a 1-tap WhatsApp confirmation link without exposing raw tokens in DB.
 * Reuses HotelReservation.secureToken for HOTEL_RESERVATION so paid stay guards remain authoritative.
 */
router.post('/links', authenticateToken, issueRoles, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = issueSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid confirmation link request', issues: parsed.error.issues });
    }
    const { entityType, entityId, ttlHours } = parsed.data;
    const role = String(req.user?.role || '').toLowerCase();
    const isStaff = staffRoles.has(role);
    const expiresAt = new Date(Date.now() + ttlHours * 3_600_000);

    if (entityType === 'HOTEL_RESERVATION') {
      const reservation = await prisma.hotelReservation.findUnique({
        where: { id: entityId },
        include: { hotel: { select: { id: true, name: true, contactName: true, contactPhone: true, organizationId: true } } },
      });
      if (!reservation) return res.status(404).json({ error: 'Hotel reservation not found' });
      const ownerOrgId = reservation.organizationId || reservation.hotel?.organizationId || null;
      if (!isStaff && !canAccessTenantRecord(req as any, ownerOrgId)) {
        return res.status(403).json({ error: 'Forbidden: Reservation outside your organization' });
      }
      if (['Cancelled', 'Rejected', 'Checked-Out'].includes(reservation.status)) {
        return res.status(409).json({ error: `Cannot send confirmation link for ${reservation.status} reservation.` });
      }

      const secureToken =
        reservation.secureToken &&
        reservation.secureToken.length >= 16 &&
        (!reservation.tokenExpiresAt || new Date(reservation.tokenExpiresAt) > new Date())
          ? reservation.secureToken
          : crypto.randomBytes(24).toString('hex');
      const nextExpiry =
        reservation.secureToken === secureToken && reservation.tokenExpiresAt && new Date(reservation.tokenExpiresAt) > expiresAt
          ? new Date(reservation.tokenExpiresAt)
          : expiresAt;

      await prisma.hotelReservation.update({
        where: { id: reservation.id },
        data: { secureToken, tokenExpiresAt: nextExpiry },
      });

      const supplierName = parsed.data.supplierName || reservation.hotel?.contactName || reservation.hotel?.name || 'Property Team';
      const supplierPhone = parsed.data.supplierPhone || reservation.receptionContact || reservation.hotel?.contactPhone || null;
      const itemTitle = `${reservation.roomsCount}× ${reservation.roomType} at ${reservation.hotel?.name || 'Property'}`;
      const guestLabel = maskGuestName(reservation.guestName);
      const scheduleLabel = `${safeFormatDate(reservation.checkIn)} – ${safeFormatDate(reservation.checkOut)}`;
      const tokenUrl = storefrontUrl(`/hotel/confirm/${secureToken}?source=whatsapp`).toString();
      const message = buildSupplierMessage({ supplierName, itemTitle, guestLabel, scheduleLabel, link: tokenUrl, expiresAt: nextExpiry });
      const waUrl = buildWaUrl(supplierPhone, message);
      const whatsappSent = supplierPhone ? await whatsappService.sendWhatsAppText(digitsOnlyPhone(supplierPhone), message) : false;

      return res.status(201).json({
        entityType,
        entityId: reservation.id,
        tokenUrl,
        waUrl,
        whatsappSent,
        expiresAt: nextExpiry.toISOString(),
        reusedHotelDesk: true,
        message,
      });
    }

    if (entityType === 'CAB_RESERVATION') {
      const cabRes = await prisma.cabReservation.findUnique({
        where: { id: entityId },
        include: { cab: { select: { name: true, type: true } } },
      });
      if (!cabRes) return res.status(404).json({ error: 'Cab reservation not found' });
      if (!isStaff && !canAccessTenantRecord(req as any, cabRes.organizationId)) {
        return res.status(403).json({ error: 'Forbidden: Cab reservation outside your organization' });
      }
      const supplierName = parsed.data.supplierName || cabRes.driverName || 'Assigned Chauffeur';
      const supplierPhone = parsed.data.supplierPhone || cabRes.driverPhone || null;
      const itemTitle = cabRes.cab?.name || `${cabRes.cab?.type || 'Cab'} Transfer (${cabRes.pickupLocation} → ${cabRes.dropLocation})`;
      const guestLabel = maskGuestName(cabRes.passengerName);
      const scheduleLabel =
        cabRes.endDate && +new Date(cabRes.endDate) > +new Date(cabRes.startDate)
          ? `${safeFormatDate(cabRes.startDate)} – ${safeFormatDate(cabRes.endDate)}`
          : safeFormatDate(cabRes.startDate);
      const rawToken = crypto.randomBytes(32).toString('hex');
      const tokenHash = sha256(rawToken);
      const summaryJson = {
        guestLabel,
        scheduleLabel,
        pickupLocation: cabRes.pickupLocation,
        dropLocation: cabRes.dropLocation,
        reference: cabRes.voucherReference || cabRes.id.slice(0, 8).toUpperCase(),
      };

      await prisma.$transaction(async (tx) => {
        await tx.supplierConfirmationToken.updateMany({
          where: { entityType, entityId: cabRes.id, status: 'PENDING' },
          data: { status: 'REVOKED' },
        });
        await tx.supplierConfirmationToken.create({
          data: {
            tokenHash,
            entityType,
            entityId: cabRes.id,
            organizationId: cabRes.organizationId || null,
            supplierName,
            supplierPhone,
            itemTitle,
            summaryJson,
            status: 'PENDING',
            expiresAt,
            createdByUserId: req.user?.id || null,
          },
        });
      });

      const tokenUrl = storefrontUrl(`/confirm/${rawToken}`).toString();
      const message = buildSupplierMessage({ supplierName, itemTitle, guestLabel, scheduleLabel, link: tokenUrl, expiresAt });
      const waUrl = buildWaUrl(supplierPhone, message);
      const whatsappSent = supplierPhone ? await whatsappService.sendWhatsAppText(digitsOnlyPhone(supplierPhone), message) : false;

      return res.status(201).json({
        entityType,
        entityId: cabRes.id,
        tokenUrl,
        waUrl,
        whatsappSent,
        expiresAt: expiresAt.toISOString(),
        reusedHotelDesk: false,
        message,
      });
    }

    // BOOKING (packages, houseboats booked as bookings, vendor listings, experiences)
    const booking = await prisma.booking.findUnique({
      where: { id: entityId },
      include: { user: { select: { name: true } } },
    });
    if (!booking) return res.status(404).json({ error: 'Booking not found' });
    if (!isStaff && !canAccessTenantRecord(req as any, booking.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Booking outside your organization' });
    }
    if (['cancelled', 'refunded'].includes(String(booking.status || '').toLowerCase())) {
      return res.status(409).json({ error: `Cannot send confirmation link for ${booking.status} booking.` });
    }

    const supplierName = parsed.data.supplierName || 'Partner Team';
    const supplierPhone = parsed.data.supplierPhone || null;
    const itemTitle = `${booking.itemName} (${booking.type})`;
    const guestLabel = maskGuestName(booking.user?.name);
    const scheduleLabel = safeFormatDate(booking.bookingDate);
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = sha256(rawToken);
    const summaryJson = {
      guestLabel,
      scheduleLabel,
      serviceType: booking.type,
      reference: booking.id.slice(0, 8).toUpperCase(),
    };

    const record = await prisma.$transaction(async (tx) => {
      await tx.supplierConfirmationToken.updateMany({
        where: { entityType: 'BOOKING', entityId: booking.id, status: 'PENDING' },
        data: { status: 'REVOKED' },
      });
      return tx.supplierConfirmationToken.create({
        data: {
          tokenHash,
          entityType: 'BOOKING',
          entityId: booking.id,
          bookingId: booking.id,
          organizationId: booking.organizationId || null,
          supplierName,
          supplierPhone,
          itemTitle,
          summaryJson,
          status: 'PENDING',
          expiresAt,
          createdByUserId: req.user?.id || null,
        },
        select: { id: true, status: true, expiresAt: true },
      });
    });

    const tokenUrl = storefrontUrl(`/confirm/${rawToken}`).toString();
    const message = buildSupplierMessage({ supplierName, itemTitle, guestLabel, scheduleLabel, link: tokenUrl, expiresAt });
    const waUrl = buildWaUrl(supplierPhone, message);
    const whatsappSent = supplierPhone ? await whatsappService.sendWhatsAppText(digitsOnlyPhone(supplierPhone), message) : false;

    return res.status(201).json({
      id: record.id,
      entityType,
      entityId: booking.id,
      tokenUrl,
      waUrl,
      whatsappSent,
      expiresAt: expiresAt.toISOString(),
      reusedHotelDesk: false,
      message,
    });
  } catch (error: any) {
    console.error('[SupplierConfirm] Issue link error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to create confirmation link' });
  }
});

/**
 * GET /api/supplier-confirm/public/:token
 * Zero-login read endpoint returning strictly non-PII service summary.
 */
router.get('/public/:token', async (req, res) => {
  try {
    const rawToken = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{32,128}$/i.test(rawToken)) {
      return res.status(404).json({ error: 'Invalid confirmation link' });
    }
    const tokenHash = sha256(rawToken);
    const record = await prisma.supplierConfirmationToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        entityType: true,
        supplierName: true,
        itemTitle: true,
        summaryJson: true,
        status: true,
        confirmationRef: true,
        declineReason: true,
        expiresAt: true,
        respondedAt: true,
      },
    });
    if (!record) return res.status(404).json({ error: 'Confirmation link not found or revoked' });

    const now = new Date();
    if (record.status === 'PENDING' && record.expiresAt <= now) {
      await prisma.supplierConfirmationToken.updateMany({
        where: { id: record.id, status: 'PENDING', expiresAt: { lte: now } },
        data: { status: 'EXPIRED' },
      });
      return res.status(410).json({
        isExpired: true,
        status: 'EXPIRED',
        itemTitle: record.itemTitle,
        supplierName: record.supplierName,
        error: `This confirmation link expired. Please contact ${BRAND_CONFIG.name} operations.`,
      });
    }

    if (record.status === 'REVOKED') {
      return res.status(410).json({
        isExpired: true,
        status: 'REVOKED',
        itemTitle: record.itemTitle,
        supplierName: record.supplierName,
        error: 'This confirmation link was replaced by a newer request.',
      });
    }

    return res.json({
      isExpired: false,
      entityType: record.entityType,
      supplierName: record.supplierName,
      itemTitle: record.itemTitle,
      summary: record.summaryJson,
      status: record.status,
      confirmationRef: record.confirmationRef,
      declineReason: record.declineReason,
      expiresAt: record.expiresAt.toISOString(),
      respondedAt: record.respondedAt ? record.respondedAt.toISOString() : null,
    });
  } catch (error: any) {
    console.error('[SupplierConfirm] Public lookup error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load confirmation request' });
  }
});

/**
 * POST /api/supplier-confirm/public/:token/respond
 * Atomic 1-tap Confirm / Decline handler. Never mutates payment or ledger records.
 */
router.post('/public/:token/respond', async (req, res) => {
  try {
    const rawToken = String(req.params.token || '').trim();
    if (!/^[a-f0-9]{32,128}$/i.test(rawToken)) {
      return res.status(404).json({ error: 'Invalid confirmation link' });
    }
    const parsed = respondSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid response payload', issues: parsed.error.issues });
    }
    const { action, confirmationRef, reason } = parsed.data;
    if (action === 'DECLINE' && (!reason || !reason.trim())) {
      return res.status(400).json({ error: 'Please share a brief reason for declining.' });
    }

    const tokenHash = sha256(rawToken);
    const now = new Date();
    const outcome = await prisma.$transaction(async (tx) => {
      const existing = await tx.supplierConfirmationToken.findUnique({ where: { tokenHash } });
      if (!existing) return { kind: 'NOT_FOUND' as const };
      if (existing.status === 'PENDING' && existing.expiresAt <= now) {
        await tx.supplierConfirmationToken.updateMany({
          where: { id: existing.id, status: 'PENDING', expiresAt: { lte: now } },
          data: { status: 'EXPIRED' },
        });
        return { kind: 'EXPIRED' as const };
      }
      if (existing.status !== 'PENDING') {
        return { kind: 'ALREADY_HANDLED' as const, status: existing.status, confirmationRef: existing.confirmationRef };
      }

      const nextStatus = action === 'CONFIRM' ? 'CONFIRMED' : 'DECLINED';
      const claim = await tx.supplierConfirmationToken.updateMany({
        where: { id: existing.id, status: 'PENDING', expiresAt: { gt: now } },
        data: {
          status: nextStatus,
          confirmationRef: action === 'CONFIRM' ? confirmationRef?.trim() || `SUP-${existing.id.slice(0, 6).toUpperCase()}` : null,
          declineReason: action === 'DECLINE' ? reason!.trim() : null,
          respondedAt: now,
        },
      });
      if (!claim.count) {
        return { kind: 'CONFLICT' as const };
      }

      const resolvedRef = action === 'CONFIRM' ? confirmationRef?.trim() || `SUP-${existing.id.slice(0, 6).toUpperCase()}` : null;

      // Append verified supplier acknowledgment metadata without mutating payment/ledger status.
      if (existing.bookingId) {
        const bkg = await tx.booking.findUnique({ where: { id: existing.bookingId } });
        if (bkg) {
          let details: Record<string, any> = {};
          try {
            details = bkg.details ? JSON.parse(bkg.details) : {};
          } catch {
            details = {};
          }
          details.supplierConfirmation = {
            status: nextStatus,
            supplierName: existing.supplierName,
            confirmationRef: resolvedRef,
            declineReason: action === 'DECLINE' ? reason!.trim() : null,
            respondedAt: now.toISOString(),
            channel: 'WHATSAPP_ONE_TAP',
          };
          await tx.booking.update({
            where: { id: bkg.id },
            data: { details: JSON.stringify(details) },
          });
        }
      }

      const dedupeKey = `sup-confirm:${existing.id}:${nextStatus}`;
      try {
        await tx.notification.create({
          data: {
            organizationId: existing.organizationId || null,
            title:
              nextStatus === 'CONFIRMED'
                ? `Supplier confirmed: ${existing.itemTitle}`
                : `Supplier declined: ${existing.itemTitle}`,
            message:
              nextStatus === 'CONFIRMED'
                ? `${existing.supplierName} confirmed via WhatsApp link (Ref: ${resolvedRef}).`
                : `${existing.supplierName} declined via WhatsApp link: ${reason!.trim()}`,
            type: nextStatus === 'CONFIRMED' ? 'SUPPLIER_CONFIRMED' : 'SUPPLIER_DECLINED',
            link: existing.entityType === 'BOOKING' ? '/admin?tab=bookings' : '/admin?tab=cabs',
            dedupeKey,
          },
        });
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err;
      }

      return {
        kind: 'OK' as const,
        status: nextStatus,
        confirmationRef: resolvedRef,
        declineReason: action === 'DECLINE' ? reason!.trim() : null,
        respondedAt: now.toISOString(),
        organizationId: existing.organizationId || null,
        entityType: existing.entityType,
        entityId: existing.entityId,
        itemTitle: existing.itemTitle,
        supplierName: existing.supplierName,
      };
    });

    if (outcome.kind === 'NOT_FOUND') return res.status(404).json({ error: 'Confirmation link not found' });
    if (outcome.kind === 'EXPIRED') return res.status(410).json({ error: 'This confirmation link has expired.' });
    if (outcome.kind === 'ALREADY_HANDLED') {
      return res.status(409).json({
        error: `This request was already marked ${outcome.status}.`,
        status: outcome.status,
        confirmationRef: outcome.confirmationRef,
      });
    }
    if (outcome.kind === 'CONFLICT') {
      return res.status(409).json({ error: 'This request was updated concurrently. Please refresh.' });
    }

    realtimeBus.publish(
      'supplier-confirmation-updated',
      {
        entityType: outcome.entityType,
        entityId: outcome.entityId,
        status: outcome.status,
        confirmationRef: outcome.confirmationRef,
        supplierName: outcome.supplierName,
        itemTitle: outcome.itemTitle,
        respondedAt: outcome.respondedAt,
      },
      { tenantId: outcome.organizationId }
    );

    return res.json({
      success: true,
      status: outcome.status,
      confirmationRef: outcome.confirmationRef,
      declineReason: outcome.declineReason,
      respondedAt: outcome.respondedAt,
    });
  } catch (error: any) {
    console.error('[SupplierConfirm] Public respond error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to record response' });
  }
});

export default router;
