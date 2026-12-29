import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Server } from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { inMemoryPrisma as db, resetTestState } from './helpers/testHarness';
import vendors from '../src/routes/vendorRoutes';
import marketplace from '../src/routes/marketplaceRoutes';
import disruptions from '../src/routes/disruptionRoutes';
import { acquireSupplyHold, inspectInventory, upsertSupplyAllotment } from '../src/lib/inventoryExchange';
import { lookupAvailability } from '../src/services/marketplace/availability';
import { impactRegions } from '../src/services/marketplace/communityImpact';
import { reliabilityMetrics } from '../src/services/marketplace/reliability';
import { deliverChanges } from '../src/lib/inventoryRealtime';

const organizationId = 'north';
const dates = {startDate:'2099-05-11',endDate:'2099-05-14'};
const selected = {entityType:'LISTING',itemId:'walk',...dates};
const season = {seasonName:'Summer',startDate:'2099-05-12',endDate:'2099-05-13',multiplier:1.5};
const rates = '/vendors/listings/walk/seasonal-rates';
const recovery = '/disruptions/impact/proposals';
const emergency = '/vendors/emergency-allotments';
const release = {...selected,advisoryId:'warning',totalUnits:4};
const proposal = {...selected,quantity:1,partySize:2};
const publish = (totalUnits=3)=>upsertSupplyAllotment({...selected,organizationId,totalUnits,maxOccupancy:2});
let server:Server, base:string;

async function request(path:string,user?:string,body?:object,method=body ? 'POST' : 'GET',propertyScope?:string) {
  const identity = db._db.user.find((u:any)=>u.id===user);
  const result = await fetch(base+path,{method,headers:{
    'Content-Type':'application/json',
    ...(identity ? {Authorization:`Bearer ${jwt.sign({...identity,propertyScope},process.env.JWT_SECRET!)}`} : {}),
  },body:body ? JSON.stringify(body) : undefined});
  return {status:result.status,body:await result.json() as any,cache:result.headers.get('cache-control')};
}

before(async ()=>{
  server = express().use(express.json()).use('/vendors',vendors).use('/marketplace',marketplace)
    .use('/disruptions',disruptions).listen(0,'127.0.0.1');
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address!=='string');
  base = `http://127.0.0.1:${address.port}`;
});
after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
beforeEach(async ()=>{
  resetTestState();
  for (const id of [organizationId,'foreign']) await db.organization.create({data:{id,slug:id,name:id}});
  for (const [id,role] of [['owner','supplier'],['peer','supplier'],['staff','operations'],['outsider','operations'],
    ['traveller','user'],['stranger','user'],['agent','agent']]) {
    await db.user.create({data:{id,role,email:`${id}@example.test`,organizationId:id==='outsider'?'foreign':organizationId}});
  }
  for (const userId of ['owner','peer']) await db.supplier.create({data:{
    userId,id:`s-${userId}`,organizationId,verificationStatus:'VERIFIED',
  }});
  await db.agentProfile.create({data:{userId:'agent',organizationId,status:'APPROVED'}});
  await db.vendorListing.create({data:{id:'walk',organizationId,vendorId:'s-owner',title:'Nature walk',
    category:'ACTIVITY',basePrice:100,location:'Lolab, Kupwara',verificationStatus:'VERIFIED'}});
  await db.travelAdvisory.create({data:{id:'warning',isVerified:true,status:'Restricted',location:'Lolab'}});
  await db.booking.create({data:{id:'original',userId:'traveller',organizationId,status:'confirmed',stage:'CONFIRMED'}});
  await db.disruptionImpact.create({data:{id:'impact',organizationId,bookingId:'original',advisoryId:'warning',status:'DETECTED'}});
});

test('seasonal rate CRUD, inclusive days, revisions and same-tenant ownership',async ()=>{
  assert.equal((await request(rates)).status,401);
  for (const user of ['outsider','peer','traveller']) assert.equal((await request(rates,user,season)).status,403);
  assert.equal((await request(rates,'staff',season,'POST','only-this-hotel')).status,403);
  const created = await request(rates,'owner',season);
  assert.equal(created.status,201,JSON.stringify(created.body));
  const path = `${rates}/${created.body.id}`;
  assert.deepEqual((await request(rates,'owner')).body,[created.body]);
  const changed = await request(path,'staff',{flatRate:125.05,expectedUpdatedAt:created.body.updatedAt},'PATCH');
  assert.equal(changed.body.multiplier,null);
  assert.equal(changed.body.flatRate,125.05);
  assert.equal((await request(path,'owner',{flatRate:1,expectedUpdatedAt:'2020-01-01T00:00:00.000Z'},'PATCH')).status,409);
  assert.equal((await request(path,'peer',undefined,'DELETE')).status,403);
  assert.equal((await request(path,'owner',undefined,'DELETE')).status,200);
  assert.deepEqual((await request(rates,'owner')).body,[]);
  assert.equal((await request(path,'owner',undefined,'DELETE')).status,404);
});

