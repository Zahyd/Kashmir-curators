import type { InventoryAllotment, ListingSeasonalRate, Prisma, RateHold } from '@prisma/client';
import { createHash } from 'node:crypto';
import { blackoutDates, buildResourceKey, buildStayDates, checkOccupancy, DAY, IST_OFFSET, InventoryConflictError, freeUnits, lastVerifiedAt,
  InventoryForbiddenError, inventoryType, normalizeRoomCategoryKey, normalizeUtcDate, priceStay, SLOT_TIME, slotHasStarted } from './inventoryPolicy';
export { freeUnits } from './inventoryPolicy';

type DB = Prisma.TransactionClient;
export type Selection = {
  entityType: string; itemId: string; roomCategory?: string | null; slotStart?: string | null;
  quantityHeld?: number; partySize?: number; startDate?: Date | string | null; endDate?: Date | string | null;
  buyerOrgId?: string | null; storefrontId?: string | null; expectedVersion?: string;
};

// Lock the parent before choosing a pool. This serializes first publication
// (when no calendar rows exist yet) with holds, conversions and amendments.
export async function lockSource(tx: DB, type: string, id: string) {
  switch (inventoryType(type)) {
    case 'HOTEL': await tx.$queryRaw`SELECT id FROM "Hotel" WHERE id = ${id} FOR UPDATE`; break;
    case 'CAB': await tx.$queryRaw`SELECT id FROM "Cab" WHERE id = ${id} FOR UPDATE`; break;
    case 'PACKAGE': await tx.$queryRaw`SELECT id FROM "Package" WHERE id = ${id} FOR UPDATE`; break;
    case 'LISTING': await tx.$queryRaw`SELECT id FROM "VendorListing" WHERE id = ${id} FOR UPDATE`; break;
  }
}

export async function inventoryRows(tx: DB, selection: Selection, dates: Date[], lock: boolean, pinned?: string | null) {
  const {entityType, itemId, roomCategory, slotStart} = selection;
  const key = pinned || buildResourceKey(entityType, itemId, roomCategory, slotStart);
  const keys = new Set([key]);
  if (!pinned && !slotStart) keys.add(buildResourceKey(entityType, itemId));
  // All writers acquire the parent first, even when the calendar is empty.
  if (lock) {
    await tx.$queryRaw`SELECT id FROM "InventoryAllotment" WHERE "resourceKey" = ANY(${[...keys]}::text[])
      AND "allotmentDate" BETWEEN ${dates[0]} AND ${dates[dates.length - 1]}
      ORDER BY "resourceKey","allotmentDate" FOR UPDATE`;
  }
  const rows = await tx.inventoryAllotment.findMany({
    where: {resourceKey: {in: [...keys]}, allotmentDate: {in: dates}}, orderBy: {allotmentDate: 'asc'},
  });
  const type = inventoryType(entityType);
  if (rows.some(r=>{
    const actual = type==='HOTEL'?r.hotelId:type==='CAB'?r.cabId:type==='PACKAGE'?r.packageId:r.vendorListingId;
    return (actual!==undefined && actual!==itemId) || (r.entityType && inventoryType(r.entityType)!==type);
  })) throw new InventoryConflictError('Inventory pool does not match the requested item.');
  const specific = rows.filter(r => r.resourceKey === key);
  return specific.length ? specific : rows;
}

