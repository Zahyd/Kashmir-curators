import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma, ioSpy } from './helpers/testHarness';

const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const vendorRoutes = require('../src/routes/vendorRoutes').default;
const packageRoutes = require('../src/routes/packageRoutes').default;
const agentRoutes = require('../src/routes/agentRoutes').default;
const hospitalityRoutes = require('../src/routes/hotelReservationRoutes').default;
const { bookingAutomationService } = require('../src/services/bookingAutomationService');
const { expireStaleRateHolds } = require('../src/lib/inventoryExchange');

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@test.local`, role, name: id, ...extra },
    process.env.JWT_SECRET!,
    { algorithm: 'HS256' }
  );
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  body?: any,
  token?: string
) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Plain text
  }
  return { status: res.status, body: parsed };
}

describe('Phase 2: Unified Supply Catalog, Moderation, Allotments & Hardened Dispatch', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use((req: any, _res, next) => {
      req.io = ioSpy;
      next();
    });
    app.use(tenantMiddleware);
    app.use('/api/vendors', vendorRoutes);
    app.use('/api/packages', packageRoutes);
    app.use('/api/agents', agentRoutes);
    app.use('/api/hospitality', hospitalityRoutes);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => resolve());
    });
    const addr = server.address() as any;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    resetTestState();
  });

  it('enforces VendorListing moderation lifecycle, cross-tenant entity ref guards, and visibility scopes', async () => {
    await inMemoryPrisma.organization.create({
      data: { id: 'org-vendor-a', name: 'Vendor A Org', slug: 'vendor-a', status: 'ACTIVE' },
    });
    await inMemoryPrisma.organization.create({
      data: { id: 'org-vendor-b', name: 'Vendor B Org', slug: 'vendor-b', status: 'ACTIVE' },
    });

    await inMemoryPrisma.user.create({
      data: { id: 'u-vendor-a', email: 'va@test.local', name: 'Vendor A', role: 'supplier', organizationId: 'org-vendor-a' },
    });
    await inMemoryPrisma.supplier.create({
      data: {
        id: 'sup-a',
        userId: 'u-vendor-a',
        organizationId: 'org-vendor-a',
        companyName: 'Alpine Chalets',
        contactPerson: 'Ali',
        email: 'va@test.local',
        phone: '+919906000111',
        type: 'HOTEL',
        verificationStatus: 'VERIFIED',
      },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-admin', email: 'admin@test.local', name: 'Platform Admin', role: 'admin', organizationId: 'kc-primary-dmc' },
    });

    const foreignHotel = await inMemoryPrisma.hotel.create({
      data: {
        id: 'htl-foreign-b',
        organizationId: 'org-vendor-b',
        name: 'Foreign Palace Hotel',
        location: 'Pahalgam',
        description: 'Foreign property',
        pricePerNight: 12000,
        images: '[]',
        amenities: '[]',
      },
    });
    const ownHotel = await inMemoryPrisma.hotel.create({
      data: {
        id: 'htl-own-a',
        organizationId: 'org-vendor-a',
        name: 'Alpine Lodge Gulmarg',
        location: 'Gulmarg',
        description: 'Own property',
        pricePerNight: 15000,
        images: '[]',
        amenities: '[]',
      },
    });

    const vendorToken = makeToken('supplier', 'u-vendor-a', { organizationId: 'org-vendor-a' });
    const adminToken = makeToken('admin', 'u-admin', { organizationId: 'kc-primary-dmc' });

    // Cross-tenant hotel reference rejected
    const crossRef = await reqJson(
      baseUrl,
      'POST',
      '/api/vendors/listings',
      {
        title: 'Spoofed Listing',
        category: 'HOTEL',
        location: 'Pahalgam',
        basePrice: 11000,
        hotelId: foreignHotel.id,
      },
      vendorToken
    );
    assert.equal(crossRef.status, 403);

    // Non-staff self-verification override ignored -> forced PENDING moderation
    const selfVerifyCreate = await reqJson(
      baseUrl,
      'POST',
      '/api/vendors/listings',
      {
        title: 'Self Verified Listing',
        category: 'HOTEL',
        location: 'Gulmarg',
        basePrice: 15000,
        hotelId: ownHotel.id,
        verificationStatus: 'VERIFIED',
      },
      vendorToken
    );
    assert.equal(selfVerifyCreate.status, 201);
    assert.equal(selfVerifyCreate.body.verificationStatus, 'PENDING');

    // Valid PENDING creation succeeds and stays hidden from public listings until moderated
    const created = await reqJson(
      baseUrl,
      'POST',
      '/api/vendors/listings',
      {
        title: 'Alpine Chalet Suite',
        category: 'HOTEL',
        location: 'Gulmarg',
        basePrice: 15000,
        hotelId: ownHotel.id,
        visibilityScope: 'MARKETPLACE_SHARED',
      },
      vendorToken
    );
    assert.equal(created.status, 201);
    assert.equal(created.body.verificationStatus, 'PENDING');
    assert.equal(created.body.organizationId, 'org-vendor-a');

    const publicBefore = await reqJson(baseUrl, 'GET', '/api/vendors/listings');
    assert.equal(publicBefore.status, 200);
    assert.equal(publicBefore.body.length, 0);

    // Non-staff cannot update verificationStatus via PATCH /listings/:id
    const selfVerifyPatch = await reqJson(
      baseUrl,
      'PATCH',
      `/api/vendors/listings/${created.body.id}`,
      { verificationStatus: 'VERIFIED' },
      vendorToken
    );
    assert.equal(selfVerifyPatch.status, 403);

    // Admin moderates listing to VERIFIED
    const moderated = await reqJson(
      baseUrl,
      'PATCH',
      `/api/vendors/listings/${created.body.id}/moderate`,
      { verificationStatus: 'VERIFIED', moderationNotes: 'KYC & room tariff verified' },
      adminToken
    );
    assert.equal(moderated.status, 200);
    assert.equal(moderated.body.listing.verificationStatus, 'VERIFIED');
    assert.equal(moderated.body.listing.moderatedBy, 'u-admin');

    const publicAfter = await reqJson(baseUrl, 'GET', '/api/vendors/listings');
    assert.equal(publicAfter.status, 200);
    assert.equal(publicAfter.body.length, 1);
    assert.equal(publicAfter.body[0].id, created.body.id);

    // Vendor flips listing to PRIVATE_TENANT -> hidden from public marketplace feed
    const makePrivate = await reqJson(
      baseUrl,
      'PATCH',
      `/api/vendors/listings/${created.body.id}`,
      { visibilityScope: 'PRIVATE_TENANT' },
      vendorToken
    );
    assert.equal(makePrivate.status, 200);

    const publicAfterPrivate = await reqJson(baseUrl, 'GET', '/api/vendors/listings');
    assert.equal(publicAfterPrivate.status, 200);
    assert.equal(publicAfterPrivate.body.length, 0);
  });

  it('enforces Package multi-tenant isolation on updates/deletes and hides PRIVATE_TENANT packages', async () => {
    await inMemoryPrisma.organization.create({
      data: { id: 'org-pkg-a', name: 'Org A', slug: 'org-pkg-a', status: 'ACTIVE' },
    });
    await inMemoryPrisma.organization.create({
      data: { id: 'org-pkg-b', name: 'Org B', slug: 'org-pkg-b', status: 'ACTIVE' },
    });

    const opsAToken = makeToken('operations', 'u-ops-a', { organizationId: 'org-pkg-a' });
    const opsBToken = makeToken('operations', 'u-ops-b', { organizationId: 'org-pkg-b' });

    const createdPkg = await reqJson(
      baseUrl,
      'POST',
      '/api/packages',
      {
        name: 'Secret Tenant Package',
        destination: 'Yusmarg',
        duration: '4N / 5D',
        price: 22000,
        visibilityScope: 'PRIVATE_TENANT',
      },
      opsAToken
    );
    assert.equal(createdPkg.status, 201);
    assert.equal(createdPkg.body.organizationId, 'org-pkg-a');

    // Public catalog hides PRIVATE_TENANT
    const publicList = await reqJson(baseUrl, 'GET', '/api/packages');
    assert.equal(publicList.status, 200);
    assert.equal(publicList.body.some((p: any) => p.id === createdPkg.body.id), false);

    // Cross-tenant ops B cannot update or delete Org A package
    const crossUpdate = await reqJson(
      baseUrl,
      'PATCH',
      `/api/packages/${createdPkg.body.id}`,
      { price: 1 },
      opsBToken
    );
    assert.equal(crossUpdate.status, 403);

    const crossDelete = await reqJson(
      baseUrl,
      'DELETE',
      `/api/packages/${createdPkg.body.id}`,
      undefined,
      opsBToken
    );
    assert.equal(crossDelete.status, 403);
  });

  it('isolates PRIVATE_TENANT supply from other agents and enforces InventoryAllotment holds & expiry', async () => {
    await inMemoryPrisma.organization.create({
      data: { id: 'org-sup', name: 'Supplier Org', slug: 'org-sup', status: 'ACTIVE' },
    });
    await inMemoryPrisma.organization.create({
      data: { id: 'org-agent-b', name: 'Agent B Org', slug: 'org-agent-b', status: 'ACTIVE' },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-agent-b', email: 'agentb@test.local', name: 'Agent B', role: 'agent', organizationId: 'org-agent-b' },
    });
    await inMemoryPrisma.agentProfile.create({
      data: {
        id: 'ap-agent-b',
        userId: 'u-agent-b',
        organizationId: 'org-agent-b',
        agencyName: 'Agent B Travels',
        status: 'APPROVED',
        verificationStatus: 'APPROVED',
        commissionPct: 10,
      },
    });

    await inMemoryPrisma.hotel.create({
      data: {
        id: 'htl-private-sup',
        organizationId: 'org-sup',
        name: 'Private Only Property',
        location: 'Srinagar',
        description: 'Private',
        pricePerNight: 10000,
        images: '[]',
        amenities: '[]',
        visibilityScope: 'PRIVATE_TENANT',
        moderationStatus: 'VERIFIED',
      },
    });
    const sharedHotel = await inMemoryPrisma.hotel.create({
      data: {
        id: 'htl-shared-sup',
        organizationId: 'org-sup',
        name: 'Shared Alpine Resort',
        location: 'Gulmarg',
        description: 'Shared',
        pricePerNight: 20000,
        images: '[]',
        amenities: '[]',
        visibilityScope: 'MARKETPLACE_SHARED',
        moderationStatus: 'VERIFIED',
      },
    });

    // Configure allotment = 2 rooms for 2027-01-10..2027-01-12
    const d1 = new Date('2027-01-10T00:00:00.000Z');
    const d2 = new Date('2027-01-11T00:00:00.000Z');
    await inMemoryPrisma.inventoryAllotment.create({
      data: {
        resourceKey: `HOTEL:${sharedHotel.id}:DELUXE`,
        entityType: 'HOTEL',
        organizationId: 'org-sup',
        hotelId: sharedHotel.id,
        roomCategoryName: 'DELUXE',
        allotmentDate: d1,
        totalUnits: 2,
        bookedUnits: 0,
        heldUnits: 0,
      },
    });
    await inMemoryPrisma.inventoryAllotment.create({
      data: {
        resourceKey: `HOTEL:${sharedHotel.id}:DELUXE`,
        entityType: 'HOTEL',
        organizationId: 'org-sup',
        hotelId: sharedHotel.id,
        roomCategoryName: 'DELUXE',
        allotmentDate: d2,
        totalUnits: 2,
        bookedUnits: 0,
        heldUnits: 0,
      },
    });

    const agentToken = makeToken('agent', 'u-agent-b', { organizationId: 'org-agent-b' });

    const supplyRes = await reqJson(baseUrl, 'GET', '/api/agents/supply', undefined, agentToken);
    assert.equal(supplyRes.status, 200);
    const ids = supplyRes.body.items.map((i: any) => i.id);
    assert.equal(ids.includes(sharedHotel.id), true);
    assert.equal(ids.includes('htl-private-sup'), false);

    // Hold 2 units succeeds
    const holdRes = await reqJson(
      baseUrl,
      'POST',
      '/api/agents/supply/hold',
      {
        itemId: sharedHotel.id,
        category: 'HOTEL',
        roomCategory: 'DELUXE',
        title: 'Shared Alpine Resort',
        netRate: 18000,
        quantityHeld: 2,
        startDate: '2027-01-10',
        endDate: '2027-01-12',
      },
      agentToken
    );
    assert.equal(holdRes.status, 201);
    assert.ok(holdRes.body.hold.id.startsWith('HOLD-'));

    // Second hold for remaining > 0 (now 0 available) returns 409 Conflict
    const overHold = await reqJson(
      baseUrl,
      'POST',
      '/api/agents/supply/hold',
      {
        itemId: sharedHotel.id,
        category: 'HOTEL',
        roomCategory: 'DELUXE',
        title: 'Shared Alpine Resort',
        netRate: 18000,
        quantityHeld: 1,
        startDate: '2027-01-10',
        endDate: '2027-01-12',
      },
      agentToken
    );
    assert.equal(overHold.status, 409);

    // Force hold expiry -> expireStaleRateHolds releases heldUnits back to 0 cleanly
    await inMemoryPrisma.rateHold.update({
      where: { id: holdRes.body.hold.dbId },
      data: { expiresAt: new Date(Date.now() - 60_000) },
    });
    const expiredCount = await expireStaleRateHolds(inMemoryPrisma, new Date());
    assert.equal(expiredCount, 1);

    const slotAfterExpiry = await inMemoryPrisma.inventoryAllotment.findFirst({
      where: { hotelId: sharedHotel.id, allotmentDate: d1 },
    });
    assert.equal(slotAfterExpiry?.heldUnits, 0);

    // Re-acquiring 1 unit now succeeds cleanly, then DELETE releases it
    const reHold = await reqJson(
      baseUrl,
      'POST',
      '/api/agents/supply/hold',
      {
        itemId: sharedHotel.id,
        category: 'HOTEL',
        roomCategory: 'DELUXE',
        title: 'Shared Alpine Resort',
        netRate: 18000,
        quantityHeld: 1,
        startDate: '2027-01-10',
        endDate: '2027-01-12',
      },
      agentToken
    );
    assert.equal(reHold.status, 201);

    const releaseRes = await reqJson(
      baseUrl,
      'DELETE',
      `/api/agents/supply/holds/${reHold.body.hold.id}`,
      undefined,
      agentToken
    );
    assert.equal(releaseRes.status, 200);
    assert.equal(releaseRes.body.hold.status, 'RELEASED');
  });

  it('keeps allotment edits scoped, atomic and consistent with existing holds and reservations', async () => {
    const { acquireSupplyHold, releaseRateHold } = require('../src/lib/inventoryExchange');
    const organizationId = 'org-lake';
    const itemId = 'lake-hotel';
    await inMemoryPrisma.organization.create({ data: { id: organizationId, name: 'Lake', slug: organizationId } });
    await inMemoryPrisma.hotel.create({ data: { id: itemId, organizationId, name: 'Lake hotel' } });
    const ops = makeToken('operations', 'lake-ops', { organizationId });
    const other = makeToken('operations', 'hill-ops', { organizationId: 'org-hill' });
    const dates = { entityType: 'HOTEL', itemId, startDate: '2099-07-20', endDate: '2099-07-22' };
    const save = (values: Record<string, unknown>, token = ops) => reqJson(baseUrl, 'POST', '/api/vendors/allotments',
      { ...dates, totalUnits: 2, ...values }, token);
    const restricted = makeToken('operations', 'other-desk', { organizationId, propertyScope: 'other-property' });
    assert.equal((await save({}, other)).status, 403);
    assert.equal((await save({}, restricted)).status, 403);
    for (const invalid of [
      { endDate: 'invalid' }, { startDate: '2099-02-31', endDate: '2099-03-05' }, { endDate: '2099-07-19' },
      { totalUnits: -1 }, { totalUnits: 1.5 }, { totalUnits: 2147483648 }, { netRate: -1 },
    ]) assert.equal((await save(invalid)).status, 409);
    for (const invalid of [
      { totalUnits: '' }, { totalUnits: null }, { netRate: false }, { isBlocked: 'false' },
      { roomCategory: '  !!!' }, { roomCategory: ['Deluxe'] }, { endDate: false },
    ]) assert.equal((await save(invalid)).status, 400);
    assert.equal(await inMemoryPrisma.inventoryAllotment.count(), 0);
    assert.equal((await save({ totalUnits: '2', netRate: '1400.50' })).status, 200);
    const read = (token: string) => reqJson(baseUrl, 'GET', `/api/vendors/allotments?itemId=${itemId}`, undefined, token);
    assert.equal((await read(ops)).body.length, 2);
    assert.deepEqual((await read(restricted)).body, []);
    assert.deepEqual((await read(other)).body, []);
    const hold = await acquireSupplyHold({
      ...dates, buyerOrgId: organizationId, startDate: '2099-07-21', roomCategory: 'Suite', quantityHeld: 2,
    });
    assert.equal((await save({ totalUnits: 1 })).status, 409);
    assert.equal((await save({ roomCategory: 'Suite' })).status, 409);
    const slots = await inMemoryPrisma.inventoryAllotment.findMany({ orderBy: { allotmentDate: 'asc' } });
    assert.deepEqual(slots.map((slot: any) => [slot.totalUnits, slot.heldUnits]), [[2, 0], [2, 2]]);
    await releaseRateHold(hold.holdCode, organizationId);
    const booked = await reqJson(baseUrl, 'POST', '/api/hospitality/reservations', {
      hotelId: itemId, guestName: 'Lake guest', checkIn: dates.startDate, checkOut: dates.endDate,
      roomsCount: 2, roomType: 'Suite', dispatchEmailImmediately: false,
    }, ops);
    assert.equal(booked.status, 201);
    assert.equal((await save({ roomCategory: 'Suite' })).status, 409);
    assert.equal((await save({ totalUnits: 1 })).status, 409);
    const reservation = `/api/hospitality/reservations/${booked.body.id}`;
    assert.equal((await reqJson(baseUrl, 'PATCH', reservation, { status: 'Cancelled' }, ops)).status, 200);
    assert.equal((await save({ roomCategory: 'Suite' })).status, 200);
    assert.equal((await save({ totalUnits: 0 })).status, 200);
    assert.equal((await reqJson(baseUrl, 'POST', `${reservation}/override-status`, {
      newStatus: 'Confirmed', reason: 'Reopen after releasing rooms',
    }, ops)).status, 409);
  });

  it('restricts supplier allotments to the owner of the listing within one organization', async () => {
    const organizationId = 'org-shared';
    for (const id of ['lake', 'hill']) {
      await inMemoryPrisma.user.create({ data: { id, email: `${id}@test.local`, role: 'supplier', organizationId } });
      await inMemoryPrisma.supplier.create({ data: { id: `supplier-${id}`, userId: id, organizationId, verificationStatus: 'VERIFIED' } });
    }
    const lake = makeToken('supplier', 'lake', { organizationId });
    const hill = makeToken('supplier', 'hill', { organizationId });
    const path = '/api/vendors/allotments';
    for (const owner of ['lake', 'supplier-lake']) {
      const itemId = `listing-${owner}`;
      await inMemoryPrisma.vendorListing.create({ data: { id: itemId, organizationId, vendorId: owner } });
      const data = { itemId, entityType: 'LISTING', totalUnits: 1, startDate: '2099-07-20' };
      assert.equal((await reqJson(baseUrl, 'POST', path, data, lake)).status, 200);
      assert.equal((await reqJson(baseUrl, 'POST', path, data, hill)).status, 403);
    }
    assert.equal((await reqJson(baseUrl, 'GET', path, undefined, lake)).body.length, 2);
    assert.deepEqual((await reqJson(baseUrl, 'GET', path, undefined, hill)).body, []);
  });

  it('prevents hotel reservation overbooking (409) when HotelRoom / InventoryAllotment capacity is exhausted and disables UUID public fallback', async () => {
    await inMemoryPrisma.organization.create({
      data: { id: 'org-hosp', name: 'Hosp Org', slug: 'org-hosp', status: 'ACTIVE' },
    });
    const hotel = await inMemoryPrisma.hotel.create({
      data: {
        id: 'htl-cap-2',
        organizationId: 'org-hosp',
        name: '2-Room Boutique Lodge',
        location: 'Srinagar',
        description: 'Boutique',
        pricePerNight: 9000,
        images: '[]',
        amenities: '[]',
      },
    });
    await inMemoryPrisma.hotelRoom.create({
      data: { hotelId: hotel.id, roomNumber: '101', floor: 1, status: 'AVAILABLE' },
    });
    await inMemoryPrisma.hotelRoom.create({
      data: { hotelId: hotel.id, roomNumber: '102', floor: 1, status: 'AVAILABLE' },
    });

    const opsToken = makeToken('operations', 'u-ops-hosp', { organizationId: 'org-hosp' });

    // Create 1 reservation for 2 rooms -> succeeds (21.1% capacity left = 0)
    const first = await reqJson(
      baseUrl,
      'POST',
      '/api/hospitality/reservations',
      {
        hotelId: hotel.id,
        guestName: 'Guest One',
        checkIn: '2027-02-01',
        checkOut: '2027-02-04',
        roomsCount: 2,
        contractRate: 8000,
        totalAmount: 50000,
        dispatchEmailImmediately: false,
      },
      opsToken
    );
    assert.equal(first.status, 201);

    // Overlapping reservation for 1 more room -> blocked with 409 Conflict
    const overbooked = await reqJson(
      baseUrl,
      'POST',
      '/api/hospitality/reservations',
      {
        hotelId: hotel.id,
        guestName: 'Guest Two',
        checkIn: '2027-02-02',
        checkOut: '2027-02-05',
        roomsCount: 1,
        contractRate: 8000,
        totalAmount: 25000,
        dispatchEmailImmediately: false,
      },
      opsToken
    );
    assert.equal(overbooked.status, 409);
    assert.equal(overbooked.body.code, 'INVENTORY_CONFLICT');
    const amend = (data: Record<string, unknown>) => reqJson(baseUrl, 'PATCH',
      `/api/hospitality/reservations/${first.body.id}`, data, opsToken);
    assert.equal((await amend({ roomsCount: 3 })).status, 409);
    assert.equal((await inMemoryPrisma.hotelReservation.findUnique({ where: { id: first.body.id } })).roomsCount, 2);
    assert.equal((await amend({ roomsCount: 1 })).status, 200);
    assert.equal((await amend({ roomsCount: 2 })).status, 200);

    // Public lookup by reservation UUID returns 404 even if secureToken is nulled out (P2-3 closed),
    // and valid secureToken response never echoes raw secureToken back.
    const validPublic = await reqJson(
      baseUrl,
      'GET',
      `/api/hospitality/public/${first.body.secureToken}`
    );
    assert.equal(validPublic.status, 200);
    assert.equal(validPublic.body.secureToken, undefined);

    await inMemoryPrisma.hotelReservation.update({
      where: { id: first.body.id },
      data: { secureToken: null },
    });
    const uuidFallback = await reqJson(
      baseUrl,
      'GET',
      `/api/hospitality/public/${first.body.id}`
    );
    assert.equal(uuidFallback.status, 404);
  });

  it('matches only tenant/shared available cabs cleanly in triggerAutoSupplierDispatch without placeholder strings', async () => {
    await inMemoryPrisma.organization.create({
      data: { id: 'org-dispatch', name: 'Dispatch Tenant', slug: 'org-dispatch', status: 'ACTIVE' },
    });
    await inMemoryPrisma.organization.create({
      data: { id: 'org-other', name: 'Other Private Fleet', slug: 'org-other', status: 'ACTIVE' },
    });

    await inMemoryPrisma.cab.create({
      data: {
        id: 'cab-other-private',
        organizationId: 'org-other',
        name: 'Private Fleet SUV',
        type: 'SUV',
        capacity: 7,
        basePrice: 4000,
        pricePerKm: 25,
        plateNumber: 'JK-01-PRIV',
        isActive: true,
        verificationStatus: 'APPROVED',
        visibilityScope: 'PRIVATE_TENANT',
      },
    });
    const realCab = await inMemoryPrisma.cab.create({
      data: {
        id: 'cab-dispatch-own',
        organizationId: 'org-dispatch',
        name: 'Innova Crysta Real',
        type: 'SUV',
        capacity: 6,
        basePrice: 3500,
        pricePerKm: 22,
        plateNumber: 'JK-01-REAL-99',
        driverName: 'Tariq Ahmad',
        driverPhone: '+919906123456',
        isActive: true,
        verificationStatus: 'APPROVED',
        visibilityScope: 'PRIVATE_TENANT',
      },
    });

    const inquiry = await inMemoryPrisma.inquiry.create({
      data: {
        id: 'inq-auto-1',
        organizationId: 'org-dispatch',
        customerName: 'Aarav Sharma',
        email: 'aarav@example.com',
        phone: '+919811112222',
        destination: 'Gulmarg',
        budget: '45000',
        travelStartDate: new Date('2027-03-10T00:00:00.000Z'),
        travelEndDate: new Date('2027-03-14T00:00:00.000Z'),
      },
    });

    await bookingAutomationService.triggerAutoSupplierDispatch(inquiry, ioSpy);

    const createdRes = await inMemoryPrisma.cabReservation.findFirst({
      where: { inquiryId: inquiry.id },
    });
    assert.ok(createdRes);
    assert.equal(createdRes.cabId, realCab.id);
    assert.equal(createdRes.organizationId, 'org-dispatch');
    assert.equal(createdRes.vehicleRegNo, 'JK-01-REAL-99');
    assert.equal(createdRes.driverName, 'Tariq Ahmad');
    assert.notEqual(createdRes.vehicleRegNo, 'JK-01-TEMP');
    assert.notEqual(createdRes.driverPhone, '+91 94190 00000');
  });
});
