import { buildResourceKey, buildStayDates, checkOccupancy, DAY, fleetAvailability, freeUnits, InventoryConflictError,
  lastVerifiedAt, normalizeRoomCategoryKey, normalizeUtcDate, physicalAvailability, priceStay, slotHasStarted } from '../../lib/inventoryExchange';
import { effectiveRows, listingSeasons } from '../../lib/inventoryCapacity';
import type { InventoryAllotment } from '@prisma/client';
import prisma from '../../lib/prisma';

export function travelDates(start?: unknown, end?: unknown, now = new Date()): Date[] | null {
  if (start === undefined && end === undefined) return [];
  const valid = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
  if (!valid(start) || start < normalizeUtcDate(now).toISOString().slice(0,10)) return null;
  if (end === undefined) return [new Date(start)];
  if (!valid(end) || end <= start || Date.parse(end) - Date.parse(start) > 60 * DAY) return null;
  return buildStayDates(start,end);
}

interface Slot {
  resourceKey:string; allotmentDate:Date; isBlocked:boolean;
  totalUnits:number; heldUnits:number; bookedUnits:number;
}

// A positive answer requires coverage of the entire stay under the same
// resource key. A known shortfall still rules out a partially covered stay.
export function availabilityFor(dates: Date[], rows: Slot[], physical = new Map<string, number>()) {
  const inventory = new Map<string,Map<number,number>>();
  for (const row of rows) {
    const byDay = inventory.get(row.resourceKey) || new Map<number,number>();
    byDay.set(new Date(row.allotmentDate).getTime(), freeUnits([row],1) ?? 0);
    inventory.set(row.resourceKey,byDay);
  }
  return (type:string,id:string,quantity:number,blackouts:string[] = [],room?:string, requireCompleteAllotment = false):number | null => {
    if (!dates.length) return null;
    const byDay = inventory.get(buildResourceKey(type,id,room)) || inventory.get(buildResourceKey(type,id));
    if (!byDay && type === 'HOTEL' && !blackouts.length) return physical.get(id) ?? null;
    let min = Infinity;
    let complete = true;
    for (const date of dates) {
      if (blackouts.some(d => d.slice(0,10) === date.toISOString().slice(0,10))) return 0;
      const free = byDay?.get(date.getTime());
      if (free === undefined || !Number.isFinite(free)) complete = false;
      else min = Math.min(min,free);
    }
    if (requireCompleteAllotment && byDay && !complete) return 0;
    return complete || min < quantity ? min : null;
  };
}