// Read-only snapshots may run between expiry and the next sweep. Credit only
// elapsed, still ACTIVE holds pinned to the exact row. Writers instead retire
// those holds and update the actual counters under the resource lock.
export async function effectiveRows(db:DB,rows:InventoryAllotment[],dates:Date[]) {
  const keys = [...new Set(rows.filter(r=>r.heldUnits>0).map(r=>r.resourceKey))];
  if (!keys.length || !dates.length) return rows;
  const expired = await db.rateHold.findMany({
    where:{resourceKey:{in:keys},status:'ACTIVE',expiresAt:{lte:new Date()},startDate:{lte:dates[dates.length-1]},endDate:{gt:dates[0]}},
    select:{resourceKey:true,startDate:true,endDate:true,quantityHeld:true},
  });
  if (!expired.length) return rows;
  const credits = new Map<string,number>();
  for (const hold of expired) for (const date of dates) {
    if (hold.startDate>date || hold.endDate<=date) continue;
    const key = `${hold.resourceKey}:${+date}`;
    credits.set(key,(credits.get(key) ?? 0)+hold.quantityHeld);
  }
  return rows.map(row=>{
    const released = credits.get(`${row.resourceKey}:${+row.allotmentDate}`) ?? 0;
    return released && released<=row.heldUnits ? {...row,heldUnits:row.heldUnits-released} : row;
  });
}

// A missing entry represents an offline property. A zero represents a real
// register in which every room is occupied or out of service.
export async function physicalAvailability(db: DB, hotelIds: string[], dates: Date[],
  options: { reservationId?: string; holdId?: string; categories?: Map<string, string>; daily?: Map<string,number[]> } = {}) {
  const result = new Map<string, number>();
  if (!dates.length || !hotelIds.length) return result;
  const rooms = await db.hotelRoom.findMany({where: {hotelId: {in: hotelIds}},
    select: {hotelId: true, status: true, operationalStatus: true, category: {select: {name: true}}}});
  const total = new Map<string, number[]>();
  const named = new Map<string, number[]>();
  for (const room of rooms) {
    const id = room.hotelId;
    const usable = room.status !== 'MAINTENANCE' && !['UNDER_MAINTENANCE','OUT_OF_SERVICE'].includes(room.operationalStatus);
    const category = options.categories?.get(id);
    if (!total.has(id)) total.set(id, dates.map(() => 0));
    if (usable) total.get(id)!.forEach((_, i, counts) => counts[i]++);
    if (category && room.category && (!['STANDARD','STANDARD_CATEGORY'].includes(category) ||
        category===normalizeRoomCategoryKey(room.category.name))) {
      if (!named.has(id)) named.set(id, dates.map(() => 0));
      if (usable && category === normalizeRoomCategoryKey(room.category.name)) named.get(id)!.forEach((_, i, counts) => counts[i]++);
    }
  }
  if (!total.size) return result;
  const hotelId = {in: [...total.keys()]};
  const start = dates[0], end = new Date(+dates[dates.length-1] + DAY);
  const [stays, holds] = await Promise.all([
    db.hotelReservation.findMany({where: {
      hotelId, checkIn: {lt: new Date(+end - IST_OFFSET)}, checkOut: {gt: new Date(+start - IST_OFFSET)},
      status: {notIn: ['Cancelled','Rejected','Checked-Out','Completed']},
      confirmationStage: {notIn: ['REJECTED','REJECTED_UNAVAILABLE','CANCELLED']},
      ...(options.reservationId ? {id: {not: options.reservationId}} : {}),
    }, select: {hotelId:true, checkIn:true, checkOut:true, roomsCount:true, roomType:true}}),
    db.rateHold.findMany({where: {hotelId, startDate: {lt: end}, endDate: {gt: start}, status:'ACTIVE', expiresAt:{gt:new Date()},
      ...(options.holdId ? {id: {not: options.holdId}} : {})},
      select: {hotelId:true, startDate:true, endDate:true, quantityHeld:true, roomCategory:true}}),
  ]);
  function subtract(id:string, from:Date, to:Date, qty:number, category:string|null) {
    const all = total.get(id);
    if (!all) return;
    const subset = options.categories?.get(id) === normalizeRoomCategoryKey(category) && named.get(id);
    const first = normalizeUtcDate(from), last = normalizeUtcDate(to);
    dates.forEach((day,i) => {
      if (day >= first && day < last) {
        all[i] -= qty;
        if (subset) subset[i] -= qty;
      }
    });
  }
  for (const s of stays) subtract(s.hotelId,s.checkIn,s.checkOut,s.roomsCount,s.roomType);
  for (const h of holds) if (h.hotelId) subtract(h.hotelId,h.startDate,h.endDate,h.quantityHeld,h.roomCategory);
  for (const [id, counts] of total) {
    const subset = named.get(id);
    options.daily?.set(id,counts.map((n,i)=>Math.max(0,Math.min(n,subset?.[i] ?? Infinity))));
    result.set(id, Math.max(0, Math.min(...counts, ...(subset ?? []))));
  }
  return result;
}

