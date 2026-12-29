import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Server } from 'node:http';
import express from 'express';
import jwt from 'jsonwebtoken';
import { inMemoryPrisma as db, resetTestState } from './helpers/testHarness';
import inventory from '../src/routes/inventoryRoutes';
import vendors from '../src/routes/vendorRoutes';
import agents from '../src/routes/agentRoutes';
import marketplace from '../src/routes/marketplaceRoutes';
import { tenantMiddleware } from '../src/middleware/tenantMiddleware';
import { deliverChanges } from '../src/lib/inventoryRealtime';
import { realtimeBus } from '../src/lib/realtimeBus';
import { buildStayDates, normalizeUtcDate, priceStay, validMoney } from '../src/lib/inventoryExchange';
import { canFulfilRequest } from '../src/services/marketplace/checkout';

let server:Server, url:string;
const dates = {startDate:'2099-01-11',endDate:'2099-01-13'};
const item = {itemId:'lake',entityType:'HOTEL',...dates};
const desk = {id:'desk',role:'hospitality',propertyScope:'lake',organizationId:'seller',sessionVersion:0};
const buyer = {id:'agent',role:'agent',organizationId:'agency',sessionVersion:0};
const calendar = '/api/vendors/allotments';
const holdPath = '/api/agents/supply/hold';
const events = '/api/inventory/events';

async function call(path:string,user?:object,body?:object,method=body?'POST':'GET',key?:string) {
  const result = await fetch(url+path,{method,headers:{
    'Content-Type':'application/json',
    ...(user ? {Authorization:`Bearer ${jwt.sign(user,process.env.JWT_SECRET!)}`} : {}),
    ...(key ? {'Idempotency-Key':key} : {}),
  },body:body ? JSON.stringify(body) : undefined});
  return {status:result.status,body:await result.json() as any,cache:result.headers.get('cache-control')};
}

before(async ()=>{
  server = express().use(express.json()).use(tenantMiddleware)
    .use('/api/inventory',inventory).use('/api/vendors',vendors).use('/api/agents',agents)
    .use('/api/marketplace',marketplace).listen(0,'127.0.0.1');
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address!=='string');
  url = `http://127.0.0.1:${address.port}`;
});
after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
beforeEach(async ()=>{
  resetTestState();
  for (const {id,role,organizationId} of [desk,buyer]) {
    await db.organization.create({data:{id:organizationId,name:organizationId,slug:organizationId}});
    await db.user.create({data:{id,role,organizationId,email:`${id}@example.test`}});
  }
  await db.agentProfile.create({data:{userId:buyer.id,organizationId:'agency',status:'APPROVED',commissionPct:15}});
  for (const id of ['lake','other']) {
    await db.hotel.create({data:{id,name:id,organizationId:'seller',pricePerNight:900,location:'Srinagar'}});
  }
});

test('strict calendar dates, exclusive checkout and paise arithmetic',()=>{
  assert.equal(+normalizeUtcDate('2099-01-10T18:30:00Z'),+new Date(dates.startDate));
  assert.equal(+normalizeUtcDate('2099-01-11T00:01:00'),+new Date(dates.startDate));
  for (const bad of ['2099-02-29','2099-01-01T24:00','2099-01-01T22:60:00Z','2099-01-01T']) {
    assert.throws(()=>normalizeUtcDate(bad));
  }
  assert.throws(()=>buildStayDates(dates.endDate,dates.startDate));
  assert.throws(()=>buildStayDates('2099-01-01','2099-03-03'));
  assert.deepEqual([0,120.12,120.121,-1,Infinity,NaN].map(validMoney),[true,true,false,false,false,false]);
  const days = buildStayDates(dates.startDate,dates.endDate);
  assert.equal(days.length,2);
  assert.equal(priceStay(days,[],1.005,3,[]).totalPaise,606);
});

test('calendar checks live property scope, malformed fields, partial occupancy and unknown agencies',async ()=>{
  const save = (data:object)=>call(calendar,desk,{...item,totalUnits:3,...data});
  assert.equal((await save({itemId:'other'})).status,403);
  assert.equal((await save({entityType:'CAB'})).status,403);
  assert.equal((await save({buyerRates:{other:123}})).status,403);
  for (const bad of [{slotStart:'16:00'},{slotStart:'26:00',slotEnd:'27:00'},{isBlocked:'true'},
    {minOccupancy:2,maxOccupancy:1},{totalUnits:null},{buyerRates:[]}]) {
    assert.equal((await save(bad)).status,400);
  }
  const badPrice = await save({retailRate:100.009});
  assert.equal(badPrice.status,409);
  assert.equal(badPrice.body.code,'INVENTORY_CONFLICT');
  assert.deepEqual(badPrice.body.details,{});
  assert.equal((await save({minOccupancy:2,maxOccupancy:3,retailRate:500})).status,200);
  assert.equal((await save({maxOccupancy:1})).status,409);
  const cleared = await save({minOccupancy:null,retailRate:null});
  assert.ok(cleared.body.allotments.every((r:any)=>r.maxOccupancy===3 && r.minOccupancy===null && r.retailRate===null));
  const read = await call(calendar+'?startDate=2099-01-12&endDate=2099-01-13',desk);
  assert.equal(read.body.length,1);
  assert.match(read.cache!,/no-store/);
});

