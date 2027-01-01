import { Prisma } from '@prisma/client';

type Audience = {
  organizationId:string;
  publicView:boolean;
  supplierIds?:string[];
  hotels?:string[] | null;
};
type History = {
  verified:boolean;
  completed:number;
  eligible:number;
  responseCount:number;
  meanMinutes:number | null;
  latest:Date | null;
};

const minimumHistory = 5;

export function reliabilityMetrics(row:History) {
  return {
    verified:row.verified,
    completedBookings:row.completed,
    fulfilmentPct:row.eligible>=minimumHistory ? Math.round(row.completed*1000/row.eligible)/10 : null,
    avgResponseMinutes:row.responseCount>=minimumHistory && row.meanMinutes!=null &&
      Number.isFinite(row.meanMinutes) && row.meanMinutes>=0 ? Math.round(row.meanMinutes*10)/10 : null,
    updatedAt:row.latest?.toISOString() ?? null,
  };
}

// Actual service outcomes only. A converted listing commitment still needs a
// completed Booking; an approved proposal or a payment is never fulfilment.
export async function reliability(db:Prisma.TransactionClient, scope:Audience) {
  const {organizationId:org, publicView, supplierIds, hotels} = scope;
  const [history] = await db.$queryRaw<History[]>(Prisma.sql`
    WITH suppliers AS (
      SELECT s.id,s."userId",s."reviewedAt"
      FROM "Supplier" s
      WHERE s."organizationId"=${org} AND s."verificationStatus" IN ('VERIFIED','APPROVED')
        ${supplierIds ? Prisma.sql`AND s.id=ANY(${supplierIds}::text[]) AND s."userId"=ANY(${supplierIds}::text[])` : Prisma.empty}
    ), listings AS (
      SELECT l.id,l."hotelId",l."cabId",s.id AS supplier
      FROM "VendorListing" l JOIN suppliers s ON l."vendorId" IN (s.id,s."userId")
      WHERE l."organizationId"=${org}
        ${publicView ? Prisma.sql`AND l."visibilityScope"='MARKETPLACE_SHARED'
          AND l."isActive" AND l."verificationStatus"='VERIFIED'` : Prisma.empty}
        ${hotels ? Prisma.sql`AND l."hotelId"=ANY(${hotels}::text[])` : Prisma.empty}
    ), stays AS (
      SELECT r.id, r."updatedAt", r."respondedAt", r."createdAt",
        coalesce('b:'||h."bookingId",'h:'||r.id) AS key,
        (r.status IN ('Checked-Out','Completed') OR r."lifecycleStatus"='COMPLETED') AND
          r.status NOT IN ('Rejected','Cancelled') AND r."lifecycleStatus" NOT IN ('CANCELLED','NO_SHOW','EXPIRED','HOTEL_DECLINED')
          AND r."confirmationStage" NOT IN ('CANCELLED','REJECTED_UNAVAILABLE','EXPIRED') AS completed,
        r.status='Rejected' AND r."confirmationStage"='REJECTED_UNAVAILABLE' AND r."lifecycleStatus"='HOTEL_DECLINED'
          AND NOT EXISTS (
            SELECT 1 FROM "Booking" b WHERE b.id=h."bookingId" AND b."organizationId"=${org}
              AND (lower(b.status) IN ('cancelled','canceled') OR b.stage='CANCELLED')
          )
          AND NOT EXISTS (
            SELECT 1 FROM "DisruptionImpact" i JOIN "TravelAdvisory" a ON a.id=i."advisoryId"
            WHERE a."isVerified" AND (i."organizationId" IS NULL OR i."organizationId"=${org})
              AND (i."inquiryId"=r."inquiryId" OR i."bookingId"=h."bookingId")
              AND (i."affectedDateFrom" IS NULL OR i."affectedDateFrom"<r."checkOut")
              AND (i."affectedDateTo" IS NULL OR i."affectedDateTo">=r."checkIn")
          )
          AND NOT EXISTS (
            SELECT 1 FROM "SupplierReliabilityExclusion" ex
            WHERE ex."organizationId"=${org}
              AND ex."referenceType"='HOTEL_RESERVATION'
              AND ex."referenceId"=r.id
          ) AS declined
      FROM "HotelReservation" r JOIN "Hotel" a ON a.id=r."hotelId" AND a."organizationId"=${org}
      LEFT JOIN "RateHold" h ON h."reservationId"=r.id AND h."supplierOrgId"=${org} AND h."hotelId"=a.id
      WHERE r."organizationId"=${org} AND r.status NOT IN ('Cancelled','No Show','Expired')
        AND r."lifecycleStatus" NOT IN ('CANCELLED','NO_SHOW','EXPIRED')
        ${publicView ? Prisma.sql`AND a."isActive" AND a."moderationStatus"='VERIFIED'
          AND a."visibilityScope"='MARKETPLACE_SHARED'` : Prisma.empty}
        ${hotels ? Prisma.sql`AND a.id=ANY(${hotels}::text[])` : Prisma.empty}
        ${supplierIds ? Prisma.sql`AND EXISTS (SELECT 1 FROM listings l WHERE l."hotelId"=a.id)
          AND NOT EXISTS (SELECT 1 FROM "VendorListing" other WHERE other."hotelId"=a.id
            AND other."organizationId"=${org} AND other."vendorId"<>ALL(${supplierIds}::text[]))` : Prisma.empty}
    ), outcomes AS (
      SELECT key,completed,"updatedAt" FROM stays WHERE completed OR declined
      UNION ALL
      SELECT coalesce('b:'||r."bookingId",'c:'||r.id), true, r."updatedAt"
      FROM "CabReservation" r JOIN "Cab" a ON a.id=r."cabId" AND a."organizationId"=${org}
      WHERE r."organizationId"=${org} AND r.status='COMPLETED' AND ${!hotels}
        ${publicView ? Prisma.sql`AND a."isActive" AND a."verificationStatus"='APPROVED'
          AND a."visibilityScope"='MARKETPLACE_SHARED'` : Prisma.empty}
        ${supplierIds ? Prisma.sql`AND EXISTS (SELECT 1 FROM listings l WHERE l."cabId"=a.id)
          AND NOT EXISTS (SELECT 1 FROM "VendorListing" other WHERE other."cabId"=a.id
            AND other."organizationId"=${org} AND other."vendorId"<>ALL(${supplierIds}::text[]))` : Prisma.empty}
      UNION ALL
      SELECT 'b:'||b.id,true,b."updatedAt"
      FROM "RateHold" h JOIN "Booking" b ON b.id=h."bookingId" AND b."organizationId"=${org}
      JOIN listings l ON l.id=h."vendorListingId"
      WHERE h."supplierOrgId"=${org} AND h.status='CONVERTED' AND h."entityType"='LISTING'
        AND b.stage='COMPLETED' AND lower(b.status) IN ('completed','confirmed') AND ${!hotels}
    ), bookings AS (
      SELECT key,bool_or(completed) AS completed,max("updatedAt") AS changed FROM outcomes GROUP BY key
    ), responses AS (
      SELECT s.id,s."respondedAt",extract(epoch FROM (s."respondedAt"-sent.requested))/60 AS minutes
      FROM stays s CROSS JOIN LATERAL (
        SELECT max(coalesce(d."lastAttemptAt",d."createdAt")) AS requested
        FROM "EmailDispatchRecord" d
        WHERE d."reservationId"=s.id AND (d."organizationId" IS NULL OR d."organizationId"=${org})
          AND d."emailType" IN ('AVAILABILITY_REQUEST','CONFIRMATION_REQUEST')
          AND d.status IN ('SENT','DELIVERED') AND d.provider NOT IN ('SIMULATION','SYSTEM')
          AND coalesce(d."lastAttemptAt",d."createdAt") BETWEEN s."createdAt" AND s."respondedAt"
      ) sent
      WHERE sent.requested IS NOT NULL AND s."respondedAt"<=(now() AT TIME ZONE 'UTC')
    ), verified AS (
      SELECT s."reviewedAt" FROM suppliers s
      WHERE ${!publicView && !hotels} OR EXISTS (SELECT 1 FROM listings l WHERE l.supplier=s.id)
    )
    SELECT ((SELECT "isMarketplaceVerified" FROM "Organization" WHERE id=${org}) OR EXISTS (SELECT 1 FROM verified)) AS verified,
      count(*) FILTER (WHERE completed)::int AS completed, count(*)::int AS eligible,
      (SELECT count(*)::int FROM responses) AS "responseCount",
      (SELECT avg(minutes)::float8 FROM responses) AS "meanMinutes",
      greatest(max(changed),(SELECT max("respondedAt") FROM responses),(SELECT max("reviewedAt") FROM verified)) AS latest
    FROM bookings
  `);
  return reliabilityMetrics(history);
}
