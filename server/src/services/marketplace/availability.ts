import { buildResourceKey, buildStayDates, normalizeRoomCategoryKey, physicalAvailability } from '../../lib/inventoryExchange';
import prisma from '../../lib/prisma';

const DAY = 86400000;
export function travelDates(start?: unknown, end?: unknown, now = new Date()): Date[] | null {
  if (start === undefined && end === undefined) return [];
  const valid = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)
    && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10) === v;
  if (!valid(start) || start < new Intl.DateTimeFormat('sv-SE',{ timeZone:'Asia/Kolkata' }).format(now)) return null;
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
    byDay.set(new Date(row.allotmentDate).getTime(), row.isBlocked ? 0 : Math.max(0,row.totalUnits-row.bookedUnits-row.heldUnits));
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

export async function lookupAvailability(dates:Date[], resources: Array<[string,string,string?]>) {
  if (!dates.length || !resources.length) return availabilityFor([],[]);
  const keys = new Set(resources.flatMap(([type,id,room]) => [buildResourceKey(type,id,room),buildResourceKey(type,id)]));
  const rows = await prisma.inventoryAllotment.findMany({
    where:{resourceKey:{in:[...keys]},allotmentDate:{in:dates}},
    select:{resourceKey:true,allotmentDate:true,isBlocked:true,totalUnits:true,bookedUnits:true,heldUnits:true},
  });
  const tracked = new Set(rows.map(row => row.resourceKey));
  const physicalHotels = resources.filter(([type, id, room]) => type === 'HOTEL' &&
    !tracked.has(buildResourceKey(type, id, room)) && !tracked.has(buildResourceKey(type, id)));
  const categories = new Map<string, string>();
  for (const [, id, room] of physicalHotels) if (room) categories.set(id, normalizeRoomCategoryKey(room));
  const physical = await physicalAvailability(prisma, physicalHotels.map(([, id]) => id), dates, { categories });
  return availabilityFor(dates,rows,physical);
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
