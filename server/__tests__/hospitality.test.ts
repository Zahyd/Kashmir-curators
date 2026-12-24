import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { Server as SocketIOServer } from 'socket.io';
import { resetTestState, inMemoryPrisma } from './helpers/testHarness';

const { io: ioClient } = require('socket.io-client');

const { configureSocketServer } = require('../src/lib/socketSetup');
const authRoutes = require('../src/routes/authRoutes').default;
const hotelRoutes = require('../src/routes/hotelRoutes').default;
const hotelReservationRoutes = require('../src/routes/hotelReservationRoutes').default;
const attendanceRoutes = require('../src/routes/attendanceRoutes').default;
const portalAccessRoutes = require('../src/routes/portalAccessRoutes').default;

function makeToken(role: string, id: string, extra: Record<string, any> = {}) {
  return jwt.sign(
    { id, email: `${id}@kashmircurators.com`, role, name: id, ...extra },
    process.env.JWT_SECRET!,
    { algorithm: 'HS256' }
  );
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  body?: any,
  token?: string,
  extraHeaders: Record<string, string> = {}
) {
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extraHeaders,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let parsed: any = text;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Plain text / empty 204
  }
  return { status: res.status, body: parsed };
}

function connectSocket(baseUrl: string, opts: { token?: string; portalKey?: string } = {}) {
  return ioClient(baseUrl, {
    transports: ['websocket', 'polling'],
    reconnection: false,
    forceNew: true,
    auth: {
      ...(opts.token ? { token: opts.token } : {}),
      ...(opts.portalKey ? { portalKey: opts.portalKey } : {}),
    },
  });
}

