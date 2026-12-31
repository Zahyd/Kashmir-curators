import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../../src/lib/prisma';
import inventory from '../../src/routes/inventoryRoutes';
import vendors from '../../src/routes/vendorRoutes';
import marketplace from '../../src/routes/marketplaceRoutes';
import disruptions from '../../src/routes/disruptionRoutes';
import { acquireSupplyHold, inspectInventory, releaseRateHold, upsertSupplyAllotment } from '../../src/lib/inventoryExchange';

// This suite owns fixtures only for the lifetime of disposable.ps1's cluster.
test('supplier tariffs, public aggregates and trip continuity in disposable PostgreSQL',async t=>{
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(process.env.NODE_ENV,'test');
  assert.equal(process.env.DATABASE_URL,process.env.DATABASE_URL_UNPOOLED);
  const isDisposableLocal =
    /^kc_test_[a-f0-9]{32}$/.test(url.username) &&
    url.hostname === '127.0.0.1' &&
    url.port === process.env.PGPORT &&
    url.username === process.env.PGUSER &&
    url.pathname === `/${process.env.PGDATABASE}` &&
    url.username === process.env.PGDATABASE;
  const isCiEphemeral =
    process.env.GITHUB_ACTIONS === 'true' &&
    process.env.CI === 'true' &&
    url.hostname === '127.0.0.1' &&
    url.username === 'kc_ci' &&
    url.pathname === '/kashmir_ci';
  assert.ok(
    isDisposableLocal || isCiEphemeral,
    'supplier-continuity.pg.test.ts must only run against a disposable local cluster or the ephemeral CI PostgreSQL database'
  );
  const [identity] = await prisma.$queryRaw<{name:string;role:string;host:string;port:number}[]>`
    SELECT current_database() AS name,current_user AS role,host(inet_server_addr()) AS host,inet_server_port() AS port`;
  if (isCiEphemeral) {
    assert.deepEqual(
      {name:identity.name,role:identity.role,port:identity.port},
      {name:'kashmir_ci',role:'kc_ci',port:Number(url.port)}
    );
  } else {
    assert.deepEqual(identity,{name:url.username,role:url.username,host:url.hostname,port:Number(url.port)});
  }
  const server = express().use(express.json()).use('/inventory',inventory).use('/vendors',vendors)
    .use('/marketplace',marketplace).use('/disruptions',disruptions).listen(0,'127.0.0.1');
  t.after(async ()=>{
    server.closeAllConnections();
    server.close();
    await prisma.$disconnect();
  });
  await once(server,'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr!=='string');
  const base = `http://127.0.0.1:${addr.port}`;
  const org = randomUUID(), foreign = randomUUID(), staff = randomUUID(), traveller = randomUUID();
  const vendor = randomUUID(), outsider = randomUUID(), walk = randomUUID();
  const roles = new Map([[staff,'operations'],[traveller,'user'],[vendor,'supplier'],[outsider,'operations']]);
  for (const id of [org,foreign]) await prisma.organization.create({data:{id,name:id,slug:id,isMarketplaceVerified:true}});
  for (const [id,role] of roles) await prisma.user.create({data:{
    id,email:`${id}@test.local`,name:id,role,organizationId:id===outsider ? foreign : org,
  }});
  const request = async (path:string,actor?:string,body?:object,method=body ? 'POST' : 'GET')=>{
    const token = actor && jwt.sign({id:actor,role:roles.get(actor),sessionVersion:0,
      organizationId:actor===outsider ? foreign : org},process.env.JWT_SECRET!);
    const result = await fetch(base+path,{method,headers:{'Content-Type':'application/json',
      ...(token ? {Authorization:`Bearer ${token}`} : {})},body:body ? JSON.stringify(body) : undefined});
    return {status:result.status,body:await result.json() as any,headers:result.headers};
  };
  const supplier = (userId?:string)=>prisma.supplier.create({data:{
    organizationId:org,companyName:'Test business',userId,contactPerson:'Private partner',email:`${randomUUID()}@test.local`,
    phone:'00000000',type:'HOTEL',verificationStatus:'VERIFIED',
  }});
  const owner = await supplier(vendor);
  const listing = {organizationId:org,vendorId:vendor,title:'Lolab walk',category:'ACTIVITY',location:'Lolab',
    description:'Test',basePrice:100.05,images:'[]',amenitiesOrFeatures:'[]',verificationStatus:'VERIFIED'};
  await prisma.vendorListing.create({data:{...listing,id:walk}});
  const warning = await prisma.travelAdvisory.create({data:{location:'Lolab',status:'Restricted',message:'Test',isVerified:true}});
  const selection = {entityType:'LISTING',itemId:walk,startDate:'2099-06-01',endDate:'2099-06-04'};
  const publish = (totalUnits:number)=>upsertSupplyAllotment({...selection,organizationId:org,totalUnits,maxOccupancy:3});
  await publish(1);
  const events = ()=>prisma.inventoryChange.count({where:{organizationId:org,itemId:walk}});
  const rates = `/vendors/listings/${walk}/seasonal-rates`;
  const resource = {vendorListingId:walk};
  const proposal = {...selection,partySize:2,quantity:1};
  const original = async ()=>{
    const booking = await prisma.booking.create({data:{userId:traveller,organizationId:org,type:'hotel',itemName:'Original',
      bookingDate:new Date(selection.startDate),details:'{}',totalAmount:9999,status:'confirmed',stage:'VOUCHERED'}});
    const ledger = await prisma.transactionLedger.create({data:{organizationId:org,bookingId:booking.id,
      paymentId:randomUUID(),orderId:randomUUID(),type:'CREDIT',amount:250}});
    const impact = await prisma.disruptionImpact.create({data:{
      bookingId:booking.id,organizationId:org,advisoryId:warning.id,affectedDestination:'Lolab',
    }});
    const path = `/disruptions/${impact.id}/proposals`;
    const offer = await request(path,staff,proposal);
    assert.equal(offer.status,201,JSON.stringify(offer.body));
    return {booking,impact,ledger,path,id:offer.body.proposal.id,approve:`${path}/${offer.body.proposal.id}/approve`};
  };

  await t.test('fourth migration is installed; racing inclusive windows commit once and journal no tariff data',async ()=>{
    const [installed] = await prisma.$queryRaw<{tables:number;triggers:number}[]>`
      SELECT (SELECT count(*)::int FROM pg_tables WHERE schemaname='public'
        AND tablename IN ('ListingSeasonalRate','EmergencyAllotment','RecoveryProposal')) AS tables,
        (SELECT count(*)::int FROM pg_trigger WHERE tgname IN
          ('kc_listing_rate_guard','kc_listing_rate_journal','kc_recovery_guard','kc_recovery_hold_state','kc_emergency_guard')) AS triggers`;
    assert.deepEqual(installed,{tables:3,triggers:5});
    const before = await events();
    const cursor = (await request('/inventory/events',staff)).body.cursor;
    const season = {seasonName:'Peak season',startDate:'2099-06-01T18:30:00Z',endDate:'2099-06-03',multiplier:1.5};
    const results = await Promise.all([request(rates,vendor,season),request(rates,staff,season)]);
    assert.deepEqual(results.map(r=>r.status).sort(),[201,409]);
    assert.equal(results.find(r=>r.status===409)!.body.code,'INVENTORY_CONFLICT');
    assert.equal(await events(),before+1);
    const page = (await request(`/inventory/events?after=${cursor}`,staff)).body;
    assert.equal(page.events.length,1);
    assert.deepEqual(Object.keys(page.events[0]).sort(),['createdAt','entityType','eventName','id','itemId']);
    assert.equal(page.events[0].eventName,'inventory-updated');
    const rate = results.find(r=>r.status===201)!.body;
    const held = await acquireSupplyHold(selection);
    assert.deepEqual((held.price as any).days.map((d:any)=>d.unitPaise),[10005,15008,15008]);
    const change = (flatRate:number)=>request(`${rates}/${rate.id}`,staff,{expectedUpdatedAt:rate.updatedAt,flatRate},'PATCH');
    const updates = await Promise.all([change(105),change(120)]);
    assert.deepEqual(updates.map(r=>r.status).sort(),[200,409]);
    assert.equal((await request(`${rates}/${rate.id}`,vendor,undefined,'DELETE')).status,200);
    assert.deepEqual((await prisma.rateHold.findUniqueOrThrow({where:{id:held.dbId}})).priceSnapshot,held.price);
    await releaseRateHold(held.id);
  });

  await t.test('sold-out and changed prices roll back all replacement counters, holds and events',async ()=>{
    const initial = await original();
    await publish(0);
    assert.equal((await request(initial.approve,traveller,{})).body.code,'INVENTORY_CONFLICT');
    await publish(1);
    await prisma.vendorListing.update({where:{id:walk},data:{basePrice:140}});
    const before = await events();
    const failed = await request(initial.approve,traveller,{});
    assert.equal(failed.status,409);
    assert.equal(failed.body.code,'INVENTORY_CONFLICT');
    assert.equal(await events(),before);
    assert.equal(await prisma.rateHold.count({where:{...resource,status:'ACTIVE'}}),0);
    assert.equal(await prisma.inventoryAllotment.count({where:{...resource,heldUnits:0,bookedUnits:0}}),3);
    assert.equal((await prisma.recoveryProposal.findUniqueOrThrow({where:{id:initial.id}})).status,'PROPOSED');
    assert.deepEqual(await prisma.booking.findUnique({where:{id:initial.booking.id}}),initial.booking);
    assert.deepEqual(await prisma.transactionLedger.findMany({where:{bookingId:initial.booking.id}}),[initial.ledger]);
  });

  await t.test('simultaneous proposals and replays secure one hold without touching the original booking or ledger',async ()=>{
    await publish(3);
    const first = await original();
    const second = await request(first.path,staff,proposal);
    assert.equal(second.status,201);
    const other = `${first.path}/${second.body.proposal.id}/approve`;
    assert.equal((await request(first.approve,outsider,{})).status,403);
    const attempts = await Promise.all([request(first.approve,traveller,{}),request(other,staff,{})]);
    assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
    const win = attempts.find(r=>r.status===200)!.body;
    assert.equal(win.proposal.status,'APPROVED');
    assert.doesNotMatch(JSON.stringify(win),/holdCode|holdId|netRate|buyerOrgId|approvedById/);
    const approval = `${first.path}/${win.proposal.id}/approve`;
    const retries = await Promise.all([request(approval,traveller,{}),request(approval,staff,{})]);
    for (const r of retries) assert.deepEqual(r.body,win);
    assert.equal(await prisma.rateHold.count({where:{...resource,status:'ACTIVE'}}),1);
    assert.equal(await prisma.inventoryAllotment.count({where:{...resource,heldUnits:1,bookedUnits:0}}),3);
    assert.deepEqual(await prisma.booking.findUnique({where:{id:first.booking.id}}),first.booking);
    assert.deepEqual(await prisma.disruptionImpact.findUnique({where:{id:first.impact.id}}),first.impact);
    assert.deepEqual(await prisma.transactionLedger.findMany({where:{bookingId:first.booking.id}}),[first.ledger]);
    assert.equal(await prisma.walletTransaction.count({where:{referenceId:first.impact.id}}),0);
    const visible = (await request('/disruptions/affected-bookings',staff)).body;
    assert.equal(visible.find((r:any)=>r.id===first.impact.id).proposals.length,2);
    assert.deepEqual((await request('/disruptions/affected-bookings',outsider)).body,[]);
  });

  await t.test('emergency increases preserve outstanding holds, persist authority and roll back partial ranges',async ()=>{
    const path = '/vendors/emergency-allotments';
    const body = {...selection,advisoryId:warning.id,totalUnits:4};
    const before = await events();
    const result = await request(path,vendor,body);
    assert.equal(result.status,201,JSON.stringify(result.body));
    assert.equal(await prisma.emergencyAllotment.count({where:{actionId:result.body.actionId,advisoryId:warning.id,
      supplierId:owner.id,authorizedById:vendor,previousUnits:3,totalUnits:4}}),3);
    assert.equal(await events(),before+1);
    const duplicate = await request(path,vendor,{...body,endDate:'2099-06-05'});
    assert.equal(duplicate.status,409);
    assert.equal(await events(),before+1);
    assert.equal(await prisma.inventoryAllotment.count({where:{...resource,totalUnits:4,heldUnits:1}}),3);
    assert.equal(await prisma.inventoryAllotment.count({where:resource}),3);
    await prisma.travelAdvisory.update({where:{id:warning.id},data:{validUntil:new Date('2020-01-01')}});
    assert.equal((await request(path,vendor,{...body,totalUnits:5})).status,409);
    assert.equal((await inspectInventory(prisma,selection)).view.availableUnits,3);
  });

  const createHotel = async (vendorId:string)=>{
    const hotel = await prisma.hotel.create({data:{name:'North',location:'Rafiabad',starRating:3,pricePerNight:100,
      description:'Test',amenities:'[]',roomTypes:'[]',image:'',organizationId:org}});
    await prisma.vendorListing.create({data:{...listing,vendorId,hotelId:hotel.id,location:'Rafiabad',category:'HOTEL'}});
    return hotel.id;
  };
  const stay = (hotelId:string,status='Checked-Out')=>prisma.hotelReservation.create({data:{
    hotelId,organizationId:org,guestName:'Private traveller',roomType:'Standard',mealPlan:'EP',
    checkIn:new Date('2025-01-02'),checkOut:new Date('2025-01-03'),createdAt:new Date('2025-01-01'),
    status,lifecycleStatus:status==='Checked-Out'?'COMPLETED':status==='Rejected'?'HOTEL_DECLINED':'CANCELLED',
    confirmationStage:status==='Checked-Out'?'HOTEL_CONFIRMED':status==='Rejected'?'REJECTED_UNAVAILABLE':'CANCELLED',
    respondedAt:new Date('2025-01-01T01:10:00Z'),
  }});
  const reservations = new Map<string,string[]>();
  await t.test('reliability uses real, tenant-scoped outcomes and delivered requests; no contacts or rates leave the API',async ()=>{
    const path = `/marketplace/operators/${org}/reliability`;
    const empty = await request(path);
    assert.deepEqual(empty.body,{verified:true,completedBookings:0,fulfilmentPct:null,avgResponseMinutes:null,updatedAt:null});
    assert.equal((await request(path)).headers.get('x-cache'),'HIT');
    const hotelId = await createHotel(owner.id);
    await prisma.vendorListing.create({data:{...listing,hotelId,location:'Rafiabad',category:'HOTEL'}});
    const ids:string[] = [];
    for (const status of ['Checked-Out','Checked-Out','Checked-Out','Checked-Out','Rejected','Cancelled']) {
      const reservation = await stay(hotelId,status);
      if (status==='Checked-Out') ids.push(reservation.id);
      await prisma.emailDispatchRecord.create({data:{reservationId:reservation.id,organizationId:org,emailType:'AVAILABILITY_REQUEST',
        recipientEmail:'private@example.test',subject:'Private reservation',status:'SENT',provider:'RESEND',
        createdAt:new Date('2025-01-01T01:00:00Z'),lastAttemptAt:new Date('2025-01-01T01:00:00Z')}});
    }
    // A verified disruption linked to this decline must not depress fulfilment.
    const declined = await stay(hotelId,'Rejected');
    const blocked = await prisma.booking.create({data:{organizationId:org,userId:traveller,type:'hotel',itemName:'Road closure',
      bookingDate:declined.checkIn,status:'pending',totalAmount:200,details:'{}'}});
    const advisory = await prisma.travelAdvisory.create({data:{location:'Rafiabad',status:'Closed',message:'Road closure',
      validFrom:declined.checkIn,validUntil:declined.checkOut,isVerified:true}});
    await prisma.disruptionImpact.create({data:{organizationId:org,bookingId:blocked.id,advisoryId:advisory.id,
      affectedDestination:'Rafiabad',affectedDateFrom:declined.checkIn,affectedDateTo:declined.checkOut}});
    await prisma.rateHold.create({data:{holdCode:randomUUID(),supplierOrgId:org,bookingId:blocked.id,reservationId:declined.id,
      entityType:'HOTEL',itemId:hotelId,hotelId,title:'Closed',netRate:100,startDate:declined.checkIn,
      endDate:declined.checkOut,status:'RELEASED',expiresAt:declined.checkIn}});
    reservations.set(hotelId,ids);
    const response = await request(path);
    assert.equal(response.headers.get('x-cache'),'MISS');
    assert.deepEqual(Object.keys(response.body).sort(),['avgResponseMinutes','completedBookings','fulfilmentPct','updatedAt','verified']);
    assert.equal(response.body.completedBookings,4);
    assert.equal(response.body.fulfilmentPct,80);
    assert.equal(response.body.avgResponseMinutes,10);
    assert.ok(response.body.updatedAt);
    assert.equal((await request('/vendors/reliability',vendor)).body.completedBookings,4);
    assert.equal((await request('/vendors/reliability',outsider)).body.completedBookings,0);
    assert.doesNotMatch(JSON.stringify(response.body),/private|@|phone|commission|rate|bank/i);
  });

  await t.test('regional totals deduplicate businesses and stays; only complete, sufficiently large payouts are shown',async ()=>{
    const path = '/marketplace/community/impact?regions=Lolab,Rafiabad,Rafiabad&_refresh=true';
    const result = await request(path);
    assert.deepEqual(result.body.totals,{verifiedBusinesses:1,activeListings:3,completedExperiences:4,supplierEarningsInr:null});
    assert.equal(result.body.regions.length,2);
    const local = '/marketplace/community/impact?regions=Rafiabad&_refresh=true';
    const pay = (hotelId:string,ids:string[])=>prisma.vendorSettlement.create({data:{organizationId:org,
      hotelId,bookingIds:JSON.stringify(ids),transactionRef:randomUUID(),amount:120,commissionDues:20,netPaid:100,
      status:'COMPLETED',bankAccountNumber:'NEVER_EXPOSE'}});
    for (const [id,ids] of reservations) await pay(id,ids);
    assert.equal((await request(local)).body.totals.supplierEarningsInr,null);
    for (let i=0;i<2;i++) {
      const hotelId = await createHotel((await supplier()).id);
      const r = await stay(hotelId);
      reservations.set(hotelId,[r.id]);
      if (i===1) assert.equal((await request(local)).body.totals.supplierEarningsInr,null);
      await pay(hotelId,[r.id]);
    }
    const complete = await request(local);
    assert.deepEqual(complete.body.totals,{verifiedBusinesses:3,activeListings:4,completedExperiences:6,supplierEarningsInr:300});
    assert.doesNotMatch(JSON.stringify(complete.body),/Private|NEVER_EXPOSE|transactionRef|bankAccount|bookingIds|netPaid/);
    const [hotelId,ids] = [...reservations][0];
    const duplicate = await pay(hotelId,ids);
    assert.equal((await request(local)).body.totals.supplierEarningsInr,null);
    await prisma.vendorSettlement.update({where:{id:duplicate.id},data:{bookingIds:'malformed'}});
    assert.equal((await request(local)).body.totals.supplierEarningsInr,null);
  });

  await t.test('Continuity v2: full PROPOSED -> APPROVED -> SUPPLIER_CONFIRMED -> RECOVERED lifecycle, deduped notifications & SUPPLIER_CONFIRMED expiry unlock',async ()=>{
    // Ensure advisory window is live again for new recovery tests
    await prisma.travelAdvisory.update({where:{id:warning.id},data:{validUntil:new Date('2099-12-31')}});
    await publish(5);

    // 1. Happy path through SUPPLIER_CONFIRMED -> RECOVERED without touching original converted hold/booking/ledger
    const flow = await original();
    const origHold = await prisma.rateHold.create({data:{
      holdCode:`ORIG-${randomUUID()}`,supplierOrgId:org,bookingId:flow.booking.id,
      entityType:'LISTING',itemId:walk,title:'Original commitment',netRate:100,
      startDate:new Date('2099-05-01'),endDate:new Date('2099-05-02'),status:'CONVERTED',expiresAt:new Date('2099-05-01'),
    }});

    const propCreated = (await request(`${flow.path}/${flow.id}/approve`,traveller,{})).body;
    assert.equal(propCreated.proposal.status,'APPROVED');

    // Completing before supplier confirmation MUST fail 409
    const prematureComplete = await request(`${flow.path}/${flow.id}/complete`,staff,{});
    assert.equal(prematureComplete.status,409);

    // Foreign outsider cannot confirm
    const badConfirm = await request(`${flow.path}/${flow.id}/confirm`,outsider,{});
    assert.equal(badConfirm.status,403);

    // Owning supplier confirms -> SUPPLIER_CONFIRMED (and replay is idempotent)
    const confirmed = await request(`${flow.path}/${flow.id}/confirm`,vendor,{note:'Inventory verified'});
    assert.equal(confirmed.status,200,JSON.stringify(confirmed.body));
    assert.equal(confirmed.body.proposal.status,'SUPPLIER_CONFIRMED');
    const replayConfirm = await request(`${flow.path}/${flow.id}/confirm`,vendor,{});
    assert.equal(replayConfirm.status,200);
    assert.equal(replayConfirm.body.proposal.status,'SUPPLIER_CONFIRMED');

    // Operations completes recovery -> RECOVERED, preserving original RateHold.bookingId & ledger
    const recovered = await request(`${flow.path}/${flow.id}/complete`,staff,{note:'Finalized'});
    assert.equal(recovered.status,200,JSON.stringify(recovered.body));
    assert.equal(recovered.body.proposal.status,'RECOVERED');
    assert.ok(recovered.body.proposal.recoveredReservationId);
    assert.deepEqual(await prisma.rateHold.findUnique({where:{id:origHold.id}}),origHold);
    assert.deepEqual(await prisma.booking.findUnique({where:{id:flow.booking.id}}),flow.booking);
    assert.deepEqual(await prisma.transactionLedger.findMany({where:{bookingId:flow.booking.id}}),[flow.ledger]);
    assert.equal((await prisma.disruptionImpact.findUniqueOrThrow({where:{id:flow.impact.id}})).status,'RESOLVED');

    // Notifications deduplicated per proposal/status/recipient
    const travellerNotifs = await prisma.notification.findMany({where:{userId:traveller,organizationId:org,dedupeKey:{startsWith:`recovery:${flow.id}:`}}});
    assert.equal(travellerNotifs.length,4); // PROPOSED, APPROVED, SUPPLIER_CONFIRMED, RECOVERED

    // 2. SUPPLIER_CONFIRMED -> EXPIRED unlocks kc_recovery_one_winner when backing hold expires!
    const stuck = await original();
    const stuckApproved = await request(stuck.approve,traveller,{});
    assert.equal(stuckApproved.status,200);
    const stuckConfirmed = await request(`${stuck.path}/${stuck.id}/confirm`,vendor,{});
    assert.equal(stuckConfirmed.status,200);
    assert.equal(stuckConfirmed.body.proposal.status,'SUPPLIER_CONFIRMED');

    const stuckDb = await prisma.recoveryProposal.findUniqueOrThrow({where:{id:stuck.id}});
    assert.ok(stuckDb.holdId);
    // Simulate backing hold expiring -> kc_recovery_hold_state trigger MUST transition SUPPLIER_CONFIRMED -> EXPIRED
    await prisma.rateHold.update({where:{id:stuckDb.holdId!},data:{status:'EXPIRED',releasedAt:new Date()}});
    const afterExpiry = await prisma.recoveryProposal.findUniqueOrThrow({where:{id:stuck.id}});
    assert.equal(afterExpiry.status,'EXPIRED');
    assert.equal(afterExpiry.expiredReason,'HOLD_EXPIRED');

    // Now a brand-new proposal for the same booking can win kc_recovery_one_winner!
    const retryOffer = await request(stuck.path,staff,proposal);
    assert.equal(retryOffer.status,201);
    const retryApprove = await request(`${stuck.path}/${retryOffer.body.proposal.id}/approve`,traveller,{});
    assert.equal(retryApprove.status,200);
    assert.equal(retryApprove.body.proposal.status,'APPROVED');
  });
});
