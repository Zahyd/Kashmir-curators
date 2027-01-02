import { randomUUID } from 'crypto';

type Row = Record<string, any>;

const DEFAULT_TIMESTAMPS = new Set([
  'organization',
  'user',
  'package',
  'hotel',
  'cab',
  'booking',
  'inquiry',
  'leadNote',
  'followUpReminder',
  'cabReservation',
  'blogPost',
  'seasonalCampaign',
  'session',
  'account',
  'verification',
  'siteContent',
  'curator',
  'travelAdvisory',
  'packageReview',
  'hotelReservation',
  'emailDispatchRecord',
  'agencyApplication',
  'driverProfile',
  'notification',
  'roomCategory',
  'hotelRoom',
  'seasonalRate',
  'listingSeasonalRate',
  'recoveryProposal',
  'maintenanceRequest',
  'vendorSettlement',
  'housekeepingTask',
  'winterOpsLog',
  'hotelReview',
  'cabReview',
  'driverReview',
  'vendorListingReview',
  'reviewInvitation',
  'supportTicket',
  'disruptionImpact',
  'bookingProtectionPolicy',
  'vendorListing',
  'wallet',
  'tripSafetyCard',
  'portalAccessKey',
  'employeeAttendance',
  'employeeSession',
  'customerSearchIntent',
  'inquiryDocument',
  'cabDispatchOffer',
  'driverSosAlert',
  'supplier',
  'organizationMembership',
  'inventoryAllotment',
  'rateHold',
  'metaPageBinding',
  'webhookEventLog',
  'homepageCollection',
  'wishlistItem',
  'inquiryQuote',
  'marketplaceEvent',
  'coupon',
  'cart',
  'cartItem',
  'subscription',
  'fxRate',
  'userMfa',
]);

const CREATED_AT_ONLY = new Set([
  'emergencyAllotment',
  'inventoryChange',
  'testimonial',
  'fAQ',
  'leadActivity',
  'whatsAppMessage',
  'media',
  'transactionLedger',
  'inboundEmailLog',
  'aiAgentActionLog',
  'auditLog',
  'walletTransaction',
  'driverPayout',
  'wishlistItem',
  'marketplaceEvent',
  'couponRedemption',
  'invoice',
  'teamInvite',
]);

const MODEL_NAMES = [
  'organization',
  'user',
  'package',
  'hotel',
  'cab',
  'testimonial',
  'fAQ',
  'booking',
  'inquiry',
  'leadActivity',
  'leadNote',
  'followUpReminder',
  'whatsAppMessage',
  'cabReservation',
  'cabDispatchOffer',
  'media',
  'transactionLedger',
  'blogPost',
  'seasonalCampaign',
  'session',
  'account',
  'verification',
  'siteContent',
  'curator',
  'travelAdvisory',
  'packageReview',
  'hotelReservation',
  'emailDispatchRecord',
  'inboundEmailLog',
  'aiAgentActionLog',
  'agentProfile',
  'agencyApplication',
  'driverProfile',
  'organizationMembership',
  'driverPayout',
  'driverSosAlert',
  'supplier',
  'auditLog',
  'notification',
  'roomCategory',
  'hotelRoom',
  'seasonalRate',
  'listingSeasonalRate',
  'recoveryProposal',
  'emergencyAllotment',
  'maintenanceRequest',
  'vendorSettlement',
  'housekeepingTask',
  'winterOpsLog',
  'hotelReview',
  'cabReview',
  'driverReview',
  'vendorListingReview',
  'reviewInvitation',
  'supportTicket',
  'supportMessage',
  'supportAttachment',
  'supplierReliabilityExclusion',
  'supplierConfirmationToken',
  'disruptionImpact',
  'bookingProtectionPolicy',
  'vendorListing',
  'wallet',
  'walletTransaction',
  'tripSafetyCard',
  'portalAccessKey',
  'employeeAttendance',
  'employeeSession',
  'customerSearchIntent',
  'inquiryDocument',
  'inventoryAllotment',
  'inventoryChange',
  'rateHold',
  'metaPageBinding',
  'webhookEventLog',
  'homepageCollection',
  'wishlistItem',
  'inquiryQuote',
  'marketplaceEvent',
  'coupon',
  'couponRedemption',
  'cart',
  'cartItem',
  'invoice',
  'subscription',
  'fxRate',
  'teamInvite',
  'userMfa',
] as const;

type ModelName = (typeof MODEL_NAMES)[number];

function clone<T>(val: T): T {
  if (val === null || val === undefined) return val;
  if (val instanceof Date) return new Date(val.getTime()) as unknown as T;
  if (Buffer.isBuffer(val)) return Buffer.from(val) as unknown as T;
  if (val instanceof Uint8Array) return new Uint8Array(val) as unknown as T;
  if (Array.isArray(val)) return val.map(clone) as unknown as T;
  if (typeof val === 'object') {
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val as Record<string, any>)) {
      out[k] = clone(v);
    }
    return out as T;
  }
  return val;
}

function toComparable(v: any): any {
  if (v instanceof Date) return v.getTime();
  return v;
}