test('public, agency and held prices use the selected nights only; retries do not duplicate activity',async ()=>{
  const saved = await call(calendar,desk,{...item,totalUnits:2,retailRate:780.25,netRate:600,buyerRates:{agency:410.05}});
  assert.equal(saved.status,200,JSON.stringify(saved.body));
  const times = ['2025-01-01','2025-01-03'];
  for (const [i,row] of db._db.inventoryAllotment.entries()) row.updatedAt=new Date(times[i]);
  await db.inventoryAllotment.create({data:{resourceKey:'HOTEL:lake:STANDARD',allotmentDate:new Date(dates.endDate),
    hotelId:'lake',organizationId:'seller',entityType:'HOTEL',totalUnits:0,isBlocked:true}});
  const offer = {offerId:'HOTEL:lake',sourceItemType:'HOTEL',sourceItemId:'lake',checkIn:dates.startDate,checkOut:dates.endDate};
  const review = (overrides={})=>call('/api/marketplace/offers/revalidate',buyer,{...offer,...overrides});
  const first = await review();
  assert.equal(first.body.valid,true);
  assert.equal(first.body.priceInr,780.25);
  assert.equal(first.body.lastVerifiedAt,'2025-01-03T00:00:00.000Z');
  assert.doesNotMatch(JSON.stringify(first.body),/buyerRates|netRate|agency|41005/);
  const supply = await call('/api/agents/supply?startDate=2099-01-11&endDate=2099-01-13',buyer);
  const lake = supply.body.items.find((i:any)=>i.id==='lake');
  assert.deepEqual([lake.canHold,lake.availabilityStatus,lake.netRate,lake.retailRate,lake.availableUnits],
    [true,'LIMITED',410.05,780.25,2]);
  assert.equal(lake.lastVerifiedAt,first.body.lastVerifiedAt);
  assert.equal(supply.body.items.find((i:any)=>i.id==='other').lastVerifiedAt,null);
  await db.inquiry.create({data:{id:'lead',organizationId:'agency'}});
  const request = {...dates,category:'HOUSEBOAT',itemId:'lake',requestKey:'retry',inquiryId:'lead',netRate:1,title:'spoof'};
  const held = await call(holdPath,buyer,request);
  assert.equal(held.status,201,JSON.stringify(held.body));
  assert.equal(held.body.hold.price.totalPaise,82010);
  assert.equal(held.body.hold.title,'lake');
  const replay = await call(holdPath,buyer,{...request,requestKey:undefined,category:'hotel',quantity:1,
    partySize:1,startDate:'2099-01-10T18:30:00Z',roomCategory:'Standard'},'POST','retry');
  assert.equal(replay.body.hold.id,held.body.hold.id);
  assert.equal(await db.auditLog.count({where:{action:'AGENT_B2B_RATE_HOLD'}}),1);
  assert.equal(await db.leadActivity.count({where:{inquiryId:'lead'}}),1);
  assert.equal((await call(holdPath,buyer,request,'POST','different')).status,400);
  const conflict = await call(holdPath,buyer,{...request,quantity:2});
  assert.equal(conflict.status,409);
  assert.equal(conflict.body.details.reason,'REQUEST_KEY_REUSED');
  const stale = await review({expectedVersion:first.body.version});
  assert.equal(stale.status,409);
  assert.equal(stale.body.valid,false);
  assert.equal(stale.body.details.stale,true);
  const reduction = await call(calendar,desk,{...item,totalUnits:0});
  assert.equal(reduction.status,409);
  assert.equal(reduction.body.details.committedUnits,1);
  for (let i=0;i<2;i++) {
    const released = await call(`${holdPath}s/${held.body.hold.id}`,buyer,undefined,'DELETE');
    assert.equal(released.body.hold.status,'RELEASED');
  }
  assert.equal((await review()).body.availableUnits,2);
  assert.equal((await call(holdPath,buyer,request)).body.hold.status,'RELEASED');
  assert.equal(await db.rateHold.count(),1);
});

