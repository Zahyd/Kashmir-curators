import prisma from '../lib/prisma';
import { storefrontUrl } from '../lib/storefrontUrl';
import { emailText, notificationService } from './notificationService';
import type { ReviewEntityType } from './reviewService';

interface InviteCandidate {
  entityType: ReviewEntityType;
  itemId: string;
  itemTitle: string;
  sourceType: 'BOOKING' | 'HOTEL_RESERVATION' | 'CAB_RESERVATION';
  sourceId: string;
  userId: string;
  organizationId: string | null;
}

function safeDetails(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Finds recently completed bookings, checked-out hotel stays, and completed cab rides
 * (within the last 30 days) and sends deduplicated, retry-safe review invitations.
 * Intended to run inside cronService.runWithAdvisoryLock('post-trip-review-invites', ...).
 */
export async function runPostTripReviewInviteSweep(now = new Date()): Promise<{
  invited: number;
  emailed: number;
  skipped: number;
}> {
  if (process.env.NODE_ENV === 'test' && process.env.ENABLE_TEST_REVIEW_INVITES !== 'true') {
    return { invited: 0, emailed: 0, skipped: 0 };
  }

  const windowStart = new Date(now.getTime() - 30 * 86_400_000);
  const candidates: InviteCandidate[] = [];

  const [bookings, cabReservations, hotelReservations] = await Promise.all([
    prisma.booking.findMany({
      where: {
        OR: [{ status: 'completed' }, { stage: 'COMPLETED' }],
        bookingDate: { gte: windowStart, lte: now },
      },
      take: 200,
    }),
    prisma.cabReservation.findMany({
      where: {
        status: 'COMPLETED',
        endDate: { gte: windowStart, lte: now },
        userId: { not: null },
      },
      include: { cab: { select: { name: true } } },
      take: 200,
    }),
    prisma.hotelReservation.findMany({
      where: {
        OR: [{ status: { in: ['Checked-Out', 'Completed'] } }, { lifecycleStatus: 'COMPLETED' }],
        checkOut: { gte: windowStart, lte: now },
      },
      include: {
        hotel: { select: { name: true } },
        inquiry: { select: { userId: true } },
      },
      take: 200,
    }),
  ]);

  for (const b of bookings) {
    const details = safeDetails(b.details);
    const bType = b.type.toLowerCase();
    if (bType === 'package') {
      const itemId = String(details.packageId || details.itemId || '').trim();
      if (itemId) {
        candidates.push({
          entityType: 'PACKAGE',
          itemId,
          itemTitle: b.itemName,
          sourceType: 'BOOKING',
          sourceId: b.id,
          userId: b.userId,
          organizationId: b.organizationId ?? null,
        });
      }
    } else if (bType === 'listing' || bType === 'experience' || bType === 'activity' || details.vendorListingId) {
      const itemId = String(details.vendorListingId || details.itemId || '').trim();
      if (itemId) {
        candidates.push({
          entityType: 'VENDOR_LISTING',
          itemId,
          itemTitle: b.itemName,
          sourceType: 'BOOKING',
          sourceId: b.id,
          userId: b.userId,
          organizationId: b.organizationId ?? null,
        });
      }
    }
  }

  for (const hr of hotelReservations) {
    const userId = hr.inquiry?.userId;
    if (!userId) continue;
    candidates.push({
      entityType: 'HOTEL',
      itemId: hr.hotelId,
      itemTitle: hr.hotel?.name || 'your stay',
      sourceType: 'HOTEL_RESERVATION',
      sourceId: hr.id,
      userId,
      organizationId: hr.organizationId ?? null,
    });
  }

  for (const cr of cabReservations) {
    if (!cr.userId) continue;
    if (cr.cabId) {
      candidates.push({
        entityType: 'CAB',
        itemId: cr.cabId,
        itemTitle: cr.cab?.name || 'your transfer',
        sourceType: 'CAB_RESERVATION',
        sourceId: cr.id,
        userId: cr.userId,
        organizationId: cr.organizationId ?? null,
      });
    }
    if (cr.driverProfileId) {
      candidates.push({
        entityType: 'DRIVER',
        itemId: cr.driverProfileId,
        itemTitle: cr.driverName || 'your chauffeur',
        sourceType: 'CAB_RESERVATION',
        sourceId: cr.id,
        userId: cr.userId,
        organizationId: cr.organizationId ?? null,
      });
    }
  }

  let invited = 0;
  let emailed = 0;
  let skipped = 0;

  for (const c of candidates) {
    const dedupeKey = `review-invite:${c.entityType}:${c.sourceId}:${c.userId}`;
    let invite = await prisma.reviewInvitation.findUnique({ where: { dedupeKey } });

    if (!invite) {
      try {
        invite = await prisma.reviewInvitation.create({
          data: {
            organizationId: c.organizationId,
            userId: c.userId,
            entityType: c.entityType,
            itemId: c.itemId,
            sourceType: c.sourceType,
            sourceId: c.sourceId,
            dedupeKey,
            invitedAt: now,
          },
        });
        invited += 1;
      } catch (err: any) {
        if (err?.code === 'P2002') {
          invite = await prisma.reviewInvitation.findUnique({ where: { dedupeKey } });
        } else {
          throw err;
        }
      }
    }

    if (!invite || invite.completedAt) {
      skipped += 1;
      continue;
    }

    // Deduplicated in-app notification
    try {
      await prisma.notification.create({
        data: {
          userId: c.userId,
          organizationId: c.organizationId,
          title: 'How was your Kashmir experience?',
          message: `Share a verified review for ${c.itemTitle}. Your feedback helps future travellers.`,
          type: 'booking',
          priority: 'low',
          link: '/profile?tab=trips',
          dedupeKey: `notif-${dedupeKey}`,
        },
      });
    } catch (err: any) {
      if (err?.code !== 'P2002') {
        console.warn('[ReviewInvite] In-app notification skipped:', err?.code || 'unknown');
      }
    }

    // Retry-safe email send (skipped once emailSent === true)
    if (!invite.emailSent) {
      const user = await prisma.user.findUnique({
        where: { id: c.userId },
        select: { email: true, name: true },
      });
      if (user?.email) {
        const reviewUrl = storefrontUrl('/profile?tab=trips');
        const safeName = emailText(user.name || 'Traveller');
        const safeTitle = emailText(c.itemTitle);
        const sent = await notificationService.sendCustomerEmail(
          user.email,
          `Rate your experience with ${c.itemTitle} — Kashmir Curators`,
          `<div style="font-family:Inter,Arial,sans-serif;color:#151A17;max-width:560px;margin:0 auto;padding:24px;">
            <h2 style="color:#0B332B;margin:0 0 12px;">Thank you for travelling with Kashmir Curators</h2>
            <p>Hi ${safeName},</p>
            <p>Now that <strong>${safeTitle}</strong> is complete, we would love to hear your honest feedback. Verified reviews are moderated before publication to keep ratings trustworthy for every traveller.</p>
            <p style="margin:24px 0;">
              <a href="${emailText(reviewUrl)}" style="background:#0B332B;color:#FAF9F6;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600;">Rate Your Experience</a>
            </p>
            <p style="font-size:12px;color:#555;">You will only receive one invitation for this completed service.</p>
          </div>`
        );
        if (sent) {
          await prisma.reviewInvitation.update({
            where: { id: invite.id },
            data: { emailSent: true, emailSentAt: new Date() },
          });
          emailed += 1;
        }
      }
    } else {
      skipped += 1;
    }
  }

  return { invited, emailed, skipped };
}
