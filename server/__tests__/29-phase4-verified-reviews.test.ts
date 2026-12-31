import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';

const reviewRoutes = require('../src/routes/reviewRoutes').default;
const packageRoutes = require('../src/routes/packageRoutes').default;
const { runPostTripReviewInviteSweep } = require('../src/services/reviewInviteWorker');

const SECRET = process.env.JWT_SECRET!;
const ORG = 'org-reviews-a';
const ORG_B = 'org-reviews-b';

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use('/api/reviews', reviewRoutes);
  app.use('/api/packages', packageRoutes);
  return app;
}

function sign(id: string, role: string, organizationId = ORG) {
  return jwt.sign({ id, role, organizationId, sessionVersion: 0 }, SECRET);
}

async function reqJson(
  server: any,
  method: string,
  path: string,
  token?: string,
  body?: unknown
) {
  const addr = server.address();
  const res = await fetch(`http://127.0.0.1:${addr.port}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json().catch(() => ({}))) as any };
}

describe('Phase 4 Pillar 2: Unified Verified Reviews & Moderation', () => {
  beforeEach(async () => {
    resetTestState();
    await inMemoryPrisma.organization.create({
      data: { id: ORG, name: 'Org A', slug: 'org-a', isMarketplaceVerified: true },
    });
    await inMemoryPrisma.organization.create({
      data: { id: ORG_B, name: 'Org B', slug: 'org-b', isMarketplaceVerified: true },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-traveler', email: 't@test.local', name: 'Amina Guest', role: 'user', organizationId: ORG },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-other', email: 'o@test.local', name: 'Other Guest', role: 'user', organizationId: ORG },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-ops', email: 'ops@test.local', name: 'Ops Mod', role: 'operations', organizationId: ORG },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-ops-b', email: 'opsb@test.local', name: 'Ops B', role: 'operations', organizationId: ORG_B },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-drv-1', email: 'd1@test.local', name: 'Chauffeur One', role: 'driver', organizationId: ORG },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-drv-2', email: 'd2@test.local', name: 'Chauffeur Two', role: 'driver', organizationId: ORG },
    });

    await inMemoryPrisma.package.create({
      data: {
        id: 'pkg-1',
        organizationId: ORG,
        name: 'Winter Gulmarg Retreat',
        destination: 'Gulmarg',
        duration: '4N/5D',
        price: 30000,
        originalPrice: 32000,
        image: '',
        highlights: '[]',
        inclusions: '[]',
        exclusions: '[]',
        itinerary: '[]',
        rating: 0,
        reviewCount: 0,
      },
    });
    await inMemoryPrisma.hotel.create({
      data: {
        id: 'hotel-1',
        organizationId: ORG,
        name: 'Cedar Sanctuary',
        location: 'Srinagar',
        starRating: 4,
        pricePerNight: 7000,
        description: 'Test',
        image: '',
        amenities: '[]',
        roomTypes: '[]',
        rating: 0,
        reviewCount: 0,
      },
    });
    await inMemoryPrisma.cab.create({
      data: {
        id: 'cab-1',
        organizationId: ORG,
        type: 'SUV',
        name: 'Innova Crysta',
        capacity: 6,
        pricePerKm: 18,
        basePrice: 3500,
        image: '',
        features: '[]',
        rating: 0,
        reviewCount: 0,
      },
    });
    await inMemoryPrisma.driverProfile.create({
      data: {
        id: 'drv-1',
        userId: 'u-drv-1',
        organizationId: ORG,
        licenseNumber: 'JK-1',
        vehicleRegNo: 'JK01AB1111',
        rating: 0,
        reviewCount: 0,
      },
    });
    await inMemoryPrisma.driverProfile.create({
      data: {
        id: 'drv-2',
        userId: 'u-drv-2',
        organizationId: ORG,
        licenseNumber: 'JK-2',
        vehicleRegNo: 'JK01AB2222',
        rating: 0,
        reviewCount: 0,
      },
    });
    await inMemoryPrisma.vendorListing.create({
      data: {
        id: 'vl-1',
        vendorId: 'u-ops',
        organizationId: ORG,
        title: 'Wular Dawn Shikara',
        category: 'ACTIVITY',
        location: 'Wular Lake',
        description: 'Test',
        basePrice: 1200,
        images: '[]',
        amenitiesOrFeatures: '[]',
        rating: 0,
        reviewCount: 0,
      },
    });
  });

  it('rejects unbooked, name-matched, future, incomplete, wrong-driver, client-flag, and duplicate reviews', async () => {
    const app = makeApp();
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const tTok = sign('u-traveler', 'user');
      const pastDate = new Date(Date.now() - 5 * 86_400_000);
      const futureDate = new Date(Date.now() + 5 * 86_400_000);

      // Zero reviews returns averageRating: null and reviewCount: 0
      const empty = await reqJson(server, 'GET', '/api/reviews/PACKAGE/pkg-1');
      assert.equal(empty.status, 200);
      assert.equal(empty.body.averageRating, null);
      assert.equal(empty.body.reviewCount, 0);

      // Unbooked rejected
      const unbooked = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        rating: 5,
        comment: 'Fake review',
      });
      assert.equal(unbooked.status, 403);
      assert.equal(unbooked.body.code, 'BOOKING_REQUIRED');

      // Client-supplied moderation/verification bypass rejected
      const spoofed = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        rating: 5,
        comment: 'Spoofed',
        isVerified: true,
        moderationStatus: 'PUBLISHED',
      });
      assert.equal(spoofed.status, 400);

      // Name-matching ONLY (no packageId / itemId in details) rejected
      const nameOnlyBooking = await inMemoryPrisma.booking.create({
        data: {
          userId: 'u-traveler',
          organizationId: ORG,
          type: 'package',
          itemName: 'Winter Gulmarg Retreat',
          bookingDate: pastDate,
          details: '{}',
          totalAmount: 30000,
          status: 'completed',
          stage: 'COMPLETED',
        },
      });
      const nameMatchRes = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        bookingId: nameOnlyBooking.id,
        rating: 5,
        comment: 'Should fail name match',
      });
      assert.equal(nameMatchRes.status, 403);
      assert.equal(nameMatchRes.body.code, 'RESOURCE_MISMATCH');

      // Legacy POST /api/packages/:id/reviews also rejects unverified name-only match
      const legacyNameMatch = await reqJson(server, 'POST', '/api/packages/pkg-1/reviews', tTok, {
        bookingId: nameOnlyBooking.id,
        rating: 5,
        text: 'Legacy bypass attempt',
      });
      assert.equal(legacyNameMatch.status, 403);

      // Incomplete (confirmed, not completed) rejected
      const activeBooking = await inMemoryPrisma.booking.create({
        data: {
          userId: 'u-traveler',
          organizationId: ORG,
          type: 'package',
          itemName: 'Winter Gulmarg Retreat',
          bookingDate: pastDate,
          details: JSON.stringify({ packageId: 'pkg-1' }),
          totalAmount: 30000,
          status: 'confirmed',
          stage: 'CONFIRMED',
        },
      });
      const incomplete = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        bookingId: activeBooking.id,
        rating: 4,
      });
      assert.equal(incomplete.status, 403);
      assert.equal(incomplete.body.code, 'TRIP_NOT_COMPLETED');

      // Future completed booking rejected
      const futureBooking = await inMemoryPrisma.booking.create({
        data: {
          userId: 'u-traveler',
          organizationId: ORG,
          type: 'package',
          itemName: 'Winter Gulmarg Retreat',
          bookingDate: futureDate,
          details: JSON.stringify({ packageId: 'pkg-1' }),
          totalAmount: 30000,
          status: 'completed',
          stage: 'COMPLETED',
        },
      });
      const futureRes = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        bookingId: futureBooking.id,
        rating: 5,
      });
      assert.equal(futureRes.status, 403);
      assert.equal(futureRes.body.code, 'FUTURE_TRIP');

      // Non-integer rating rejected
      const validPkgBooking = await inMemoryPrisma.booking.create({
        data: {
          userId: 'u-traveler',
          organizationId: ORG,
          type: 'package',
          itemName: 'Winter Gulmarg Retreat',
          bookingDate: pastDate,
          details: JSON.stringify({ packageId: 'pkg-1' }),
          totalAmount: 30000,
          status: 'completed',
          stage: 'COMPLETED',
        },
      });
      const floatRating = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        bookingId: validPkgBooking.id,
        rating: 4.5,
      });
      assert.equal(floatRating.status, 400);

      // Foreign user rejected
      const foreignUserRes = await reqJson(server, 'POST', '/api/reviews', sign('u-other', 'user'), {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        bookingId: validPkgBooking.id,
        rating: 5,
      });
      assert.equal(foreignUserRes.status, 403);
      assert.equal(foreignUserRes.body.code, 'NOT_BOOKING_OWNER');

      // Wrong driver rejected
      const cabRes = await inMemoryPrisma.cabReservation.create({
        data: {
          organizationId: ORG,
          userId: 'u-traveler',
          cabId: 'cab-1',
          driverProfileId: 'drv-1',
          pickupLocation: 'SXR',
          dropLocation: 'Gulmarg',
          startDate: new Date(Date.now() - 6 * 86_400_000),
          endDate: pastDate,
          status: 'COMPLETED',
        },
      });
      const wrongDriver = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'DRIVER',
        itemId: 'drv-2',
        cabReservationId: cabRes.id,
        rating: 5,
      });
      assert.equal(wrongDriver.status, 403);
      assert.equal(wrongDriver.body.code, 'DRIVER_NOT_ASSIGNED');

      // Valid package submission enters PENDING and stays hidden from public
      const okPkg = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        bookingId: validPkgBooking.id,
        rating: 4,
        comment: '<b>Great</b> mountain trip!',
      });
      assert.equal(okPkg.status, 201);
      assert.equal(okPkg.body.review.moderationStatus, 'PENDING');
      assert.equal(okPkg.body.review.comment, 'Great mountain trip!');

      // Duplicate submission blocked 409
      const dupPkg = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        bookingId: validPkgBooking.id,
        rating: 5,
      });
      assert.equal(dupPkg.status, 409);
      assert.equal(dupPkg.body.code, 'DUPLICATE_REVIEW');

      // Public still hides PENDING review
      const stillEmpty = await reqJson(server, 'GET', '/api/reviews/PACKAGE/pkg-1');
      assert.equal(stillEmpty.body.reviewCount, 0);
      assert.equal(stillEmpty.body.averageRating, null);
    } finally {
      server.close();
    }
  });

  it('enforces mandatory moderation, cross-tenant RBAC, unverified historical block, aggregates & deduped invites', async () => {
    const app = makeApp();
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const tTok = sign('u-traveler', 'user');
      const opsTok = sign('u-ops', 'operations', ORG);
      const opsBTok = sign('u-ops-b', 'operations', ORG_B);
      const pastDate = new Date(Date.now() - 4 * 86_400_000);

      const bPkg = await inMemoryPrisma.booking.create({
        data: {
          userId: 'u-traveler',
          organizationId: ORG,
          type: 'package',
          itemName: 'Winter Gulmarg Retreat',
          bookingDate: pastDate,
          details: JSON.stringify({ packageId: 'pkg-1' }),
          totalAmount: 30000,
          status: 'completed',
          stage: 'COMPLETED',
        },
      });
      const cabRes = await inMemoryPrisma.cabReservation.create({
        data: {
          organizationId: ORG,
          userId: 'u-traveler',
          cabId: 'cab-1',
          driverProfileId: 'drv-1',
          pickupLocation: 'SXR',
          dropLocation: 'Dal Gate',
          startDate: new Date(Date.now() - 5 * 86_400_000),
          endDate: pastDate,
          status: 'COMPLETED',
        },
      });
      const bListing = await inMemoryPrisma.booking.create({
        data: {
          userId: 'u-traveler',
          organizationId: ORG,
          type: 'listing',
          itemName: 'Wular Dawn Shikara',
          bookingDate: pastDate,
          details: JSON.stringify({ vendorListingId: 'vl-1' }),
          totalAmount: 1200,
          status: 'completed',
          stage: 'COMPLETED',
        },
      });
      const hRes = await inMemoryPrisma.hotelReservation.create({
        data: {
          hotelId: 'hotel-1',
          organizationId: ORG,
          guestName: 'Amina Guest',
          guestEmail: 't@test.local',
          checkIn: new Date(Date.now() - 6 * 86_400_000),
          checkOut: pastDate,
          status: 'Checked-Out',
          lifecycleStatus: 'COMPLETED',
        },
      });

      const submittedPkg = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'PACKAGE',
        itemId: 'pkg-1',
        bookingId: bPkg.id,
        rating: 2,
        comment: 'Heater was slow on night one.',
      });
      const submittedDrv = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'DRIVER',
        itemId: 'drv-1',
        cabReservationId: cabRes.id,
        rating: 5,
        comment: 'Punctual and safe winter driving.',
      });
      const submittedHotel = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'HOTEL',
        itemId: 'hotel-1',
        reservationId: hRes.id,
        rating: 4,
        comment: 'Clean rooms and warm welcome.',
      });
      const submittedListing = await reqJson(server, 'POST', '/api/reviews', tTok, {
        entityType: 'VENDOR_LISTING',
        itemId: 'vl-1',
        bookingId: bListing.id,
        rating: 5,
        comment: 'Unforgettable sunrise.',
      });

      assert.equal(submittedPkg.status, 201);
      assert.equal(submittedDrv.status, 201);
      assert.equal(submittedHotel.status, 201);
      assert.equal(submittedListing.status, 201);

      // Non-staff denied moderation queue & decision
      assert.equal((await reqJson(server, 'GET', '/api/reviews/admin/queue', tTok)).status, 403);
      assert.equal(
        (await reqJson(server, 'POST', `/api/reviews/admin/PACKAGE/${submittedPkg.body.review.id}/moderate`, tTok, {
          decision: 'PUBLISHED',
        })).status,
        403
      );

      // Cross-tenant moderator denied
      const crossMod = await reqJson(
        server,
        'POST',
        `/api/reviews/admin/PACKAGE/${submittedPkg.body.review.id}/moderate`,
        opsBTok,
        { decision: 'PUBLISHED' }
      );
      assert.equal(crossMod.status, 403);

      // Rejecting without reason fails 400
      const noReason = await reqJson(
        server,
        'POST',
        `/api/reviews/admin/PACKAGE/${submittedPkg.body.review.id}/moderate`,
        opsTok,
        { decision: 'REJECTED', reason: 'no' }
      );
      assert.equal(noReason.status, 400);

      // Publish honest negative package review & positive driver review
      const pubPkg = await reqJson(
        server,
        'POST',
        `/api/reviews/admin/PACKAGE/${submittedPkg.body.review.id}/moderate`,
        opsTok,
        { decision: 'PUBLISHED' }
      );
      assert.equal(pubPkg.status, 200);
      assert.equal(pubPkg.body.aggregate.averageRating, 2);
      assert.equal(pubPkg.body.aggregate.reviewCount, 1);

      const pubDrv = await reqJson(
        server,
        'POST',
        `/api/reviews/admin/DRIVER/${submittedDrv.body.review.id}/moderate`,
        opsTok,
        { decision: 'PUBLISHED' }
      );
      assert.equal(pubDrv.status, 200);
      assert.equal(pubDrv.body.aggregate.averageRating, 5);

      const publicPkg = await reqJson(server, 'GET', '/api/reviews/PACKAGE/pkg-1');
      assert.equal(publicPkg.body.reviewCount, 1);
      assert.equal(publicPkg.body.averageRating, 2);
      assert.equal(publicPkg.body.distribution['2'], 1);
      assert.equal(publicPkg.body.distribution['5'], 0);

      // Reject hotel review with reason -> stays hidden, visible in /mine
      const rejHotel = await reqJson(
        server,
        'POST',
        `/api/reviews/admin/HOTEL/${submittedHotel.body.review.id}/moderate`,
        opsTok,
        { decision: 'REJECTED', reason: 'Contains personal phone number' }
      );
      assert.equal(rejHotel.status, 200);
      const mine = await reqJson(server, 'GET', '/api/reviews/mine', tTok);
      const mineHotel = mine.body.reviews.find((r: any) => r.id === submittedHotel.body.review.id);
      assert.equal(mineHotel.moderationStatus, 'REJECTED');
      assert.equal(mineHotel.rejectionReason, 'Contains personal phone number');

      // Unverified historical review cannot be published
      const unverifiedHist = await inMemoryPrisma.hotelReview.create({
        data: {
          hotelId: 'hotel-1',
          organizationId: ORG,
          guestName: 'Legacy Anonymous',
          rating: 5,
          comment: 'Old unverified row',
          verifiedBooking: false,
          moderationStatus: 'PENDING',
        },
      });
      const histAttempt = await reqJson(
        server,
        'POST',
        `/api/reviews/admin/HOTEL/${unverifiedHist.id}/moderate`,
        opsTok,
        { decision: 'PUBLISHED' }
      );
      assert.equal(histAttempt.status, 409);
      assert.equal(histAttempt.body.code, 'UNVERIFIED_HISTORICAL_REVIEW');

      // Post-trip invite worker deduplication check
      process.env.ENABLE_TEST_REVIEW_INVITES = 'true';
      try {
        const firstSweep = await runPostTripReviewInviteSweep(new Date());
        assert.ok(firstSweep.invited >= 1);
        const countAfterFirst = await inMemoryPrisma.reviewInvitation.count({});
        const secondSweep = await runPostTripReviewInviteSweep(new Date());
        const countAfterSecond = await inMemoryPrisma.reviewInvitation.count({});
        assert.equal(secondSweep.invited, 0);
        assert.equal(countAfterFirst, countAfterSecond);
      } finally {
        delete process.env.ENABLE_TEST_REVIEW_INVITES;
      }
    } finally {
      server.close();
    }
  });
});