test('invalid dates, overlapping periods, inactive drafts and malformed prices fail closed',async ()=>{
  for (const data of [{startDate:'2099-02-29'},{endDate:'2099-05-01'},{multiplier:0},{multiplier:10.1},
    {multiplier:1.00001},{flatRate:1},{multiplier:null},{flatRate:1.111,multiplier:null},{multiplier:null,flatRate:-5}]) {
    assert.equal((await request(rates,'owner',{...season,...data})).status,400);
  }
  assert.equal((await request(rates,'owner',season)).status,201);
  const overlap = await request(rates,'owner',{...season,startDate:season.endDate});
  assert.equal(overlap.status,409);
  assert.equal(overlap.body.code,'INVENTORY_CONFLICT');
  assert.deepEqual(overlap.body.details,{});
  const draft = await request(rates,'owner',{...season,isActive:false});
  assert.equal(draft.status,201);
  assert.equal((await request(`${rates}/${draft.body.id}`,'owner',{isActive:true},'PATCH')).status,409);
});

test('per-day pricing, agency precedence, catalog, checkout and immutable hold snapshots agree',async ()=>{
  await publish();
  await request(rates,'owner',season);
  const view = (await inspectInventory(db,{...selected,quantityHeld:2})).view;
  assert.deepEqual(view.price.days.map(d=>d.unitPaise),[10000,15000,15000]);
  assert.equal(view.price.totalPaise,80000);
  const lookup = await lookupAvailability([new Date(season.startDate)],[['LISTING','walk']]);
  assert.equal(lookup.tariff('LISTING','walk',100,1),150);
  const hold = await acquireSupplyHold({...selected,db});
  await upsertSupplyAllotment({...selected,totalUnits:3,organizationId,retailRate:130,netRate:110,buyerRates:{agency:90}});
  for (const [buyer,price] of [[undefined,39000],['second',33000],['agency',27000]] as const) {
    assert.equal((await inspectInventory(db,{...selected,buyerOrgId:buyer})).view.price.totalPaise,price);
  }
  assert.equal((await db.rateHold.findUnique({where:{id:hold.dbId}})).priceSnapshot.totalPaise,40000);
  const check = await request('/marketplace/offers/revalidate',undefined,{offerId:'LISTING:walk',
    sourceItemType:'LISTING',sourceItemId:'walk',checkIn:dates.startDate,checkOut:dates.endDate});
  assert.equal(check.body.price.totalPaise,39000);
  assert.doesNotMatch(JSON.stringify(check.body),/agency|buyerRates|netRate/);
});

test('history thresholds are independent; missing verification or time evidence stays unknown',()=>{
  const empty = {verified:false,completed:0,eligible:0,responseCount:0,meanMinutes:null,latest:null};
  assert.deepEqual(reliabilityMetrics(empty),{verified:false,completedBookings:0,fulfilmentPct:null,avgResponseMinutes:null,updatedAt:null});
  const row = {...empty,verified:true,completed:4,eligible:5,responseCount:4,meanMinutes:22.27,latest:new Date('2026-01-01')};
  assert.deepEqual(reliabilityMetrics(row),{verified:true,completedBookings:4,fulfilmentPct:80,avgResponseMinutes:null,
    updatedAt:'2026-01-01T00:00:00.000Z'});
  assert.equal(reliabilityMetrics({...row,responseCount:5}).avgResponseMinutes,22.3);
  assert.equal(reliabilityMetrics({...row,responseCount:5,meanMinutes:-1}).avgResponseMinutes,null);
});

test('community filters are canonical, bounded and reject malformed public requests',async ()=>{
  assert.deepEqual(impactRegions('lolab, Wular+Lake,LOLAB, sopore '),['Sopore','Wular Lake','Lolab']);
  assert.equal(impactRegions(undefined).length,9);
  for (const query of ['regions=','regions=other','regions=Gurez&regions=Sopore','regions=Gurez,,Sopore',
    `regions=${Array(10).fill('Sopore').join(',')}`]) {
    assert.equal((await request('/marketplace/community/impact?'+query)).status,400);
  }
  assert.equal((await request('/vendors/reliability')).status,401);
  assert.equal((await request('/vendors/reliability','traveller')).status,403);
  assert.equal((await request('/vendors/stats','owner')).body.recognizedRevenueInr,null);
});

