import crypto from 'node:crypto';
import { Prisma, type InventoryAllotment, type RateHold } from '@prisma/client';
import prisma from './prisma';
import { buildResourceKey, buildStayDates, checkOccupancy, DAY, freezeMinutes, holdMinutes, holdState, inventoryType, IST_OFFSET,
  InventoryConflictError, InventoryForbiddenError, normalizeRoomCategoryKey, normalizeUtcDate, SLOT_TIME, validMoney } from './inventoryPolicy';
import { freeUnits, inspectInventory, inventoryRows, lockSource, physicalAvailability, Selection, windowFor } from './inventoryCapacity';

export * from './inventoryPolicy';
export { inspectInventory, physicalAvailability, fleetAvailability, freeUnits } from './inventoryCapacity';
export type { Selection } from './inventoryCapacity';
type DB = Prisma.TransactionClient;
const options = { maxWait: 10_000, timeout: 20_000 };
const digest = (values: unknown[]) => crypto.createHash('sha256').update(JSON.stringify(values)).digest('hex');

// Only emit buyer-safe fields. The allotment's complete rate map is supplier-private.
export function serializeRateHold(hold: RateHold) {
  return {
    id:hold.holdCode, dbId:hold.id, holdCode:hold.holdCode, buyerOrgId:hold.buyerOrgId, supplierOrgId:hold.supplierOrgId,
    entityType:hold.entityType, category:hold.entityType, itemId:hold.itemId, roomCategory:hold.roomCategory,
    title:hold.title, netRate:hold.netRate, quantityHeld:hold.quantityHeld, slotStart:hold.slotStart, partySize:hold.partySize,
    startDate:hold.startDate.toISOString(), endDate:hold.endDate.toISOString(), status:hold.status,
    heldAt:hold.createdAt.toISOString(), expiresAt:hold.expiresAt.toISOString(), price:hold.priceSnapshot,
    holdKind:hold.holdKind, frozenPricePaise:hold.frozenPricePaise,
    state:holdState(hold.status,hold.expiresAt),
  };
}

// Compare counters as well as locking rows. Never hide drift by clamping a negative balance.
async function changeUnits(tx: DB, rows: InventoryAllotment[], held: number, booked: number) {
  for (const row of rows) {
    const heldUnits = row.heldUnits + held, bookedUnits = row.bookedUnits + booked;
    if (heldUnits < 0 || bookedUnits < 0 || heldUnits + bookedUnits > row.totalUnits ||
        ((held > 0 || booked > 0) && row.isBlocked)) {
      throw new InventoryConflictError('Inventory changed. Check availability again.');
    }
  }
  if (!rows.length) return;
  const claim = await tx.inventoryAllotment.updateMany({
    where:{OR:rows.map(({id,heldUnits,bookedUnits,totalUnits,isBlocked})=>({id,heldUnits,bookedUnits,totalUnits,isBlocked}))},
    data:{heldUnits:{increment:held},bookedUnits:{increment:booked}},
  });
  if (claim.count !== rows.length) throw new InventoryConflictError('Concurrent inventory update.');
}

export async function allocationRows(tx: DB, hold: RateHold) {
  // New physical holds never consume allotment counters.
  if (!hold.resourceKey && hold.requestHash) return [];
  const days = buildStayDates(hold.startDate,hold.endDate);
  const rows = await inventoryRows(tx,{...hold,partySize:hold.partySize ?? undefined},days,true,hold.resourceKey);
  if ((hold.resourceKey && rows.length !== days.length) ||
      rows.some(r=>r.organizationId!==undefined && (r.organizationId ?? 'kc-primary-dmc')!==(hold.supplierOrgId ?? 'kc-primary-dmc'))) {
    throw new InventoryConflictError('Missing or reassigned inventory for a committed hold.');
  }
  return rows;
}

export async function retireHold(tx: DB, hold: RateHold, now: Date, expiryOnly: boolean) {
  await lockSource(tx,hold.entityType,hold.itemId);
  const expired = hold.expiresAt <= now;
  const result = await tx.rateHold.updateMany({
    where:{id:hold.id,status:'ACTIVE',...(expiryOnly ? {expiresAt:{lte:now}} : {})},
    data:{status:expired ? 'EXPIRED' : 'RELEASED',releasedAt:now},
  });
  if (result.count) await changeUnits(tx,await allocationRows(tx,hold),-hold.quantityHeld,0);
  return result.count;
}

