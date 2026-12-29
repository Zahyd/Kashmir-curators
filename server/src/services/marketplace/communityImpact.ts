import { Prisma } from '@prisma/client';
import { RequestError } from '../../lib/inventoryHttp';
import prisma from '../../lib/prisma';

const north = ['Rafiabad','Watergam','Sopore','Wular Lake','Baramulla','Kupwara','Lolab','Bangus','Gurez'];

export function impactRegions(input:unknown) {
  if (input===undefined) return [...north];
  if (typeof input!=='string' || input.length>200) throw new RequestError(400,'Invalid regions filter.');
  const parts = input.split(',').map(s=>s.trim().replace(/[\s+]+/g,' ').toLowerCase());
  if (parts.length>north.length || parts.some(p=>!north.some(r=>r.toLowerCase()===p))) {
    throw new RequestError(400,'Choose up to nine supported North Kashmir regions.');
  }
  // Canonical order also bounds the number of distinct cache keys.
  return north.filter(r=>parts.includes(r.toLowerCase()));
}

type Counts = {
  verifiedBusinesses:number;
  activeListings:number;
  completedExperiences:number;
};
type Region = Counts & {region:string | null; paidPaise:string | null};

export function communityResponse(names:string[], rows:Region[]) {
  const stats = (region:string|null)=>{
    const row = rows.find(r=>r.region===region);
    if (!row) throw new Error('Missing regional aggregate.');
    const paise = row.paidPaise==null ? null : Number(row.paidPaise);
    return {
      verifiedBusinesses:row.verifiedBusinesses,activeListings:row.activeListings,
      completedExperiences:row.completedExperiences,
      supplierEarningsInr:paise!=null && Number.isSafeInteger(paise) && paise>0 ? paise/100 : null,
    };
  };
  return {regions:names.map(region=>({region,...stats(region)})),totals:stats(null),computedAt:new Date().toISOString()};
}