export function createInMemoryPrisma() {
  const db: Record<string, Row[]> = {};
  for (const m of MODEL_NAMES) {
    db[m] = [];
  }

  function resolveRelation(model: ModelName, row: Row, relName: string): any {
    switch (`${model}.${relName}`) {
      case 'user.driverProfile':
        return db.driverProfile.find((d) => d.userId === row.id) || null;
      case 'user.agentProfile':
        return db.agentProfile.find((a) => a.userId === row.id) || null;
      case 'user.supplierProfile':
        return db.supplier.find((s) => s.userId === row.id) || null;
      case 'user.organization':
        return db.organization.find((o) => o.id === row.organizationId) || null;
      case 'user.memberships':
        return db.organizationMembership.filter((m) => m.userId === row.id);
      case 'organizationMembership.user':
        return db.user.find((u) => u.id === row.userId) || null;
      case 'organizationMembership.organization':
        return db.organization.find((o) => o.id === row.organizationId) || null;
      case 'session.user':
        return db.user.find((u) => u.id === row.userId) || null;
      case 'driverProfile.user':
        return db.user.find((u) => u.id === row.userId) || null;
      case 'driverProfile.cabs':
        return db.cab.filter((c) => c.driverProfileId === row.id);
      case 'driverProfile.reservations':
        return db.cabReservation.filter((cr) => cr.driverProfileId === row.id);
      case 'driverProfile.dispatchOffers':
        return db.cabDispatchOffer.filter((o) => o.driverProfileId === row.id);
      case 'driverProfile.payouts':
        return db.driverPayout.filter((p) => p.driverProfileId === row.id);
      case 'driverProfile.sosAlerts':
        return db.driverSosAlert.filter((s) => s.driverProfileId === row.id);
      case 'cab.driverProfile':
        return row.driverProfileId ? db.driverProfile.find((d) => d.id === row.driverProfileId) || null : null;
      case 'cab.reservations':
        return db.cabReservation.filter((cr) => cr.cabId === row.id);
      case 'cab.dispatchOffers':
        return db.cabDispatchOffer.filter((o) => o.cabId === row.id);
      case 'booking.user':
        return db.user.find((u) => u.id === row.userId) || null;
      case 'cart.items':
        return db.cartItem.filter((i) => i.cartId === row.id);
      case 'cartItem.cart':
        return db.cart.find((c) => c.id === row.cartId) || null;
      case 'coupon.redemptions':
        return db.couponRedemption.filter((r) => r.couponId === row.id);
      case 'invoice.booking':
        return row.bookingId ? db.booking.find((b) => b.id === row.bookingId) || null : null;
      case 'recoveryProposal.hold':
        return db.rateHold.find(h=>h.id===row.holdId) ?? null;
      case 'disruptionImpact.advisory':
        return db.travelAdvisory.find(a=>a.id===row.advisoryId) ?? null;
      case 'hotel.roomCategories':
        return db.roomCategory.filter((c) => c.hotelId === row.id);
      case 'hotel.rooms':
        return db.hotelRoom.filter((r) => r.hotelId === row.id);
      case 'hotel.reservations':
        return db.hotelReservation.filter((hr) => hr.hotelId === row.id);
      case 'hotel.settlements':
        return db.vendorSettlement.filter((vs) => vs.hotelId === row.id);
      case 'hotel.housekeepingTasks':
        return db.housekeepingTask.filter((t) => t.hotelId === row.id);
      case 'hotel.maintenance':
        return db.maintenanceRequest.filter((m) => m.hotelId === row.id);
      case 'hotel.winterOpsLogs':
        return db.winterOpsLog.filter((w) => w.hotelId === row.id);
      case 'hotel.reviews':
        return db.hotelReview.filter((r) => r.hotelId === row.id);
      case 'roomCategory.hotel':
        return db.hotel.find((h) => h.id === row.hotelId) || null;
      case 'roomCategory.rooms':
        return db.hotelRoom.filter((r) => r.categoryId === row.id);
      case 'roomCategory.seasonalRates':
        return db.seasonalRate.filter((s) => s.categoryId === row.id);
      case 'hotelRoom.category':
        return db.roomCategory.find((c) => c.id === row.categoryId) || null;
      case 'hotelRoom.hotel':
        return db.hotel.find((h) => h.id === row.hotelId) || null;
      case 'hotelRoom.housekeepingTasks':
        return db.housekeepingTask.filter((t) => t.roomId === row.id);
      case 'hotelRoom.maintenanceTasks':
        return db.maintenanceRequest.filter((m) => m.roomId === row.id);
      case 'seasonalRate.category':
        return db.roomCategory.find((c) => c.id === row.categoryId) || null;
      case 'vendorSettlement.hotel':
        return db.hotel.find((h) => h.id === row.hotelId) || null;
      case 'housekeepingTask.hotel':
        return db.hotel.find((h) => h.id === row.hotelId) || null;
      case 'housekeepingTask.room':
        return db.hotelRoom.find((r) => r.id === row.roomId) || null;
      case 'maintenanceRequest.hotel':
        return db.hotel.find((h) => h.id === row.hotelId) || null;
      case 'maintenanceRequest.room':
        return row.roomId ? db.hotelRoom.find((r) => r.id === row.roomId) || null : null;
      case 'winterOpsLog.hotel':
        return db.hotel.find((h) => h.id === row.hotelId) || null;
      case 'hotelReview.hotel':
        return db.hotel.find((h) => h.id === row.hotelId) || null;
      case 'hotelReview.reservation':
        return row.reservationId ? db.hotelReservation.find((r) => r.id === row.reservationId) || null : null;
      case 'cabReview.cab':
        return db.cab.find((c) => c.id === row.cabId) || null;
      case 'cabReview.cabReservation':
        return row.cabReservationId ? db.cabReservation.find((r) => r.id === row.cabReservationId) || null : null;
      case 'driverReview.driverProfile':
        return db.driverProfile.find((d) => d.id === row.driverProfileId) || null;
      case 'driverReview.cabReservation':
        return row.cabReservationId ? db.cabReservation.find((r) => r.id === row.cabReservationId) || null : null;
      case 'vendorListingReview.vendorListing':
        return db.vendorListing.find((v) => v.id === row.vendorListingId) || null;
      case 'supportTicket.messages':
        return db.supportMessage.filter((m) => m.ticketId === row.id);
      case 'supportMessage.ticket':
        return db.supportTicket.find((t) => t.id === row.ticketId) || null;
      case 'supportAttachment.message':
        return db.supportMessage.find((m) => m.id === row.messageId) || null;
      case 'hotelReservation.hotel':
        return db.hotel.find((h) => h.id === row.hotelId) || null;
      case 'hotelReservation.inquiry':
        return row.inquiryId ? db.inquiry.find((i) => i.id === row.inquiryId) || null : null;
      case 'hotelReservation.emailDispatches':
        return db.emailDispatchRecord.filter((e) => e.reservationId === row.id);
      case 'emailDispatchRecord.reservation':
      case 'aiAgentActionLog.reservation':
      case 'inboundEmailLog.reservation':
        return db.hotelReservation.find((r) => r.id === row.reservationId) || null;
      case 'cabReservation.inquiry':
        return row.inquiryId ? db.inquiry.find((i) => i.id === row.inquiryId) || null : null;
      case 'cabReservation.user':
        return row.userId ? db.user.find((u) => u.id === row.userId) || null : null;
      case 'cabReservation.cab':
        return row.cabId ? db.cab.find((c) => c.id === row.cabId) || null : null;
      case 'cabReservation.driverProfile':
        return row.driverProfileId ? db.driverProfile.find((d) => d.id === row.driverProfileId) || null : null;
      case 'cabReservation.offers':
        return db.cabDispatchOffer.filter((o) => o.reservationId === row.id);
      case 'cabDispatchOffer.reservation':
        return db.cabReservation.find((r) => r.id === row.reservationId) || null;
      case 'cabDispatchOffer.driverProfile':
        return db.driverProfile.find((d) => d.id === row.driverProfileId) || null;
      case 'cabDispatchOffer.cab':
        return db.cab.find((c) => c.id === row.cabId) || null;
      case 'driverPayout.driverProfile':
        return db.driverProfile.find((d) => d.id === row.driverProfileId) || null;
      case 'driverSosAlert.driverProfile':
        return row.driverProfileId ? db.driverProfile.find((d) => d.id === row.driverProfileId) || null : null;
      case 'inquiry.user':
        return row.userId ? db.user.find((u) => u.id === row.userId) || null : null;
      case 'inquiry.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      case 'inquiry.activities':
        return db.leadActivity.filter((a) => a.inquiryId === row.id);
      case 'leadActivity.inquiry':
        return row.inquiryId ? db.inquiry.find((i) => i.id === row.inquiryId) || null : null;
      case 'inquiryDocument.inquiry':
        return row.inquiryId ? db.inquiry.find((i) => i.id === row.inquiryId) || null : null;
      case 'inquiry.documents':
        return db.inquiryDocument.filter((d) => d.inquiryId === row.id);
      case 'inquiry.internalNotes':
        return db.leadNote.filter((n) => n.inquiryId === row.id);
      case 'inquiry.reminders':
        return db.followUpReminder.filter((r) => r.inquiryId === row.id);
      case 'inquiry.whatsappMessages':
        return db.whatsAppMessage.filter((w) => w.inquiryId === row.id);
      case 'inquiry.hotelReservations':
        return db.hotelReservation.filter((hr) => hr.inquiryId === row.id);
      case 'inquiry.cabReservations':
        return db.cabReservation.filter((cr) => cr.inquiryId === row.id);
      case 'followUpReminder.inquiry':
        return db.inquiry.find((i) => i.id === row.inquiryId) || null;
      case 'customerSearchIntent.inquiry':
        return row.inquiryId ? db.inquiry.find((i) => i.id === row.inquiryId) || null : null;
      case 'organization.users':
        return db.user.filter((u) => u.organizationId === row.id);
      case 'organization.memberships':
        return db.organizationMembership.filter((m) => m.organizationId === row.id);
      case 'organization.portalAccessKeys':
        return db.portalAccessKey.filter((k) => k.organizationId === row.id);
      case 'organization.hotels':
        return db.hotel.filter((h) => h.organizationId === row.id);
      case 'organization.cabs':
        return db.cab.filter((c) => c.organizationId === row.id);
      case 'organization.inquiries':
        return db.inquiry.filter((i) => i.organizationId === row.id);
      case 'organization.bookings':
        return db.booking.filter((b) => b.organizationId === row.id);
      case 'organization.hotelReservations':
        return db.hotelReservation.filter((hr) => hr.organizationId === row.id);
      case 'organization.packages':
        return db.package.filter((p) => p.organizationId === row.id);
      case 'vendorListing.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      case 'vendorListing.hotel':
        return row.hotelId ? db.hotel.find((h) => h.id === row.hotelId) || null : null;
      case 'vendorListing.cab':
        return row.cabId ? db.cab.find((c) => c.id === row.cabId) || null : null;
      case 'vendorListing.package':
        return row.packageId ? db.package.find((p) => p.id === row.packageId) || null : null;
      case 'package.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      case 'inventoryAllotment.hotel':
        return row.hotelId ? db.hotel.find((h) => h.id === row.hotelId) || null : null;
      case 'inventoryAllotment.cab':
        return row.cabId ? db.cab.find((c) => c.id === row.cabId) || null : null;
      case 'inventoryAllotment.package':
        return row.packageId ? db.package.find((p) => p.id === row.packageId) || null : null;
      case 'rateHold.hotel':
        return row.hotelId ? db.hotel.find((h) => h.id === row.hotelId) || null : null;
      case 'rateHold.cab':
        return row.cabId ? db.cab.find((c) => c.id === row.cabId) || null : null;
      case 'rateHold.package':
        return row.packageId ? db.package.find((p) => p.id === row.packageId) || null : null;
      case 'metaPageBinding.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      case 'webhookEventLog.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      case 'siteContent.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      case 'hotel.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      case 'cab.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      case 'inquiry.quotes':
        return db.inquiryQuote.filter((q) => q.inquiryId === row.id);
      case 'inquiryQuote.inquiry':
        return db.inquiry.find((i) => i.id === row.inquiryId) || null;
      case 'inquiryQuote.organization':
        return db.organization.find((o) => o.id === row.organizationId) || null;
      case 'wishlistItem.user':
        return db.user.find((u) => u.id === row.userId) || null;
      case 'wishlistItem.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      case 'homepageCollection.organization':
        return row.organizationId ? db.organization.find((o) => o.id === row.organizationId) || null : null;
      default:
        return null;
    }
  }

  function matchesWhere(model: ModelName, row: Row, where?: Row): boolean {
    if (!where) return true;
    for (const [key, cond] of Object.entries(where)) {
      if (cond === undefined) continue;
      if (key === 'OR') {
        if (Array.isArray(cond) && cond.length > 0 && !cond.some((sub) => matchesWhere(model, row, sub))) {
          return false;
        }
        continue;
      }
      if (key === 'AND') {
        if (Array.isArray(cond) && !cond.every((sub) => matchesWhere(model, row, sub))) {
          return false;
        }
        continue;
      }
      if (key === 'NOT') {
        const list = Array.isArray(cond) ? cond : [cond];
        if (list.some((sub) => matchesWhere(model, row, sub))) {
          return false;
        }
        continue;
      }

      // Compound unique keys like employeeCode_date / reservationId_driverProfileId
      if (key === 'employeeCode_date' && cond && typeof cond === 'object') {
        if (row.employeeCode !== cond.employeeCode || row.date !== cond.date) return false;
        continue;
      }
      if (key === 'userId_organizationId' && cond && typeof cond === 'object') {
        if (row.userId !== cond.userId || row.organizationId !== cond.organizationId) return false;
        continue;
      }
      if (key === 'reservationId_driverProfileId' && cond && typeof cond === 'object') {
        if (
          row.reservationId !== cond.reservationId ||
          row.driverProfileId !== cond.driverProfileId
        ) {
          return false;
        }
        continue;
      }
      if (key === 'resourceKey_allotmentDate' && cond && typeof cond === 'object') {
        if (
          row.resourceKey !== cond.resourceKey ||
          toComparable(row.allotmentDate) !== toComparable(cond.allotmentDate)
        ) {
          return false;
        }
        continue;
      }
      if (key === 'organizationId_sectionKey' && cond && typeof cond === 'object') {
        if (
          row.organizationId !== cond.organizationId ||
          row.sectionKey !== cond.sectionKey
        ) {
          return false;
        }
        continue;
      }
      if (key === 'provider_externalEventId' && cond && typeof cond === 'object') {
        if (
          row.provider !== cond.provider ||
          row.externalEventId !== cond.externalEventId
        ) {
          return false;
        }
        continue;
      }
      if (key === 'userId_itemType_itemId' && cond && typeof cond === 'object') {
        if (
          row.userId !== cond.userId ||
          row.itemType !== cond.itemType ||
          row.itemId !== cond.itemId
        ) {
          return false;
        }
        continue;
      }

      const val = row[key];

      // Relation filter (e.g. seasonalRate where { category: { hotel: { organizationId } } })
      const RELATION_MODEL_MAP: Record<string, ModelName> = {
        category: 'roomCategory',
        hotel: 'hotel',
        inquiry: 'inquiry',
        driverProfile: 'driverProfile',
        reservation: inferRelationModel(model, 'reservation'),
        room: 'hotelRoom',
        user: 'user',
        organization: 'organization',
      };
      if (
        val === undefined &&
        key in RELATION_MODEL_MAP &&
        cond &&
        typeof cond === 'object' &&
        !(cond instanceof Date) &&
        !Array.isArray(cond)
      ) {
        const rel = resolveRelation(model, row, key);
        if (!rel || Array.isArray(rel)) return false;
        const subCond = 'is' in cond ? cond.is : cond;
        if (!subCond) return false;
        if (!matchesWhere(RELATION_MODEL_MAP[key], rel, subCond)) return false;
        continue;
      }

      if (cond === null) {
        if (val !== null && val !== undefined) return false;
        continue;
      }

      if (typeof cond === 'object' && !(cond instanceof Date)) {
        const insensitive = cond.mode === 'insensitive';
        if ('equals' in cond) {
          if (insensitive && typeof val === 'string' && typeof cond.equals === 'string') {
            if (val.toLowerCase() !== cond.equals.toLowerCase()) return false;
          } else if (toComparable(val) !== toComparable(cond.equals)) {
            return false;
          }
        }
        if ('not' in cond) {
          if (cond.not === null) {
            if (val === null || val === undefined) return false;
          } else if (toComparable(val) === toComparable(cond.not)) {
            return false;
          }
        }
        if ('in' in cond) {
          if (!Array.isArray(cond.in) || !cond.in.some((item: any) => toComparable(item) === toComparable(val))) return false;
        }
        if ('notIn' in cond) {
          if (Array.isArray(cond.notIn) && cond.notIn.some((item: any) => toComparable(item) === toComparable(val))) return false;
        }
        if ('contains' in cond) {
          if (typeof val !== 'string') return false;
          const needle = String(cond.contains);
          if (insensitive) {
            if (!val.toLowerCase().includes(needle.toLowerCase())) return false;
          } else if (!val.includes(needle)) {
            return false;
          }
        }
        if ('startsWith' in cond) {
          if (typeof val !== 'string') return false;
          const needle = String(cond.startsWith);
          if (insensitive) {
            if (!val.toLowerCase().startsWith(needle.toLowerCase())) return false;
          } else if (!val.startsWith(needle)) {
            return false;
          }
        }
        if ('gt' in cond) {
          if (val === null || val === undefined || toComparable(val) <= toComparable(cond.gt)) return false;
        }
        if ('gte' in cond) {
          if (val === null || val === undefined || toComparable(val) < toComparable(cond.gte)) return false;
        }
        if ('lt' in cond) {
          if (val === null || val === undefined || toComparable(val) >= toComparable(cond.lt)) return false;
        }
        if ('lte' in cond) {
          if (val === null || val === undefined || toComparable(val) > toComparable(cond.lte)) return false;
        }
        continue;
      }

      if (toComparable(val) !== toComparable(cond)) return false;
    }
    return true;
  }

  function applyOrderBy(rows: Row[], orderBy?: Row | Row[]): Row[] {
    if (!orderBy) return rows;
    const specs = Array.isArray(orderBy) ? orderBy : [orderBy];
    return [...rows].sort((a, b) => {
      for (const spec of specs) {
        for (const [field, dir] of Object.entries(spec)) {
          const av = toComparable(a[field]);
          const bv = toComparable(b[field]);
          if (av === bv) continue;
          if (av === undefined || av === null) return dir === 'asc' ? -1 : 1;
          if (bv === undefined || bv === null) return dir === 'asc' ? 1 : -1;
          return dir === 'asc' ? (av < bv ? -1 : 1) : av > bv ? -1 : 1;
        }
      }
      return 0;
    });
  }

  function inferRelationModel(parentModel: ModelName, relName: string): ModelName {
    switch (relName) {
      case 'driverProfile':
        return 'driverProfile';
      case 'agentProfile':
        return 'agentProfile';
      case 'supplierProfile':
        return 'supplier';
      case 'organization':
        return 'organization';
      case 'user':
        return 'user';
      case 'cab':
      case 'cabs':
        return 'cab';
      case 'reservation':
        return parentModel === 'cabDispatchOffer' ? 'cabReservation' : 'hotelReservation';
      case 'cabReservations':
        return 'cabReservation';
      case 'reservations':
        return parentModel === 'hotel' ? 'hotelReservation' : 'cabReservation';
      case 'dispatchOffers':
      case 'offers':
        return 'cabDispatchOffer';
      case 'payouts':
        return 'driverPayout';
      case 'sosAlerts':
        return 'driverSosAlert';
      case 'booking':
      case 'bookings':
        return 'booking';
      case 'category':
      case 'roomCategories':
        return 'roomCategory';
      case 'room':
      case 'rooms':
        return 'hotelRoom';
      case 'seasonalRates':
        return 'seasonalRate';
      case 'settlements':
        return 'vendorSettlement';
      case 'housekeeping':
      case 'housekeepingTasks':
        return 'housekeepingTask';
      case 'maintenance':
      case 'maintenanceTasks':
        return 'maintenanceRequest';
      case 'winterLogs':
      case 'winterOpsLogs':
        return 'winterOpsLog';
      case 'reviews':
        return 'hotelReview';
      case 'hotel':
      case 'hotels':
        return 'hotel';
      case 'hotelReservation':
      case 'hotelReservations':
        return 'hotelReservation';
      case 'inquiry':
      case 'inquiries':
        return 'inquiry';
      case 'activities':
        return 'leadActivity';
      case 'documents':
        return 'inquiryDocument';
      case 'internalNotes':
        return 'leadNote';
      case 'reminders':
        return 'followUpReminder';
      case 'whatsappMessages':
        return 'whatsAppMessage';
      case 'emailDispatches':
        return 'emailDispatchRecord';
      case 'memberships':
        return 'organizationMembership';
      case 'users':
        return 'user';
      default:
        return parentModel;
    }
  }

  function applyProjection(model: ModelName, row: Row, args?: { include?: Row; select?: Row }): Row {
    const base = clone(row);
    const include = args?.include;
    const select = args?.select;

    if (select) {
      const out: Row = {};
      for (const [field, spec] of Object.entries(select)) {
        if (!spec) continue;
        if (field === '_count' && typeof spec === 'object' && spec.select) {
          out._count = computeCount(model, row, spec.select);
        } else if (field in base) {
          out[field] = base[field];
        } else {
          const rel = resolveRelation(model, row, field);
          out[field] = projectRelation(rel, spec, inferRelationModel(model, field));
        }
      }
      return out;
    }

    if (include) {
      for (const [relName, spec] of Object.entries(include)) {
        if (!spec) continue;
        if (relName === '_count' && typeof spec === 'object' && spec.select) {
          base._count = computeCount(model, row, spec.select);
        } else {
          const rel = resolveRelation(model, row, relName);
          base[relName] = projectRelation(rel, spec, inferRelationModel(model, relName));
        }
      }
    }

    return base;
  }

  function projectRelation(rel: any, spec: any, targetModel: ModelName): any {
    if (rel === null || rel === undefined) return rel;
    if (spec === true) return clone(rel);
    if (Array.isArray(rel)) {
      let list = [...rel];
      if (spec.where) {
        // Basic relation filter support
        list = list.filter((item) => matchesWhere(targetModel, item, spec.where));
      }
      if (spec.orderBy) list = applyOrderBy(list, spec.orderBy);
      if (spec.take !== undefined) list = list.slice(0, spec.take);
      return list.map((item) => (spec.select || spec.include ? applyProjection(targetModel, item, spec) : clone(item)));
    }
    if (spec.select || spec.include) {
      return applyProjection(targetModel, rel, spec);
    }
    return clone(rel);
  }

  function computeCount(model: ModelName, row: Row, countSelect: Row): Row {
    const counts: Row = {};
    for (const [relName, spec] of Object.entries(countSelect)) {
      if (!spec) continue;
      const items = resolveRelation(model, row, relName);
      if (!Array.isArray(items)) {
        counts[relName] = 0;
      } else if (typeof spec === 'object' && spec.where) {
        const relModel = inferRelationModel(model, relName);
        counts[relName] = items.filter((item) => matchesWhere(relModel, item, spec.where)).length;
      } else {
        counts[relName] = items.length;
      }
    }
    return counts;
  }

  function applyDefaultsAndCreate(model: ModelName, data: Row): Row {
    const now = new Date();
    const record: Row = {
      id: data.id || randomUUID(),
    };

    // Handle nested creates (e.g. user with driverProfile: { create: {...} })
    const nestedAfter: Array<() => void> = [];

    for (const [k, v] of Object.entries(data)) {
      if (v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && 'create' in v) {
        if (model === 'user' && k === 'driverProfile') {
          nestedAfter.push(() => {
            applyDefaultsAndCreate('driverProfile', { ...v.create, userId: record.id });
          });
        }
        continue;
      }
      record[k] = v;
    }

    if (DEFAULT_TIMESTAMPS.has(model)) {
      record.createdAt = record.createdAt || now;
      record.updatedAt = record.updatedAt || now;
    } else if (CREATED_AT_ONLY.has(model)) {
      record.createdAt = record.createdAt || now;
    }

    // Model-specific defaults matching schema.prisma
    if (model === 'user') {
      record.role = record.role ?? 'user';
      record.isOnline = record.isOnline ?? false;
      record.leadCapacity = record.leadCapacity ?? 5;
      record.emailVerified = record.emailVerified ?? false;
      record.sessionVersion = record.sessionVersion ?? 0;
    } else if (model === 'organization') {
      record.type = record.type ?? 'AGENCY';
      record.status = record.status ?? 'ACTIVE';
      record.tier = record.tier ?? 'STARTER';
      record.platformCommissionBps = record.platformCommissionBps ?? 1000;
      record.isMarketplaceVerified = record.isMarketplaceVerified ?? false;
    } else if (model === 'organizationMembership') {
      record.role = record.role ?? 'member';
      record.status = record.status ?? 'ACTIVE';
      record.isDefault = record.isDefault ?? false;
    } else if (model === 'package') {
      record.isActive = record.isActive ?? true;
      record.isFeatured = record.isFeatured ?? false;
      record.category = record.category ?? 'Holiday Packages';
      record.visibilityScope = record.visibilityScope ?? 'MARKETPLACE_SHARED';
      record.moderationStatus = record.moderationStatus ?? 'VERIFIED';
      record.taxRatePct = record.taxRatePct ?? 5.0;
      record.rating = record.rating ?? 0;
      record.reviewCount = record.reviewCount ?? 0;
    } else if (model === 'hotel') {
      record.isActive = record.isActive ?? true;
      record.rating = record.rating ?? 0;
      record.reviewCount = record.reviewCount ?? 0;
      record.visibilityScope = record.visibilityScope ?? 'MARKETPLACE_SHARED';
      record.moderationStatus = record.moderationStatus ?? 'VERIFIED';
    } else if (model === 'cab') {
      record.isActive = record.isActive ?? true;
      record.visibilityScope = record.visibilityScope ?? 'MARKETPLACE_SHARED';
      record.rating = record.rating ?? 0;
      record.reviewCount = record.reviewCount ?? 0;
      record.luggageCapacity = record.luggageCapacity ?? 4;
      record.snowChains = record.snowChains ?? true;
      record.fourWheelDrive = record.fourWheelDrive ?? false;
      record.skiRack = record.skiRack ?? false;
      record.multiDayAvailable = record.multiDayAvailable ?? true;
      record.ownership = record.ownership ?? 'COMPANY';
      record.verificationStatus = record.verificationStatus ?? 'APPROVED';
      record.unionVerified = record.unionVerified ?? false;
      record.rcVerified = record.rcVerified ?? false;
      record.permitVerified = record.permitVerified ?? false;
      record.insuranceValid = record.insuranceValid ?? true;
    } else if (model === 'driverProfile') {
      record.status = record.status ?? 'AVAILABLE';
      record.approvalStatus = record.approvalStatus ?? 'APPROVED';
      record.rating = record.rating ?? 4.8;
      record.tripsCompleted = record.tripsCompleted ?? 0;
      record.earnings = record.earnings ?? 0;
      record.availableBalance = record.availableBalance ?? 0;
      record.acceptanceRate = record.acceptanceRate ?? 96;
      record.offersReceived = record.offersReceived ?? 0;
      record.offersAccepted = record.offersAccepted ?? 0;
      record.onlineMinutesToday = record.onlineMinutesToday ?? 0;
      record.attendance = record.attendance ?? 'Present';
      record.licenseExpiry = record.licenseExpiry ?? '2027-12-31';
      record.policeVerification = record.policeVerification ?? 'Verified';
      record.aadhaar = record.aadhaar ?? '0000-0000-0000';
      record.experience = record.experience ?? 3;
      record.languages = record.languages ?? 'English, Kashmiri, Urdu';
      record.emergencyContact = record.emergencyContact ?? '+919876543219';
      record.upiId = record.upiId ?? 'kashmir.driver@okaxis';
    } else if (model === 'cabDispatchOffer') {
      record.driverRating = record.driverRating ?? 4.8;
      record.driverTrips = record.driverTrips ?? 0;
      record.capacity = record.capacity ?? 6;
      record.luggageCapacity = record.luggageCapacity ?? 4;
      record.snowChains = record.snowChains ?? true;
      record.fourWheelDrive = record.fourWheelDrive ?? false;
      record.unionVerified = record.unionVerified ?? true;
      record.status = record.status ?? 'OFFERED';
      record.etaMinutes = record.etaMinutes ?? 12;
    } else if (model === 'driverPayout') {
      record.status = record.status ?? 'PROCESSED_INSTANT_SETTLEMENT';
      record.processedAt = record.processedAt ?? now;
    } else if (model === 'driverSosAlert') {
      record.location = record.location ?? 'Srinagar–Gulmarg Corridor';
      record.incidentType = record.incidentType ?? 'SOS Alert Triggered';
      record.severity = record.severity ?? 'CRITICAL';
      record.status = record.status ?? 'ACTIVE';
    } else if (model === 'booking') {
      record.status = record.status ?? 'pending';
      record.stage = record.stage ?? 'DRAFT';
    } else if (model === 'inquiry') {
      record.status = record.status ?? 'New';
      record.leadStage = record.leadStage ?? 'NEW_LEAD';
      record.netPrice = record.netPrice ?? 0;
      record.agentMarkup = record.agentMarkup ?? 0;
      record.leadScore = record.leadScore ?? 0;
      record.adultsCount = record.adultsCount ?? 2;
      record.childrenCount = record.childrenCount ?? 0;
      record.profileCompleteness = record.profileCompleteness ?? 25;
    } else if (model === 'hotelReservation') {
      record.roomsCount = record.roomsCount ?? 1;
      record.status = record.status ?? 'Pending';
      record.confirmationStage = record.confirmationStage ?? 'PENDING_RESPONSE';
      record.paymentStatus = record.paymentStatus ?? 'Unpaid';
      record.lifecycleStatus = record.lifecycleStatus ?? 'NEW';
      record.adults = record.adults ?? 2;
      record.children = record.children ?? 0;
      record.guestVoucherDispatched = record.guestVoucherDispatched ?? false;
      record.contractRate = record.contractRate ?? 0;
      record.commissionRate = record.commissionRate ?? 0;
      record.totalAmount = record.totalAmount ?? 0;
      record.profitMargin = record.profitMargin ?? 0;
      record.hotelDues = record.hotelDues ?? 0;
    } else if (model === 'portalAccessKey') {
      record.status = record.status ?? 'ACTIVE';
      record.usageCount = record.usageCount ?? 0;
      if (record.accessKey && !record.accessKeyHash) {
        const { hashPortalAccessKey } = require('../../src/lib/portalKeyUtils');
        record.accessKeyHash = hashPortalAccessKey(record.accessKey);
      }
    } else if (model === 'vendorSettlement') {
      record.status = record.status ?? 'PENDING';
      record.commissionDues = record.commissionDues ?? 0;
      record.netPaid = record.netPaid ?? 0;
    } else if (model === 'seasonalRate') {
      record.multiplier = record.multiplier ?? 1.0;
    } else if (model === 'listingSeasonalRate') {
      record.isActive = record.isActive ?? true;
    } else if (model === 'recoveryProposal') {
      record.status ??= 'PROPOSED';
      record.holdId ??= null;
      record.approvedAt ??= null;
      record.approvedById ??= null;
      record.supplierConfirmedAt ??= null;
      record.supplierConfirmedById ??= null;
      record.recoveredAt ??= null;
      record.recoveredById ??= null;
      record.recoveredReservationId ??= null;
      record.expiredAt ??= null;
      record.expiredReason ??= null;
      record.originalPricePaise ??= null;
      record.priceDeltaPaise ??= null;
      record.auditHistory ??= [];
      record.termsVersion ??= 1;
      record.slotStart ??= null;
    } else if (model === 'hotelReview' || model === 'packageReview' || model === 'cabReview' || model === 'driverReview' || model === 'vendorListingReview') {
      record.helpful = record.helpful ?? 0;
      record.moderationStatus = record.moderationStatus ?? 'PENDING';
      record.moderationHistory = record.moderationHistory ?? [];
      record.verifiedBooking = record.verifiedBooking ?? false;
      if (model === 'packageReview') {
        record.date = record.date ?? now;
        record.isVerified = record.isVerified ?? false;
      }
      if (model === 'hotelReview') {
        record.sentiment = record.sentiment ?? 'POSITIVE';
      }
    } else if (model === 'reviewInvitation') {
      record.emailSent = record.emailSent ?? false;
      record.invitedAt = record.invitedAt ?? now;
    } else if (model === 'supportTicket') {
      record.priority = record.priority ?? 'MEDIUM';
      record.status = record.status ?? 'OPEN';
      record.reopenedCount = record.reopenedCount ?? 0;
      record.resolutionHistory = record.resolutionHistory ?? [];
      record.createdAt = record.createdAt ?? now;
      record.updatedAt = record.updatedAt ?? now;
    } else if (model === 'supportMessage') {
      record.isInternal = record.isInternal ?? false;
      record.attachments = record.attachments ?? [];
      record.createdAt = record.createdAt ?? now;
    } else if (model === 'supportAttachment' || model === 'supplierReliabilityExclusion') {
      record.createdAt = record.createdAt ?? now;
    } else if (model === 'housekeepingTask') {
      record.taskType = record.taskType ?? 'TURNOVER';
      record.status = record.status ?? 'DIRTY';
      record.priority = record.priority ?? 'NORMAL';
      record.linenChanged = record.linenChanged ?? true;
    } else if (model === 'maintenanceRequest') {
      record.priority = record.priority ?? 'MEDIUM';
      record.status = record.status ?? 'PENDING';
      record.cost = record.cost ?? 0;
    } else if (model === 'winterOpsLog') {
      record.bukhariStatus = record.bukhariStatus ?? 'OPERATIONAL';
      record.firewoodStockDays = record.firewoodStockDays ?? 7;
      record.generatorStatus = record.generatorStatus ?? 'STANDBY';
      record.generatorFuelPct = record.generatorFuelPct ?? 85;
      record.generatorRuntimeHrs = record.generatorRuntimeHrs ?? 0;
      record.gridPowerStatus = record.gridPowerStatus ?? 'LIVE';
      record.boilerHotWater = record.boilerHotWater ?? 'ACTIVE';
      record.snowRoadClearance = record.snowRoadClearance ?? 'CLEAR';
      record.shikaraGhatStatus = record.shikaraGhatStatus ?? 'OPEN';
    } else if (model === 'hotelRoom') {
      record.status = record.status ?? 'AVAILABLE';
      record.operationalStatus = record.operationalStatus ?? 'AVAILABLE_CLEAN';
      record.housekeeping = record.housekeeping ?? 'CLEAN';
      record.bukhariActive = record.bukhariActive ?? false;
      record.electricWarmerActive = record.electricWarmerActive ?? false;
    } else if (model === 'followUpReminder') {
      record.priority = record.priority ?? 'MEDIUM';
      record.status = record.status ?? 'PENDING';
    } else if (model === 'supplier') {
      record.location = record.location ?? 'Srinagar';
      record.verificationStatus = record.verificationStatus ?? 'PENDING';
    } else if (model === 'vendorListing') {
      record.inventoryCount = record.inventoryCount ?? 1;
      record.verificationStatus = record.verificationStatus ?? 'PENDING';
      record.visibilityScope = record.visibilityScope ?? 'MARKETPLACE_SHARED';
      record.rating = record.rating ?? 5.0;
      record.reviewCount = record.reviewCount ?? 0;
      record.isActive = record.isActive ?? true;
    } else if (model === 'inventoryAllotment') {
      record.totalUnits = record.totalUnits ?? 1;
      record.bookedUnits = record.bookedUnits ?? 0;
      record.heldUnits = record.heldUnits ?? 0;
      record.isBlocked = record.isBlocked ?? false;
    } else if (model === 'rateHold') {
      record.quantityHeld = record.quantityHeld ?? 1;
      record.status = record.status ?? 'ACTIVE';
    } else if (model === 'metaPageBinding') {
      record.defaultPipelineStage = record.defaultPipelineStage ?? 'QUOTE_SENT';
      record.routingStrategy = record.routingStrategy ?? 'ROUND_ROBIN';
      record.defaultPriceMarginPct = record.defaultPriceMarginPct ?? 18.0;
      record.isActive = record.isActive ?? true;
    } else if (model === 'webhookEventLog') {
      record.status = record.status ?? 'RECEIVED';
      record.attempts = record.attempts ?? 1;
    } else if (model === 'siteContent') {
      record.organizationId = record.organizationId ?? 'kc-primary-dmc';
    } else if (model === 'homepageCollection') {
      record.sectionType = record.sectionType ?? 'FEATURED_PRODUCTS';
      record.visibilityRule = record.visibilityRule ?? 'ALL';
      record.sortOrder = record.sortOrder ?? 0;
      record.isActive = record.isActive ?? true;
      record.configJson = record.configJson ?? {};
    } else if (model === 'inquiryQuote') {
      record.currency = record.currency ?? 'INR';
      record.status = record.status ?? 'SUBMITTED';
    } else if (model === 'marketplaceEvent') {
      record.consentGranted = record.consentGranted ?? false;
    } else if (model === 'cabReservation') {
      record.status = record.status ?? 'ALLOCATED';
      record.travelersCount = record.travelersCount ?? 2;
      record.luggageCount = record.luggageCount ?? 2;
      record.tripType = record.tripType ?? 'airport';
      record.estimatedDistanceKm = record.estimatedDistanceKm ?? 0;
      record.estimatedDurationMin = record.estimatedDurationMin ?? 0;
      record.totalCost = record.totalCost ?? 0;
      record.contractRate = record.contractRate ?? 0;
      record.offeredFare = record.offeredFare ?? 0;
      record.agreedFare = record.agreedFare ?? 0;
      record.profitMargin = record.profitMargin ?? 0;
    }

    db[model].push(record);
    for (const fn of nestedAfter) fn();
    return record;
  }

  function applyUpdateFields(model: ModelName, row: Row, data: Row): Row {
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      if (v && typeof v === 'object' && !(v instanceof Date) && !Array.isArray(v)) {
        if ('increment' in v) {
          row[k] = (Number(row[k]) || 0) + Number(v.increment);
          continue;
        }
        if ('decrement' in v) {
          row[k] = (Number(row[k]) || 0) - Number(v.decrement);
          continue;
        }
      }
      row[k] = v;
    }
    if (DEFAULT_TIMESTAMPS.has(model)) {
      row.updatedAt = new Date();
    }
    return row;
  }

  function makeModelDelegate(model: ModelName) {
    return {
      async findUnique(args: { where: Row; include?: Row; select?: Row }) {
        const found = db[model].find((r) => matchesWhere(model, r, args.where));
        return found ? applyProjection(model, found, args) : null;
      },
      async findFirst(args: { where?: Row; orderBy?: Row | Row[]; include?: Row; select?: Row } = {}) {
        let rows = db[model].filter((r) => matchesWhere(model, r, args.where));
        rows = applyOrderBy(rows, args.orderBy);
        return rows[0] ? applyProjection(model, rows[0], args) : null;
      },
      async findMany(args: { where?: Row; orderBy?: Row | Row[]; take?: number; skip?: number; include?: Row; select?: Row } = {}) {
        let rows = db[model].filter((r) => matchesWhere(model, r, args.where));
        rows = applyOrderBy(rows, args.orderBy);
        if (args.skip) rows = rows.slice(args.skip);
        if (args.take !== undefined) rows = rows.slice(0, args.take);
        return rows.map((r) => applyProjection(model, r, args));
      },
      async create(args: { data: Row; include?: Row; select?: Row }) {
        // Check unique constraint for user.email, organization.slug, hotelReservation.idempotencyKey
        if (model === 'user' && args.data.email) {
          if (db.user.some((u) => u.email === args.data.email)) {
            const err: any = new Error('Unique constraint failed on email');
            err.code = 'P2002';
            throw err;
          }
        }
        if (model === 'organization' && args.data.slug) {
          if (db.organization.some((o) => o.slug === args.data.slug)) {
            const err: any = new Error('Unique constraint failed on slug');
            err.code = 'P2002';
            throw err;
          }
        }
        if (model === 'portalAccessKey' && args.data.accessKey) {
          if (db.portalAccessKey.some((k) => k.accessKey === args.data.accessKey)) {
            const err: any = new Error('Unique constraint failed on accessKey');
            err.code = 'P2002';
            throw err;
          }
        }
        const created = applyDefaultsAndCreate(model, args.data);
        return applyProjection(model, created, args);
      },
      async createMany(args: { data: Row[] }) {
        for (const data of args.data) applyDefaultsAndCreate(model, data);
        return {count:args.data.length};
      },
      async update(args: { where: Row; data: Row; include?: Row; select?: Row }) {
        const idx = db[model].findIndex((r) => matchesWhere(model, r, args.where));
        if (idx === -1) {
          const err: any = new Error(`Record to update not found in ${model}`);
          err.code = 'P2025';
          throw err;
        }
        const updated = applyUpdateFields(model, db[model][idx], args.data);
        return applyProjection(model, updated, args);
      },
      async updateMany(args: { where?: Row; data: Row }) {
        let count = 0;
        for (const row of db[model]) {
          if (matchesWhere(model, row, args.where)) {
            applyUpdateFields(model, row, args.data);
            count++;
          }
        }
        return { count };
      },
      async upsert(args: { where: Row; update: Row; create: Row; include?: Row; select?: Row }) {
        const existing = db[model].find((r) => matchesWhere(model, r, args.where));
        if (existing) {
          applyUpdateFields(model, existing, args.update);
          return applyProjection(model, existing, args);
        }
        const created = applyDefaultsAndCreate(model, args.create);
        return applyProjection(model, created, args);
      },
      async delete(args: { where: Row }) {
        const idx = db[model].findIndex((r) => matchesWhere(model, r, args.where));
        if (idx === -1) {
          const err: any = new Error(`Record to delete not found in ${model}`);
          err.code = 'P2025';
          throw err;
        }
        const [removed] = db[model].splice(idx, 1);
        return clone(removed);
      },
      async deleteMany(args: { where?: Row } = {}) {
        const before = db[model].length;
        db[model] = db[model].filter((r) => !matchesWhere(model, r, args.where));
        return { count: before - db[model].length };
      },
      async count(args: { where?: Row } = {}) {
        return db[model].filter((r) => matchesWhere(model, r, args.where)).length;
      },
      async aggregate(args: {
        where?: Row;
        _sum?: Record<string, boolean>;
        _min?: Record<string, boolean>;
        _max?: Record<string, boolean>;
        _avg?: Record<string, boolean>;
        _count?: boolean | Record<string, boolean>;
      }) {
        const rows = db[model].filter((r) => matchesWhere(model, r, args.where));
        const _sum: Record<string, number | null> = {};
        const _min: Record<string, number | null> = {};
        const _max: Record<string, number | null> = {};
        const _avg: Record<string, number | null> = {};

        if (args._sum) {
          for (const [field, enabled] of Object.entries(args._sum)) {
            if (!enabled) continue;
            _sum[field] = rows.length === 0 ? null : rows.reduce((acc, r) => acc + (Number(r[field]) || 0), 0);
          }
        }
        if (args._min) {
          for (const [field, enabled] of Object.entries(args._min)) {
            if (!enabled) continue;
            const nums = rows.map((r) => Number(r[field])).filter((n) => !Number.isNaN(n));
            _min[field] = nums.length === 0 ? null : Math.min(...nums);
          }
        }
        if (args._max) {
          for (const [field, enabled] of Object.entries(args._max)) {
            if (!enabled) continue;
            const nums = rows.map((r) => Number(r[field])).filter((n) => !Number.isNaN(n));
            _max[field] = nums.length === 0 ? null : Math.max(...nums);
          }
        }
        if (args._avg) {
          for (const [field, enabled] of Object.entries(args._avg)) {
            if (!enabled) continue;
            const nums = rows.map((r) => Number(r[field])).filter((n) => !Number.isNaN(n));
            _avg[field] = nums.length === 0 ? null : nums.reduce((a, b) => a + b, 0) / nums.length;
          }
        }

        const out: Record<string, any> = { _sum, _min, _max, _avg };
        if (args._count) {
          if (args._count === true) {
            out._count = rows.length;
          } else {
            const countObj: Record<string, number> = {};
            for (const [field, enabled] of Object.entries(args._count)) {
              if (!enabled) continue;
              countObj[field] =
                field === '_all'
                  ? rows.length
                  : rows.filter((r) => r[field] !== null && r[field] !== undefined).length;
            }
            out._count = countObj;
          }
        }
        return out;
      },
    };
  }

  const client: Record<string, any> = {
    _db: db,
    reset() {
      for (const m of MODEL_NAMES) {
        db[m] = [];
      }
    },
    async $queryRaw() {
      return [{ '?column?': 1 }];
    },
    async $disconnect() {},
    async $transaction(arg: any) {
      if (typeof arg === 'function') {
        // Snapshot for rollback on interactive transaction failure
        const snapshot = clone(db);
        try {
          return await arg(client);
        } catch (err) {
          for (const m of MODEL_NAMES) {
            db[m] = snapshot[m];
          }
          throw err;
        }
      }
      if (Array.isArray(arg)) {
        return Promise.all(arg);
      }
      return [];
    },
  };

  for (const m of MODEL_NAMES) {
    client[m] = makeModelDelegate(m);
  }

  return client;
}
