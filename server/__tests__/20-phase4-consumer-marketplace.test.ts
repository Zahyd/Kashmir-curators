import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHmac } from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import { resetTestState, inMemoryPrisma, ioSpy, ioEvents } from './helpers/testHarness';

const { optionalAuthenticate } = require('../src/middleware/authMiddleware');
const { tenantMiddleware } = require('../src/middleware/tenantMiddleware');
const { appCache } = require('../src/lib/cache');
const marketplaceRoutes = require('../src/routes/marketplaceRoutes').default;
const packageRoutes = require('../src/routes/packageRoutes').default;
// Stripe initializes when the controller loads. Only exercise its local
// signature verification in this suite; never create a remote session.
const previousStripeKey = process.env.STRIPE_SECRET_KEY;
process.env.STRIPE_SECRET_KEY = 'sk_test_storefront';
const payments = require('../src/routes/paymentRoutes').default;
const { handleStripeWebhook } = require('../src/controllers/paymentController');
if (previousStripeKey === undefined) delete process.env.STRIPE_SECRET_KEY;
else process.env.STRIPE_SECRET_KEY = previousStripeKey;
const inquiryRoutes = require('../src/routes/inquiryRoutes').default;
const crmRoutes = require('../src/routes/crmRoutes').default;
const salesRoutes = require('../src/routes/salesRoutes').default;
const {transitionLeadStage} = require('../src/services/leadPipelineService');
const hospitalityRoutes = require('../src/routes/hotelReservationRoutes').default;
const bookingRoutes = require('../src/routes/bookingRoutes').default;
const { bookingAutomationService } = require('../src/services/bookingAutomationService');
const { notificationService } = require('../src/services/notificationService');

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
    // non-JSON
  }
  return { status: res.status, body: parsed };
}