export const activeTrips = ['ALLOCATED','PENDING_DISPATCH','DISPATCHED','AT_PICKUP','ON_TRIP','IN_PROGRESS'];

// A vehicle is a single unit regardless of the number of seats. The chauffeur
// also constrains every other vehicle to which they are assigned.
export async function fleetAvailability(db: DB, ids: string[], dates: Date[], excludeHoldId?: string,
  options:{blocked?:Set<string>;pickup?:Date;drop?:Date}={}) {
  const result = new Map<string,number>();
  if (!ids.length || !dates.length) return result;
  const first = dates[0], last = new Date(+dates[dates.length-1]+DAY);
  const start = options.pickup ?? new Date(+first-IST_OFFSET), end = options.drop ?? new Date(+last-IST_OFFSET);
  const cabs = await db.cab.findMany({where:{id:{in:ids}},select:{id:true,driverProfileId:true,multiDayAvailable:true}});
  const drivers = cabs.flatMap(c => c.driverProfileId ? [c.driverProfileId] : []);
  const OR = [{cabId:{in:ids}}, {driverProfileId:{in:drivers}}];
  const [trips, holds, profiles, maintenance] = await Promise.all([
    db.cabReservation.findMany({where:{OR,status:{in:activeTrips},startDate:{lt:end},endDate:{gt:new Date(+start-DAY)}},
      select:{cabId:true,driverProfileId:true,startDate:true,endDate:true}}),
    db.rateHold.findMany({where:{OR,status:'ACTIVE',expiresAt:{gt:new Date()},startDate:{lt:last},endDate:{gt:first},
      ...(excludeHoldId ? {id:{not:excludeHoldId}} : {})},select:{cabId:true,driverProfileId:true}}),
    db.driverProfile.findMany({where:{id:{in:drivers}},select:{id:true,status:true,approvalStatus:true}}),
    db.$queryRaw<{vehicle:string}[]>`SELECT vehicle FROM kc_fleet_blocks() WHERE vehicle=ANY(${ids}::text[])
      AND first_day < ${last.toISOString().slice(0,10)} AND last_day >= ${first.toISOString().slice(0,10)}`,
  ]);
  const blocked = options.blocked ?? new Set<string>();
  for (const block of maintenance) blocked.add(block.vehicle);
  const busy = [...holds,...trips.filter(t => (t.endDate > t.startDate ? +t.endDate : +t.startDate + DAY) > +start)];
  for (const cab of cabs) {
    const driver = profiles.find(p => p.id === cab.driverProfileId);
    const unavailable = cab.driverProfileId && (!driver || driver.approvalStatus !== 'APPROVED' ||
      (first <= normalizeUtcDate(new Date()) && driver.status !== 'AVAILABLE'));
    const conflict = busy.some(t => t.cabId === cab.id || (cab.driverProfileId && t.driverProfileId === cab.driverProfileId));
    result.set(cab.id, blocked.has(cab.id) || unavailable || conflict || (dates.length > 1 && cab.multiDayAvailable===false) ? 0 : 1);
  }
  return result;
}