export async function communityImpact(names:string[], storefront:string|null) {
  // Keep identities, amounts and reservation membership inside PostgreSQL.
  // Group suppliers, listings, outcomes and payments separately so no join
  // can multiply a booking or a multi-reservation settlement.
  const rows = await prisma.$queryRaw<Region[]>(Prisma.sql`
    WITH requested AS (SELECT unnest(${names}::text[]) AS region),
    verified_suppliers AS (
      SELECT s.id,s."userId",s."organizationId" AS org,
        lower(regexp_replace(btrim(split_part(s.location,',',1)),'[[:space:]]+',' ','g')) AS place
      FROM "Supplier" s JOIN "Organization" o ON o.id=s."organizationId" AND o.status='ACTIVE'
      WHERE s."verificationStatus" IN ('APPROVED','VERIFIED')
        ${storefront ? Prisma.sql`AND o.id=${storefront}` : Prisma.empty}
    ),
    public_listings AS (
      SELECT l.id,l."organizationId" AS org,l."hotelId",l."cabId",min(s.id) AS supplier,
        lower(regexp_replace(btrim(split_part(l.location,',',1)),'[[:space:]]+',' ','g')) AS place
      FROM "VendorListing" l
      JOIN verified_suppliers s ON s.org=l."organizationId" AND l."vendorId" IN (s.id,s."userId")
      WHERE l."isActive" AND l."verificationStatus"='VERIFIED' AND l."visibilityScope"='MARKETPLACE_SHARED'
      GROUP BY l.id HAVING count(DISTINCT s.id)=1
    ), listings AS (
      SELECT l.*,r.region FROM public_listings l JOIN requested r ON lower(r.region)=l.place
    ), assets AS (
      -- Resolve ownership before the region filter. An ambiguous canonical
      -- asset cannot be attributed to whichever region happens to be queried.
      SELECT link.kind,link.item,l.org,min(l.place) AS place,min(l.supplier) AS supplier
      FROM public_listings l
      CROSS JOIN LATERAL (VALUES ('HOTEL',l."hotelId"),('CAB',l."cabId")) link(kind,item)
      WHERE link.item IS NOT NULL
      GROUP BY link.kind,link.item,l.org
      HAVING count(DISTINCT l.supplier)=1 AND count(DISTINCT l.place)=1
    ), regional_assets AS (
      SELECT a.*,r.region FROM assets a JOIN requested r ON lower(r.region)=a.place
    ), completed AS (
      SELECT a.region,a.org,a.supplier,coalesce('b:'||h."bookingId",'h:'||r.id) AS outcome,
        r.id AS stay,a.item AS hotel
      FROM regional_assets a JOIN "Hotel" v ON a.kind='HOTEL' AND v.id=a.item AND v."organizationId"=a.org
        AND v."moderationStatus"='VERIFIED' AND v."visibilityScope"='MARKETPLACE_SHARED' AND v."isActive"
        AND lower(regexp_replace(btrim(split_part(v.location,',',1)),'[[:space:]]+',' ','g'))=a.place
      JOIN "HotelReservation" r ON r."hotelId"=v.id AND r."organizationId"=a.org
      LEFT JOIN "RateHold" h ON h."reservationId"=r.id AND h."hotelId"=v.id AND h."supplierOrgId"=a.org
      WHERE (r.status IN ('Checked-Out','Completed') OR r."lifecycleStatus"='COMPLETED')
        AND r.status NOT IN ('Cancelled','Rejected','No Show','Expired')
        AND r."lifecycleStatus" NOT IN ('CANCELLED','EXPIRED','NO_SHOW','HOTEL_DECLINED')
        AND r."confirmationStage" NOT IN ('CANCELLED','EXPIRED','REJECTED_UNAVAILABLE')
      UNION ALL
      SELECT a.region,a.org,a.supplier,coalesce('b:'||r."bookingId",'c:'||r.id),NULL,NULL
      FROM regional_assets a JOIN "Cab" v ON a.kind='CAB' AND v.id=a.item AND v."organizationId"=a.org
        AND v."verificationStatus"='APPROVED' AND v."visibilityScope"='MARKETPLACE_SHARED' AND v."isActive"
      JOIN "CabReservation" r ON r."cabId"=v.id AND r."organizationId"=a.org AND r.status='COMPLETED'
      UNION ALL
      SELECT l.region,l.org,l.supplier,'b:'||b.id,NULL,NULL
      FROM listings l JOIN "RateHold" h ON h."vendorListingId"=l.id AND h."supplierOrgId"=l.org
        AND h."entityType"='LISTING' AND h.status='CONVERTED'
      JOIN "Booking" b ON b.id=h."bookingId" AND b."organizationId"=l.org
        AND b.stage='COMPLETED' AND lower(b.status) IN ('confirmed','completed')
    ), presence AS (
      SELECT region,supplier,id AS listing FROM listings
      UNION ALL
      SELECT r.region,s.id,NULL FROM verified_suppliers s JOIN requested r ON lower(r.region)=s.place
    ), businesses AS (
      SELECT r.region,count(DISTINCT p.supplier)::int AS businesses,count(DISTINCT p.listing)::int AS listings
      FROM requested r LEFT JOIN presence p USING (region) GROUP BY GROUPING SETS ((r.region),())
    ), experiences AS (
      SELECT region,count(DISTINCT outcome)::int AS bookings,count(*) AS services FROM completed
      GROUP BY GROUPING SETS ((region),())
    ), references_used AS (
      SELECT lower(btrim("transactionRef")) AS ref,count(*) AS uses
      FROM "VendorSettlement" WHERE status='COMPLETED' AND "transactionRef" IS NOT NULL
      GROUP BY lower(btrim("transactionRef"))
    ), payouts AS (
      SELECT a.region,a.supplier,a.item,p.id,kc_settlement_members(p."bookingIds") AS members,
        p."netPaid"::numeric * 100 AS paise,
        (p."organizationId" IS NULL OR p."organizationId"=a.org)
        AND p."payoutDate"<=(now() AT TIME ZONE 'UTC')
        AND nullif(btrim(p."transactionRef"),'') IS NOT NULL
        AND refs.uses=1
        AND p."netPaid">0 AND p.amount BETWEEN 0 AND 9999999999.99 AND p."commissionDues">=0
        AND round(p."netPaid"::numeric,2)=p."netPaid"::numeric
        AND round(p.amount::numeric,2)=p.amount::numeric
        AND round(p."commissionDues"::numeric,2)=p."commissionDues"::numeric
        AND p."netPaid"::numeric=p.amount::numeric-p."commissionDues"::numeric AS valid
      FROM regional_assets a JOIN "VendorSettlement" p ON a.kind='HOTEL' AND p."hotelId"=a.item
      LEFT JOIN references_used refs ON refs.ref=lower(btrim(p."transactionRef"))
      WHERE p.status='COMPLETED' AND ${!storefront}
    ), coverage AS (
      SELECT p.region,count(*) AS links,count(DISTINCT c.stay) AS covered
      FROM payouts p LEFT JOIN LATERAL unnest(p.members) m(stay_id) ON true
      LEFT JOIN completed c ON c.stay=m.stay_id AND c.hotel=p.item AND c.region=p.region AND c.supplier=p.supplier
      GROUP BY p.region
    ), earnings AS (
      SELECT p.region,sum(p.paise) AS paise FROM payouts p
      JOIN coverage c ON c.region=p.region AND c.links=c.covered
      JOIN experiences e ON e.region=p.region AND e.services=c.covered
      GROUP BY p.region HAVING bool_and(p.valid IS TRUE) AND count(DISTINCT p.supplier)>=3
    ), regional AS (
      SELECT b.region,b.businesses,b.listings,coalesce(e.bookings,0) AS bookings,p.paise
      FROM businesses b LEFT JOIN experiences e USING (region) LEFT JOIN earnings p USING (region)
      WHERE b.region IS NOT NULL
    )
    SELECT region,businesses AS "verifiedBusinesses",listings AS "activeListings",
      bookings AS "completedExperiences",paise::text AS "paidPaise" FROM regional
    UNION ALL
    SELECT NULL,b.businesses,b.listings,e.bookings,
      (SELECT CASE WHEN bool_and(paise IS NOT NULL) THEN sum(paise)::text END FROM regional)
    FROM businesses b CROSS JOIN experiences e WHERE b.region IS NULL AND e.region IS NULL
  `);
  return communityResponse(names,rows);
}
