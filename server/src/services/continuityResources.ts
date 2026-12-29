import type { Prisma, TravelAdvisory } from '@prisma/client';
import { z } from 'zod';
import { lockSource } from '../lib/inventoryCapacity';
import { RequestError, resourceId, serviceDay } from '../lib/inventoryHttp';
import { DAY, InventoryConflictError, InventoryForbiddenError, IST_OFFSET, normalizeUtcDate, SLOT_TIME } from '../lib/inventoryPolicy';

export const serviceFields = {
  entityType:z.enum(['HOTEL','CAB','LISTING']),
  itemId:resourceId,
  startDate:serviceDay,
  endDate:serviceDay,
  roomCategory:z.string().trim().max(120).regex(/[a-z0-9]/i).optional(),
  slotStart:z.string().regex(SLOT_TIME).optional(),
};

type Window = {
  entityType:string; startDate:Date; endDate:Date;
  roomCategory?:string|null; slotStart?:string|null;
};
export function validateWindow(input:Window, quantity:number) {
  const days = (+input.endDate - +input.startDate)/DAY;
  if (days<1 || days>60 || input.startDate<normalizeUtcDate(new Date()) ||
      (input.entityType==='CAB' && quantity!==1) ||
      (input.roomCategory && input.entityType!=='HOTEL') ||
      (input.slotStart && (input.entityType!=='LISTING' || days!==1))) {
    throw new RequestError(400,'Invalid dates, category, time slot or quantity for this service.');
  }
}

type DB = Prisma.TransactionClient;

// Booking-wide decisions require explicit ownership. A cab has no geographic
// field of its own, so emergency publication needs a verified geographic link.
export async function continuityResource(tx:DB, organizationId:string, type:string, id:string,
  supplierIds?:string[]) {
  await lockSource(tx,type,id);
  const where = {id};
  let assetOrgId: string | null = null;
  let isActive = false;
  let approved = false;
  let assetLocation: string | null = null;
  let blackouts: string | null = null;
  let directVendorLink: { vendorId: string; location: string } | null = null;

  if (type === 'HOTEL') {
    const hotel = await tx.hotel.findUnique({where,select:{
      organizationId:true,isActive:true,location:true,moderationStatus:true,
    }});
    if (!hotel) throw new RequestError(404,'Resource not found.');
    assetOrgId = hotel.organizationId;
    isActive = hotel.isActive;
    approved = hotel.moderationStatus === 'VERIFIED';
    assetLocation = hotel.location;
  } else if (type === 'CAB') {
    const cab = await tx.cab.findUnique({where,select:{
      organizationId:true,isActive:true,verificationStatus:true,
    }});
    if (!cab) throw new RequestError(404,'Resource not found.');
    assetOrgId = cab.organizationId;
    isActive = cab.isActive;
    approved = cab.verificationStatus === 'APPROVED';
  } else {
    const listing = await tx.vendorListing.findUnique({where,select:{
      organizationId:true,isActive:true,location:true,verificationStatus:true,vendorId:true,blackoutDates:true,
    }});
    if (!listing) throw new RequestError(404,'Resource not found.');
    assetOrgId = listing.organizationId;
    isActive = listing.isActive;
    approved = listing.verificationStatus === 'VERIFIED';
    assetLocation = listing.location;
    blackouts = listing.blackoutDates;
    directVendorLink = { vendorId: listing.vendorId, location: listing.location };
  }

  if (assetOrgId!==organizationId) throw new InventoryForbiddenError('Resource ownership mismatch.');
  if (!isActive || !approved) throw new InventoryConflictError('This resource is no longer verified and active.');
  await tx.$queryRaw`SELECT id FROM "Organization" WHERE id=${organizationId} FOR SHARE`;
  const org = await tx.organization.findUnique({where:{id:organizationId},select:{status:true,isMarketplaceVerified:true}});
  if (org?.status!=='ACTIVE') throw new InventoryConflictError('Supplier organization is inactive.');

  const links: Array<{ vendorId: string; location: string }> = directVendorLink
    ? [directVendorLink]
    : await tx.vendorListing.findMany({
        where:{organizationId,isActive:true,verificationStatus:'VERIFIED',...(type==='HOTEL' ? {hotelId:id} : {cabId:id})},
        select:{vendorId:true,location:true},
      });
  const vendors = [...new Set(links.map(l=>l.vendorId))];
  let supplierId:string|null = null;
  if (vendors.length) {
    await tx.$queryRaw`SELECT id FROM "Supplier" WHERE "organizationId"=${organizationId}
      AND (id=ANY(${vendors}::text[]) OR "userId"=ANY(${vendors}::text[])) ORDER BY id FOR SHARE`;
    const suppliers = await tx.supplier.findMany({
      where:{organizationId,OR:[{id:{in:vendors}},{userId:{in:vendors}}]},
      select:{id:true,userId:true,verificationStatus:true},
    });
    const supplier = suppliers[0];
    if (suppliers.length!==1 || !['APPROVED','VERIFIED'].includes(supplier.verificationStatus) ||
        vendors.some(v=>v!==supplier.id && v!==supplier.userId)) {
      throw new InventoryConflictError('The resource needs an unambiguous verified supplier.');
    }
    supplierId = supplier.id;
  } else if (!org.isMarketplaceVerified || type==='LISTING') {
    throw new InventoryConflictError('A verified supplier is required.');
  }
  if (supplierIds && (!supplierId || !supplierIds.includes(supplierId))) {
    throw new InventoryForbiddenError('Only the verified owner can release inventory.');
  }
  return {supplierId,locations:assetLocation !== null ? [assetLocation] : links.map(l=>l.location),blackouts};
}