// Batch the catalog, including physical limits even when a supplier has
// published a larger allotment. Hold and payment paths take fresh row locks.
export async function lookupAvailability(dates:Date[], resources: Array<[string,string,string?]>,
  options:{slotStart?:string;partySize?:number;buyerOrgId?:string;pickup?:Date;drop?:Date;
    owners?:Map<string,string>;listingLimits?:Map<string,number>}={}) {
  const keys = new Set(resources.flatMap(([type,id,room]) => [buildResourceKey(type,id,room),buildResourceKey(type,id)]));
  const ids = (type:string)=>resources.filter(([kind])=>kind===type).map(([,id])=>id);
  const categories = new Map(resources.filter(([type])=>type==='HOTEL').map(([,id,room])=>[id,normalizeRoomCategoryKey(room)]));
  const [rows,physical,fleet,rooms,seasons] = await Promise.all([
    dates.length && resources.length ? prisma.inventoryAllotment.findMany({where:{allotmentDate:{in:dates},
      OR:[{resourceKey:{in:[...keys]}},{vendorListingId:{in:ids('LISTING')}}]},orderBy:{allotmentDate:'asc'}}) : [],
    physicalAvailability(prisma,ids('HOTEL'),dates,{categories}),
    fleetAvailability(prisma,ids('CAB'),dates,undefined,options),
    dates.length && categories.size ? prisma.roomCategory.findMany({where:{hotelId:{in:ids('HOTEL')}},
      include:{seasonalRates:{orderBy:[{startDate:'desc'},{id:'asc'}]}}}) : [],
    listingSeasons(prisma,ids('LISTING'),dates),
  ]);
  const byKey = new Map<string,InventoryAllotment[]>();
  const timed = new Map<string,InventoryAllotment[]>();
  for (const row of await effectiveRows(prisma,rows,dates)) {
    if (options.owners) {
      const id = row.hotelId ?? row.cabId ?? row.packageId ?? row.vendorListingId;
      if (options.owners.get(`${row.entityType}:${id}`)!==(row.organizationId ?? 'kc-primary-dmc')) {
        throw new InventoryConflictError('Inventory ownership changed. Refresh supply.');
      }
    }
    const pool = byKey.get(row.resourceKey) ?? [];
    pool.push(row);
    byKey.set(row.resourceKey,pool);
    if (row.slotStart && row.vendorListingId) {
      const slots = timed.get(row.vendorListingId) ?? [];
      slots.push(row);
      timed.set(row.vendorListingId,slots);
    }
  }
  const byHotel = new Map(rooms.filter(c=>normalizeRoomCategoryKey(c.name)===categories.get(c.hotelId)).map(c=>[c.hotelId,c]));
  const roomFor = (id:string)=>byHotel.get(id);
  const pool = (type:string,id:string,room?:string,slotStart=options.slotStart) => {
    if (type==='LISTING' && slotStart) return byKey.get(buildResourceKey(type,id,null,slotStart)) ?? [];
    return byKey.get(buildResourceKey(type,id,room)) ?? byKey.get(buildResourceKey(type,id)) ?? [];
  };
  const capacity = (rows:InventoryAllotment[],qty:number,limit?:number,ceiling?:number) => {
    try { checkOccupancy(rows,options.partySize ?? qty,qty,ceiling); }
    catch (e) { if (e instanceof InventoryConflictError) return 0; throw e; }
    return freeUnits(rows,dates.length,limit);
  };
  const listingLimit = (id:string,rows:InventoryAllotment[])=>{
    const count = options.listingLimits?.get(id);
    return count!=null && rows.length ? Math.min(...rows.map(r=>count-r.heldUnits-r.bookedUnits)) : undefined;
  };
  const slots = (id:string,qty:number) => dates.length===1 ? (timed.get(id) ?? []).flatMap(r=>{
    if (slotHasStarted(dates[0],r.slotStart!)) return [];
    const availableUnits = capacity([r],qty,listingLimit(id,[r]));
    return availableUnits && availableUnits>=qty ? [{slotStart:r.slotStart!,slotEnd:r.slotEnd!,availableUnits}] : [];
  }).sort((a,b)=>a.slotStart.localeCompare(b.slotStart)) : [];
  const available = (type:string,id:string,quantity:number,blackouts:string[]=[],room?:string,_strict=true) => {
    if (!dates.length) return null;
    if (dates.some(day=>blackouts.some(d=>d.slice(0,10)===day.toISOString().slice(0,10)))) return 0;
    const rows = pool(type,id,room);
    if (type==='LISTING') {
      if (options.slotStart && (!rows.length || dates.length!==1 || slotHasStarted(dates[0],options.slotStart))) return 0;
      if (timed.has(id) && !options.slotStart) return Math.max(0,...slots(id,quantity).map(s=>s.availableUnits));
    }
    const limit = type==='HOTEL' ? physical.get(id) : type==='CAB' ? fleet.get(id) : listingLimit(id,rows);
    return capacity(rows,quantity,limit,type==='HOTEL'?roomFor(id)?.maxOccupancy:undefined);
  };
  const tariff = (type:string,id:string,base:number,quantity:number,room?:string,retail=false) => {
    if (!dates.length) return base;
    const category = type==='HOTEL'?roomFor(id):undefined;
    const slot = type==='LISTING' ? options.slotStart ?? slots(id,quantity)[0]?.slotStart : undefined;
    return priceStay(dates,pool(type,id,room,slot),category?.basePrice ?? base ?? 0,quantity,
      (type==='LISTING' ? seasons.get(id) : category?.seasonalRates) ?? [],
      retail ? undefined : options.buyerOrgId).days[0].unitPaise / 100;
  };
  const verifiedAt = (type:string,id:string,room?:string) =>
    lastVerifiedAt(type==='LISTING' && !options.slotStart && timed.has(id) ? timed.get(id)! : pool(type,id,room));
  const blocked = (type:string,id:string,room?:string) => pool(type,id,room).some(row=>row.isBlocked);
  return Object.assign(available,{tariff,slots,verifiedAt,blocked});
}

export function isHouseboatName(...values: unknown[]) {
  return values.some(v => /\bhouse[\s_-]*boats?\b/i.test(String(v || '')));
}

// VendorListing.vendorId can point to either a Supplier or a User.
export async function houseboatVendors(listings: {vendorId:string;category:string}[]) {
  const ids = listings.filter(l => ['HOMESTAY','HOTEL'].includes(l.category)).map(l => l.vendorId).filter(Boolean);
  const vendors = new Set<string>();
  if (!ids.length) return vendors;
  const suppliers = await prisma.supplier.findMany({
    where:{OR:[{id:{in:ids}},{userId:{in:ids}}],verificationStatus:'VERIFIED'},
    select:{id:true,userId:true,categoryDetails:true},
  });
  for (const s of suppliers) {
    try {
      if (isHouseboatName(JSON.parse(s.categoryDetails || '{}')?.accommodationType)) {
        vendors.add(s.id);
        if (s.userId) vendors.add(s.userId);
      }
    } catch { /* Legacy suppliers may have unstructured metadata. */ }
  }
  return vendors;
}