export function windowFor(p: Selection) {
  const startDate = normalizeUtcDate(p.startDate ?? new Date());
  const endDate = p.endDate == null ? new Date(+startDate + DAY) : normalizeUtcDate(p.endDate);
  const dates = buildStayDates(startDate,endDate);
  const quantity = p.quantityHeld ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 2147483647 || !p.itemId || p.itemId.length>120 ||
      (p.endDate!=null && p.startDate==null) ||
      (p.partySize!=null && (!Number.isSafeInteger(p.partySize) || p.partySize<1 || p.partySize>2147483647)) ||
      (p.roomCategory && (p.roomCategory.length>120 || !/[a-z0-9]/i.test(p.roomCategory))) ||
      (inventoryType(p.entityType)==='CAB' && quantity!==1) ||
      (p.entityType.toUpperCase()==='SHIKARA' && !p.slotStart) ||
      (p.slotStart && (!SLOT_TIME.test(p.slotStart) || inventoryType(p.entityType) !== 'LISTING' || dates.length !== 1))) {
    throw new InventoryConflictError('Invalid inventory selection.');
  }
  return {startDate,endDate,dates,quantity};
}

// Both single-item checks and catalog batches use the same inclusive tariff
// window. dates contains only chargeable service days (never checkout).
export async function listingSeasons(db: DB, ids: string[], dates: Date[]) {
  const seasons = new Map<string, ListingSeasonalRate[]>();
  if (!ids.length || !dates.length) return seasons;
  const rates = await db.listingSeasonalRate.findMany({
    where: {listingId: {in: ids}, isActive: true, startDate: {lte: dates[dates.length - 1]}, endDate: {gte: dates[0]}},
    orderBy: [{startDate:'asc'}, {id:'asc'}],
  });
  for (const rate of rates) {
    const rules = seasons.get(rate.listingId) ?? [];
    rules.push(rate);
    seasons.set(rate.listingId, rules);
  }
  return seasons;
}