test('only authorized staff propose; invalid occupancy, forgery, cross-tenant and unassigned approvals are denied',async ()=>{
  await publish();
  for (const user of ['owner','traveller','outsider']) assert.equal((await request(recovery,user,proposal)).status,403);
  assert.equal((await request(recovery,'staff',{...proposal,priceSnapshot:{totalPaise:1}})).status,400);
  assert.equal((await request(recovery,'staff',{...proposal,partySize:3})).status,409);
  const created = await request(recovery,'staff',proposal);
  assert.equal(created.status,201,JSON.stringify(created.body));
  assert.equal(created.body.proposal.priceSnapshot.totalPaise,30000);
  const approve = `${recovery}/${created.body.proposal.id}/approve`;
  for (const user of ['stranger','outsider','owner','agent']) assert.equal((await request(approve,user,{})).status,403);
  assert.equal(await db.rateHold.count(),0);
  await db.inquiry.create({data:{id:'inquiry',userId:'traveller',agentId:'agent',organizationId}});
  await db.disruptionImpact.update({where:{id:'impact'},data:{inquiryId:'inquiry'}});
  assert.equal((await request(approve,'agent',{})).body.proposal.status,'APPROVED');
  assert.equal((await request(approve,'traveller',{})).body.proposal.status,'APPROVED');
  assert.equal(await db.rateHold.count(),1);
  assert.equal(db._db.booking[0].stage,'CONFIRMED');
  assert.equal(db._db.disruptionImpact[0].status,'DETECTED');
});

test('sell-out or repricing rolls back replacement capacity and leaves the original booking intact',async ()=>{
  await publish(1);
  const created = await request(recovery,'staff',proposal);
  const approve = `${recovery}/${created.body.proposal.id}/approve`;
  await publish(0);
  assert.equal((await request(approve,'traveller',{})).body.code,'INVENTORY_CONFLICT');
  await publish(1);
  await request(rates,'owner',season);
  const changed = await request(approve,'traveller',{});
  assert.equal(changed.status,409);
  assert.match(changed.body.error,/terms/);
  assert.equal(await db.rateHold.count(),0);
  assert.ok(db._db.inventoryAllotment.every((r:any)=>r.heldUnits===0 && r.bookedUnits===0));
  assert.equal(db._db.recoveryProposal[0].status,'PROPOSED');
  assert.equal(db._db.booking[0].status,'confirmed');
});

test('advisory authority, location, validity and supplier ownership precede emergency publication',async ()=>{
  assert.equal((await request(emergency,'peer',release)).status,403);
  const set = (data:object)=>db.travelAdvisory.update({where:{id:'warning'},data});
  for (const [data,status] of [[{isVerified:false},403],[{isVerified:true,status:'Open'},409],
    [{status:'Closed',validUntil:new Date('2020-01-01')},409],[{validUntil:null,location:'Sopore, Kupwara'},403]] as const) {
    await set(data);
    assert.equal((await request(emergency,'owner',release)).status,status);
  }
  assert.equal(await db.inventoryAllotment.count(),0);
  await set({location:'Lolab'});
  const created = await request(emergency,'owner',release);
  assert.equal(created.status,201,JSON.stringify(created.body));
  assert.equal(await db.emergencyAllotment.count({where:{actionId:created.body.actionId,supplierId:'s-owner',authorizedById:'owner'}}),3);
  assert.equal((await request(emergency,'owner',{...release,totalUnits:2})).status,409);
  assert.ok(db._db.inventoryAllotment.every((row:any)=>row.totalUnits===4));
});

test('committed listing invalidations omit seasonal amounts, proposal IDs, hold codes and passengers',async ()=>{
  const deliveries:unknown[] = [];
  const row = {id:4n,organizationId,entityType:'LISTING',itemId:'walk',eventName:'inventory-updated',
    proposalId:'private',flatRate:100,passenger:'private',holdCode:'private'};
  const target = (id:string)=>({user:{id,organizationId,role:'supplier'},tenantId:organizationId,
    send:(name:string,payload:unknown)=>deliveries.push([id,name,payload])});
  await deliverChanges([row],[target('owner'),target('peer')]);
  assert.deepEqual(deliveries,[['owner','inventory-updated',{id:'4',entityType:'LISTING',itemId:'walk'}]]);
});
