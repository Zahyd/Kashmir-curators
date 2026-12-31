import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { markUserSessionRevoked } from '../middleware/authMiddleware';
import { sanitizeQuoteDataForPublic } from '../lib/itinerarySchema';

/**
 * GET /api/users/me/export
 * Self-serve DPDP Act 2023 / GDPR personal data export for the authenticated user.
 * Strips secrets, hashes, tokens, and internal commercial margins.
 */
export const exportMyData = async (req: Request, res: Response) => {
  const authUser = (req as any).user;
  const userId = authUser?.id ? String(authUser.id) : '';
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  try {
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `attachment; filename="kashmir-curators-data-${userId.slice(0, 8)}.json"`);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        employeeCode: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    const [bookings, inquiries, wishlist, hotelReviews, packageReviews, cabReviews, driverReviews, vendorListingReviews] = await Promise.all([
      prisma.booking.findMany({
        where: { userId },
        select: {
          id: true,
          type: true,
          itemName: true,
          bookingDate: true,
          totalAmount: true,
          status: true,
          stage: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      (prisma as any).inquiry.findMany({
        where: {
          OR: [{ userId }, ...(user.email ? [{ email: user.email }] : [])],
        },
        select: {
          id: true,
          customerName: true,
          email: true,
          phone: true,
          destination: true,
          duration: true,
          travelers: true,
          travelStartDate: true,
          travelEndDate: true,
          status: true,
          leadStage: true,
          netPrice: true,
          quoteData: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      }),
      (prisma as any).wishlistItem
        ? (prisma as any).wishlistItem
            .findMany({
              where: { userId },
              select: { id: true, entityType: true, entityId: true, createdAt: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      (prisma as any).hotelReview
        ? (prisma as any).hotelReview
            .findMany({
              where: { userId },
              select: { id: true, hotelId: true, rating: true, comment: true, moderationStatus: true, createdAt: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      (prisma as any).packageReview
        ? (prisma as any).packageReview
            .findMany({
              where: { userId },
              select: { id: true, packageId: true, rating: true, text: true, moderationStatus: true, createdAt: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      (prisma as any).cabReview
        ? (prisma as any).cabReview
            .findMany({
              where: { userId },
              select: { id: true, cabId: true, rating: true, comment: true, moderationStatus: true, createdAt: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      (prisma as any).driverReview
        ? (prisma as any).driverReview
            .findMany({
              where: { userId },
              select: { id: true, driverProfileId: true, rating: true, comment: true, moderationStatus: true, createdAt: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
      (prisma as any).vendorListingReview
        ? (prisma as any).vendorListingReview
            .findMany({
              where: { userId },
              select: { id: true, vendorListingId: true, rating: true, comment: true, moderationStatus: true, createdAt: true },
            })
            .catch(() => [])
        : Promise.resolve([]),
    ]);

    const safeInquiries = (inquiries || []).map((inq: any) => ({
      ...inq,
      quoteData: inq.quoteData ? sanitizeQuoteDataForPublic(inq.quoteData) : null,
    }));

    return res.status(200).json({
      exportedAt: new Date().toISOString(),
      schemaVersion: 1,
      retentionNotice:
        'Financial booking & ledger entries may be retained in anonymized form as required under applicable tax/accounting law.',
      profile: user,
      bookings,
      inquiries: safeInquiries,
      wishlist,
      reviews: {
        hotels: hotelReviews,
        packages: packageReviews,
        cabs: cabReviews,
        drivers: driverReviews,
        experiences: vendorListingReviews,
      },
    });
  } catch (error: any) {
    console.error('[DPDP exportMyData] Error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to export personal data.' });
  }
};

/**
 * DELETE /api/auth/account
 * Self-serve DPDP Act 2023 / GDPR account deletion via irreversible PII anonymization.
 * Retains anonymized booking/ledger records for statutory tax compliance.
 */
export const deleteMyAccount = async (req: Request, res: Response) => {
  const authUser = (req as any).user;
  const userId = authUser?.id ? String(authUser.id) : '';
  if (!userId) {
    return res.status(401).json({ error: 'Authentication required.' });
  }

  const confirm = String(req.body?.confirm || '').trim();
  if (confirm !== 'DELETE') {
    return res.status(400).json({ error: 'Confirm deletion by sending { "confirm": "DELETE" }.' });
  }

  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    // Password verification for accounts with a local password
    if (user.password) {
      const provided = typeof req.body?.password === 'string' ? req.body.password : '';
      if (!provided) {
        return res.status(400).json({ error: 'Current password is required to delete this account.' });
      }
      const valid = await bcrypt.compare(provided, user.password);
      if (!valid) {
        return res.status(403).json({ error: 'Incorrect password.' });
      }
    }

    // Guard against removing the last remaining administrator
    if (['admin', 'director'].includes(String(user.role || '').toLowerCase())) {
      const adminCount = await prisma.user.count({
        where: { role: { in: ['admin', 'director'] } },
      });
      if (adminCount <= 1) {
        return res.status(409).json({
          error: 'Cannot delete the last remaining administrator account. Transfer ownership first.',
        });
      }
    }

    const anonymizedEmail = `deleted-${user.id}-${crypto.randomBytes(4).toString('hex')}@anonymized.invalid`;
    const unusableHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 10);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          name: 'Deleted User',
          email: anonymizedEmail,
          phone: null,
          password: unusableHash,
          employeeCode: null,
          sessionVersion: Number((user as any).sessionVersion ?? 0) + 1,
        } as any,
      });

      if ((tx as any).wishlistItem?.deleteMany) {
        await (tx as any).wishlistItem.deleteMany({ where: { userId: user.id } }).catch(() => null);
      }

      await (tx as any).inquiry
        .updateMany({
          where: { userId: user.id },
          data: {
            customerName: 'Deleted User',
            email: anonymizedEmail,
            phone: 'DELETED',
          },
        })
        .catch(() => null);

      await tx.auditLog
        .create({
          data: {
            userId: user.id,
            action: 'SELF_ACCOUNT_DELETED',
            details: JSON.stringify({
              anonymizedAt: new Date().toISOString(),
              previousRole: user.role,
            }),
          },
        })
        .catch(() => null);
    });

    markUserSessionRevoked(user.id);

    return res.status(200).json({
      success: true,
      anonymized: true,
      message:
        'Your account has been permanently anonymized and signed out. Required financial records are retained without personal identifiers for tax compliance.',
    });
  } catch (error: any) {
    console.error('[DPDP deleteMyAccount] Error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to delete account.' });
  }
};