export async function inspectInventory(db: DB, p: Selection, lock = false, own?: RateHold | null) {
  const {startDate,endDate,dates,quantity} = windowFor(p);
  const type = inventoryType(p.entityType), id = p.itemId;
  if (lock) await lockSource(db,type,id);
  const stored = await inventoryRows(db,p,dates,lock,own?.resourceKey);
  const rows = lock ? stored : await effectiveRows(db,stored,dates);
  const hotel = type === 'HOTEL' ? await db.hotel.findUnique({where:{id}}) : null;
  const cab = type === 'CAB' ? await db.cab.findUnique({where:{id}}) : null;
  const pkg = type === 'PACKAGE' ? await db.package.findUnique({where:{id}}) : null;
  const listing = type === 'LISTING' ? await db.vendorListing.findUnique({where:{id}}) : null;
  const source = hotel || cab || pkg || listing;
  if (!source?.isActive || (hotel && hotel.moderationStatus !== 'VERIFIED') || (pkg && pkg.moderationStatus !== 'VERIFIED') ||
      (cab && cab.verificationStatus !== 'APPROVED') || (listing && listing.verificationStatus !== 'VERIFIED')) {
    throw new InventoryForbiddenError('This resource is unavailable.');
  }
  const org = source.organizationId;
  const ownSupply = (org ?? 'kc-primary-dmc') === p.buyerOrgId;
  if (!ownSupply && ((p.storefrontId && org && org!==p.storefrontId) || source.visibilityScope === 'PRIVATE_TENANT' ||
      (source.visibilityScope !== 'MARKETPLACE_SHARED' && (!org || org !== p.storefrontId)))) {
    throw new InventoryForbiddenError('This resource is not distributed to this channel.');
  }
  if (org) {
    const operator = await db.organization.findUnique({where:{id:org}, select:{status:true}});
    if (operator?.status && operator.status !== 'ACTIVE') throw new InventoryForbiddenError('This supplier is inactive.');
  }
  if (rows.some(row => row.organizationId!==undefined && (row.organizationId ?? 'kc-primary-dmc') !== (org ?? 'kc-primary-dmc'))) {
    throw new InventoryForbiddenError('Inventory ownership mismatch.');
  }
  const key = normalizeRoomCategoryKey(p.roomCategory);
  const category = hotel ? (await db.roomCategory.findMany({where:{hotelId:id}}))
    .find(c => normalizeRoomCategoryKey(c.name) === key) : null;
  const seasons = category ? await db.seasonalRate.findMany({where:{categoryId:category.id},
    orderBy:[{startDate:'desc'},{id:'asc'}]}) : listing ? (await listingSeasons(db,[id],dates)).get(id) ?? [] : [];
  let physical: number | undefined;
  let blocked = rows.some(r => r.isBlocked);
  let missingSlot = false;
  if (hotel) {
    physical = (await physicalAvailability(db,[id],dates,{categories:new Map([[id,key]]),holdId:own?.id})).get(id);
  } else if (cab) {
    if (lock && cab.driverProfileId) await db.$queryRaw`SELECT id FROM "DriverProfile" WHERE id = ${cab.driverProfileId} FOR UPDATE`;
    const maintenance = new Set<string>();
    physical = (await fleetAvailability(db,[id],dates,own?.id,{blocked:maintenance})).get(id);
    blocked ||= maintenance.has(id);
  } else if (listing) {
    const blackouts = blackoutDates(listing.blackoutDates);
    blocked ||= dates.some(day => blackouts.includes(day.toISOString().slice(0,10))) ||
      (!!p.slotStart && slotHasStarted(startDate,p.slotStart));
    if (!rows.length) {
      missingSlot = !!p.slotStart || !!await db.inventoryAllotment.findFirst({
        where:{vendorListingId:id,allotmentDate:{in:dates},slotStart:{not:null}},select:{id:true},
      });
    }
    if (['HOTEL','HOMESTAY'].includes(listing.category) && listing.inventoryCount > 0) {
      if (quantity > listing.inventoryCount) blocked = true;
      if (rows.length) physical = Math.min(...rows.map(r=>listing.inventoryCount-r.heldUnits-r.bookedUnits+(own?.quantityHeld ?? 0)));
    }
  }
  checkOccupancy(rows,p.partySize ?? quantity,quantity,cab?.capacity ?? category?.maxOccupancy);
  const availableUnits = blocked || missingSlot ? 0 : freeUnits(rows,dates.length,physical,own?.resourceKey ? own.quantityHeld : 0);
  const base = category?.basePrice ?? hotel?.pricePerNight ?? listing?.basePrice ?? cab?.basePrice ?? pkg?.price ?? 0;
  const price = priceStay(dates,rows,base,quantity,seasons,p.buyerOrgId);
  const state = blocked ? 'BLOCKED' : availableUnits === 0 ? 'SOLD_OUT' : availableUnits == null ? null : 'AVAILABLE';
  const availabilityStatus = blocked ? 'BLOCKED' : availableUnits===null ? 'ON_REQUEST' :
    availableUnits<quantity ? 'SOLD_OUT' : availableUnits<=2 ? 'LIMITED' : 'AVAILABLE';
  const version = createHash('sha256').update(JSON.stringify([type,id,key,p.slotStart,startDate,endDate,
    quantity,p.partySize ?? quantity,availableUnits,state,price,source.updatedAt,category?.maxOccupancy,
    rows.map(r=>[r.id,r.totalUnits,r.heldUnits,r.bookedUnits,r.isBlocked,r.minOccupancy,r.maxOccupancy,r.slotEnd]),cab?.driverProfileId])).digest('hex');
  const view = {state,availabilityStatus,availableUnits,price,version,lastVerifiedAt:lastVerifiedAt(rows),stale:!!p.expectedVersion && version !== p.expectedVersion,
    checkedAt:new Date().toISOString(), validUntil:new Date(Date.now()+30_000).toISOString(),
    canHold:availableUnits !== null && availableUnits >= quantity, bookingEligibility:'REQUEST_TO_BOOK'};
  return {view,rows,source,type,driverProfileId:cab?.driverProfileId, title:hotel?.name || listing?.title || cab?.name || pkg?.name || id};
}