export async function expireStaleRateHolds(db: DB | typeof prisma = prisma, now = new Date(), itemId?: string) {
  const holds = await db.rateHold.findMany({where:{status:'ACTIVE',expiresAt:{lte:now},...(itemId ? {itemId} : {})},
    orderBy:{id:'asc'},...(!itemId ? {take:500} : {})});
  let count = 0;
  for (const hold of holds) {
    const expire = (tx:DB) => retireHold(tx,hold,now,true);
    count += '$transaction' in db ? await db.$transaction(expire,options) : await expire(db);
  }
  return count;
}

export async function releaseRateHold(code:string, callerOrgId?:string|null, privileged=false, db=prisma, actorId?:string) {
  code = code.trim();
  if (!code) return null;
  return db.$transaction(async tx => {
    const hold = await tx.rateHold.findFirst({where:{OR:[{id:code},{holdCode:code}]}});
    if (!hold) return null;
    if (!privileged && (hold.quoteId || (hold.buyerOrgId ? hold.buyerOrgId !== callerOrgId :
      hold.heldByUserId ? hold.heldByUserId !== actorId : !!callerOrgId || !!actorId))) {
      throw new InventoryForbiddenError('Forbidden: this hold belongs to another buyer.');
    }
    if (hold.status !== 'ACTIVE') return serializeRateHold(hold);
    await retireHold(tx,hold,new Date(),false);
    const result = await tx.rateHold.findUnique({where:{id:hold.id}});
    return result && serializeRateHold(result);
  },options);
}

export type HoldRequest = Selection & {
  heldByUserId?: string | null; ttlMinutes?: number; idempotencyKey?: string; requestKey?:string; quoteId?: string;
  inquiryId?:string; holdKind?:'CHECKOUT'|'PRICE_FREEZE'; onCreated?:(tx:DB,hold:RateHold)=>Promise<void>;
  db?: typeof prisma; title?: string|null; netRate?: number|null; supplierOrgId?:string|null; // legacy, never authoritative
};

export async function acquireSupplyHold(p: HoldRequest) {
  return (p.db ?? prisma).$transaction(tx => acquireHoldInTransaction(tx,p),options);
}