export async function lockedAdvisory(tx:DB, id:string) {
  await tx.$queryRaw`SELECT id FROM "TravelAdvisory" WHERE id=${id} FOR SHARE`;
  const advisory = await tx.travelAdvisory.findUnique({where:{id}});
  if (!advisory) throw new RequestError(404,'Advisory not found.');
  if (!advisory.isVerified) throw new InventoryForbiddenError('An operations-verified advisory is required.');
  return advisory;
}

export function requireEmergencyAdvisory(advisory:TravelAdvisory, locations:string[], window:Window, now=new Date()) {
  const {validFrom,validUntil} = advisory;
  const start = +window.startDate - IST_OFFSET;
  const last = +window.endDate - DAY - IST_OFFSET;
  const minutes = window.slotStart?.split(':').map(Number);
  const slot = minutes && start+(minutes[0]*60+minutes[1])*60_000;
  if (!['CAUTION','RESTRICTED','CLOSED'].includes(advisory.status.trim().toUpperCase()) ||
      (validFrom && (validFrom>now || +validFrom>=(start+DAY))) ||
      (validUntil && (validUntil<=now || +validUntil<=last)) ||
      (slot!=null && (slot<=+now || (validUntil && slot>=+validUntil)))) {
    throw new InventoryConflictError('The advisory is inactive or does not cover the requested service days.');
  }
  let corridors:unknown = [];
  if (advisory.corridors) {
    try { corridors=JSON.parse(advisory.corridors); }
    catch { corridors=[advisory.corridors]; }
  }
  const normalize = (s:string)=>s.trim().toLowerCase().replace(/\s+/g,' ');
  // Do not match a shared district/state suffix in two unrelated addresses.
  const affected = [advisory.location.split(',')[0],...(Array.isArray(corridors) ? corridors : [])]
    .filter((s):s is string=>typeof s==='string')
    .flatMap(s=>s.split(/[,;/→–—]|\s+-\s+/)).map(normalize).filter(Boolean);
  if (!locations.some(place=>affected.includes(normalize(place.split(',')[0])))) {
    throw new InventoryForbiddenError('The advisory does not cover this resource location.');
  }
}