test('unpublished dated offers cannot enter checkout, and failed inquiry authorization rolls back the hold',async ()=>{
  const offer = await call('/api/marketplace/offers/revalidate',undefined,{offerId:'HOTEL:lake',sourceItemType:'HOTEL',
    sourceItemId:'lake',checkIn:dates.startDate,checkOut:dates.endDate});
  assert.deepEqual([offer.body.availableUnits,offer.body.valid,offer.body.lastVerifiedAt],[null,false,null]);
  assert.equal(await canFulfilRequest({intentQuery:JSON.stringify({type:'HOTEL',id:'lake',quantity:1}),
    organizationId:'seller',adultsCount:1,childrenCount:0,travelStartDate:new Date(dates.startDate),
    travelEndDate:new Date(dates.endDate)}),false);
  await call(calendar,desk,{...item,totalUnits:1});
  await db.inquiry.create({data:{id:'lead',organizationId:'seller'}});
  const result = await call(holdPath,buyer,{...dates,itemId:'lake',requestKey:'attempt',inquiryId:'lead'});
  assert.equal(result.status,403);
  assert.equal(await db.rateHold.count(),0);
  assert.ok(db._db.inventoryAllotment.every((r:any)=>r.heldUnits===0));
  await db.agentProfile.update({where:{userId:'agent'},data:{status:'SUSPENDED'}});
  assert.equal((await call('/api/agents/supply',buyer)).status,403);
  assert.equal((await call(events,buyer)).status,403);
});

test('bounded cursor replay uses decimal strings above MAX_SAFE_INTEGER and only visible anchors',async ()=>{
  const base = 9007199254740993n;
  for (const [i,itemId] of ['lake','hidden','lake','other','lake'].entries()) {
    await db.inventoryChange.create({data:{id:base+BigInt(i),organizationId:i===1?'foreign':'seller',
      transactionId:100n,entityType:'HOTEL',eventName:'inventory-updated',itemId}});
  }
  assert.equal((await call(events)).status,401);
  for (const query of ['after=1e4','after=-1','after=9223372036854775808','after=4&after=5','limit=101','limit=0']) {
    assert.equal((await call(`${events}?${query}`,desk)).status,400);
  }
  const start = (await call(events,desk)).body;
  assert.equal(start.reset,true);
  assert.equal(start.nextCursor,String(base+4n));
  const page = (await call(`${events}?after=${base}&limit=1`,desk)).body;
  assert.equal(page.hasMore,true);
  assert.equal(page.nextCursor,String(base+2n));
  assert.equal(page.events[0].itemId,'lake');
  assert.doesNotMatch(JSON.stringify(page),/organizationId|transactionId|hidden|other/);
  assert.equal((await call(`${events}?after=${base+3n}`,desk)).body.reset,true);
  assert.deepEqual((await call(`${events}?after=${base+4n}`,desk)).body.events,[]);
});

test('live invalidations honor property, session and tenant, coalesce duplicates and isolate a failed transport',async ()=>{
  const sent:unknown[] = [];
  const sse:string[] = [];
  const rows = ['lake','other','lake','lake'].map((itemId,i)=>({
    id:BigInt(i+1),organizationId:i===3?'foreign':'seller',entityType:'HOTEL',itemId,
    eventName:'allotment-updated',buyerRates:{agency:100},holdCode:'sensitive',
  }));
  const prior = realtimeBus.getIo();
  realtimeBus.setIo({sockets:{sockets:new Map([['desk',{connected:true,data:{user:desk},
    emit:(name:string,payload:unknown)=>sent.push([name,payload])}]])}});
  realtimeBus.addSseClient({id:'scope',userId:'desk',inventoryUser:{...desk,tokenUse:'sse_ticket',exp:1},
    role:'hospitality',tenantId:'seller',res:{write:(data:string)=>sse.push(data)} as any});
  try {
    const targets = realtimeBus.inventoryTargets();
    await deliverChanges(rows,[
      {user:desk,tenantId:'seller',send:()=>{throw new Error('closed');}},
      {user:{...desk,sessionVersion:2},tenantId:'seller',send:()=>sent.push('revoked')},
      {user:buyer,tenantId:'agency',send:()=>sent.push('other tenant')},
      ...targets,
    ]);
    assert.deepEqual(sent,[['allotment-updated',{id:'3',entityType:'HOTEL',itemId:'lake'}]]);
    assert.equal(sse.length,1);
    assert.doesNotMatch(sse[0],/other|sensitive|buyerRates|organizationId/);
    await db.user.update({where:{id:desk.id},data:{sessionVersion:1}});
    await deliverChanges(rows,targets);
    assert.equal(sent.length,1);
    assert.equal(sse.length,1);
  } finally {
    realtimeBus.setIo(prior);
    realtimeBus.removeSseClient('scope');
  }
});