export async function acquireHoldInTransaction(tx:DB, p: HoldRequest) {
  const {startDate,endDate,quantity} = windowFor(p);
  const key = p.requestKey ?? p.idempotencyKey;
  if ((key!==undefined && (typeof key!=='string' || key.length>160 || !key.trim())) ||
      (p.requestKey && p.idempotencyKey && p.requestKey!==p.idempotencyKey)) {
    throw new InventoryConflictError('Invalid idempotency key.');
  }
  const kind = p.holdKind === 'PRICE_FREEZE' ? 'PRICE_FREEZE' : 'CHECKOUT';
  const ttl = kind === 'PRICE_FREEZE' ? freezeMinutes(p.ttlMinutes) : holdMinutes(p.ttlMinutes);
  const requestKey = key ? digest([kind === 'PRICE_FREEZE' ? 'price_freeze' : (p.quoteId?'checkout':'supply'),p.buyerOrgId,p.heldByUserId,key.trim()]) : null;
  const requestHash = digest([inventoryType(p.entityType),p.itemId,normalizeRoomCategoryKey(p.roomCategory),p.slotStart,
    p.startDate==null?null:startDate,p.startDate==null?null:endDate,quantity,p.partySize ?? quantity,
    p.quoteId,p.inquiryId,ttl,p.expectedVersion]);
    if (requestKey) {
      await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${requestKey},0))`;
      const replay = await tx.rateHold.findUnique({where:{requestKey}});
      if (replay) {
        if (replay.requestHash !== requestHash) throw new InventoryConflictError(
          'Idempotency key already used for a different selection.',{reason:'REQUEST_KEY_REUSED'});
        return serializeRateHold(replay);
      }
    }
    if (startDate<normalizeUtcDate(new Date())) throw new InventoryConflictError('Choose a current or future date.');
    await lockSource(tx,p.entityType,p.itemId);
    await expireStaleRateHolds(tx,new Date(),p.itemId);
    if (p.quoteId) {
      const existing = await tx.rateHold.findFirst({where:{quoteId:p.quoteId,status:{in:['ACTIVE','CONVERTED']}}});
      if (existing) {
        if (existing.status !== 'ACTIVE' || existing.requestHash !== requestHash || existing.heldByUserId !== p.heldByUserId) {
          throw new InventoryConflictError('This quote already has a commitment.');
        }
        return serializeRateHold(existing);
      }
    }
    const {view,source,rows,type,title,driverProfileId} = await inspectInventory(tx,{...p,startDate,endDate},true);
    if (view.stale) throw new InventoryConflictError('Stale inventory. Revalidate the selection.',{stale:true});
    if (!view.canHold) throw new InventoryConflictError('No verified capacity for the entire selection.',
      {availableUnits:view.availableUnits,requested:quantity,state:view.state});
    await changeUnits(tx,rows,quantity,0);
    const created = await tx.rateHold.create({data:{
      holdCode:`HOLD-${crypto.randomBytes(12).toString('hex').toUpperCase()}`,
      buyerOrgId:p.buyerOrgId ?? null, supplierOrgId:source.organizationId,heldByUserId:p.heldByUserId,
      entityType:type, itemId:p.itemId, hotelId:type==='HOTEL'?p.itemId:null, cabId:type==='CAB'?p.itemId:null,
      packageId:type==='PACKAGE'?p.itemId:null, vendorListingId:type==='LISTING'?p.itemId:null,
      roomCategory:p.roomCategory ? normalizeRoomCategoryKey(p.roomCategory) : null, title,
      quantityHeld:quantity, startDate,endDate, netRate:view.price.days[0].unitPaise / 100, priceSnapshot:view.price,
      slotStart:p.slotStart, driverProfileId, partySize:p.partySize ?? quantity, requestHash, requestKey, quoteId:p.quoteId,
      resourceKey:rows[0]?.resourceKey ?? null, status:'ACTIVE', expiresAt:new Date(Date.now()+ttl*60000),
      holdKind:kind, frozenPricePaise:kind==='PRICE_FREEZE' ? view.price.totalPaise : null,
    }});
    await p.onCreated?.(tx,created);
    return serializeRateHold(created);
}

export async function claimHold(tx:DB, hold:RateHold, links:{bookingId?:string;reservationId?:string} = {}) {
  const now = new Date();
  const claim = await tx.rateHold.updateMany({where:{id:hold.id,status:'ACTIVE',expiresAt:{gt:now}},
    data:{status:'CONVERTED',releasedAt:now,...links}});
  if (!claim.count) throw new InventoryConflictError('The hold expired or has already been used.');
}

export async function reserveHotelInventoryOrThrow(tx: DB, p: {
  hotelId:string; hotelName?:string; roomType?:string|null; checkIn:Date; checkOut:Date; roomsCount:number;
  rateHoldCodeOrId?:string|null; excludeReservationId?:string; buyerOrgId?:string|null; partySize?:number;
  quoteId?:string; customerId?:string; reservationId?:string;
}) {
  const days = buildStayDates(p.checkIn,p.checkOut);
  if (!Number.isSafeInteger(p.roomsCount) || p.roomsCount < 1) throw new InventoryConflictError('Invalid room count.');
  await lockSource(tx,'HOTEL',p.hotelId);
  await expireStaleRateHolds(tx,new Date(),p.hotelId);
  const hold = p.rateHoldCodeOrId ? await tx.rateHold.findFirst({where:{
    OR:[{id:p.rateHoldCodeOrId},{holdCode:p.rateHoldCodeOrId}],hotelId:p.hotelId,status:'ACTIVE',
    expiresAt:{gt:new Date()},startDate:days[0],endDate:normalizeUtcDate(p.checkOut),quantityHeld:p.roomsCount,
  }}) : null;
  if (p.rateHoldCodeOrId && (!hold || (hold.buyerOrgId && hold.buyerOrgId !== p.buyerOrgId) ||
      (hold.quoteId && (hold.quoteId !== p.quoteId || hold.heldByUserId !== p.customerId)) ||
      (!hold.buyerOrgId && hold.heldByUserId && hold.heldByUserId !== p.customerId) ||
      normalizeRoomCategoryKey(hold.roomCategory) !== normalizeRoomCategoryKey(p.roomType))) {
    throw new InventoryConflictError('The active hold must match the buyer, property, category, dates and rooms.');
  }
  const rows = hold ? await allocationRows(tx,hold) : await inventoryRows(tx,{
    entityType:'HOTEL',itemId:p.hotelId,roomCategory:p.roomType},days,true);
  const category = normalizeRoomCategoryKey(p.roomType);
  const physical = (await physicalAvailability(tx,[p.hotelId],days,{
    reservationId:p.excludeReservationId,holdId:hold?.id,categories:new Map([[p.hotelId,category]]),
  })).get(p.hotelId);
  if (p.partySize != null || hold || rows.some(r=>r.minOccupancy || r.maxOccupancy)) {
    const room = (await tx.roomCategory.findMany({where:{hotelId:p.hotelId}})).find(c=>normalizeRoomCategoryKey(c.name)===category);
    if (hold?.partySize && p.partySize && hold.partySize!==p.partySize) throw new InventoryConflictError('Party size changed.');
    checkOccupancy(rows,p.partySize ?? hold?.partySize ?? p.roomsCount,p.roomsCount,room?.maxOccupancy);
  }
  const free = freeUnits(rows,days.length,physical,hold?.quantityHeld);
  if ((free !== null && free < p.roomsCount) || (hold && (free == null || rows.some(r=>r.heldUnits < p.roomsCount)))) {
    throw new InventoryConflictError('Overbooking prevented: insufficient rooms for the entire stay.');
  }
  // Finish every business check before claiming. Captured payments can enter
  // review on a sold-out stay without committing a half-converted hold.
  if (hold) await claimHold(tx,hold,{reservationId:p.reservationId});
  await changeUnits(tx,rows,-(hold?.quantityHeld ?? 0),p.roomsCount);
  return {allotmentTracked:!!rows.length,physicalRoomTracked:physical !== undefined,priceSnapshot:hold?.priceSnapshot};
}

export async function releaseAssignedRoom(tx: DB, hotelId:string, currentReservationId:string) {
  const where = {hotelId,currentReservationId,operationalStatus:'RESERVED'};
  await tx.hotelRoom.updateMany({where:{...where,housekeeping:{in:['CLEAN','INSPECTED']}},
    data:{operationalStatus:'AVAILABLE_CLEAN',currentReservationId:null}});
  await tx.hotelRoom.updateMany({where,data:{operationalStatus:'AVAILABLE_DIRTY',currentReservationId:null}});
  await tx.hotelRoom.updateMany({where:{hotelId,currentReservationId},data:{currentReservationId:null}});
}

export async function releaseHotelInventory(tx:DB,p:{
  id?:string; hotelId:string; roomType?:string|null; checkIn:Date; checkOut:Date; roomsCount:number;
}) {
  await lockSource(tx,'HOTEL',p.hotelId);
  const commitment = p.id ? await tx.rateHold.findFirst({where:{reservationId:p.id,hotelId:p.hotelId}}) : null;
  if (commitment && commitment.status!=='CONVERTED') return;
  const rows = commitment ? await allocationRows(tx,commitment) :
    await inventoryRows(tx,{entityType:'HOTEL',itemId:p.hotelId,roomCategory:p.roomType},buildStayDates(p.checkIn,p.checkOut),true);
  if (p.id) {
    await releaseAssignedRoom(tx,p.hotelId,p.id);
    if (commitment) {
      const claim = await tx.rateHold.updateMany({where:{id:commitment.id,status:'CONVERTED'},data:{status:'RELEASED',releasedAt:new Date()}});
      if (!claim.count) return;
    }
  }
  await changeUnits(tx,rows,0,-(commitment?.quantityHeld ?? p.roomsCount));
}

// Publishing a new pool must never redirect a live commitment to a different pool.
async function guardNewHotelAllotment(tx: DB, hotelId:string, key:string, dates: Date[]) {
  if (!dates.length) return;
  const start = dates[0], end = new Date(+dates[dates.length-1]+DAY);
  const stays = await tx.hotelReservation.findMany({
    where:{hotelId,checkIn:{lt:new Date(+end-IST_OFFSET)},checkOut:{gt:new Date(+start-IST_OFFSET)},status:{notIn:['Cancelled','Rejected']}},
    select:{checkIn:true,checkOut:true,roomType:true},
  });
  const holds = await tx.rateHold.findMany({
    where:{hotelId,startDate:{lt:end},endDate:{gt:start},status:'ACTIVE'},
    select:{startDate:true,endDate:true,roomCategory:true},
  });
  const shared = key === buildResourceKey('HOTEL',hotelId);
  const slots = shared && (stays.length || holds.length) ? await tx.inventoryAllotment.findMany({
    where:{hotelId,allotmentDate:{in:dates}},select:{resourceKey:true,allotmentDate:true},
  }) : [];
  const conflicts = (from: Date, until:Date, room?:string|null) => {
    const primary = buildResourceKey('HOTEL',hotelId,room);
    if (!shared && primary !== key) return false;
    return dates.some(day=>day>=normalizeUtcDate(from) && day<normalizeUtcDate(until) &&
      !slots.some(s=>s.resourceKey===primary && +s.allotmentDate===+day));
  };
  if (stays.some(s=>conflicts(s.checkIn,s.checkOut,s.roomType)) || holds.some(h=>conflicts(h.startDate,h.endDate,h.roomCategory))) {
    throw new InventoryConflictError('This allotment would change the inventory backing an existing stay or hold.');
  }
}

type Publication = {
  entityType:string; itemId:string; roomCategory?:string|null; organizationId?:string|null; startDate:Date|string; endDate:Date|string;
  totalUnits:number; netRate?:number|null; retailRate?:number|null; buyerRates?:Record<string,number>|null;
  slotStart?:string|null; slotEnd?:string|null; minOccupancy?:number|null; maxOccupancy?:number|null; isBlocked?:boolean;
  db?:typeof prisma; authorize?:(tx:DB)=>Promise<void>;
  onPublished?:(tx:DB, before:InventoryAllotment[], after:InventoryAllotment[])=>Promise<void>;
};

export async function upsertSupplyAllotment(p:Publication) {
  const type = inventoryType(p.entityType), itemId = p.itemId;
  const resourceKey = buildResourceKey(type,itemId,p.roomCategory,p.slotStart);
  const start = normalizeUtcDate(p.startDate), end = normalizeUtcDate(p.endDate);
  const days = buildStayDates(start,+start === +end ? new Date(+start+DAY) : end);
  const rates = [p.retailRate,p.netRate,...Object.values(p.buyerRates ?? {})];
  if (!itemId || itemId.length>120 || start<normalizeUtcDate(new Date()) ||
      !Number.isInteger(p.totalUnits) || p.totalUnits<0 || p.totalUnits>2147483647 ||
      (type!=='HOTEL' && p.roomCategory) || (type==='CAB' && p.totalUnits>1) ||
      rates.some(n=>n!=null && !validMoney(n)) ||
      [p.minOccupancy,p.maxOccupancy].some(n=>n!=null && (!Number.isInteger(n)||n<1||n>10000)) ||
      ((p.slotStart===null)!==(p.slotEnd===null)) ||
      ((p.slotStart!=null || p.slotEnd!=null) && (type!=='LISTING' || !p.slotStart || !p.slotEnd ||
        !SLOT_TIME.test(p.slotStart) || !SLOT_TIME.test(p.slotEnd) || p.slotStart>=p.slotEnd)) ||
      (p.entityType==='SHIKARA' && !p.slotStart)) throw new InventoryConflictError('Invalid capacity, tariff or time slot.');
  return (p.db??prisma).$transaction(async tx=>{
    await lockSource(tx,type,itemId);
    await p.authorize?.(tx);
    await expireStaleRateHolds(tx,new Date(),itemId);
    let existing = await inventoryRows(tx,p,days,true,resourceKey);
    if (type==='LISTING') {
      const listing = await tx.vendorListing.findUnique({where:{id:itemId}});
      if (listing && ['HOTEL','HOMESTAY'].includes(listing.category) && listing.inventoryCount>0 && p.totalUnits>listing.inventoryCount) {
        throw new InventoryConflictError('Allotment exceeds the registered unit count.');
      }
      const other = await tx.inventoryAllotment.findMany({where:{vendorListingId:itemId,allotmentDate:{in:days}}});
      // Clearing a single timed pool moves its row to the all-day key. Never
      // silently merge multiple time slots or redirect an outstanding hold.
      if (p.slotStart===null && other.some(r=>r.slotStart)) {
        if (new Set(other.map(r=>+r.allotmentDate)).size!==other.length) {
          throw new InventoryConflictError('Multiple service slots cannot be cleared together.');
        }
        existing = other;
      } else
      if (other.some(r=>r.resourceKey!==resourceKey && (!r.slotStart || !r.slotEnd || !p.slotStart || !p.slotEnd ||
          (r.slotStart<p.slotEnd && r.slotEnd>p.slotStart)))) throw new InventoryConflictError('Overlapping service slots.');
    }
    if (existing.some(r=>(r.organizationId ?? 'kc-primary-dmc')!==(p.organizationId ?? 'kc-primary-dmc'))) {
      throw new InventoryForbiddenError('Inventory owner mismatch.');
    }
    const conflict = existing.find(r=>r.bookedUnits+r.heldUnits>p.totalUnits ||
      (p.slotEnd!==undefined && p.slotEnd!==r.slotEnd && r.bookedUnits+r.heldUnits>0));
    if (conflict) throw new InventoryConflictError('An existing commitment prevents this change.',
      {date:conflict.allotmentDate.toISOString().slice(0,10),committedUnits:conflict.heldUnits+conflict.bookedUnits});
    const covered = new Set(existing.map(r=>+r.allotmentDate));
    const missing = days.filter(d=>!covered.has(+d));
    if (type==='HOTEL') await guardNewHotelAllotment(tx,itemId,resourceKey,missing);
    for (const prior of [...existing,undefined]) {
      const min = p.minOccupancy===undefined ? prior?.minOccupancy : p.minOccupancy;
      const max = p.maxOccupancy===undefined ? prior?.maxOccupancy : p.maxOccupancy;
      if (min && max && min>max) throw new InventoryConflictError('Minimum occupancy exceeds maximum.');
    }
    const data = {totalUnits:p.totalUnits,netRate:p.netRate,retailRate:p.retailRate,
      buyerRates:p.buyerRates===null ? Prisma.DbNull : p.buyerRates,isBlocked:p.isBlocked,
      minOccupancy:p.minOccupancy,maxOccupancy:p.maxOccupancy,slotStart:p.slotStart,slotEnd:p.slotEnd,resourceKey};
    if (existing.length) {
      const claim = await tx.inventoryAllotment.updateMany({
        where:{OR:existing.map(({id,heldUnits,bookedUnits,resourceKey})=>({id,heldUnits,bookedUnits,resourceKey}))},data,
      });
      if (claim.count!==existing.length) throw new InventoryConflictError('Concurrent inventory update.');
    }
    if (missing.length) {
      await tx.inventoryAllotment.createMany({
        data:missing.map(allotmentDate=>({...data,entityType:type,allotmentDate,organizationId:p.organizationId,
          hotelId:type==='HOTEL'?itemId:null,cabId:type==='CAB'?itemId:null,packageId:type==='PACKAGE'?itemId:null,
          vendorListingId:type==='LISTING'?itemId:null,roomCategoryName:p.roomCategory?normalizeRoomCategoryKey(p.roomCategory):null,
          bookedUnits:0,heldUnits:0,isBlocked:p.isBlocked??false})),
      });
    }
    const published = await tx.inventoryAllotment.findMany({where:{resourceKey,allotmentDate:{in:days}},orderBy:{allotmentDate:'asc'}});
    await p.onPublished?.(tx,existing,published);
    return published;
  },options);
}

export { changeUnits };
