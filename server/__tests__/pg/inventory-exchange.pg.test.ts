import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import express from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../../src/lib/prisma';
import inventoryRoutes from '../../src/routes/inventoryRoutes';
import { acquireSupplyHold, expireStaleRateHolds, inspectInventory, InventoryConflictError, normalizeUtcDate,
  releaseRateHold, reserveHotelInventoryOrThrow, upsertSupplyAllotment } from '../../src/lib/inventoryExchange';
import { allocateCapturedTrip, prepareCheckoutInventory } from '../../src/services/marketplace/checkout';
import { expireDeskHolds } from '../../src/lib/inventoryCommitments';

test('inventory exchange on separate PostgreSQL connections', async t => {
  const organizationId = randomUUID(), buyerOrgId = randomUUID(), hotelId = randomUUID(), listingId = randomUUID();
  const staff = randomUUID(), agent = randomUUID(), driver = randomUUID();
  const server = express().use(express.json()).use('/inventory',inventoryRoutes).listen(0,'127.0.0.1');
  t.after(async ()=>{
    server.closeAllConnections();
    server.close();
    const organizations = {in:[organizationId,buyerOrgId]};
    try {
      await prisma.$transaction([
        prisma.rateHold.deleteMany({where:{supplierOrgId:organizationId}}),
        prisma.hotelReservation.deleteMany({where:{hotelId}}),
        prisma.cabReservation.deleteMany({where:{organizationId}}),
        prisma.inquiry.deleteMany({where:{organizationId}}),
        prisma.siteContent.deleteMany({where:{organizationId}}),
        prisma.hotel.deleteMany({where:{id:hotelId}}),
        prisma.cab.deleteMany({where:{organizationId}}),
        prisma.vendorListing.deleteMany({where:{organizationId}}),
        prisma.user.deleteMany({where:{id:{in:[staff,agent,driver]}}}),
        prisma.organization.deleteMany({where:{id:organizations}}),
      ]);
      await prisma.inventoryChange.deleteMany({where:{organizationId:organizations}});
    } finally { await prisma.$disconnect(); }
  });
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address!=='string');
  const base = `http://127.0.0.1:${address.port}/inventory`;
  await prisma.organization.createMany({data:[
    {id:organizationId,name:'Test supplier',slug:organizationId},
    {id:buyerOrgId,name:'Test agency',slug:buyerOrgId,type:'AGENCY'},
  ]});
  for (const [id,role] of [[staff,'operations'],[agent,'agent'],[driver,'driver']]) {
    await prisma.user.create({data:{id,email:`${id}@test.local`,name:id,role,organizationId:id===agent?buyerOrgId:organizationId}});
  }
  await prisma.agentProfile.create({data:{userId:agent,agentCode:agent,companyName:'Test buyer',organizationId:buyerOrgId,status:'APPROVED'}});
  await prisma.hotel.create({data:{organizationId,id:hotelId,name:'Test houseboat',location:'Dal Lake',description:'Test',
    pricePerNight:1000,starRating:3,roomTypes:'[]',image:'',amenities:'[]'}});
  const category = await prisma.roomCategory.create({data:{hotelId,name:'Suite',basePrice:1500,maxOccupancy:3,amenities:'[]'}});
  await prisma.seasonalRate.create({data:{categoryId:category.id,seasonName:'Spring',multiplier:1.5,
    startDate:new Date('2099-04-11'),endDate:new Date('2099-04-12')}});
  await prisma.vendorListing.create({data:{organizationId,id:listingId,category:'ACTIVITY',vendorId:staff,title:'Shikara',
    location:'Srinagar',description:'Test',basePrice:500,images:'[]',amenitiesOrFeatures:'[]',verificationStatus:'VERIFIED'}});
  const auth = (id:string)=>jwt.sign({id,role:id===agent?'agent':'operations',organizationId:id===agent?buyerOrgId:organizationId,
    email:`${id}@test.local`,sessionVersion:0},process.env.JWT_SECRET!);
  const request = async (id:string,path:string,method='GET',body?:unknown,key?:string) => {
    const result = await fetch(base+path,{method,headers:{Authorization:`Bearer ${auth(id)}`,'Content-Type':'application/json',
      ...(key?{'Idempotency-Key':key}:{})},body:body && JSON.stringify(body) || undefined});
    const data = await result.json() as any;
    return {status:result.status,data};
  };
  const dates = {startDate:'2099-04-10',endDate:'2099-04-13'};
  const stay = {...dates,entityType:'HOUSEBOAT',itemId:hotelId,roomCategory:'Suite',partySize:2};
  const calendar = {...stay,organizationId,totalUnits:1,minOccupancy:2,maxOccupancy:3};
  const counters = async ()=> (await prisma.inventoryAllotment.findMany({where:{hotelId},orderBy:{allotmentDate:'asc'}}))
    .map(r=>[r.heldUnits,r.bookedUnits]);

  await t.test('service midnight, full coverage, dated tariffs, occupancy and stale versions',async ()=>{
    assert.equal(normalizeUtcDate('2099-04-09T18:30:00Z').toISOString().slice(0,10),dates.startDate);
    await upsertSupplyAllotment({...calendar,endDate:'2099-04-11'});
    assert.equal((await inspectInventory(prisma,stay)).view.canHold,false);
    await assert.rejects(acquireSupplyHold(stay),InventoryConflictError);
    await upsertSupplyAllotment(calendar);
    const initial = (await inspectInventory(prisma,stay)).view;
    assert.deepEqual(initial.price.days.map(d=>d.unitPaise),[150000,225000,225000]);
    await assert.rejects(acquireSupplyHold({...stay,partySize:4}),InventoryConflictError);
    await assert.rejects(acquireSupplyHold({...stay,partySize:1}),InventoryConflictError);
    await upsertSupplyAllotment({...calendar,startDate:'2099-04-11',endDate:'2099-04-12',isBlocked:true});
    assert.equal((await inspectInventory(prisma,stay)).view.state,'BLOCKED');
    await upsertSupplyAllotment({...calendar,isBlocked:false,retailRate:1500,netRate:1200,buyerRates:{[buyerOrgId]:1100.25}});
    assert.equal((await inspectInventory(prisma,stay)).view.price.totalPaise,450000);
    assert.equal((await inspectInventory(prisma,{...stay,buyerOrgId})).view.price.totalPaise,330075);
    await assert.rejects(acquireSupplyHold({...stay,expectedVersion:initial.version}),/Stale/);
  });

  await t.test('two customers race to reserve the last unit; only one stay commits across all nights',async ()=>{
    const checkIn = new Date(dates.startDate), checkOut = new Date(dates.endDate);
    const reserve = (guestName:string) => prisma.$transaction(async tx=>{
      await reserveHotelInventoryOrThrow(tx,{hotelId,checkIn,checkOut,roomType:'Suite',roomsCount:1,partySize:2});
      return tx.hotelReservation.create({data:{hotelId,organizationId,checkIn,checkOut,roomType:'Suite',guestName,
        roomsCount:1,adults:2,mealPlan:'EP',status:'Hold',holdUntil:new Date(Date.now()+30000)}});
    });
    const race = await Promise.allSettled([reserve('Customer A'),reserve('Customer B')]);
    assert.equal(race.filter(r=>r.status==='fulfilled').length,1);
    assert.ok(race.some(r=>r.status==='rejected' && r.reason instanceof InventoryConflictError));
    assert.equal(await prisma.hotelReservation.count({where:{hotelId}}),1);
    assert.deepEqual(await counters(),[[0,1],[0,1],[0,1]]);
    await prisma.hotelReservation.updateMany({where:{hotelId},data:{holdUntil:new Date(Date.now()-1000)}});
    await Promise.all([expireDeskHolds(),expireDeskHolds()]);
    assert.deepEqual(await counters(),[[0,0],[0,0],[0,0]]);
  });

  await t.test('deduplicates API retries, rejects a different request and replays committed events only',async ()=>{
    const page = await request(staff,'/sync');
    assert.equal(page.status,200,JSON.stringify(page.data));
    const after = page.data.cursor;
    const sync = () => request(staff,`/sync?after=${after}`);
    await assert.rejects(prisma.$transaction(async tx=>{
      await tx.inventoryAllotment.updateMany({where:{hotelId},data:{isBlocked:true}});
      assert.deepEqual((await sync()).data.events,[]);
      throw new Error('rollback');
    }),/rollback/);
    assert.deepEqual((await sync()).data.events,[]);
    const key = randomUUID();
    const create = () => request(agent,'/holds','POST',stay,key);
    const [one,two] = await Promise.all([create(),create()]);
    assert.equal(one.status,201,JSON.stringify(one.data));
    assert.equal(two.status,201);
    assert.equal(one.data.hold.id,two.data.hold.id);
    assert.equal(one.data.hold.state,'HELD');
    assert.equal(one.data.hold.netRate,1100.25);
    assert.equal((await request(agent,'/holds','POST',{...stay,partySize:3},key)).status,409);
    assert.equal((await create()).data.hold.id,one.data.hold.id);
    assert.deepEqual(await counters(),[[1,0],[1,0],[1,0]]);
    const changes = (await sync()).data;
    assert.equal(changes.events.length,1);
    assert.equal(changes.events[0].itemId,hotelId);
    assert.doesNotMatch(JSON.stringify(changes),/netRate|buyerRates|holdCode|guestName/);
    assert.deepEqual((await request(staff,`/sync?after=${changes.cursor}`)).data.events,[]);
    assert.equal((await request(agent,`/sync?after=${changes.cursor}`)).data.reset,true);
    const reservePath = `/holds/${one.data.hold.id}/reserve`;
    assert.equal((await request(agent,reservePath,'POST',{name:'Test'})).status,403);
    const confirmed = await request(staff,reservePath,'POST',{name:'Test'});
    assert.equal(confirmed.data.state,'RESERVED',JSON.stringify(confirmed.data));
    assert.equal((await request(staff,reservePath,'POST',{name:'Test'})).data.reservationId,confirmed.data.reservationId);
    assert.deepEqual(await counters(),[[0,1],[0,1],[0,1]]);
    assert.equal((await inspectInventory(prisma,stay)).view.state,'SOLD_OUT');
  });

  await t.test('slot overlap, independent capacity and an expiry racing conversion',async ()=>{
    const slot = {entityType:'SHIKARA',itemId:listingId,startDate:'2099-05-01',endDate:'2099-05-02',slotStart:'09:00'};
    await upsertSupplyAllotment({...slot,organizationId,slotEnd:'10:00',totalUnits:1});
    await assert.rejects(upsertSupplyAllotment({...slot,organizationId,slotStart:'09:30',slotEnd:'10:30',totalUnits:1}),/Overlapping/);
    await upsertSupplyAllotment({...slot,organizationId,slotStart:'10:00',slotEnd:'11:00',totalUnits:1});
    const hold = await acquireSupplyHold({...slot,buyerOrgId,heldByUserId:agent});
    assert.equal((await inspectInventory(prisma,{...slot,slotStart:'10:00'})).view.availableUnits,1);
    assert.equal((await inspectInventory(prisma,slot)).view.availableUnits,0);
    const [converted,expired] = await Promise.all([request(staff,`/holds/${hold.id}/reserve`,'POST',{name:'Test'}),
      expireStaleRateHolds(prisma,new Date(Date.now()+86400000),listingId)]);
    const row = await prisma.inventoryAllotment.findFirstOrThrow({where:{vendorListingId:listingId,slotStart:'09:00'}});
    assert.equal(row.heldUnits,0);
    assert.ok((expired===1 && converted.status===409 && row.bookedUnits===0) ||
      (expired===0 && converted.status===200 && row.bookedUnits===1));
    if (expired) assert.equal((await releaseRateHold(hold.id,buyerOrgId))?.state,'EXPIRED');
  });

  await t.test('SSE resumes after a committed cursor and enforces live organization and property access',async ()=>{
    const before = await request(staff,'/sync');
    const change = {entityType:'ADVENTURE',itemId:listingId,organizationId,totalUnits:3,
      startDate:'2099-05-02',endDate:'2099-05-03'};
    await upsertSupplyAllotment(change);
    const restrict = jwt.sign({id:staff,role:'operations',organizationId,propertyScope:hotelId,sessionVersion:0},process.env.JWT_SECRET!);
    const limited = await fetch(`${base}/sync?after=0`,{headers:{Authorization:`Bearer ${restrict}`}});
    const scoped = await limited.json() as any;
    assert.ok(scoped.events.length>0 && scoped.events.every((e:any)=>e.itemId===hotelId));
    const stream = await fetch(`${base}/stream`,{headers:{Authorization:`Bearer ${auth(staff)}`,'Last-Event-ID':before.data.cursor},
      signal:AbortSignal.timeout(10000)});
    assert.equal(stream.status,200);
    const reader = stream.body!.getReader();
    try {
      const chunk = new TextDecoder().decode((await reader.read()).value);
      assert.match(chunk,/event: inventory.changed/);
      assert.ok(chunk.includes(listingId));
      const cursor = chunk.match(/id: (\d+)/)?.[1];
      assert.ok(cursor);
      assert.deepEqual((await request(staff,`/sync?after=${cursor}`)).data.events,[]);
      const membership = await prisma.organizationMembership.create({data:{userId:staff,organizationId,role:'operations',status:'SUSPENDED'}});
      try {
        assert.equal((await request(staff,'/sync')).status,403);
        assert.equal((await reader.read()).done,true);
      } finally {
        await prisma.organizationMembership.delete({where:{id:membership.id}});
      }
    } finally { await reader.cancel(); }
  });

  await t.test('one checkout hold per accepted quote; obsolete capture cannot consume a replacement',async ()=>{
    const date = new Date('2099-05-03');
    await upsertSupplyAllotment({entityType:'GUIDE',itemId:listingId,startDate:date,endDate:date,organizationId,totalUnits:2});
    const trip = await prisma.inquiry.create({data:{organizationId,userId:agent,customerName:'Guest',email:'guest@example.test',
      phone:'+919900112233',destination:'Srinagar',duration:'1 day',travelers:'2',adultsCount:2,childrenCount:0,
      budget:'1500',accommodation:'None',leadStage:'PAYMENT_PENDING',sourceCta:'TRIP_REQUEST_WIZARD',netPrice:1500,
      travelStartDate:date,intentQuery:JSON.stringify({type:'LISTING',id:listingId,quantity:2})}});
    const quote = await prisma.inquiryQuote.create({data:{organizationId,inquiryId:trip.id,title:'Tour',status:'ACCEPTED',priceInr:1500}});
    const [a,b] = await Promise.all([prepareCheckoutInventory(trip,quote.id),prepareCheckoutInventory(trip,quote.id)]);
    assert.ok(a && b);
    assert.equal(a.id,b.id);
    await prisma.rateHold.update({where:{id:a.id},data:{expiresAt:new Date(Date.now()-1)}});
    const replacement = await prepareCheckoutInventory(trip,quote.id);
    assert.ok(replacement && replacement.id!==a.id);
    const settle = (id:string) => prisma.$transaction(tx=>allocateCapturedTrip(tx,trip,1500,quote.id,randomUUID(),id));
    assert.equal((await settle(a.id)).review,true);
    assert.equal((await settle(replacement.id)).review,false);
    const row = await prisma.inventoryAllotment.findFirstOrThrow({where:{vendorListingId:listingId,allotmentDate:date}});
    assert.deepEqual([row.heldUnits,row.bookedUnits],[0,2]);
  });

  await t.test('canonical hold, immutable prices, competing releases and atomic calendar edits', async ()=>{
    const selection = {entityType:'GUIDE',itemId:listingId,startDate:'2099-06-01',endDate:'2099-06-03'};
    const publication = {...selection,organizationId,totalUnits:2,netRate:110,retailRate:150,
      buyerRates:{[buyerOrgId]:91.27},minOccupancy:1,maxOccupancy:3};
    const anchor = (await request(staff,'/events')).data.nextCursor;
    const rows = await upsertSupplyAllotment(publication);
    const key = randomUUID();
    const one = await acquireSupplyHold({...selection,heldByUserId:agent,buyerOrgId,requestKey:key});
    const two = await acquireSupplyHold({...selection,entityType:'LISTING',heldByUserId:agent,buyerOrgId,
      idempotencyKey:key,quantityHeld:1,partySize:1,startDate:'2099-05-31T18:30:00.000Z'});
    assert.equal(two.dbId,one.dbId);
    assert.equal(one.netRate,91.27);
    await assert.rejects(prisma.rateHold.update({where:{id:one.dbId},data:{priceSnapshot:{totalPaise:1}}}),/immutable commitment/);
    await assert.rejects(upsertSupplyAllotment({...publication,totalUnits:0}),InventoryConflictError);
    await assert.rejects(prisma.inventoryAllotment.update({where:{id:rows[0].id},data:{totalUnits:0}}),/inventory_capacity/);
    const changed = await upsertSupplyAllotment({...publication,netRate:null,retailRate:null,buyerRates:null,
      minOccupancy:null,maxOccupancy:null});
    assert.equal(changed.length,2);
    assert.ok(changed.every(r=>r.totalUnits===2 && r.heldUnits===1 && r.netRate===null && r.buyerRates===null &&
      r.retailRate===null && r.minOccupancy===null && r.maxOccupancy===null));
    const release = () => releaseRateHold(one.holdCode,buyerOrgId);
    const retired = await Promise.all([release(),release(),release()]);
    assert.ok(retired.every(h=>h?.status==='RELEASED' && h.netRate===91.27));
    assert.equal((await inspectInventory(prisma,selection)).view.availableUnits,2);
    const page = (await request(staff,`/events?after=${anchor}&limit=2`)).data;
    assert.equal(page.hasMore,true);
    assert.equal(page.nextCursor,page.events[1].id);
    const rest = (await request(staff,`/events?after=${page.nextCursor}&limit=2`)).data;
    assert.equal(rest.hasMore,false);
    const events = [...page.events,...rest.events];
    assert.equal(events.length,4); // publication, acquisition, repricing, single release
    assert.equal(events[0].eventName,'allotment-updated');
    assert.ok(events.every((e,i)=>e.itemId===listingId && typeof e.id==='string' &&
      (i===0 || BigInt(e.id)>BigInt(events[i-1].id))));
    assert.equal((await request(agent,`/events?after=${rest.nextCursor}`)).data.reset,true);
    const buyer = (await request(agent,'/events?after=0')).data;
    assert.ok(buyer.events.some((e:any)=>e.itemId===listingId && e.eventName==='inventory-updated'));
    assert.doesNotMatch(JSON.stringify(events),/transactionId|buyerRates|organizationId|requestKey/);
  });

  await t.test('a hold racing a publication cannot oversell a day or leave a partial range',async ()=>{
    const selection = {entityType:'LISTING',itemId:listingId,startDate:'2099-06-04',endDate:'2099-06-07'};
    await upsertSupplyAllotment({...selection,organizationId,totalUnits:1});
    const results = await Promise.allSettled([
      acquireSupplyHold({...selection,buyerOrgId,heldByUserId:agent}),
      upsertSupplyAllotment({...selection,organizationId,totalUnits:0}),
    ]);
    const success = results[0].status==='fulfilled';
    assert.equal(results[1].status,success?'rejected':'fulfilled');
    const rows = await prisma.inventoryAllotment.findMany({where:{vendorListingId:listingId,
      allotmentDate:{gte:new Date(selection.startDate),lt:new Date(selection.endDate)}}});
    assert.equal(rows.length,3);
    assert.ok(rows.every(r=>r.totalUnits===Number(success) && r.heldUnits===Number(success) && r.bookedUnits===0));
    if (results[0].status==='fulfilled') await releaseRateHold(results[0].value.id,buyerOrgId);
  });

  await t.test('two vehicles cannot hold the same chauffeur; legacy dispatch respects maintenance and holds',async ()=>{
    const profile = await prisma.driverProfile.create({data:{userId:driver,organizationId,licenseNumber:driver,vehicleRegNo:'TEST'}});
    const cabs = await Promise.all(['A','B'].map(name=>prisma.cab.create({data:{
      name,type:'SUV',capacity:4,pricePerKm:10,basePrice:4000,features:'[]',image:'',organizationId,driverProfileId:profile.id,
    }})));
    const selection = {entityType:'CAB',buyerOrgId,startDate:'2099-07-01',endDate:'2099-07-02',partySize:4};
    await assert.rejects(acquireSupplyHold({...selection,itemId:cabs[0].id,partySize:5}),/occupancy/);
    const race = await Promise.allSettled(cabs.map(c=>acquireSupplyHold({...selection,itemId:c.id})));
    const winners = race.flatMap(r=>r.status==='fulfilled'?[r.value]:[]);
    assert.equal(winners.length,1,JSON.stringify(race));
    const cabId = cabs.find(c=>c.id!==winners[0].itemId)!.id;
    const dispatch = ()=>prisma.cabReservation.create({data:{cabId,organizationId,pickupLocation:'A',dropLocation:'B',
      startDate:new Date('2099-06-30T18:30:00Z'),endDate:new Date('2099-06-30T20:30:00Z'),status:'ALLOCATED'}});
    await assert.rejects(dispatch(),/INVENTORY_CONFLICT/);
    await releaseRateHold(winners[0].id,buyerOrgId);
    const doc = await prisma.siteContent.create({data:{organizationId,sectionKey:'fleet_operations',content:{
      manualBlockings:[{cabId,startDate:'2099-07-01',endDate:'2099-07-01'}],
    }}});
    assert.equal((await inspectInventory(prisma,{...selection,itemId:cabId})).view.state,'BLOCKED');
    await assert.rejects(dispatch(),/INVENTORY_CONFLICT/);
    await prisma.siteContent.delete({where:{id:doc.id}});
    await dispatch();
    await assert.rejects(acquireSupplyHold({...selection,itemId:winners[0].itemId}),/capacity/);
    const tomorrow = {...selection,itemId:cabId,startDate:'2099-07-02',endDate:'2099-07-03'};
    await upsertSupplyAllotment({...tomorrow,organizationId,totalUnits:1});
    const held = await acquireSupplyHold(tomorrow);
    const converted = await request(staff,`/holds/${held.id}/reserve`,'POST',{name:'Guest',pickup:'Airport',drop:'Srinagar'});
    assert.equal(converted.data.state,'RESERVED',JSON.stringify(converted.data));
    assert.equal((await inspectInventory(prisma,tomorrow)).view.availableUnits,0);
    for (let i=0;i<2;i++) assert.equal((await request(staff,`/reservations/${held.id}`,'DELETE')).status,200);
    assert.equal((await inspectInventory(prisma,tomorrow)).view.availableUnits,1);
  });
});