describe('Hospitality Portal Full-Stack Integration, RBAC, Tenant Scoping & Real-Time Sync', () => {
  let server: http.Server;
  let ioServer: SocketIOServer;
  let baseUrl = '';

  before(async () => {
    const app = express();
    app.use(express.json());
    server = http.createServer(app);
    ioServer = new SocketIOServer(server, {
      pingInterval: 5000,
      pingTimeout: 3000,
      cors: { origin: '*' },
    });
    configureSocketServer(ioServer);

    app.use((req: any, _res, next) => {
      req.io = ioServer;
      next();
    });

    app.use('/api/auth', authRoutes);
    app.use('/api/hotels', hotelRoutes);
    app.use('/api/hospitality', hotelReservationRoutes);
    app.use('/api/attendance', attendanceRoutes);
    app.use('/api/portal-keys', portalAccessRoutes);

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address() as any;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    ioServer.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    resetTestState();
  });

  it('fixes ReservationsController KPI vendorSettlement organizationId error & serves real live KPIs', async () => {
    const adminToken = makeToken('admin', 'admin-kpi', {
      employeeCode: 'ADMIN001',
      organizationId: 'kc-primary-dmc',
    });
    const platformAdminToken = makeToken('admin', 'platform-admin-kpi', {
      employeeCode: 'ADMIN999',
    });

    const hotel = await inMemoryPrisma.hotel.create({
      data: {
        id: 'hotel-kpi-1',
        name: 'Dal Heritage Palace',
        location: 'Srinagar',
        starRating: 5,
        pricePerNight: 12000,
        image: '/images/h1.jpg',
        description: 'Lakefront stay',
        amenities: JSON.stringify(['WiFi']),
        roomTypes: JSON.stringify(['Deluxe']),
      },
    });
    const otherTenantHotel = await inMemoryPrisma.hotel.create({
      data: {
        id: 'hotel-kpi-tenant-b',
        name: 'External Tenant Resort',
        location: 'Gulmarg',
        starRating: 5,
        pricePerNight: 25000,
        image: '/images/h2.jpg',
        description: 'Isolated',
        amenities: JSON.stringify([]),
        roomTypes: JSON.stringify([]),
        organizationId: 'org-tenant-b',
      },
    });

    const inDate = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    const outDate = new Date(Date.now() + 60 * 60 * 60 * 1000).toISOString();

    await inMemoryPrisma.hotelReservation.create({
      data: {
        hotelId: hotel.id,
        guestName: 'Aarav Sharma',
        checkIn: inDate,
        checkOut: outDate,
        roomType: 'Deluxe',
        roomsCount: 1,
        contractRate: 10000,
        totalAmount: 14000,
        hotelDues: 10000,
        status: 'Confirmed',
        confirmationStage: 'HOTEL_CONFIRMED',
      },
    });
    await inMemoryPrisma.hotelReservation.create({
      data: {
        hotelId: otherTenantHotel.id,
        guestName: 'Tenant B Guest',
        checkIn: inDate,
        checkOut: outDate,
        roomType: 'Suite',
        roomsCount: 1,
        contractRate: 50000,
        totalAmount: 90000,
        hotelDues: 50000,
        status: 'Confirmed',
        confirmationStage: 'HOTEL_CONFIRMED',
        organizationId: 'org-tenant-b',
      },
    });

    await inMemoryPrisma.vendorSettlement.create({
      data: {
        hotelId: hotel.id,
        amount: 6000,
        commissionDues: 500,
        netPaid: 5500,
        status: 'COMPLETED',
        transactionRef: 'NEFT-LIVE-001',
      },
    });
    await inMemoryPrisma.vendorSettlement.create({
      data: {
        hotelId: otherTenantHotel.id,
        amount: 40000,
        commissionDues: 0,
        netPaid: 40000,
        status: 'COMPLETED',
        transactionRef: 'NEFT-TENANT-B',
      },
    });

    const kpiAll = await reqJson(
      baseUrl,
      'GET',
      '/api/hospitality/operations/kpi-summary?hotelId=ALL',
      undefined,
      adminToken
    );
    assert.equal(kpiAll.status, 200);
    assert.equal(kpiAll.body.totalReservations, 1);
    assert.equal(kpiAll.body.hotelConfirmed, 1);
    assert.equal(kpiAll.body.totalRevenue, 14000);
    assert.equal(kpiAll.body.outstandingHotelPayments, 4500);

    const kpiSingle = await reqJson(
      baseUrl,
      'GET',
      `/api/hospitality/operations/kpi-summary?hotelId=${hotel.id}`,
      undefined,
      adminToken
    );
    assert.equal(kpiSingle.status, 200);
    assert.equal(kpiSingle.body.totalReservations, 1);
    assert.equal(kpiSingle.body.outstandingHotelPayments, 4500);

    const dashAll = await reqJson(
      baseUrl,
      'GET',
      '/api/hotels/operations/dashboard?hotelId=ALL',
      undefined,
      adminToken
    );
    assert.equal(dashAll.status, 200);
    assert.equal(dashAll.body.totalHotels, 1);
    assert.equal(dashAll.body.outstandingSettlement, 4500);

    // Unscoped platform superadmin sees both tenants without vendorSettlement.organizationId error
    const platformKpiAll = await reqJson(
      baseUrl,
      'GET',
      '/api/hospitality/operations/kpi-summary?hotelId=ALL',
      undefined,
      platformAdminToken
    );
    assert.equal(platformKpiAll.status, 200);
    assert.equal(platformKpiAll.body.totalReservations, 2);
  });

  it('executes complete CRUD across Hotels, Categories, Rooms, Tariffs, Housekeeping, Maintenance, Winter Ops & Settlements', async () => {
    const adminToken = makeToken('admin', 'admin-crud', { employeeCode: 'ADMIN001' });
    const financeToken = makeToken('finance', 'fin-crud', { employeeCode: 'FIN001' });

    // 1. Hotel Create, Update, Bank Details Update, Validation
    const badHotel = await reqJson(baseUrl, 'POST', '/api/hotels', { location: 'Pahalgam' }, adminToken);
    assert.equal(badHotel.status, 400);

    const createdHotel = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels',
      {
        name: 'Lidder Alpine Resort',
        location: 'Pahalgam',
        starRating: 4,
        pricePerNight: 9500,
        receptionEmail: 'desk@lidder.test',
        whatsappNumber: '+919900112233',
        managerName: 'Tariq Bhat',
        paymentTerms: 'Weekly Tuesday NEFT',
        commissionStructure: '12% B2B Margin',
      },
      adminToken
    );
    assert.equal(createdHotel.status, 201);
    const hotelId = createdHotel.body.id;
    assert.equal(createdHotel.body.receptionEmail, 'desk@lidder.test');

    const bankUpdate = await reqJson(
      baseUrl,
      'PATCH',
      `/api/hotels/${hotelId}/bank-details`,
      {
        bankAccountName: 'Lidder Hospitality Pvt Ltd',
        bankName: 'HDFC Bank',
        bankAccountNumber: '50200012349876',
        bankIfsc: 'hdfc0001234',
        paymentTerms: 'Net 7 Days',
      },
      financeToken
    );
    assert.equal(bankUpdate.status, 200);
    assert.equal(bankUpdate.body.bankDetails.bankIfsc, 'HDFC0001234');

    // 2. Room Category CRUD
    const badCat = await reqJson(baseUrl, 'POST', '/api/hotels/operations/categories', { hotelId }, adminToken);
    assert.equal(badCat.status, 400);

    const catRes = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels/operations/categories',
      {
        hotelId,
        name: 'River View Chalet',
        basePrice: 11000,
        capacity: 2,
        maxOccupancy: 3,
        amenities: ['Heater', 'Balcony'],
      },
      adminToken
    );
    assert.equal(catRes.status, 201);
    const categoryId = catRes.body.id;

    // 3. Physical Room CRUD + hotelId=ALL query support
    const roomRes = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels/operations/rooms',
      {
        hotelId,
        categoryId,
        roomNumber: 'C-101',
        floor: 'Ground',
        bukhariActive: true,
      },
      adminToken
    );
    assert.equal(roomRes.status, 201);
    const roomId = roomRes.body.id;

    const allRoomsRes = await reqJson(baseUrl, 'GET', '/api/hotels/operations/rooms?hotelId=ALL', undefined, adminToken);
    assert.equal(allRoomsRes.status, 200);
    assert.equal(allRoomsRes.body.length, 1);

    // 4. Seasonal Tariffs CRUD (Create, Update, Delete + Date Validation)
    const badTariff = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels/operations/tariffs',
      {
        categoryId,
        seasonName: 'Invalid Window',
        startDate: '2026-12-20',
        endDate: '2026-12-10',
        multiplier: 1.5,
      },
      financeToken
    );
    assert.equal(badTariff.status, 400);

    const tariffCreate = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels/operations/tariffs',
      {
        categoryId,
        seasonName: 'Winter Snow Peak',
        startDate: '2026-12-15',
        endDate: '2027-01-15',
        multiplier: 1.4,
      },
      financeToken
    );
    assert.equal(tariffCreate.status, 201);
    const tariffId = tariffCreate.body.id;

    const tariffPatch = await reqJson(
      baseUrl,
      'PATCH',
      `/api/hotels/operations/tariffs/${tariffId}`,
      { multiplier: 1.55, flatRate: 17000 },
      financeToken
    );
    assert.equal(tariffPatch.status, 200);
    assert.equal(tariffPatch.body.multiplier, 1.55);

    const tariffDel = await reqJson(baseUrl, 'DELETE', `/api/hotels/operations/tariffs/${tariffId}`, undefined, financeToken);
    assert.equal(tariffDel.status, 204);

    // 5. Housekeeping & Maintenance CRUD
    const hkCreate = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels/operations/housekeeping',
      { hotelId, roomNumber: 'C-101', taskType: 'DEEP_CLEAN', priority: 'HIGH', assignedTo: 'Bilal' },
      adminToken
    );
    assert.equal(hkCreate.status, 201);
    const hkPatch = await reqJson(
      baseUrl,
      'PATCH',
      `/api/hotels/operations/housekeeping/${hkCreate.body.id}`,
      { status: 'INSPECTED', inspectedBy: 'Supervisor' },
      adminToken
    );
    assert.equal(hkPatch.status, 200);
    assert.equal(hkPatch.body.status, 'INSPECTED');
    const roomAfterHk = await inMemoryPrisma.hotelRoom.findUnique({ where: { id: roomId } });
    assert.equal(roomAfterHk.housekeeping, 'INSPECTED');
    const hkDel = await reqJson(baseUrl, 'DELETE', `/api/hotels/operations/housekeeping/${hkCreate.body.id}`, undefined, adminToken);
    assert.equal(hkDel.status, 204);

    const maintCreate = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels/operations/maintenance',
      { hotelId, roomNumber: 'C-101', task: 'Bukhari flue check', priority: 'HIGH', cost: 1500 },
      adminToken
    );
    assert.equal(maintCreate.status, 201);
    const maintResolve = await reqJson(
      baseUrl,
      'PATCH',
      `/api/hotels/operations/maintenance/${maintCreate.body.id}`,
      { status: 'RESOLVED' },
      adminToken
    );
    assert.equal(maintResolve.status, 200);
    const maintDel = await reqJson(baseUrl, 'DELETE', `/api/hotels/operations/maintenance/${maintCreate.body.id}`, undefined, adminToken);
    assert.equal(maintDel.status, 204);

    // 6. Winter Ops CRUD
    const winterCreate = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels/operations/winter-ops',
      { hotelId, bukhariStatus: 'OPERATIONAL', firewoodStockDays: 14, generatorFuelPct: 92 },
      adminToken
    );
    assert.equal(winterCreate.status, 201);
    const winterPatch = await reqJson(
      baseUrl,
      'PATCH',
      `/api/hotels/operations/winter-ops/${winterCreate.body.id}`,
      { firewoodStockDays: 10 },
      adminToken
    );
    assert.equal(winterPatch.status, 200);
    assert.equal(winterPatch.body.firewoodStockDays, 10);
    const winterLogs = await reqJson(baseUrl, 'GET', `/api/hotels/operations/winter-ops/logs?hotelId=${hotelId}`, undefined, adminToken);
    assert.equal(winterLogs.status, 200);
    assert.equal(winterLogs.body.length, 1);

    // 7. Settlement Ledger & Payout CRUD (zero mock data)
    const settCreate = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels/operations/settlements',
      {
        hotelId,
        amount: 20000,
        commissionDues: 2000,
        netPaid: 18000,
        status: 'PENDING',
        transactionRef: 'UTR-991100',
        notes: 'Batch payout',
      },
      financeToken
    );
    assert.equal(settCreate.status, 201);
    assert.equal(settCreate.body.bankAccountNumber, '50200012349876');

    const settPatch = await reqJson(
      baseUrl,
      'PATCH',
      `/api/hotels/operations/settlements/${settCreate.body.id}`,
      { status: 'COMPLETED', transactionRef: 'NEFT-FINAL-88' },
      financeToken
    );
    assert.equal(settPatch.status, 200);
    assert.equal(settPatch.body.status, 'COMPLETED');

    const ledgerRes = await reqJson(
      baseUrl,
      'GET',
      `/api/hotels/operations/settlements/ledger?hotelId=${hotelId}`,
      undefined,
      financeToken
    );
    assert.equal(ledgerRes.status, 200);
    assert.equal(ledgerRes.body.hotelBankDetails.bankAccountName, 'Lidder Hospitality Pvt Ltd');
    assert.equal(ledgerRes.body.summary.totalSettled, 18000);
    assert.ok(!JSON.stringify(ledgerRes.body).includes('NEFT-JKB-894102'));
    assert.ok(!JSON.stringify(ledgerRes.body).includes('Chinar Heritage Stays LLP'));

    const settDel = await reqJson(baseUrl, 'DELETE', `/api/hotels/operations/settlements/${settCreate.body.id}`, undefined, financeToken);
    assert.equal(settDel.status, 204);

    // Clean up Room, Category, Hotel
    assert.equal((await reqJson(baseUrl, 'DELETE', `/api/hotels/operations/rooms/${roomId}`, undefined, adminToken)).status, 204);
    assert.equal((await reqJson(baseUrl, 'DELETE', `/api/hotels/operations/categories/${categoryId}`, undefined, adminToken)).status, 204);
    assert.equal((await reqJson(baseUrl, 'DELETE', `/api/hotels/${hotelId}`, undefined, adminToken)).status, 204);
  });

  it('enforces role-segmented RBAC across Hospitality, Operations, Finance, Sales, Driver, Tourist & Portal Keys', async () => {
    const hotel = await inMemoryPrisma.hotel.create({
      data: {
        name: 'RBAC Palace',
        location: 'Srinagar',
        starRating: 5,
        pricePerNight: 10000,
        image: '/images/h.jpg',
        description: 'RBAC',
        amenities: '[]',
        roomTypes: '[]',
      },
    });
    const cat = await inMemoryPrisma.roomCategory.create({
      data: { hotelId: hotel.id, name: 'Suite', basePrice: 12000, amenities: '[]' },
    });
    const room = await inMemoryPrisma.hotelRoom.create({
      data: { hotelId: hotel.id, categoryId: cat.id, roomNumber: '101' },
    });
    const rate = await inMemoryPrisma.seasonalRate.create({
      data: {
        categoryId: cat.id,
        seasonName: 'Peak',
        startDate: new Date('2026-06-01'),
        endDate: new Date('2026-07-01'),
        multiplier: 1.2,
      },
    });
    const resRecord = await inMemoryPrisma.hotelReservation.create({
      data: {
        hotelId: hotel.id,
        guestName: 'RBAC Guest',
        checkIn: new Date('2026-06-10'),
        checkOut: new Date('2026-06-12'),
        roomType: 'Suite',
        contractRate: 10000,
        totalAmount: 12000,
        hotelDues: 10000,
      },
    });

    await inMemoryPrisma.portalAccessKey.create({
      data: {
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-RBAC1',
        assignedName: 'Desk Agent',
        status: 'ACTIVE',
      },
    });
    await inMemoryPrisma.portalAccessKey.create({
      data: {
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-EXP1',
        assignedName: 'Expired Agent',
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() - 60_000),
      },
    });

    const opsToken = makeToken('operations', 'ops-1', { employeeCode: 'OPS001' });
    const finToken = makeToken('finance', 'fin-1', { employeeCode: 'FIN001' });
    const salesToken = makeToken('sales', 'sales-1', { employeeCode: 'SALES001' });
    const driverToken = makeToken('driver', 'drv-1');
    const touristToken = makeToken('user', 'usr-1');

    // Unauthenticated -> 401
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hospitality/operations/kpi-summary')).status, 401);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hotels/operations/categories')).status, 401);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hotels/operations/tariffs')).status, 401);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hotels/operations/rooms')).status, 401);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hotels/operations/settlements/ledger')).status, 401);

    // Expired portal key -> 403
    assert.equal(
      (await reqJson(baseUrl, 'GET', '/api/hospitality/reservations', undefined, undefined, { 'x-portal-key': 'KC-HOSP-EXP1' })).status,
      403
    );

    // Non-hospitality -> 403
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hospitality/reservations', undefined, driverToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hospitality/reservations', undefined, touristToken)).status, 403);

    await inMemoryPrisma.portalAccessKey.create({ data: {
      portalType: 'HOSPITALITY', accessKey: 'KC-HOSP-SCOPE1', assignedName: 'Other desk',
      propertyScope: 'another-property', status: 'ACTIVE',
    } });
    const restricted = { 'x-portal-key': 'KC-HOSP-SCOPE1' };
    for (const resource of ['rooms', 'categories', 'maintenance', 'housekeeping']) {
      const path = `/api/hotels/operations/${resource}`;
      const list = await reqJson(baseUrl, 'GET', `${path}?hotelId=${room.hotelId}`, undefined, undefined, restricted);
      assert.equal(list.status, 200);
      assert.deepEqual(list.body, []);
      if (resource === 'rooms' || resource === 'categories') {
        const id = resource === 'rooms' ? room.id : room.categoryId;
        assert.equal((await reqJson(baseUrl, 'DELETE', `${path}/${id}`, undefined, undefined, restricted)).status, 403);
      } else {
        const body = { hotelId: room.hotelId, roomNumber: room.roomNumber, task: 'Heating' };
        assert.equal((await reqJson(baseUrl, 'POST', path, body, undefined, restricted)).status, 403);
      }
    }

    // KC-HOSP portal key: operations access ON, finance/delete/override/directory OFF
    assert.equal(
      (await reqJson(baseUrl, 'GET', '/api/hospitality/reservations', undefined, undefined, { 'x-portal-key': 'KC-HOSP-RBAC1' })).status,
      200
    );
    assert.equal(
      (
        await reqJson(
          baseUrl,
          'PATCH',
          `/api/hotels/operations/rooms/${room.id}`,
          { housekeeping: 'INSPECTED' },
          undefined,
          { 'x-portal-key': 'KC-HOSP-RBAC1' }
        )
      ).status,
      200
    );
    assert.equal(
      (
        await reqJson(
          baseUrl,
          'GET',
          '/api/hotels/operations/settlements/ledger',
          undefined,
          undefined,
          { 'x-portal-key': 'KC-HOSP-RBAC1' }
        )
      ).status,
      403
    );
    assert.equal(
      (
        await reqJson(
          baseUrl,
          'PATCH',
          `/api/hotels/operations/tariffs/${rate.id}`,
          { multiplier: 1.9 },
          undefined,
          { 'x-portal-key': 'KC-HOSP-RBAC1' }
        )
      ).status,
      403
    );
    assert.equal(
      (
        await reqJson(
          baseUrl,
          'DELETE',
          `/api/hospitality/${resRecord.id}`,
          undefined,
          undefined,
          { 'x-portal-key': 'KC-HOSP-RBAC1' }
        )
      ).status,
      403
    );

    // OPS001: hotels/reservations ON, settlements/tariffs OFF
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hotels/operations/settlements/ledger', undefined, opsToken)).status, 403);
    assert.equal(
      (await reqJson(baseUrl, 'POST', '/api/hotels/operations/tariffs', { categoryId: cat.id, seasonName: 'New', startDate: '2026-08-01', endDate: '2026-08-10', multiplier: 1.1 }, opsToken)).status,
      403
    );
    assert.equal((await reqJson(baseUrl, 'PATCH', `/api/hotels/${hotel.id}/bank-details`, { bankName: 'Blocked' }, opsToken)).status, 403);

    // FIN001: settlements & tariffs ON, operations mutations OFF
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hotels/operations/settlements/ledger', undefined, finToken)).status, 200);
    assert.equal((await reqJson(baseUrl, 'PATCH', `/api/hotels/operations/tariffs/${rate.id}`, { multiplier: 1.3 }, finToken)).status, 200);
    assert.equal((await reqJson(baseUrl, 'PATCH', `/api/hospitality/${resRecord.id}`, { specialRequests: 'Blocked' }, finToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'PATCH', `/api/hotels/operations/rooms/${room.id}`, { status: 'OCCUPIED' }, finToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/hotels', { name: 'Blocked', location: 'Srinagar' }, finToken)).status, 403);

    // SALES001: read-only GET 200, all mutations 403, finance 403
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hospitality/reservations', undefined, salesToken)).status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hotels/operations/tariffs', undefined, salesToken)).status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/hotels/operations/settlements/ledger', undefined, salesToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'PATCH', `/api/hospitality/${resRecord.id}`, { specialRequests: 'Nope' }, salesToken)).status, 403);
    assert.equal((await reqJson(baseUrl, 'PATCH', `/api/hotels/operations/tariffs/${rate.id}`, { multiplier: 1.5 }, salesToken)).status, 403);

    // teamLogin KC-HOSP prefix maps to hospitality role
    await inMemoryPrisma.user.create({
      data: { email: 'hospdesk@thekashmircurators.com', name: 'Desk Lead', role: 'hospitality', employeeCode: 'KC-HOSP-TEAM1' },
    });
    const teamLoginRes = await reqJson(baseUrl, 'POST', '/api/auth/team-login', { code: 'KC-HOSP-NEW01' });
    assert.equal(teamLoginRes.status, 200);
    const createdTeam = await inMemoryPrisma.user.findFirst({ where: { employeeCode: 'KC-HOSP-NEW01' } });
    assert.equal(createdTeam.role, 'hospitality');
  });

  it('includes PortalAccessKey hospitality users in attendance live-presence & reports and emits tenant-isolated Socket.IO + SSE events', async () => {
    await inMemoryPrisma.portalAccessKey.create({
      data: {
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-LIVE1',
        assignedName: 'Nadia Reception',
        designation: 'Front Office Officer',
        status: 'ACTIVE',
      },
    });
    const adminToken = makeToken('admin', 'admin-rt', { employeeCode: 'ADMIN001' });
    const financeToken = makeToken('finance', 'fin-rt', { employeeCode: 'FIN001' });
    const tenantBToken = makeToken('hospitality', 'hosp-b', {
      employeeCode: 'TENANTB1',
      organizationId: 'org-tenant-b',
    });

    // PortalAccessKey user clocks in -> shows in admin's live-presence & reports
    const clockInRes = await reqJson(
      baseUrl,
      'POST',
      '/api/attendance/clock-in',
      { assignedDesk: 'Dal Desk' },
      undefined,
      { 'x-portal-key': 'KC-HOSP-LIVE1' }
    );
    assert.equal(clockInRes.status, 200);

    const presenceRes = await reqJson(baseUrl, 'GET', '/api/attendance/live-presence', undefined, adminToken);
    assert.equal(presenceRes.status, 200);
    assert.ok(presenceRes.body.presenceList.some((p: any) => p.employeeCode === 'KC-HOSP-LIVE1'));

    const reportsRes = await reqJson(baseUrl, 'GET', '/api/attendance/reports', undefined, adminToken);
    assert.equal(reportsRes.status, 200);
    assert.ok(reportsRes.body.some((r: any) => r.employeeCode === 'KC-HOSP-LIVE1'));

    // Real-time Socket.IO & SSE tenant-scoped broadcast verification
    const hotel = await inMemoryPrisma.hotel.create({
      data: {
        name: 'Sync Houseboat',
        location: 'Dal Lake',
        starRating: 5,
        pricePerNight: 15000,
        image: '/images/hb.jpg',
        description: 'Realtime',
        amenities: '[]',
        roomTypes: '[]',
      },
    });
    const cat = await inMemoryPrisma.roomCategory.create({
      data: { hotelId: hotel.id, name: 'Royal Deck', basePrice: 15000, amenities: '[]' },
    });

    const defaultSocket = connectSocket(baseUrl, { portalKey: 'KC-HOSP-LIVE1' });
    const tenantBSocket = connectSocket(baseUrl, { token: tenantBToken });

    await Promise.all([
      new Promise<void>((res, rej) => {
        defaultSocket.on('connect', () => defaultSocket.emit('join-hospitality', (ack: any) => (ack?.ok ? res() : rej(new Error(ack?.error)))));
        defaultSocket.on('connect_error', rej);
      }),
      new Promise<void>((res, rej) => {
        tenantBSocket.on('connect', () => tenantBSocket.emit('join-hospitality', (ack: any) => (ack?.ok ? res() : rej(new Error(ack?.error)))));
        tenantBSocket.on('connect_error', rej);
      }),
    ]);

    const legacySseRes = await fetch(`${baseUrl}/api/hospitality/stream?portalKey=KC-HOSP-LIVE1`);
    assert.equal(legacySseRes.status, 401);

    const sseTicketRes = await reqJson(
      baseUrl,
      'POST',
      '/api/auth/sse-ticket',
      undefined,
      undefined,
      { 'x-portal-key': 'KC-HOSP-LIVE1' }
    );
    assert.equal(sseTicketRes.status, 200);

    const abortSse = new AbortController();
    const sseRes = await fetch(
      `${baseUrl}/api/hospitality/stream?ticket=${encodeURIComponent(sseTicketRes.body.ticket)}`,
      { signal: abortSse.signal }
    );
    assert.equal(sseRes.status, 200);

    const defaultEvents: string[] = [];
    const tenantBEvents: string[] = [];
    defaultSocket.on('tariff-updated', () => defaultEvents.push('tariff-updated'));
    tenantBSocket.on('tariff-updated', () => tenantBEvents.push('tariff-updated'));

    const tariffCreate = await reqJson(
      baseUrl,
      'POST',
      '/api/hotels/operations/tariffs',
      { categoryId: cat.id, seasonName: 'Autumn', startDate: '2026-09-01', endDate: '2026-10-30', multiplier: 1.25 },
      financeToken
    );
    assert.equal(tariffCreate.status, 201);

    await new Promise((r) => setTimeout(r, 150));
    assert.ok(defaultEvents.includes('tariff-updated'));
    assert.equal(tenantBEvents.length, 0);

    abortSse.abort();
    defaultSocket.close();
    tenantBSocket.close();

    // Cross-tenant GET/PATCH returns 403
    const tenantBRoom = await inMemoryPrisma.hotel.create({
      data: {
        name: 'Tenant B Only',
        location: 'Sonamarg',
        starRating: 4,
        pricePerNight: 8000,
        image: '/images/h.jpg',
        description: 'Isolated',
        amenities: '[]',
        roomTypes: '[]',
        organizationId: 'org-tenant-b',
      },
    });
    const crossPatch = await reqJson(
      baseUrl,
      'PATCH',
      `/api/hotels/${tenantBRoom.id}`,
      { name: 'Tampered' },
      adminToken,
      { 'x-organization-id': 'org-tenant-a' }
    );
    assert.equal(crossPatch.status, 403);
  });
});