describe('Phase 4: Consumer Marketplace, Collections, Wishlist & Quote Comparison', () => {
  let server: http.Server;
  let baseUrl = '';

  before(async () => {
    const app = express();
    app.use((req: any, _res, next) => {
      req.io = ioSpy;
      next();
    });
    app.post('/api/payments/stripe/webhook', express.raw({ type: 'application/json' }), handleStripeWebhook);
    app.use(express.json({ verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
    app.use(optionalAuthenticate, tenantMiddleware);
    app.use('/api/marketplace', marketplaceRoutes);
    app.use('/api/packages', packageRoutes);
    app.use('/api/payments', payments);
    app.use('/api/inquiries', inquiryRoutes);
    app.use('/api/crm', crmRoutes);
    app.use('/api/sales', salesRoutes);
    app.use('/api/finance', require('../src/routes/financeRoutes').default);
    app.use('/api/hospitality', hospitalityRoutes);
    app.use('/api/hotels', require('../src/routes/hotelRoutes').default);
    app.use('/api/whatsapp', require('../src/routes/whatsappRoutes').default);
    app.use('/api/bookings', bookingRoutes);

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
    appCache.clear();
  });

  it('serves verified-only /home & paginated /catalog with real zero-review honesty and sanitized /operators/:slug storefronts', async () => {
    await inMemoryPrisma.organization.create({
      data: {
        id: 'org-verified-op',
        name: 'Dal Pine Journeys',
        slug: 'dal-pine-journeys',
        status: 'ACTIVE',
        isMarketplaceVerified: true,
        city: 'Srinagar',
        settings: JSON.stringify({
          apiKey: 'SUPER_SECRET_B2B_KEY',
          branding: { agencyName: 'Dal Pine Luxury', operatingSince: '2014' },
        }),
      },
    });

    await inMemoryPrisma.package.create({
      data: {
        id: 'pkg-verified-zero-rev',
        name: 'Srinagar Dal & Pahalgam Escape',
        destination: 'Srinagar',
        duration: '4N/5D',
        price: 28500,
        originalPrice: 32000,
        category: 'Holiday Packages',
        image: 'https://images.unsplash.com/photo-1597074866923-dc0589150358?w=800',
        highlights: '["Private Shikara","Boutique Stay"]',
        inclusions: '["Breakfast","Airport Transfers"]',
        exclusions: '[]',
        itinerary: '[]',
        bestSeason: 'Spring',
        difficulty: 'Easy',
        rating: 0,
        reviewCount: 0,
        organizationId: 'org-verified-op',
        visibilityScope: 'MARKETPLACE_SHARED',
        moderationStatus: 'VERIFIED',
      },
    });

    // Pending or private package MUST never appear in public marketplace catalog
    await inMemoryPrisma.package.create({
      data: {
        id: 'pkg-pending-hidden',
        name: 'Unmoderated Pending Package',
        destination: 'Gulmarg',
        duration: '3N/4D',
        price: 15000,
        originalPrice: 18000,
        image: '',
        highlights: '[]',
        inclusions: '[]',
        exclusions: '[]',
        itinerary: '[]',
        bestSeason: 'Winter',
        difficulty: 'Easy',
        organizationId: 'org-verified-op',
        visibilityScope: 'MARKETPLACE_SHARED',
        moderationStatus: 'PENDING',
      },
    });

    await inMemoryPrisma.vendorListing.create({
      data: {
        id: 'exp-shikara-1',
        vendorId: 'u-v-1',
        organizationId: 'org-verified-op',
        title: 'Sunrise Nigeen Wooden Shikara Trail',
        category: 'ACTIVITY',
        location: 'Srinagar',
        description: 'Quiet dawn backwater shikara.',
        basePrice: 1800,
        images: '["https://images.unsplash.com/photo-1597074866923-dc0589150358?w=600"]',
        amenitiesOrFeatures: '["Local Guide","Kahwa"]',
        verificationStatus: 'VERIFIED',
        visibilityScope: 'MARKETPLACE_SHARED',
        rating: 0,
        reviewCount: 0,
        isActive: true,
      },
    });

    const homeRes = await reqJson(baseUrl, 'GET', '/api/marketplace/home');
    assert.equal(homeRes.status, 200);
    assert.equal(homeRes.body.trendingPackages.length, 1);
    assert.equal(homeRes.body.trendingPackages[0].id, 'pkg-verified-zero-rev');
    assert.equal(homeRes.body.trendingPackages[0].rating, null);
    assert.equal(homeRes.body.trendingPackages[0].isNewListing, true);
    assert.equal(homeRes.body.experiences.length, 1);
    assert.equal(homeRes.body.operators.length, 1);
    assert.equal(JSON.stringify(homeRes.body).includes('SUPER_SECRET_B2B_KEY'), false);

    const catRes = await reqJson(baseUrl, 'GET', '/api/marketplace/catalog?tab=packages&destination=Srinagar&page=1&limit=10');
    assert.equal(catRes.status, 200);
    assert.equal(catRes.body.total, 1);
    assert.equal(catRes.body.items[0].id, 'pkg-verified-zero-rev');

    const opRes = await reqJson(baseUrl, 'GET', '/api/marketplace/operators/dal-pine-journeys');
    assert.equal(opRes.status, 200);
    assert.equal(opRes.body.operator.name, 'Dal Pine Luxury');
    assert.equal(opRes.body.packages.length, 1);
    assert.equal(opRes.body.experiences.length, 1);
    assert.equal(JSON.stringify(opRes.body).includes('SUPER_SECRET_B2B_KEY'), false);
  });

  it('handles whole stays, supplier selection, verification, review privacy and blackouts', async () => {
    await inMemoryPrisma.organization.create({data:{id:'lake-org',slug:'lake',name:'Lake',status:'ACTIVE',isMarketplaceVerified:true}});
    const shared = {organizationId:'lake-org',isActive:true,visibilityScope:'MARKETPLACE_SHARED'};
    await inMemoryPrisma.hotel.create({data:{...shared,id:'stay-1',name:'Lake Houseboat',location:'Srinagar',pricePerNight:4000,moderationStatus:'VERIFIED'}});
    const listing = {...shared,category:'HOMESTAY',vendorId:'lake-host',location:'Srinagar',basePrice:3000,inventoryCount:2,verificationStatus:'VERIFIED'};
    await inMemoryPrisma.vendorListing.create({data:{...listing,id:'offer-1',hotelId:'stay-1',title:'Lake Houseboat',blackoutDates:'["2099-04-02"]'}});
    await inMemoryPrisma.vendorListing.create({data:{...listing,id:'stay-2',title:'Lake Homestay'}});
    await inMemoryPrisma.package.create({data:{...shared,id:'package-r',name:'Lake Tour',moderationStatus:'VERIFIED'}});
    for (const verifiedBooking of [true,false]) {
      await inMemoryPrisma.packageReview.create({data:{
        packageId:'package-r',userName:'Guest',userId:'private-user',rating:4,date:new Date(),
        text:verifiedBooking ? 'Lovely trip' : 'Unverified',isVerified:true,verifiedBooking,
        moderationStatus:'PUBLISHED',
      }});
    }
    const home = await reqJson(baseUrl,'GET','/api/marketplace/home');
    assert.equal(home.body.reviews.length,1);
    assert.equal(home.body.reviews[0].text,'Lovely trip');
    assert.equal(home.body.reviews[0].userId,undefined);
    const stay = home.body.stays.find((s:any)=>s.id==='stay-1');
    assert.equal(stay.availableUnits,null);
    assert.match(stay.offers[0].detailHref,/listing=offer-1/);
    for (const day of [1,2,3]) {
      await inMemoryPrisma.inventoryAllotment.create({data:{
        hotelId:'stay-1',resourceKey:'HOTEL:stay-1:STANDARD',allotmentDate:new Date(`2099-04-0${day}`),
        totalUnits:3,bookedUnits:day===2?1:0,heldUnits:1,isBlocked:day===3,
      }});
    }
    const path = '/api/marketplace/catalog?tab=stays&category=houseboat&checkIn=2099-04-01&checkOut=2099-04-03';
    const result = await reqJson(baseUrl,'GET',path);
    assert.equal(result.body.items.length,1);
    assert.equal(result.body.items[0].availableUnits,1);
    assert.equal(result.body.items[0].offerCount,1);
    assert.equal((await reqJson(baseUrl,'GET',path+'&rooms=2')).body.total,0);
    assert.equal((await reqJson(baseUrl,'GET',path.replace('04-03','04-01'))).status,400);
    const source = {sourceItemType:'LISTING',sourceItemId:'offer-1',checkIn:'2099-04-01',checkOut:'2099-04-03'};
    const check = await reqJson(baseUrl,'POST','/api/marketplace/offers/revalidate',{...source,offerId:'LISTING:offer-1'});
    assert.equal(check.body.valid,false);
    const payload = {...source,customerName:'Traveller',phone:'+919900110099',destination:'Srinagar',rooms:2,consentAccepted:true};
    assert.equal((await reqJson(baseUrl,'POST','/api/marketplace/quotes/request',payload)).status,409);
    assert.equal((await reqJson(baseUrl,'POST','/api/marketplace/quotes/request',{...payload,rooms:3,checkOut:'2099-04-02'})).status,409);
    const sent = await reqJson(baseUrl,'POST','/api/marketplace/quotes/request',{...payload,checkOut:'2099-04-02'});
    assert.equal(sent.status,201);
    const inquiry = await inMemoryPrisma.inquiry.findUnique({where:{id:sent.body.inquiry.id}});
    assert.equal(inquiry.organizationId,'lake-org');
    assert.equal(JSON.parse(inquiry.intentQuery).quantity,2);
  });

  it('checks physical capacity each night when a hotel has no dated allotment', async () => {
    const hotelId = 'physical-hotel';
    await inMemoryPrisma.hotel.create({ data: {
      id: hotelId, name: 'Valley Lodge', isActive: true, moderationStatus: 'VERIFIED',
      pricePerNight: 2000, visibilityScope: 'MARKETPLACE_SHARED',
    } });
    for (const status of ['AVAILABLE', 'AVAILABLE', 'MAINTENANCE']) {
      await inMemoryPrisma.hotelRoom.create({ data: { hotelId, status } });
    }
    const dates = ['2099-06-01', '2099-06-02', '2099-06-03'].map(day => new Date(day));
    for (let i = 0; i < 2; i++) {
      await inMemoryPrisma.hotelReservation.create({ data: {
        hotelId, checkIn: dates[i], checkOut: dates[i + 1], status: 'Confirmed', roomsCount: 1,
      } });
    }
    const selection = { sourceItemType: 'HOTEL', sourceItemId: hotelId, checkIn: '2099-06-01', checkOut: '2099-06-03' };
    const check = async () => (await reqJson(baseUrl, 'POST', '/api/marketplace/offers/revalidate', {
      ...selection, offerId: `HOTEL:${hotelId}`, quantity: 1,
    })).body;
    assert.equal((await check()).availableUnits, 1);
    const { reserveHotelInventoryOrThrow } = require('../src/lib/inventoryExchange');
    const reserve = () => inMemoryPrisma.$transaction((tx: unknown) =>
      reserveHotelInventoryOrThrow(tx, { hotelId, checkIn: dates[0], checkOut: dates[2], roomsCount: 1 }));
    assert.equal((await reserve()).physicalRoomTracked, true);
    await inMemoryPrisma.rateHold.create({ data: {
      hotelId, startDate: dates[1], endDate: dates[2], status: 'ACTIVE', expiresAt: dates[2], quantityHeld: 1,
    } });
    assert.equal((await check()).valid, false);
    await assert.rejects(reserve(), /Overbooking prevented/);
    const payload = { ...selection, rooms: 1, customerName: 'Guest', phone: '+919911992211', destination: 'Srinagar', consentAccepted: true };
    assert.equal((await reqJson(baseUrl, 'POST', '/api/marketplace/quotes/request', payload)).status, 409);
    await inMemoryPrisma.rateHold.updateMany({ data: { expiresAt: new Date(0) } });
    assert.equal((await check()).availableUnits, 1);
    await inMemoryPrisma.hotelRoom.updateMany({ data: { operationalStatus: 'OUT_OF_SERVICE' } });
    assert.equal((await check()).availableUnits, 0);
  });

  it('limits each named physical category and protects holds owned by another operator', async () => {
    const { acquireSupplyHold, releaseRateHold, reserveHotelInventoryOrThrow } = require('../src/lib/inventoryExchange');
    const hotelId = 'physical-category';
    const checkIn = new Date('2099-08-20');
    const checkOut = new Date('2099-08-22');
    await inMemoryPrisma.hotel.create({ data: {
      id: hotelId, name: 'Hilltop', isActive: true, moderationStatus: 'VERIFIED', visibilityScope: 'MARKETPLACE_SHARED',
    } });
    for (const name of ['Deluxe', 'Suite']) {
      const category = await inMemoryPrisma.roomCategory.create({ data: { name, hotelId } });
      await inMemoryPrisma.hotelRoom.create({ data: { hotelId, categoryId: category.id, roomNumber: name } });
    }
    const available = async (roomCategory: string) => (await reqJson(baseUrl, 'POST', '/api/marketplace/offers/revalidate', {
      sourceItemType: 'HOTEL', sourceItemId: hotelId, offerId: `HOTEL:${hotelId}`, quantity: 1,
      roomCategory, checkIn: '2099-08-20', checkOut: '2099-08-22',
    })).body.availableUnits;
    assert.equal(await available('Suite'), 1);
    assert.equal(await available('Unknown'), 0);
    const hold = await acquireSupplyHold({
      buyerOrgId: 'buyer', entityType: 'HOTEL', itemId: hotelId, roomCategory: 'Suite', startDate: checkIn, endDate: checkOut,
    });
    assert.equal(await available('Suite'), 0);
    assert.equal(await available('Deluxe'), 1);
    await assert.rejects(releaseRateHold(hold.holdCode), /Forbidden/);
    await assert.rejects(releaseRateHold(hold.holdCode, 'other'), /Forbidden/);
    const reserve = (buyerOrgId: string) => inMemoryPrisma.$transaction((tx: unknown) => reserveHotelInventoryOrThrow(tx, {
      hotelId, checkIn, checkOut, roomsCount: 1, roomType: 'Suite', rateHoldCodeOrId: hold.holdCode, buyerOrgId,
    }));
    await assert.rejects(reserve('other'), /hold must match/);
    assert.equal((await reserve('buyer')).physicalRoomTracked, true);
  });

  it('keeps category holds, releases and conversions separate from shared room inventory', async () => {
    const { acquireSupplyHold, releaseRateHold, reserveHotelInventoryOrThrow } = require('../src/lib/inventoryExchange');
    const hotelId = 'category-hotel';
    const checkIn = new Date('2099-07-11');
    const checkOut = new Date('2099-07-12');
    await inMemoryPrisma.hotel.create({ data: { id: hotelId, name: 'Category hotel' } });
    for (const room of ['STANDARD', 'SUITE']) {
      await inMemoryPrisma.inventoryAllotment.create({ data: {
        resourceKey: `HOTEL:${hotelId}:${room}`, allotmentDate: checkIn, totalUnits: 3, heldUnits: room === 'STANDARD' ? 2 : 0,
      } });
    }
    const held = async () => (await inMemoryPrisma.inventoryAllotment.findMany()).map((slot: any) => slot.heldUnits);
    const hold = () => acquireSupplyHold({
      entityType: 'HOTEL', itemId: hotelId, roomCategory: 'Suite', startDate: checkIn, endDate: checkOut, quantityHeld: 2,
    });
    const first = await hold();
    assert.deepEqual(await held(), [2, 2]);
    await releaseRateHold(first.holdCode);
    await releaseRateHold(first.holdCode);
    assert.deepEqual(await held(), [2, 0]);
    const second = await hold();
    const convert = (roomType: string) => inMemoryPrisma.$transaction((tx: unknown) =>
      reserveHotelInventoryOrThrow(tx, { hotelId, roomType, checkIn, checkOut, roomsCount: 2, rateHoldCodeOrId: second.holdCode }));
    await assert.rejects(convert('Standard'), /hold must match/);
    await convert('Suite');
    assert.deepEqual(await held(), [2, 0]);
    assert.deepEqual((await inMemoryPrisma.inventoryAllotment.findMany()).map((slot: any) => slot.bookedUnits), [0, 2]);
    await assert.rejects(convert('Suite'), /hold must match/);
  });

  it('records a paid hotel request once and waits for the selected property to confirm',async () => {
    const organizationId='org-stay';
    await inMemoryPrisma.organization.create({data:{id:organizationId,name:'Test property',slug:'test-stay',status:'ACTIVE',isMarketplaceVerified:true}});
    await inMemoryPrisma.user.create({data:{id:'host1',name:'Host',role:'agent',organizationId,email:'host1@test.local'}});
    await inMemoryPrisma.user.create({data:{id:'guest1',name:'Guest',role:'user',email:'guest1@test.local'}});
    const guest = makeToken('user','guest1');
    const host = makeToken('agent','host1',{organizationId});
    await inMemoryPrisma.hotel.create({data:{id:'hotel1',name:'Lake Inn',pricePerNight:2000,organizationId,
      moderationStatus:'VERIFIED',isActive:true,visibilityScope:'MARKETPLACE_SHARED'}});
    const checkIn='2099-08-17', checkOut='2099-08-19';
    for (const day of [checkIn,'2099-08-18',checkOut]) {
      await inMemoryPrisma.inventoryAllotment.create({data:{
        resourceKey:'HOTEL:hotel1:DELUXE',allotmentDate:new Date(day),totalUnits:3,heldUnits:0,bookedUnits:0,isBlocked:false,
      }});
    }
    const request = await reqJson(baseUrl,'POST','/api/marketplace/quotes/request',{
      customerName:'Guest',phone:'+919900110098',destination:'Srinagar',sourceItemType:'HOTEL',sourceItemId:'hotel1',
      rooms:2,roomCategory:'Deluxe',checkIn,checkOut,adultsCount:3,childrenCount:1,consentAccepted:true,
    },guest);
    assert.equal(request.status,201);
    const inquiryId=request.body.inquiry.id;
    const path=`/api/marketplace/inquiries/${inquiryId}/quotes`;
    const terms={title:'Deluxe stay',priceInr:8000};
    assert.equal((await reqJson(baseUrl,'POST',path,{...terms,priceInr:0.001},host)).status,400);
    assert.equal((await reqJson(baseUrl,'POST',path,{...terms,validUntil:'2020-01-01'},host)).status,400);
    const offer=await reqJson(baseUrl,'POST',path,terms,host);
    assert.equal(offer.status,201);
    const quoteId=offer.body.quote.id;
    assert.equal((await reqJson(baseUrl,'POST',`/api/marketplace/quotes/${quoteId}/accept`,{},guest)).status,200);
    const checkout='/api/payments/razorpay/create-payment-link';
    await inMemoryPrisma.inventoryAllotment.updateMany({where:{},data:{isBlocked:true}});
    assert.equal((await reqJson(baseUrl,'GET',`/api/inquiries/public/${inquiryId}`)).body.canPay,false);
    assert.equal((await reqJson(baseUrl,'POST',checkout,{inquiryId,amount:5000},guest)).status,409);
    await inMemoryPrisma.inventoryAllotment.updateMany({where:{},data:{isBlocked:false}});
    assert.equal((await reqJson(baseUrl,'GET',`/api/inquiries/public/${inquiryId}`)).body.canPay,true);
    const missing = await inMemoryPrisma.inventoryAllotment.findFirst({ where: { allotmentDate: new Date('2099-08-18') } });
    await inMemoryPrisma.inventoryAllotment.update({ where: { id: missing.id }, data: { resourceKey: 'HOTEL:hotel1:SUITE' } });
    assert.equal((await reqJson(baseUrl,'POST',checkout,{inquiryId,amount:5000},guest)).status,409);
    await inMemoryPrisma.inventoryAllotment.update({ where: { id: missing.id }, data: { resourceKey: 'HOTEL:hotel1:DELUXE' } });
    const body=JSON.stringify({event:'payment_link.paid',payload:{
      payment:{entity:{id:'pay_stay',order_id:'ord_stay',amount:500000,status:'captured',currency:'INR'}},
      payment_link:{entity:{notes:{inquiryId,quoteId}}},
    }});
    const previous=process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET='test-only-stay';
    const eventsBeforeCapture = ioEvents.length;
    try {
      const signature=createHmac('sha256','test-only-stay').update(body).digest('hex');
      for (let i=0;i<2;i++) {
        const response=await fetch(`${baseUrl}/api/payments/webhook`,{method:'POST',body,
          headers:{'Content-Type':'application/json','x-razorpay-signature':signature}});
        assert.equal(response.status,200);
      }
    } finally {
      if (previous === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
      else process.env.RAZORPAY_WEBHOOK_SECRET=previous;
    }
    const [booking]=await inMemoryPrisma.booking.findMany();
    assert.equal(booking.status,'pending');
    assert.equal(booking.type,'hotel');
    const shared = ioEvents.slice(eventsBeforeCapture).filter(e => e.room === `tenant-${organizationId}`);
    assert.ok(shared.some(e => e.event === 'PAYMENT_CONFIRMED' && e.payload.bookingId === booking.id));
    assert.doesNotMatch(JSON.stringify(shared), /pay_stay|guest1@test\.local|9900110098|secureToken/);
    const reservations=await inMemoryPrisma.hotelReservation.findMany();
    assert.equal(reservations.length,1);
    const stay=reservations[0];
    assert.equal(stay.roomsCount,2);
    assert.equal(stay.children,1);
    assert.equal(stay.advanceReceived,5000);
    assert.equal(stay.outstandingAmount,3000);
    assert.match(stay.bookingReference, /^KC-HTL-[A-F0-9]{16}$/);
    assert.equal(stay.inquiryId,inquiryId);
    assert.equal(stay.hotelId,'hotel1');
    assert.equal((await inMemoryPrisma.cabReservation.findMany()).length,0);
    assert.deepEqual((await inMemoryPrisma.inventoryAllotment.findMany()).map((s:any)=>s.bookedUnits),[2,2,0]);
    const confirmation=await reqJson(baseUrl,'POST',`/api/hospitality/public/${stay.secureToken}/confirm-booking`,{hotelConfirmationNumber:'HTL-4321'});
    assert.equal(confirmation.status,200);
    assert.equal(confirmation.body.reservation.inquiry, undefined);
    assert.equal(confirmation.body.reservation.secureToken, undefined);
    assert.equal(confirmation.body.reservation.guestEmail, undefined);
    const itinerary=await reqJson(baseUrl,'GET',`/api/inquiries/public/${inquiryId}`);
    assert.equal(itinerary.body.bookingStatus,'confirmed');
    assert.equal(itinerary.body.leadStage,'CONFIRMED');
    assert.equal(itinerary.body.canPay,false);
    // A stale reception tab must not replace a final decision.
    const stale = await reqJson(baseUrl, 'POST', `/api/hospitality/public/${stay.secureToken}/propose-alternative`,
      { alternativeRoomType: 'Standard' });
    assert.equal(stale.status, 409);
    const final = await inMemoryPrisma.hotelReservation.findUnique({ where: { id: stay.id } });
    assert.equal(final.confirmationStage, 'HOTEL_CONFIRMED');
    assert.equal(final.bookingReference, stay.bookingReference);
    assert.equal(final.hotelConfirmationNumber, 'HTL-4321');
  });

  it('reconciles a signed Stripe capture after a sellout and flags a second charge only once', async t => {
    const previousSecret = process.env.STRIPE_WEBHOOK_SECRET;
    const secret = 'whsec_test_storefront';
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    t.after(() => {
      if (previousSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = previousSecret;
    });
    const organizationId = 'org-stripe';
    const inquiryId = 'stripe-stay';
    const hotelId = 'sold-out';
    const checkIn = new Date('2099-06-21');
    await inMemoryPrisma.hotel.create({ data: {
      id: hotelId, organizationId, name: 'Mountain Lodge', moderationStatus: 'VERIFIED', isActive: true,
      visibilityScope: 'MARKETPLACE_SHARED',
    } });
    await inMemoryPrisma.inquiry.create({ data: {
      id: inquiryId, organizationId, userId: 'traveller', sourceCta: 'TRIP_REQUEST_WIZARD', leadStage: 'PAYMENT_PENDING',
      travelStartDate: checkIn, travelEndDate: new Date('2099-06-22'), netPrice: 4000,
      intentQuery: JSON.stringify({ type: 'HOTEL', id: hotelId, quantity: 1 }),
    } });
    const quote = await inMemoryPrisma.inquiryQuote.create({ data: {
      inquiryId, organizationId, status: 'ACCEPTED', title: 'One night', priceInr: 4000,
    } });
    await inMemoryPrisma.inventoryAllotment.create({ data: {
      resourceKey: `HOTEL:${hotelId}:STANDARD`, allotmentDate: checkIn, totalUnits: 2, bookedUnits: 2, heldUnits: 0,
    } });
    const send = async (paymentId: string, paymentStatus = 'paid', valid = true, type = 'checkout.session.completed') => {
      const body = JSON.stringify({ id: 'evt_test', type, data: { object: {
        id: 'cs_test', amount_total: 400000, currency: 'inr', payment_status: paymentStatus, payment_intent: paymentId,
        metadata: { inquiryId, quoteId: quote.id },
      } } }, null, 2);
      const timestamp = Math.floor(Date.now() / 1000);
      const signature = createHmac('sha256', valid ? secret : 'invalid').update(`${timestamp}.${body}`).digest('hex');
      return fetch(`${baseUrl}/api/payments/stripe/webhook`, { method: 'POST', body, headers: {
        'Content-Type': 'application/json', 'stripe-signature': `t=${timestamp},v1=${signature}`,
      } });
    };
    assert.equal((await send('pi_bad', 'paid', false)).status, 400);
    assert.equal((await send('pi_first', 'unpaid')).status, 202);
    assert.equal(await inMemoryPrisma.booking.count(), 0);
    assert.equal(await inMemoryPrisma.leadActivity.count(), 0);
    const itinerary = `/api/inquiries/public/${inquiryId}`;
    assert.equal((await reqJson(baseUrl, 'GET', itinerary)).body.depositInr, 4000);
    assert.equal((await send('pi_first', 'paid', true, 'checkout.session.async_payment_succeeded')).status, 200);
    assert.equal((await send('pi_first')).status, 200);
    const receipt = await reqJson(baseUrl, 'GET', itinerary);
    assert.equal(receipt.body.bookingNeedsReview, true);
    assert.equal(receipt.body.canPay, false);
    assert.equal(receipt.body.bookingStatus, 'pending');
    assert.equal(await inMemoryPrisma.hotelReservation.count(), 0);
    assert.equal((await inMemoryPrisma.inventoryAllotment.findFirst()).bookedUnits, 2);
    // Simulate a previously opened link settling after an out-of-band CRM edit.
    await inMemoryPrisma.inquiry.update({ where: { id: inquiryId }, data: { leadStage: 'PAYMENT_PENDING' } });
    for (let i = 0; i < 2; i++) assert.equal((await send('pi_second')).status, 202);
    assert.equal(await inMemoryPrisma.booking.count(), 1);
    assert.equal(await inMemoryPrisma.transactionLedger.count(), 1);
    assert.equal((await inMemoryPrisma.transactionLedger.findFirst()).amount, 4000);
    assert.equal(await inMemoryPrisma.leadActivity.count({ where: { type: 'PAYMENT_REVIEW' } }), 1);
    assert.equal(await inMemoryPrisma.leadActivity.count({ where: { type: 'PAYMENT_RECEIVED' } }), 1);
    assert.equal((await reqJson(baseUrl, 'GET', itinerary)).body.paymentUnderReview, true);
  });

  async function seedPaidStay() {
    const organizationId = 'org-lodge';
    const userId = 'guest';
    const inquiryId = 'stay-request';
    const hotelId = 'lodge';
    const checkIn = new Date('2099-08-17');
    const checkOut = new Date('2099-08-18');
    const service = { type: 'HOTEL', id: hotelId, quantity: 2, roomCategory: 'Deluxe' };
    await inMemoryPrisma.organization.create({ data: { id: organizationId, name: 'Lodge', slug: 'lodge', status: 'ACTIVE' } });
    await inMemoryPrisma.user.create({ data: { id: 'desk', email: 'desk@test.local', role: 'hospitality', organizationId } });
    await inMemoryPrisma.hotel.create({ data: { id: hotelId, organizationId, name: 'Lodge' } });
    await inMemoryPrisma.inquiry.create({ data: {
      id: inquiryId, organizationId, userId, sourceCta: 'TRIP_REQUEST_WIZARD', leadStage: 'PAYMENT_RECEIVED',
      travelStartDate: checkIn, travelEndDate: checkOut, intentQuery: JSON.stringify(service), netPrice: 8000,
    } });
    const quote = await inMemoryPrisma.inquiryQuote.create({ data: {
      inquiryId, organizationId, status: 'ACCEPTED', title: 'Deluxe rooms', priceInr: 8000,
    } });
    const stay = await inMemoryPrisma.hotelReservation.create({ data: {
      inquiryId, organizationId, hotelId, checkIn, checkOut, roomsCount: 2, roomType: 'Deluxe',
      totalAmount: 8000, advanceReceived: 5000, paymentStatus: 'Partially Paid',
      secureToken: 'test-lodge-reservation-token', idempotencyKey: `marketplace:${quote.id}`,
    } });
    const booking = await inMemoryPrisma.booking.create({ data: {
      organizationId, userId, status: 'pending', stage: 'SUPPLIER_REQUESTED', totalAmount: 8000,
      details: JSON.stringify({ inquiryId, quoteId: quote.id, reservationId: stay.id, service, checkIn, checkOut, paymentMethod: 'Razorpay', amountReceived: 5000, needsReview: false }),
    } });
    await inMemoryPrisma.transactionLedger.create({ data: {
      organizationId, bookingId: booking.id, type: 'CREDIT', amount: 5000, paymentId: 'pay_lodge', orderId: 'ord_lodge',
    } });
    return {
      stay, booking, inquiryId, organizationId, userId,
      desk: makeToken('hospitality', 'desk', { organizationId }),
      itinerary: `/api/inquiries/public/${inquiryId}`,
      reception: `/api/hospitality/public/${stay.secureToken}`,
    };
  }

  it('shares payment and confirmation messages only at the corresponding stage of a marketplace stay', async t => {
    const { inquiryId, organizationId, reception, booking } = await seedPaidStay();
    const phone = '+919991112222';
    await inMemoryPrisma.inquiry.update({ where: { id: inquiryId }, data: { phone } });
    await inMemoryPrisma.user.create({ data: { id: 'ops', role: 'operations', organizationId, email: 'ops@test.local' } });
    const staff = makeToken('operations', 'ops', { organizationId });
    const env = require('../src/config/env').default;
    const prior = { token: env.WHATSAPP_ACCESS_TOKEN, phoneId: env.WHATSAPP_PHONE_NUMBER_ID, url: process.env.FRONTEND_URL };
    t.after(() => {
      env.WHATSAPP_ACCESS_TOKEN = prior.token;
      env.WHATSAPP_PHONE_NUMBER_ID = prior.phoneId;
      if (prior.url === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = prior.url;
    });
    process.env.FRONTEND_URL = 'https://storefront.test';
    env.WHATSAPP_ACCESS_TOKEN = 'mock';
    env.WHATSAPP_PHONE_NUMBER_ID = 'mock';
    const { WhatsAppWorkflowEngine } = require('../src/services/whatsappService');
    const sender = t.mock.method(WhatsAppWorkflowEngine, 'executeWhatsAppSenderNode', async () => true);
    const send = (templateType: string, to = phone, trip = inquiryId) => reqJson(baseUrl, 'POST', '/api/whatsapp/send-template',
      { phone: to, templateType, inquiryId: trip, customData: { paymentId: 'legacy-payment' } }, staff);
    assert.equal((await send('PROPOSAL_DISPATCH', '+919990000000')).status, 403);
    assert.equal((await send('PAYMENT_REQUEST')).status, 409);
    assert.equal((await send('BOOKING_CONFIRMATION')).status, 409);
    assert.equal(sender.mock.callCount(), 0);
    assert.equal((await reqJson(baseUrl, 'POST', `${reception}/confirm-booking`, { hotelConfirmationNumber: 'HT-42' })).status, 200);
    const sent = await send('BOOKING_CONFIRMATION');
    assert.equal(sent.status, 200);
    assert.ok(sent.body.message.content.includes(`https://storefront.test/itinerary/${inquiryId}`));
    await inMemoryPrisma.leadActivity.create({ data: { inquiryId, type: 'PAYMENT_REVIEW' } });
    assert.equal((await send('BOOKING_CONFIRMATION')).status, 409);
    assert.equal(sender.mock.callCount(), 1);
    assert.equal(await inMemoryPrisma.whatsAppMessage.count({ where: { inquiryId } }), 1);
    assert.equal((await inMemoryPrisma.booking.findUnique({ where: { id: booking.id } })).status, 'confirmed');

    const unpaid = await inMemoryPrisma.inquiry.create({ data: {
      organizationId, userId: 'traveller', sourceCta: 'TRIP_REQUEST_WIZARD', leadStage: 'PAYMENT_PENDING', netPrice: 9000, phone,
    } });
    assert.equal((await send('PAYMENT_REQUEST', phone, unpaid.id)).status, 409);
    await inMemoryPrisma.inquiryQuote.create({ data: {
      inquiryId: unpaid.id, organizationId, status: 'ACCEPTED', title: 'Trip', currency: 'INR', priceInr: 9000,
    } });
    const request = await send('PAYMENT_REQUEST', phone, unpaid.id);
    assert.equal(request.status, 200);
    assert.ok(request.body.message.content.includes(`https://storefront.test/itinerary/${unpaid.id}`));
    assert.doesNotMatch(request.body.message.content, /legacy-payment|payment-request|immediately upon payment/);
    await inMemoryPrisma.leadActivity.create({ data: { inquiryId: unpaid.id, type: 'PAYMENT_REVIEW' } });
    assert.equal((await send('PAYMENT_REQUEST', phone, unpaid.id)).status, 409);
    assert.equal(sender.mock.callCount(), 2);
  });

  it('matches processed Razorpay refunds to the deposit and keeps active rooms for review until cancellation', async t => {
    const { booking, stay, userId, organizationId, itinerary, reception } = await seedPaidStay();
    const secret = 'test-refund-webhook';
    const previous = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = secret;
    t.after(() => {
      if (previous === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
      else process.env.RAZORPAY_WEBHOOK_SECRET = previous;
    });
    await inMemoryPrisma.user.create({ data: { id: userId, role: 'user', email: 'guest@test.local' } });
    await inMemoryPrisma.user.create({ data: { id: 'ops', role: 'operations', organizationId, email: 'ops@test.local' } });
    const ops = makeToken('operations', 'ops', { organizationId });
    await inMemoryPrisma.inventoryAllotment.create({ data: {
      resourceKey: `HOTEL:${stay.hotelId}:STANDARD`, allotmentDate: stay.checkIn, totalUnits: 4, bookedUnits: 2,
    } });
    const send = (id: string, amount: number, event = 'refund.processed', payment_id = 'pay_lodge', currency = 'INR') => {
      const body = JSON.stringify({ event, payload: {
        payment: { entity: { id: 'pay_lodge', amount: 500000, notes: { bookingId: 'another-booking' } } },
        refund: { entity: { id, payment_id, amount, currency, status: 'processed' } },
      } });
      return fetch(`${baseUrl}/api/payments/webhook`, { method: 'POST', body, headers: {
        'Content-Type': 'application/json', 'x-razorpay-signature': createHmac('sha256', secret).update(body).digest('hex'),
      } });
    };
    assert.equal((await send('rf_1', 100025, 'refund.created')).status, 200);
    assert.equal((await send('rf_wait', 100, 'refund.processed', 'pay_missing')).status, 503);
    assert.equal(await inMemoryPrisma.transactionLedger.count(), 1);
    for (let i = 0; i < 2; i++) {
      assert.equal((await send('rf_1', 100025)).status, 200);
      assert.equal((await send('rf_over', 400000)).status, 202);
      assert.equal((await send('rf_currency', 100, 'refund.processed', 'pay_lodge', 'USD')).status, 202);
    }
    assert.equal(await inMemoryPrisma.leadActivity.count({ where: { type: 'PAYMENT_REVIEW' } }), 2);
    assert.equal(await inMemoryPrisma.leadActivity.count({ where: { type: 'REFUND_REVIEW' } }), 1);
    const partial = await reqJson(baseUrl, 'GET', itinerary);
    assert.equal(partial.body.paymentUnderReview, true);
    assert.equal(partial.body.canPay, false);
    assert.equal(partial.body.bookingStatus, 'pending');
    const myBookings = () => reqJson(baseUrl, 'GET', '/api/bookings/my', undefined, makeToken('user', userId));
    assert.equal((await myBookings()).body[0].paymentUnderReview, true);
    assert.equal((await reqJson(baseUrl, 'POST', `${reception}/confirm-booking`, { hotelConfirmationNumber: 'STALE' })).status, 409);
    assert.equal((await inMemoryPrisma.inventoryAllotment.findFirst()).bookedUnits, 2);
    const ledger = await reqJson(baseUrl, 'GET', '/api/payments/ledger?status=REFUNDED', undefined, ops);
    assert.equal(ledger.status, 200);
    assert.equal(ledger.body.summary.totalCollected, 3999.75);
    assert.equal(ledger.body.items.length, 1);
    assert.equal(ledger.body.items[0].amount, 1000.25);
    assert.equal(ledger.body.items[0].orderId, 'ord_lodge');
    assert.equal((await reqJson(baseUrl, 'GET', '/api/sales/analytics', undefined, ops)).body.summary.totalCollectedINR, 3999.75);
    const finance = makeToken('finance', 'accountant', { organizationId });
    const overview = () => reqJson(baseUrl, 'GET', '/api/finance/overview', undefined, finance);
    const active = await overview();
    assert.equal(active.status, 200);
    assert.equal(active.body.advancePaid, 3999.75);
    assert.equal(active.body.balanceDues, 4000.25);
    const cancel = await reqJson(baseUrl, 'PATCH', `/api/bookings/${booking.id}`, { status: 'cancelled' }, makeToken('user', userId));
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.status, 'cancelled');
    assert.equal((await inMemoryPrisma.inventoryAllotment.findFirst()).bookedUnits, 0);
    assert.equal((await send('rf_2', 399975)).status, 200);
    const closed = (await myBookings()).body[0];
    assert.equal(closed.status, 'refunded');
    assert.equal(closed.details.amountRefunded, 5000);
    assert.ok(!closed.paymentUnderReview);
    assert.equal((await reqJson(baseUrl, 'GET', itinerary)).body.bookingStatus, 'refunded');
    assert.equal((await overview()).body.totalRevenue, 0);
    assert.equal((await overview()).body.advancePaid, 0);
    assert.equal((await reqJson(baseUrl, 'GET', '/api/payments/ledger', undefined, ops)).body.summary.totalCollected, 0);
    assert.equal(await inMemoryPrisma.transactionLedger.count(), 3);
    assert.equal((await inMemoryPrisma.transactionLedger.findUnique({ where: { paymentId: 'pay_lodge' } })).amount, 5000);
  });

  it('applies a signed Stripe refund once and blocks vouchers for a refunded active booking', async t => {
    const { stay, booking, desk, reception, itinerary } = await seedPaidStay();
    const previous = process.env.STRIPE_WEBHOOK_SECRET;
    const secret = 'whsec_refund_test';
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    t.after(() => {
      if (previous === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
      else process.env.STRIPE_WEBHOOK_SECRET = previous;
    });
    await inMemoryPrisma.booking.update({ where: { id: booking.id }, data: {
      details: JSON.stringify({ ...JSON.parse(booking.details), paymentMethod: 'Stripe' }),
    } });
    await inMemoryPrisma.transactionLedger.update({ where: { paymentId: 'pay_lodge' }, data: { paymentId: 'pi_test' } });
    assert.equal((await reqJson(baseUrl, 'POST', `${reception}/confirm-booking`, { hotelConfirmationNumber: 'ST-42' })).status, 200);
    const send = (type: string, status: string) => {
      const body = JSON.stringify({ type, data: { object: {
        id: 're_test', amount: 500000, currency: 'inr', payment_intent: 'pi_test', status,
      } } });
      const time = Math.floor(Date.now() / 1000);
      const signature = createHmac('sha256', secret).update(`${time}.${body}`).digest('hex');
      return fetch(`${baseUrl}/api/payments/stripe/webhook`, { method: 'POST', body, headers: {
        'Content-Type': 'application/json', 'stripe-signature': `t=${time},v1=${signature}`,
      } });
    };
    assert.equal((await send('refund.created', 'pending')).status, 200);
    assert.equal(await inMemoryPrisma.transactionLedger.count(), 1);
    for (const type of ['refund.updated', 'refund.created', 'charge.refund.updated']) {
      assert.equal((await send(type, 'succeeded')).status, 200);
    }
    assert.equal(await inMemoryPrisma.transactionLedger.count(), 2);
    assert.equal((await reqJson(baseUrl, 'GET', itinerary)).body.paymentUnderReview, true);
    assert.equal((await reqJson(baseUrl, 'GET', reception)).body.status, 'Confirmed');
    assert.equal((await reqJson(baseUrl, 'POST', `/api/hospitality/${stay.id}/dispatch-guest-voucher`,
      { recipientEmail: 'guest@test.local' }, desk)).status, 409);
    assert.equal((await reqJson(baseUrl, 'POST', `/api/hospitality/${stay.id}/check-in`, {}, desk)).status, 409);
  });

  it('keeps assigned rooms, check-in and turnover consistent with the paid stay', async () => {
    const { stay, desk, reception, booking, userId } = await seedPaidStay();
    const api = `/api/hospitality/${stay.id}`;
    const hotelId = stay.hotelId;
    await inMemoryPrisma.hotel.update({ where: { id: hotelId }, data: {
      bankAccountNumber: 'private-account', receptionEmail: 'private@hotel.test',
    } });
    for (const role of ['sales', 'finance']) {
      await inMemoryPrisma.user.create({ data: { id: role, role, organizationId: stay.organizationId, email: `${role}@test.local` } });
      const reader = makeToken(role, role, { organizationId: stay.organizationId });
      const single = await reqJson(baseUrl, 'GET', api, undefined, reader);
      assert.equal(single.status, 200);
      assert.equal(single.body.secureToken, undefined);
      assert.equal(single.body.hotel.name, 'Lodge');
      assert.equal(single.body.hotel.bankAccountNumber, undefined);
      const list = await reqJson(baseUrl, 'GET', '/api/hospitality/reservations', undefined, reader);
      for (const record of [single.body, list.body[0]]) {
        assert.equal(record.id, stay.id);
        assert.equal(record.hotel.receptionEmail, undefined);
        for (const field of ['secureToken', 'inquiry', 'guestEmail', 'guestPhone', 'guestIdNumber', 'emailDispatches', 'auditLogs']) {
          assert.equal(record[field], undefined);
        }
      }
      assert.equal((await reqJson(baseUrl, 'GET', `${api}/email-logs`, undefined, reader)).status, 403);
      assert.equal((await reqJson(baseUrl, 'GET', '/api/hospitality/ai/agent-logs', undefined, reader)).status, 403);
      const lead = await reqJson(baseUrl, 'GET', `/api/crm/leads/${stay.inquiryId}`, undefined, reader);
      assert.equal(lead.status, 200);
      assert.equal(lead.body.hotelReservations[0].id, stay.id);
      assert.equal(lead.body.hotelReservations[0].secureToken, undefined);
    }
    await inMemoryPrisma.user.create({ data: { id: userId, role: 'user', email: 'guest@test.local' } });
    for (const roomNumber of ['101', '102', '103', '104', '201']) {
      const category = await inMemoryPrisma.roomCategory.create({ data: { name: roomNumber === '201' ? 'Suite' : 'Deluxe', hotelId } });
      await inMemoryPrisma.hotelRoom.create({ data: { hotelId, categoryId: category.id, roomNumber,
        ...(roomNumber === '102' ? { currentReservationId: 'other', operationalStatus: 'RESERVED' } : {}),
      } });
    }
    const assign = (roomNumber: string) => reqJson(baseUrl, 'POST', `${api}/assign-room`, { roomNumber }, desk);
    assert.equal((await assign('101')).status, 409);
    assert.equal((await reqJson(baseUrl, 'POST', `${reception}/confirm-booking`, { hotelConfirmationNumber: 'HT-42' })).status, 200);
    assert.equal((await assign('201')).status, 409);
    assert.equal((await assign('101')).status, 200);
    assert.equal((await assign('102')).status, 409);
    const room = (roomNumber: string) => inMemoryPrisma.hotelRoom.findFirst({ where: { roomNumber } });
    assert.equal((await room('101')).currentReservationId, stay.id);
    assert.equal((await room('102')).currentReservationId, 'other');
    const assigned = await room('101');
    const roomPath = `/api/hotels/operations/rooms/${assigned.id}`;
    assert.equal((await reqJson(baseUrl, 'PATCH', roomPath, { roomNumber: '501' }, desk)).status, 409);
    assert.equal((await reqJson(baseUrl, 'DELETE', roomPath, undefined, desk)).status, 409);
    assert.equal((await reqJson(baseUrl, 'DELETE', `/api/hotels/operations/categories/${assigned.categoryId}`, undefined, desk)).status, 409);
    const checkIn = (assignedRoomNumbers = ['101', '103']) =>
      reqJson(baseUrl, 'POST', `${api}/check-in`, { assignedRoomNumbers }, desk);
    assert.equal((await checkIn(['101'])).status, 409);
    assert.equal((await checkIn(['101', '101'])).status, 400);
    assert.equal((await checkIn(['101', '201'])).status, 409);
    assert.equal((await checkIn(['101', '102'])).status, 409);
    assert.equal((await room('101')).operationalStatus, 'RESERVED');
    assert.equal((await checkIn()).status, 200);
    assert.equal((await checkIn()).status, 409);
    assert.equal((await room('101')).status, 'OCCUPIED');
    assert.equal((await room('103')).status, 'OCCUPIED');
    assert.equal((await assign('103')).status, 409);
    assert.equal((await assign('104')).status, 200);
    assert.equal((await room('101')).housekeeping, 'DIRTY');
    assert.equal((await room('104')).status, 'OCCUPIED');
    const maintenance = '/api/hotels/operations/maintenance';
    const repair = async (task: string) => {
      const res = await reqJson(baseUrl, 'POST', maintenance, { hotelId, roomNumber: '104', task }, desk);
      assert.equal(res.status, 201);
      return `${maintenance}/${res.body.id}`;
    };
    const first = await repair('Heating');
    const second = await repair('Lighting');
    assert.equal((await reqJson(baseUrl, 'PATCH', first, { status: 'RESOLVED' }, desk)).status, 200);
    assert.equal((await room('104')).status, 'MAINTENANCE');
    assert.equal((await reqJson(baseUrl, 'PATCH', second, { status: 'RESOLVED' }, desk)).status, 200);
    assert.equal((await room('104')).status, 'OCCUPIED');
    assert.equal((await room('104')).currentReservationId, stay.id);
    const third = await repair('Radiator');
    assert.equal((await reqJson(baseUrl, 'PATCH', `/api/bookings/${booking.id}`, { status: 'cancelled' }, makeToken('user', userId))).status, 409);
    const checkOut = () => reqJson(baseUrl, 'POST', `${api}/check-out`, {}, desk);
    assert.equal((await checkOut()).status, 200);
    assert.equal((await checkOut()).status, 409);
    for (const number of ['101', '103', '104']) {
      assert.equal((await room(number)).housekeeping, 'DIRTY');
      assert.equal((await room(number)).currentReservationId, null);
      assert.equal(await inMemoryPrisma.housekeepingTask.count({ where: { roomNumber: number } }), 1);
    }
    assert.equal((await room('102')).currentReservationId, 'other');
    assert.equal((await room('104')).operationalStatus, 'UNDER_MAINTENANCE');
    const blockedRoom = `/api/hotels/operations/rooms/${(await room('104')).id}`;
    assert.equal((await reqJson(baseUrl, 'PATCH', blockedRoom, { status: 'AVAILABLE' }, desk)).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', blockedRoom, { roomNumber: '504' }, desk)).status, 409);
    assert.equal((await reqJson(baseUrl, 'DELETE', blockedRoom, undefined, desk)).status, 409);
    const hk = '/api/hotels/operations/housekeeping';
    const turnover = await inMemoryPrisma.housekeepingTask.findFirst({ where: { roomNumber: '104' } });
    const extra = await reqJson(baseUrl, 'POST', hk, { hotelId, roomNumber: '104', taskType: 'INSPECTION' }, desk);
    assert.equal(extra.status, 201);
    assert.equal((await reqJson(baseUrl, 'PATCH', `${hk}/${turnover.id}`, { status: 'CLEAN' }, desk)).status, 200);
    assert.equal((await room('104')).housekeeping, 'DIRTY');
    assert.equal((await room('104')).operationalStatus, 'UNDER_MAINTENANCE');
    assert.equal((await reqJson(baseUrl, 'PATCH', third, { status: 'RESOLVED' }, desk)).status, 200);
    assert.equal((await room('104')).operationalStatus, 'AVAILABLE_DIRTY');
    assert.equal((await reqJson(baseUrl, 'PATCH', blockedRoom, { housekeeping: 'CLEAN', operationalStatus: 'AVAILABLE_CLEAN' }, desk)).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', `${hk}/${extra.body.id}`, { status: 'INSPECTED' }, desk)).status, 200);
    assert.equal((await room('104')).operationalStatus, 'AVAILABLE_CLEAN');
    assert.equal((await assign('101')).status, 409);
  });

  it('dispatches only the paid stay and preserves a hotel response received during delivery', async t => {
    const { stay, booking, inquiryId, organizationId } = await seedPaidStay();
    const inquiry = await inMemoryPrisma.inquiry.findUnique({ where: { id: inquiryId } });
    await inMemoryPrisma.hotelReservation.update({
      where: { id: stay.id }, data: { receptionEmail: 'desk@test.local' },
    });
    await inMemoryPrisma.hotelReservation.create({ data: {
      inquiryId, organizationId, hotelId: stay.hotelId, checkIn: stay.checkIn, checkOut: stay.checkOut,
      roomsCount: 2, roomType: 'Standard', secureToken: 'prior-proposal-token', receptionEmail: 'prior@test.local',
    } });
    const previous = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'https://storefront.test';
    t.after(() => {
      if (previous === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previous;
    });
    const recipients: string[] = [];
    t.mock.method(notificationService, 'sendHotelReservationRequest', async (reservation: typeof stay) => {
      recipients.push(reservation.receptionEmail);
      await inMemoryPrisma.hotelReservation.update({ where: { id: reservation.id }, data: { status: 'Confirmed' } });
      return { success: true, provider: 'TEST' };
    });
    await inMemoryPrisma.booking.update({
      where: { id: booking.id }, data: { details: JSON.stringify({ ...JSON.parse(booking.details), needsReview: true }) },
    });
    await bookingAutomationService.triggerAutoSupplierDispatch(inquiry, ioSpy);
    assert.deepEqual(recipients, []);
    await inMemoryPrisma.booking.update({ where: { id: booking.id }, data: { details: booking.details } });
    await inMemoryPrisma.hotelReservation.update({ where: { id: stay.id }, data: { roomType: 'Standard' } });
    await bookingAutomationService.triggerAutoSupplierDispatch(inquiry, ioSpy);
    assert.deepEqual(recipients, []);
    await inMemoryPrisma.hotelReservation.update({ where: { id: stay.id }, data: { roomType: 'Deluxe' } });
    await bookingAutomationService.triggerAutoSupplierDispatch(inquiry, ioSpy);
    assert.deepEqual(recipients, ['desk@test.local']);
    assert.equal((await inMemoryPrisma.hotelReservation.findUnique({ where: { id: stay.id } })).status, 'Confirmed');
  });

  it('keeps a failed supplier dispatch pending, records one alert, and supports a verified resend', async t => {
    const { stay, desk, inquiryId, reception } = await seedPaidStay();
    const inquiry = await inMemoryPrisma.inquiry.findUnique({ where: { id: inquiryId } });
    const previous = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'https://storefront.test';
    t.after(() => {
      if (previous === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previous;
    });
    await inMemoryPrisma.hotelReservation.update({
      where: { id: stay.id }, data: { receptionEmail: 'desk@test.local', guestName: '<Guest>' },
    });
    for (let i = 0; i < 2; i++) await bookingAutomationService.triggerAutoSupplierDispatch(inquiry, ioSpy);
    assert.equal(await inMemoryPrisma.leadActivity.count({ where: { type: 'SUPPLIER_DISPATCH_FAILED' } }), 1);
    const records = await inMemoryPrisma.emailDispatchRecord.findMany();
    assert.equal(records.length, 1);
    assert.equal(records[0].status, 'FAILED');
    assert.equal(records[0].attempts, 2);
    assert.equal(records[0].organizationId, stay.organizationId);
    assert.match(records[0].errorMessage, /not configured/);
    for (const body of [{ channel: 'whatsapp' }, {}]) {
      assert.equal((await reqJson(baseUrl, 'POST', `/api/hospitality/${stay.id}/send`, body, desk)).status, 409);
    }
    assert.equal((await reqJson(baseUrl, 'GET', reception)).body.status, 'Pending');
    const resend = () => reqJson(baseUrl, 'POST', `/api/hospitality/${stay.id}/resend-email`,
      { emailType: 'CONFIRMATION_REQUEST' }, desk);
    const reminder = () => reqJson(baseUrl, 'POST', `/api/hospitality/ai/smart-followup/${stay.id}`, {}, desk);
    const messages: any[] = [];
    t.mock.method(notificationService, 'sendTrackedEmail', async (message: any) => {
      messages.push(message);
      return { success: messages.length > 1, provider: 'TEST' };
    });
    assert.equal((await resend()).status, 502);
    assert.equal((await reqJson(baseUrl, 'GET', reception)).body.status, 'Pending');
    assert.equal((await resend()).status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', reception)).body.status, 'Sent');
    assert.equal((await reminder()).status, 200);
    for (const message of messages) {
      assert.equal(message.to, 'desk@test.local');
      assert.ok(message.html.includes(`https://storefront.test/hospitality?tab=reception&amp;token=${stay.secureToken}`));
      assert.ok(message.html.includes('&lt;Guest&gt;'));
    }
    await inMemoryPrisma.transactionLedger.updateMany({ data: { amount: 1 } });
    assert.equal((await resend()).status, 409);
    assert.equal((await reminder()).status, 409);
    assert.equal(messages.length, 3);
  });

  it('flags an interrupted paid dispatch and only logs reminders that reach a provider before expiry', async t => {
    const { stay, inquiryId, organizationId } = await seedPaidStay();
    const { cronService } = require('../src/services/cronService');
    const run = () => cronService.runHotelResponseReminders();
    const update = (data: Record<string, unknown>) => inMemoryPrisma.hotelReservation.update({ where: { id: stay.id }, data });
    const previous = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'https://storefront.test';
    t.after(() => {
      if (previous === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previous;
    });
    const later = new Date(Date.now() + 3600000);
    const earlier = new Date(Date.now() - 3600000);
    await update({ createdAt: earlier, confirmationDeadline: earlier });
    await run();
    await run();
    assert.equal(await inMemoryPrisma.leadActivity.count({ where: { type: 'SUPPLIER_DISPATCH_FAILED', inquiryId } }), 1);
    const messages: any[] = [];
    t.mock.method(notificationService, 'sendTrackedEmail', async (message: any) => {
      messages.push(message);
      return { success: true, provider: messages.length === 1 ? 'SIMULATION' : 'TEST' };
    });
    await update({ status: 'Sent', receptionEmail: 'desk@test.local', confirmationDeadline: later, tokenExpiresAt: later });
    await run();
    await update({ confirmationDeadline: earlier, tokenExpiresAt: earlier });
    await run();
    assert.equal(messages.length, 0);
    await update({ tokenExpiresAt: later });
    await run();
    assert.equal(await inMemoryPrisma.aiAgentActionLog.count(), 0);
    await run();
    assert.equal(messages.length, 2);
    assert.equal(messages[1].to, 'desk@test.local');
    assert.equal(messages[1].requireDelivery, true);
    assert.ok(messages[1].html.includes(`https://storefront.test/hospitality?tab=reception&amp;token=${stay.secureToken}`));
    assert.equal(await inMemoryPrisma.aiAgentActionLog.count({ where: { organizationId, reservationId: stay.id } }), 1);
    await inMemoryPrisma.transactionLedger.updateMany({ data: { amount: 999 } });
    await run();
    assert.equal(messages.length, 2);
  });

  it('holds interrupted email for scoped staff review and recovers saved receipts without a second send', async t => {
    const { stay, desk, organizationId, inquiryId } = await seedPaidStay();
    const { cronService } = require('../src/services/cronService');
    const { initialConfirmationKey } = require('../src/services/notificationService');
    const old = new Date(Date.now() - 3600000);
    const previous = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'https://storefront.test';
    t.after(() => {
      if (previous === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previous;
    });
    const recipientEmail = 'desk@test.local';
    await inMemoryPrisma.hotelReservation.update({
      where: { id: stay.id }, data: { createdAt: old, receptionEmail: recipientEmail },
    });
    const record = await inMemoryPrisma.emailDispatchRecord.create({ data: {
      reservationId: stay.id, organizationId, emailType: 'CONFIRMATION_REQUEST', recipientEmail,
      idempotencyKey: initialConfirmationKey(stay), status: 'RETRYING', attempts: 2, lastAttemptAt: old,
    } });
    const where = { id: record.id };
    const check = () => inMemoryPrisma.emailDispatchRecord.findUnique({ where });
    const path = `/api/hospitality/reservations/${stay.id}`;
    const send = () => reqJson(baseUrl, 'POST', `${path}/send-reception-email`, {}, desk);
    assert.equal((await send()).status, 409);
    await cronService.runHotelResponseReminders();
    await cronService.runHotelResponseReminders();
    assert.equal((await check()).status, 'DELIVERY_UNKNOWN');
    assert.equal((await send()).status, 409);
    assert.equal((await check()).attempts, 2);
    assert.equal(await inMemoryPrisma.leadActivity.count({ where: { inquiryId, type: 'SUPPLIER_DISPATCH_FAILED' } }), 1);
    const release = (attempts: number, token = desk, confirmedNotSent = true) => reqJson(baseUrl, 'POST',
      `${path}/email-logs/${record.id}/release`, { attempts, confirmedNotSent }, token);
    assert.equal((await release(2, makeToken('finance', 'reader', { organizationId }))).status, 403);
    assert.equal((await release(2, makeToken('operations', 'other', { organizationId, propertyScope: 'other' }))).status, 403);
    assert.equal((await release(2, desk, false)).status, 400);
    assert.equal((await release(1)).status, 409);
    assert.equal((await release(2)).status, 200);
    assert.equal((await release(2)).status, 409);
    assert.equal((await check()).status, 'FAILED');
    assert.equal(await inMemoryPrisma.leadActivity.count({ where: { inquiryId, type: 'EMAIL_DELIVERY_REVIEWED' } }), 1);

    // Provider accepted a subsequent attempt, but the worker stopped before
    // it could mark the reservation sent.
    await inMemoryPrisma.emailDispatchRecord.update({ where, data: {
      status: 'SENT', provider: 'GMAIL_SMTP', messageId: 'receipt-3', attempts: 3,
    } });
    const tracker = t.mock.method(notificationService, 'sendTrackedEmail', async () => { throw new Error('Duplicate send'); });
    await cronService.runHotelResponseReminders();
    assert.equal((await inMemoryPrisma.hotelReservation.findUnique({ where: { id: stay.id } })).status, 'Sent');
    assert.equal(tracker.mock.callCount(), 0);
    assert.equal((await check()).attempts, 3);
  });

  it('reports recovered provider receipts without claiming a second manual email was sent', async t => {
    const { stay, desk, organizationId } = await seedPaidStay();
    const { initialConfirmationKey } = require('../src/services/notificationService');
    const previous = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'https://storefront.test';
    t.after(() => {
      if (previous === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = previous;
    });
    const recipientEmail = 'desk@test.local';
    const record = await inMemoryPrisma.emailDispatchRecord.create({ data: {
      reservationId: stay.id, organizationId, emailType: 'CONFIRMATION_REQUEST', recipientEmail,
      idempotencyKey: initialConfirmationKey(stay), status: 'SENT', provider: 'GMAIL_SMTP',
      messageId: 'existing-receipt', attempts: 1,
    } });
    const send = (address: string) => reqJson(baseUrl, 'POST', `/api/hospitality/${stay.id}/send-reception-email`,
      { recipientEmail: address }, desk);
    const mismatch = await send('other@test.local');
    assert.equal(mismatch.status, 409);
    assert.match(mismatch.body.error, /different address/);
    const recovered = await send(recipientEmail);
    assert.equal(recovered.status, 200);
    assert.equal(recovered.body.alreadySent, true);
    assert.match(recovered.body.message, /No additional email/);
    assert.equal(recovered.body.reservation.status, 'Sent');
    assert.match(recovered.body.reservation.auditLogs, /Receipt Recovered/);
    assert.equal(await inMemoryPrisma.emailDispatchRecord.count(), 1);
    assert.equal((await inMemoryPrisma.emailDispatchRecord.findUnique({ where: { id: record.id } })).attempts, 1);
  });

  it('uses only the accepted quote for itinerary status and staff confirmation', async () => {
    const { stay, booking, inquiryId, organizationId, userId, desk, itinerary } = await seedPaidStay();
    const other = await inMemoryPrisma.booking.create({ data: {
      organizationId, userId, status: 'cancelled', createdAt: new Date('2099-07-01'),
      details: JSON.stringify({ inquiryId, quoteId: 'earlier-quote', reservationId: stay.id }),
    } });
    const before = await reqJson(baseUrl, 'GET', itinerary);
    assert.equal(before.body.bookingStatus, 'pending');
    assert.equal(before.body.acceptedQuote.id, undefined);
    const result = await reqJson(baseUrl, 'POST', `/api/hospitality/reservations/${stay.id}/confirm`,
      { hotelConfirmationNumber: 'DESK-42', confirmedRoomsCount: 2 }, desk);
    assert.equal(result.status, 200);
    const after = await reqJson(baseUrl, 'GET', itinerary);
    assert.equal(after.body.bookingStatus, 'confirmed');
    assert.equal(after.body.leadStage, 'CONFIRMED');
    assert.equal((await inMemoryPrisma.booking.findUnique({ where: { id: booking.id } })).status, 'confirmed');
    assert.equal((await inMemoryPrisma.booking.findUnique({ where: { id: other.id } })).status, 'cancelled');
    const cancelled = await reqJson(baseUrl, 'PATCH', `/api/hospitality/reservations/${stay.id}`,
      { status: 'Cancelled' }, desk);
    assert.equal(cancelled.status, 200);
    const review = await reqJson(baseUrl, 'GET', itinerary);
    assert.equal(review.body.bookingNeedsReview, true);
    assert.equal(review.body.bookingStatus, 'pending');
    assert.equal(review.body.leadStage, 'PAYMENT_RECEIVED');
    assert.equal(review.body.canPay, false);
  });

  it('keeps partial or substituted hotel confirmations pending for the traveller', async () => {
    const { reception, itinerary, stay, desk } = await seedPaidStay();
    const api = `/api/hospitality/reservations/${stay.id}`;
    for (const data of [{ status: 'Confirmed' }, { status: 'Checked-In' }, { roomsCount: 1 }, { roomType: 'Suite' },
        { paymentStatus: 'Paid' }, { hotelConfirmationNumber: 'DESK-42' }]) {
      assert.equal((await reqJson(baseUrl, 'PATCH', api, data, desk)).status, 409);
    }
    for (const action of ['check-in', 'check-out', 'accept-alternative', 'dispatch-guest-voucher', 'resend-email']) {
      const attempt = await reqJson(baseUrl, 'POST', `${api}/${action}`, { emailType: 'GUEST_VOUCHER' }, desk);
      assert.equal(attempt.status, 409, action);
    }
    for (const confirmedRoomsCount of [0, -1, 1.5, true]) {
      const invalid = await reqJson(baseUrl, 'POST', `${reception}/confirm-booking`,
        { hotelConfirmationNumber: 'LODGE-01', confirmedRoomsCount });
      assert.equal(invalid.status, 400);
    }
    for (const change of [{ confirmedRoomsCount: 1 }, { confirmedRoomsCount: 2, confirmedRoomType: 'Standard' }]) {
      const response = await reqJson(baseUrl, 'POST', `${reception}/confirm-booking`,
        { hotelConfirmationNumber: 'LODGE-01', ...change });
      assert.equal(response.status, 200);
      assert.equal(response.body.reservation.confirmationStage, 'ALTERNATIVE_OFFERED');
      const trip = await reqJson(baseUrl, 'GET', itinerary);
      assert.equal(trip.body.bookingStatus, 'pending');
      assert.equal(trip.body.leadStage, 'PAYMENT_RECEIVED');
    }
    const correction = await reqJson(baseUrl, 'POST', `/api/hospitality/reservations/${stay.id}/confirm`,
      { hotelConfirmationNumber: 'LODGE-02', confirmedRoomsCount: 2, confirmedRoomType: 'Deluxe' }, desk);
    assert.equal(correction.status, 200);
    assert.equal((await reqJson(baseUrl, 'GET', itinerary)).body.bookingStatus, 'confirmed');
  });

  it('rolls back the hotel decision if the paid dates, customer or ledger no longer match', async () => {
    const { stay, reception, inquiryId, userId, booking } = await seedPaidStay();
    const confirm = () => reqJson(baseUrl, 'POST', `${reception}/confirm-booking`, { hotelConfirmationNumber: 'LODGE-01' });
    await inMemoryPrisma.inquiry.update({ where: { id: inquiryId }, data: { travelEndDate: new Date('2099-08-19') } });
    assert.equal((await confirm()).status, 409);
    await inMemoryPrisma.inquiry.update({ where: { id: inquiryId }, data: { travelEndDate: stay.checkOut, userId: 'other' } });
    assert.equal((await confirm()).status, 409);
    await inMemoryPrisma.inquiry.update({ where: { id: inquiryId }, data: { userId } });
    await inMemoryPrisma.transactionLedger.updateMany({ data: { amount: 1 } });
    assert.equal((await confirm()).status, 409);
    const trip = await reqJson(baseUrl, 'GET', `/api/inquiries/public/${inquiryId}`);
    assert.equal(trip.body.paymentUnderReview, true);
    assert.equal(trip.body.bookingStatus, null);
    assert.equal(trip.body.canPay, false);
    await inMemoryPrisma.transactionLedger.updateMany({ data: { amount: 5000 } });
    await inMemoryPrisma.transactionLedger.create({ data: {
      bookingId: booking.id, organizationId: stay.organizationId, type: 'CREDIT', amount: 5000, paymentId: 'second',
    } });
    assert.equal((await confirm()).status, 409);
    await inMemoryPrisma.transactionLedger.delete({ where: { paymentId: 'second' } });
    await inMemoryPrisma.transactionLedger.updateMany({ data: { organizationId: 'another-property' } });
    assert.equal((await confirm()).status, 409);
    assert.equal((await reqJson(baseUrl, 'GET', `/api/inquiries/public/${inquiryId}`)).body.paymentUnderReview, true);
    assert.equal((await reqJson(baseUrl, 'GET', reception)).body.confirmationStage, 'PENDING_RESPONSE');
    assert.equal((await inMemoryPrisma.booking.findUnique({ where: { id: booking.id } })).status, 'pending');
  });

  it('keeps the accepted price and party intact across CRM edits, merges and public enrichment', async () => {
    const { inquiryId, organizationId, itinerary } = await seedPaidStay();
    await inMemoryPrisma.user.create({ data: { id: 'ops', role: 'operations', organizationId, email: 'ops@test.local' } });
    const staff = makeToken('operations', 'ops', { organizationId });
    const api = `/api/inquiries/${inquiryId}`;
    assert.equal((await reqJson(baseUrl, 'PATCH', `${api}/enrich`, { adultsCount: 1 })).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', api, { customPrice: 1 }, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', api, { childrenCount: 3 }, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', api, { status: 'Booked' }, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', api, { quoteData: { price: 1 } }, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', api, { notes: 'Call the property' }, staff)).status, 200);
    const claim = await reqJson(baseUrl, 'POST', `/api/sales/leads/${inquiryId}/claim`, {}, staff);
    assert.equal(claim.status, 200);
    assert.equal(claim.body.lead.leadStage, 'PAYMENT_RECEIVED');
    assert.equal((await reqJson(baseUrl, 'PATCH', `/api/sales/leads/${inquiryId}/stage`, { stage: 'CONFIRMED' }, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'DELETE', api, undefined, staff)).status, 409);
    const other = await inMemoryPrisma.inquiry.create({ data: { organizationId } });
    assert.equal((await reqJson(baseUrl, 'POST', `/api/crm/leads/${other.id}/merge`, { duplicateLeadId: inquiryId }, staff)).status, 409);
    for (const data of [{ netPrice: 1 }, { stage: 'CONFIRMED' }, { stage: 'PAYMENT_PENDING' }]) {
      assert.equal((await reqJson(baseUrl, 'PATCH', `/api/crm/leads/${inquiryId}/stage`, data, staff)).status, 409);
    }
    const trip = (await reqJson(baseUrl, 'GET', itinerary)).body;
    assert.equal(trip.netPrice, 8000);
    assert.equal(trip.leadStage, 'PAYMENT_RECEIVED');
    assert.equal(trip.bookingStatus, 'pending');
    assert.equal(trip.intentQuery, undefined);
  });

  it('prevents generic disruption credits and reroutes from changing an accepted deposit booking', async () => {
    const { booking } = await seedPaidStay();
    const { disruptionService } = require('../src/services/disruptionService');
    const impact = await inMemoryPrisma.disruptionImpact.create({ data: { bookingId: booking.id, status: 'DETECTED' } });
    for (const resolutionType of ['WALLET_CREDITED', 'REROUTED']) {
      await assert.rejects(disruptionService.resolveDisruptionImpact({ impactId: impact.id, resolutionType }),
        /Review the captured payment/);
    }
    assert.equal((await inMemoryPrisma.booking.findUnique({ where: { id: booking.id } })).status, 'pending');
    assert.equal((await inMemoryPrisma.disruptionImpact.findUnique({ where: { id: impact.id } })).status, 'DETECTED');
  });

  it('matches inbound replies by full reference and keeps paid stay evidence scoped to the desk', async t => {
    const { stay, desk, reception, organizationId } = await seedPaidStay();
    const bookingReference = 'KC-HTL-0123456789ABCDEF';
    await inMemoryPrisma.hotelReservation.update({ where: { id: stay.id }, data: { bookingReference } });
    const priorSecret = process.env.INBOUND_EMAIL_WEBHOOK_SECRET;
    process.env.INBOUND_EMAIL_WEBHOOK_SECRET = 'stay-email-test';
    t.after(() => {
      if (priorSecret === undefined) delete process.env.INBOUND_EMAIL_WEBHOOK_SECRET;
      else process.env.INBOUND_EMAIL_WEBHOOK_SECRET = priorSecret;
    });
    const inbound = await reqJson(baseUrl, 'POST', '/api/hospitality/webhooks/inbound-email', {
      subject: `Re: Booking confirmation [${bookingReference}]`, from: 'lodge@test.local',
      text: `Confirmed, CRS FROM-EMAIL. https://storefront.test/hospitality?tab=reception&token=${stay.secureToken}`,
    }, 'stay-email-test');
    assert.equal(inbound.status, 200);
    assert.equal(inbound.body.result.matchedReservationId, stay.id);
    assert.equal(inbound.body.result.appliedUpdates.requiresReview, true);
    const manual = await reqJson(baseUrl, 'POST', '/api/hospitality/ai/parse-reply', {
      reservationId: stay.id, rawText: 'Sold out. No rooms available.',
    }, desk);
    assert.equal(manual.status, 200);
    assert.equal(manual.body.appliedUpdates.requiresReview, true);
    assert.equal(manual.body.aiResult.intent, 'REJECT_SOLD_OUT');
    const logs = '/api/hospitality/ai/agent-logs';
    const own = await reqJson(baseUrl, 'GET', logs, undefined, desk);
    assert.equal(own.status, 200);
    assert.equal(own.body.inbounds.length, 2);
    assert.equal(own.body.actions.length, 2);
    assert.ok(!JSON.stringify(own.body).includes(stay.secureToken));
    for (const entry of own.body.inbounds) {
      assert.equal(entry.status, 'HUMAN_REVIEW');
      assert.equal(entry.organizationId, organizationId);
    }
    await inMemoryPrisma.user.create({ data: { id: 'other', email: 'other@test.local', role: 'hospitality', organizationId: 'elsewhere' } });
    const outside = makeToken('hospitality', 'other', { organizationId: 'elsewhere' });
    const hidden = await reqJson(baseUrl, 'GET', `${logs}?reservationId=${stay.id}`, undefined, outside);
    assert.equal(hidden.status, 200);
    assert.deepEqual(hidden.body.inbounds, []);
    assert.deepEqual(hidden.body.actions, []);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/hospitality/ai/parse-reply', {
      reservationId: stay.id, rawText: 'Confirmed',
    }, outside)).status, 403);
    const unscoped = await reqJson(baseUrl, 'POST', '/api/hospitality/ai/parse-reply', {
      rawText: `${bookingReference} confirmed`,
    }, outside);
    assert.equal(unscoped.status, 200);
    assert.equal(unscoped.body.matchedReservationId, undefined);
    assert.equal((await reqJson(baseUrl, 'POST', `/api/hospitality/ai/smart-followup/${stay.id}`, {}, outside)).status, 403);
    assert.equal((await reqJson(baseUrl, 'GET', reception)).body.status, 'Pending');
  });

  it('sends guests the confirmed itinerary without the hotel token', async t => {
    const { stay, inquiryId, desk, reception } = await seedPaidStay();
    const old = process.env.FRONTEND_URL;
    process.env.FRONTEND_URL = 'https://storefront.test/';
    t.after(() => {
      if (old === undefined) delete process.env.FRONTEND_URL;
      else process.env.FRONTEND_URL = old;
    });
    await inMemoryPrisma.hotelReservation.update({
      where: { id: stay.id }, data: { guestName: 'A & B <Guest>', mealPlan: '<Meal>', receptionEmail: 'desk@test.local' },
    });
    const sent: any[] = [];
    t.mock.method(notificationService, 'sendTrackedEmail', async (email: any) => {
      sent.push(email);
      return { success: true, provider: 'TEST' };
    });
    const api = `/api/hospitality/${stay.id}`;
    assert.equal((await reqJson(baseUrl, 'POST', `${api}/resend-email`, { emailType: 'REMINDER' }, desk)).status, 200);
    const reminder = sent.pop();
    assert.equal(reminder.to, 'desk@test.local');
    assert.ok(reminder.html.includes(`/hospitality?tab=reception&amp;token=${stay.secureToken}`));
    assert.ok(reminder.html.includes('A &amp; B &lt;Guest&gt;'));
    assert.equal((await reqJson(baseUrl, 'POST', `${reception}/confirm-booking`, { hotelConfirmationNumber: 'LODGE-01' })).status, 200);
    for (const action of ['dispatch-guest-voucher', 'resend-email']) {
      const result = await reqJson(baseUrl, 'POST', `${api}/${action}`,
        { emailType: 'GUEST_VOUCHER', recipientEmail: 'guest@test.local' }, desk);
      assert.equal(result.status, 200);
    }
    assert.equal(sent.length, 2);
    for (const email of sent) {
      assert.equal(email.to, 'guest@test.local');
      assert.equal(email.requireDelivery, true);
      assert.ok(email.html.includes(`href="https://storefront.test/itinerary/${inquiryId}"`));
      assert.ok(email.html.includes('A &amp; B &lt;Guest&gt;'));
      assert.ok(email.html.includes('&lt;Meal&gt;'));
      assert.equal(JSON.stringify(email).includes(stay.secureToken), false);
    }
    const { receptionUrl } = require('../src/services/notificationService');
    process.env.FRONTEND_URL = 'http://untrusted.example';
    assert.throws(() => receptionUrl(stay.secureToken), /HTTPS/);
  });

  it('allows the traveller to cancel the verified trip once without losing its payment', async () => {
    const { stay, inquiryId, booking, userId, organizationId, itinerary, reception } = await seedPaidStay();
    await inMemoryPrisma.user.create({ data: { id: userId, role: 'user', email: 'guest@test.local' } });
    await inMemoryPrisma.user.create({ data: { id: 'ops', role: 'operations', organizationId, email: 'ops@test.local' } });
    await inMemoryPrisma.inventoryAllotment.create({ data: {
      resourceKey: `HOTEL:${stay.hotelId}:STANDARD`, allotmentDate: stay.checkIn, totalUnits: 4, bookedUnits: 3,
    } });
    const guest = makeToken('user', userId);
    const staff = makeToken('operations', 'ops', { organizationId });
    const order = `/api/bookings/${booking.id}`;
    const trip = `/api/hospitality/reservations/${stay.id}`;
    assert.equal((await reqJson(baseUrl, 'POST', '/api/bookings', { details: booking.details }, guest)).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', order, { details: {} }, guest)).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', order, { status: 'confirmed' }, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'DELETE', order, undefined, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'DELETE', trip, undefined, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'POST', `${trip}/override-status`, { newStatus: 'Confirmed', reason: 'Manual' }, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'POST', `/api/payments/inquiry/${inquiryId}/verify-manual`,
      { markConfirmed: true, amount: 5000, utrNumber: 'manual' }, staff)).status, 409);
    assert.equal((await reqJson(baseUrl, 'POST', '/api/payments/send-whatsapp-scanner',
      { phone: '+919999111222', inquiryId, amount: 5000 }, staff)).status, 409);
    const category = await inMemoryPrisma.roomCategory.create({ data: { hotelId: stay.hotelId, name: 'Deluxe' } });
    const room = await inMemoryPrisma.hotelRoom.create({ data: {
      hotelId: stay.hotelId, roomNumber: '101', categoryId: category.id, housekeeping: 'INSPECTED',
    } });
    assert.equal((await reqJson(baseUrl, 'POST', `${reception}/confirm-booking`, { hotelConfirmationNumber: 'H-101' })).status, 200);
    assert.equal((await reqJson(baseUrl, 'POST', `${trip}/assign-room`, { roomNumber: '101' }, staff)).status, 200);
    for (let i = 0; i < 2; i++) {
      const cancelled = await reqJson(baseUrl, 'PATCH', order, { status: 'cancelled' }, guest);
      assert.equal(cancelled.status, 200);
      assert.equal(cancelled.body.stage, 'CANCELLED');
    }
    assert.equal((await reqJson(baseUrl, 'GET', itinerary)).body.bookingStatus, 'cancelled');
    assert.equal((await reqJson(baseUrl, 'GET', reception)).body.confirmationStage, 'CANCELLED');
    const released = await inMemoryPrisma.hotelRoom.findUnique({ where: { id: room.id } });
    assert.equal(released.currentReservationId, null);
    assert.equal(released.operationalStatus, 'AVAILABLE_CLEAN');
    assert.equal(released.housekeeping, 'INSPECTED');
    assert.equal(await inMemoryPrisma.housekeepingTask.count(), 0);
    assert.equal((await inMemoryPrisma.inventoryAllotment.findFirst()).bookedUnits, 1);
    assert.equal((await inMemoryPrisma.transactionLedger.findFirst()).amount, 5000);
    assert.equal(await inMemoryPrisma.leadActivity.count({ where: { type: 'BOOKING_CANCELLED' } }), 1);
  });

  it('releases only the declined room category once and keeps the payment for review', async () => {
    const { stay, booking, reception, itinerary, desk } = await seedPaidStay();
    for (const category of ['STANDARD', 'DELUXE']) {
      await inMemoryPrisma.inventoryAllotment.create({ data: {
        resourceKey: `HOTEL:${stay.hotelId}:${category}`, allotmentDate: stay.checkIn, totalUnits: 4, bookedUnits: 3,
      } });
    }
    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await reqJson(baseUrl, 'POST', `${reception}/reject`, { reason: 'Unavailable' });
      assert.equal(result.status, 200);
    }
    const slots = await inMemoryPrisma.inventoryAllotment.findMany();
    assert.deepEqual(slots.map((slot: any) => slot.bookedUnits), [3, 1]);
    const order = await inMemoryPrisma.booking.findUnique({ where: { id: booking.id } });
    assert.equal(JSON.parse(order.details).needsReview, true);
    assert.equal(await inMemoryPrisma.leadActivity.count(), 1);
    await assert.rejects(transitionLeadStage({
      inquiry: await inMemoryPrisma.inquiry.findUnique({where: {id: stay.inquiryId}}),
      rawStage: 'CONFIRMED', performer: 'Operator', actorUserId: 'desk', io: ioSpy,
    }), /hotel reception/);
    const late = await reqJson(baseUrl, 'POST', `${reception}/confirm-booking`, { hotelConfirmationNumber: 'LATE' });
    assert.equal(late.status, 409);
    assert.equal((await reqJson(baseUrl, 'POST', `${reception}/confirm-availability`, {})).status, 409);
    assert.equal((await reqJson(baseUrl, 'POST', `${reception}/propose-alternative`, { alternativeRoomType: 'Suite' })).status, 409);
    assert.equal((await reqJson(baseUrl, 'PATCH', `/api/hospitality/reservations/${stay.id}`, { status: 'Pending' }, desk)).status, 409);
    assert.equal((await reqJson(baseUrl, 'GET', reception)).body.confirmationStage, 'REJECTED_UNAVAILABLE');
    const trip = await reqJson(baseUrl, 'GET', itinerary);
    assert.equal(trip.body.leadStage, 'PAYMENT_RECEIVED');
    assert.equal(trip.body.canPay, false);
    assert.equal(trip.body.bookingStatus, 'pending');
    assert.equal(trip.body.bookingNeedsReview, true);
  });

  it('releases shared inventory on a staff cancellation and blocks checkout if the lead is moved back', async () => {
    const { stay, inquiryId, desk, itinerary, userId, booking } = await seedPaidStay();
    await inMemoryPrisma.user.create({ data: { id: userId, role: 'user', email: 'guest@test.local' } });
    await inMemoryPrisma.inventoryAllotment.create({ data: {
      resourceKey: `HOTEL:${stay.hotelId}:STANDARD`, allotmentDate: stay.checkIn, totalUnits: 6, bookedUnits: 3,
    } });
    const cancellation = await reqJson(baseUrl, 'PATCH', `/api/hospitality/reservations/${stay.id}`,
      { status: 'Cancelled' }, desk);
    assert.equal(cancellation.status, 200);
    assert.equal(cancellation.body.confirmationStage, 'CANCELLED');
    assert.equal((await inMemoryPrisma.inventoryAllotment.findFirst()).bookedUnits, 1);
    assert.equal((await reqJson(baseUrl, 'GET', itinerary)).body.bookingNeedsReview, true);
    await inMemoryPrisma.inquiry.update({ where: { id: inquiryId }, data: { leadStage: 'PAYMENT_PENDING' } });
    assert.equal((await reqJson(baseUrl, 'GET', itinerary)).body.canPay, false);
    for (const provider of ['razorpay/create-payment-link', 'stripe/create-checkout-session']) {
      const result = await reqJson(baseUrl, 'POST', `/api/payments/${provider}`,
        { inquiryId, amount: 5000 }, makeToken('user', userId));
      assert.equal(result.status, 409);
    }
    assert.equal((await inMemoryPrisma.booking.findUnique({ where: { id: booking.id } })).status, 'pending');
    assert.equal(await inMemoryPrisma.leadActivity.count(), 1);
  });

  it('persists ownership-isolated Wishlist, merges guest items, deduplicates TripRequests, and restricts Admin Collections + Quote acceptance', async () => {
    await inMemoryPrisma.organization.create({
      data: { id: 'kc-primary-dmc', name: 'Kashmir Curators Core', slug: 'kashmir-curators', status: 'ACTIVE', isMarketplaceVerified: true },
    });
    await inMemoryPrisma.organization.create({
      data: { id: 'org-op-q1', name: 'Pine Summit Tours', slug: 'pine-summit', status: 'ACTIVE', isMarketplaceVerified: true },
    });

    await inMemoryPrisma.user.create({
      data: { id: 'u-tourist-1', email: 'tourist1@test.local', name: 'Riya Tourist', role: 'user' },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-tourist-2', email: 'tourist2@test.local', name: 'Other Tourist', role: 'user' },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-agent-q1', email: 'agentq1@test.local', name: 'Op Agent', role: 'agent', organizationId: 'org-op-q1' },
    });
    await inMemoryPrisma.user.create({
      data: { id: 'u-admin-c', email: 'adminc@test.local', name: 'Admin', role: 'admin' },
    });

    const tourist1Token = makeToken('user', 'u-tourist-1', { email: 'tourist1@test.local' });
    const tourist2Token = makeToken('user', 'u-tourist-2', { email: 'tourist2@test.local' });
    const opAgentToken = makeToken('agent', 'u-agent-q1', { organizationId: 'org-op-q1' });
    const adminToken = makeToken('admin', 'u-admin-c');

    // Admin collection RBAC
    const forbidCol = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/admin/collections',
      { slug: 'winter-hero', title: 'Winter Collection', sectionType: 'SEASONAL_BANNER', configJson: {} },
      tourist1Token
    );
    assert.equal(forbidCol.status, 403);

    const okCol = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/admin/collections',
      { slug: 'winter-hero', title: 'Winter Collection', sectionType: 'SEASONAL_BANNER', sortOrder: 1, isActive: true, configJson: { highlight: 'Gulmarg' } },
      adminToken
    );
    assert.equal(okCol.status, 201);

    // Wishlist merge + ownership check
    const mergeRes = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/wishlist/merge',
      { items: [{ itemType: 'PACKAGE', itemId: 'pkg-1', titleSnapshot: 'Royal Dal', priceSnapshot: 24000 }] },
      tourist1Token
    );
    assert.equal(mergeRes.status, 200);
    assert.equal(mergeRes.body.items.length, 1);

    const otherList = await reqJson(baseUrl, 'GET', '/api/marketplace/wishlist', undefined, tourist2Token);
    assert.equal(otherList.status, 200);
    assert.equal(otherList.body.items.length, 0);

    // Quote request + deduplication
    const qReq1 = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/quotes/request',
      {
        customerName: 'Riya Tourist',
        phone: '+919876543210',
        email: 'tourist1@test.local',
        destination: 'Gulmarg',
        duration: '5N/6D',
        adultsCount: 2,
        budget: '50000',
        targetOperatorSlug: 'pine-summit',
        consentAccepted: true,
      },
      tourist1Token
    );
    assert.equal(qReq1.status, 201);
    const inqId = qReq1.body.inquiry.id;

    const qReqDup = await reqJson(
      baseUrl,
      'POST',
      '/api/marketplace/quotes/request',
      {
        customerName: 'Riya Tourist',
        phone: '+919876543210',
        destination: 'Gulmarg',
        targetOperatorSlug: 'pine-summit',
        consentAccepted: true,
      },
      tourist1Token
    );
    assert.equal(qReqDup.status, 200);
    assert.equal(qReqDup.body.deduplicated, true);

    // Operator submits quote -> Tourist 2 blocked (403) -> Tourist 1 accepts (200)
    const submitQuoteRes = await reqJson(
      baseUrl,
      'POST',
      `/api/marketplace/inquiries/${inqId}/quotes`,
      { title: 'Gulmarg Powder 5N Proposal', priceInr: 46500, inclusions: ['Ski Gondola', 'Breakfast'] },
      opAgentToken
    );
    assert.equal(submitQuoteRes.status, 201);
    const quoteId = submitQuoteRes.body.quote.id;

    const hijackAccept = await reqJson(
      baseUrl,
      'POST',
      `/api/marketplace/quotes/${quoteId}/accept`,
      {},
      tourist2Token
    );
    assert.equal(hijackAccept.status, 403);

    const okAccept = await reqJson(
      baseUrl,
      'POST',
      `/api/marketplace/quotes/${quoteId}/accept`,
      {},
      tourist1Token
    );
    assert.equal(okAccept.status, 200);
    assert.equal(okAccept.body.quote.status, 'ACCEPTED');
    assert.equal((await reqJson(baseUrl,'POST',`/api/marketplace/quotes/${quoteId}/accept`,{},tourist1Token)).status,409);

    const proposalPath = `/api/inquiries/public/${inqId}`;
    const pending = await reqJson(baseUrl,'GET',proposalPath+'?payment=success');
    assert.equal(pending.body.leadStage,'PAYMENT_PENDING');
    assert.equal(pending.body.bookingStatus,null);
    assert.equal(pending.body.canPay,true);
    assert.equal(pending.body.depositInr,11625);
    assert.equal(pending.body.userId,undefined);
    const link = '/api/payments/razorpay/create-payment-link';
    const pay = {inquiryId:inqId,amount:11625};
    assert.equal((await reqJson(baseUrl,'POST',link,pay,tourist2Token)).status,403);
    assert.equal((await reqJson(baseUrl,'POST',link,{...pay,amount:10},tourist1Token)).status,409);
    const previous = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = 'test-only-marketplace';
    const webhook = async (amount:number, acceptedId = quoteId) => {
      const body = JSON.stringify({event:'payment_link.paid',payload:{
        payment:{entity:{id:'pay_quote_1',order_id:'ord_1',currency:'INR',amount,status:'captured'}},
        payment_link:{entity:{notes:{inquiryId:inqId,quoteId:acceptedId}}},
      }});
      const signature = createHmac('sha256','test-only-marketplace').update(body).digest('hex');
      return fetch(`${baseUrl}/api/payments/webhook`,{method:'POST',body,headers:{
        'Content-Type':'application/json','x-razorpay-signature':signature,
      }});
    };
    try {
      assert.equal((await webhook(100)).status,202);
      assert.equal((await webhook(1162500,'unrelated')).status,202);
      assert.equal((await inMemoryPrisma.booking.findMany()).length,0);
      const underReview = await reqJson(baseUrl,'GET',proposalPath);
      assert.equal(underReview.body.paymentUnderReview,true);
      assert.equal(underReview.body.canPay,false);
      const requests = await reqJson(baseUrl,'GET','/api/marketplace/my-requests',undefined,tourist1Token);
      assert.equal(requests.body.requests.find((trip:any) => trip.id === inqId).paymentUnderReview,true);
      assert.equal((await reqJson(baseUrl,'POST',link,pay,tourist1Token)).status,409);
      assert.equal(await inMemoryPrisma.leadActivity.count({where:{type:'PAYMENT_REVIEW'}}),1);
      assert.equal((await webhook(1162500)).status,200);
      assert.equal((await webhook(1162500)).status,200);
      assert.equal(await inMemoryPrisma.leadActivity.count({where:{type:'PAYMENT_RECONCILED'}}),1);
      const receipt = await reqJson(baseUrl,'GET',proposalPath);
      assert.equal(receipt.body.paymentUnderReview,false);
      assert.equal(receipt.body.bookingStatus,'pending');
      assert.equal(receipt.body.leadStage,'PAYMENT_RECEIVED');
      assert.equal(receipt.body.canPay,false);
      await transitionLeadStage({
        inquiry:await inMemoryPrisma.inquiry.findUnique({where:{id:inqId}}),
        rawStage:'CONFIRMED',performer:'Operator',actorUserId:'u-agent-q1',io:ioSpy,
      });
      const confirmed = await reqJson(baseUrl,'GET',proposalPath);
      assert.equal(confirmed.body.bookingStatus,'confirmed');
      assert.equal(confirmed.body.canPay,false);
      const bookings = await inMemoryPrisma.booking.findMany();
      assert.equal(bookings.length,1);
      assert.equal(bookings[0].totalAmount,46500);
      assert.equal(bookings[0].organizationId,'org-op-q1');
      const ledger = await inMemoryPrisma.transactionLedger.findMany();
      assert.equal(ledger.length,1);
      assert.equal(ledger[0].amount,11625);
    } finally {
      if (previous === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
      else process.env.RAZORPAY_WEBHOOK_SECRET = previous;
    }

    // Consent-gated analytics
    const noConsent = await reqJson(baseUrl, 'POST', '/api/marketplace/analytics/event', {
      eventType: 'SEARCH',
      consentGranted: false,
    });
    assert.equal(noConsent.status, 202);
    assert.equal(noConsent.body.recorded, false);

    const yesConsent = await reqJson(baseUrl, 'POST', '/api/marketplace/analytics/event', {
      eventType: 'SEARCH',
      sessionId: 'sess-test-123',
      consentGranted: true,
      metadata: { tab: 'packages', email: 'should_be_stripped@test.com' },
    });
    assert.equal(yesConsent.status, 201);
    assert.equal(yesConsent.body.recorded, true);
  });
});
