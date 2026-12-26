import crypto from 'crypto';
import type { Prisma, RateHold } from '@prisma/client';
import prisma from './prisma';

export class InventoryConflictError extends Error {
  statusCode = 409;
  code = 'INVENTORY_CONFLICT';
  details?: Record<string, any>;

  constructor(message: string, details?: Record<string, any>) {
    super(message);
    this.name = 'InventoryConflictError';
    this.details = details;
  }
}

export class InventoryForbiddenError extends Error {
  statusCode = 403;
  code = 'INVENTORY_FORBIDDEN';

  constructor(message: string) {
    super(message);
    this.name = 'InventoryForbiddenError';
  }
}

export function normalizeUtcDate(value: Date | string): Date {
  if (!(value instanceof Date)) {
    const day = typeof value === 'string' ? value.split('T')[0] : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day) {
      throw new InventoryConflictError('Use a valid calendar date for inventory.');
    }
  }
  const parsed = new Date(value);
  if (!Number.isFinite(parsed.getTime())) throw new InventoryConflictError('Invalid inventory date.');
  parsed.setUTCHours(0, 0, 0, 0);
  return parsed;
}

export function buildStayDates(startDate: Date | string, endDate: Date | string): Date[] {
  const start = normalizeUtcDate(startDate);
  const end = normalizeUtcDate(endDate);
  const dates: Date[] = [];
  const cursor = new Date(start.getTime());

  // Stay nights cover [start, end), clamped between 1 and 60 nights
  while (cursor < end && dates.length < 60) {
    dates.push(new Date(cursor.getTime()));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  if (dates.length === 0) {
    dates.push(start);
  }
  return dates;
}

export function normalizeRoomCategoryKey(roomCategory?: string | null): string {
  const clean = String(roomCategory || 'STANDARD')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'STANDARD';
}

export function buildResourceKey(entityType: string, itemId: string, roomCategory?: string | null): string {
  const type = String(entityType || 'HOTEL').trim().toUpperCase();
  if (type === 'HOTEL' || type === 'HOUSEBOAT') {
    return `HOTEL:${itemId}:${normalizeRoomCategoryKey(roomCategory)}`;
  }
  return `${type}:${itemId}`;
}

// Properties without allotments can still track individual rooms. Count
// occupancy separately per night so successive guests can use the same room.
// A missing entry means the property manages its inventory offline.
export async function physicalAvailability(
  db: Prisma.TransactionClient,
  hotelIds: string[],
  dates: Date[],
  options: { reservationId?: string; holdId?: string; categories?: Map<string, string> } = {},
) {
  const result = new Map<string, number>();
  if (!hotelIds.length || !dates.length) return result;
  const rooms = await db.hotelRoom.findMany({
    where: { hotelId: { in: hotelIds } },
    select: { hotelId: true, status: true, operationalStatus: true, category: { select: { name: true } } },
  });
  if (!rooms.length) return result;
  const capacity = new Map<string, number>();
  const categoryCapacity = new Map<string, number>();
  for (const room of rooms) {
    const usable = room.status !== 'MAINTENANCE' && !['UNDER_MAINTENANCE', 'OUT_OF_SERVICE'].includes(room.operationalStatus);
    capacity.set(room.hotelId, (capacity.get(room.hotelId) ?? 0) + Number(usable));
    const requested = options.categories?.get(room.hotelId);
    if (requested && room.category && !['STANDARD', 'STANDARD_CATEGORY'].includes(requested)) {
      const matches = requested === normalizeRoomCategoryKey(room.category.name);
      // A property with a category register cannot supply an unknown named
      // category. STANDARD can also mean an unspecified room in a shared pool.
      categoryCapacity.set(room.hotelId, (categoryCapacity.get(room.hotelId) ?? 0) + Number(matches && usable));
    }
  }
  const free = new Map(Array.from(capacity, ([id, count]) => [id, dates.map(() => count)]));
  const freeInCategory = new Map(Array.from(categoryCapacity, ([id, count]) => [id, dates.map(() => count)]));
  const start = dates[0];
  const end = new Date(dates[dates.length - 1].getTime() + 86400000);
  const hotelId = { in: [...capacity.keys()] };
  const [reservations, holds] = await Promise.all([
    db.hotelReservation.findMany({
      where: {
        hotelId, checkIn: { lt: end }, checkOut: { gt: start },
        status: { notIn: ['Cancelled', 'Rejected', 'Checked-Out', 'Completed'] },
        confirmationStage: { notIn: ['REJECTED', 'REJECTED_UNAVAILABLE', 'CANCELLED'] },
        ...(options.reservationId ? { id: { not: options.reservationId } } : {}),
      },
      select: { hotelId: true, checkIn: true, checkOut: true, roomsCount: true, roomType: true },
    }),
    db.rateHold.findMany({
      where: {
        hotelId, startDate: { lt: end }, endDate: { gt: start }, status: 'ACTIVE', expiresAt: { gt: new Date() },
        ...(options.holdId ? { id: { not: options.holdId } } : {}),
      },
      select: { hotelId: true, startDate: true, endDate: true, quantityHeld: true, roomCategory: true },
    }),
  ]);
  function subtract(id: string, from: Date, until: Date, count: number, category: string | null) {
    const nights = free.get(id);
    if (!nights) return;
    const first = normalizeUtcDate(from);
    const last = normalizeUtcDate(until);
    const matching = options.categories?.get(id) === normalizeRoomCategoryKey(category) ? freeInCategory.get(id) : undefined;
    dates.forEach((day, i) => {
      if (day < first || day >= last) return;
      nights[i] -= count;
      if (matching) matching[i] -= count;
    });
  }
  for (const r of reservations) subtract(r.hotelId, r.checkIn, r.checkOut, r.roomsCount, r.roomType);
  for (const h of holds) if (h.hotelId) subtract(h.hotelId, h.startDate, h.endDate, h.quantityHeld, h.roomCategory);
  // A category commitment also consumes total capacity. Uncategorised stays
  // constrain the property total even when a named category has free rooms.
  for (const [id, nights] of free) result.set(id, Math.max(0, Math.min(...nights, ...(freeInCategory.get(id) ?? []))));
  return result;
}

async function remainingPhysicalRooms(
  tx: Prisma.TransactionClient, hotelId: string, dates: Date[], roomType?: string | null,
  exclude?: { reservationId?: string; holdId?: string },
) {
  const categories = roomType ? new Map([[hotelId, normalizeRoomCategoryKey(roomType)]]) : undefined;
  return (await physicalAvailability(tx, [hotelId], dates, { ...exclude, categories })).get(hotelId);
}

async function lockAllotmentsForRange(
  tx: any,
  resourceKeys: string[],
  dates: Date[]
): Promise<void> {
  if (!resourceKeys.length || !dates.length || typeof tx.$queryRaw !== 'function') {
    return;
  }
  const minDate = dates[0];
  const maxDate = dates[dates.length - 1];
  for (const key of [...resourceKeys].sort()) {
    await tx.$queryRaw`
      SELECT "id"
      FROM "InventoryAllotment"
      WHERE "resourceKey" = ${key}
        AND "allotmentDate" >= ${minDate}
        AND "allotmentDate" <= ${maxDate}
      ORDER BY "allotmentDate"
      FOR UPDATE
    `;
  }
}

async function decrementHeldUnitsOnAllotments(tx: Prisma.TransactionClient, hold: RateHold) {
  const dates = buildStayDates(hold.startDate, hold.endDate);
  const qty = Math.max(1, hold.quantityHeld);
  const rows = await lockedAllotments(tx, hold.entityType, hold.itemId, hold.roomCategory, dates);
  for (const row of rows) {
    const nextHeld = Math.max(0, Number(row.heldUnits || 0) - qty);
    await tx.inventoryAllotment.update({
      where: { id: row.id },
      data: { heldUnits: nextHeld },
    });
  }
}

export async function expireStaleRateHolds(db: any = prisma, now: Date = new Date(), itemId?: string): Promise<number> {
  const expired = await db.rateHold.findMany({
    where: {
      status: 'ACTIVE',
      expiresAt: { lte: now },
      ...(itemId ? { itemId } : {}),
    },
    orderBy: { id: 'asc' },
  });

  let expiredCount = 0;
  for (const hold of expired) {
    const expire = async (tx: any) => {
      const transitioned = await tx.rateHold.updateMany({
        where: { id: hold.id, status: 'ACTIVE' },
        data: { status: 'EXPIRED', releasedAt: now },
      });
      if ((transitioned?.count || 0) === 0) return;

      await decrementHeldUnitsOnAllotments(tx, hold);
      expiredCount += 1;
    };
    // A Prisma interactive transaction client already owns the transaction.
    if (typeof db.$transaction === 'function') {
      await db.$transaction(expire, { maxWait: 10_000, timeout: 20_000 });
    } else {
      await expire(db);
    }
  }

  return expiredCount;
}

export async function acquireSupplyHold(params: {
  buyerOrgId?: string | null;
  supplierOrgId?: string | null;
  heldByUserId?: string | null;
  entityType: string;
  itemId: string;
  roomCategory?: string | null;
  title?: string | null;
  netRate?: number | null;
  quantityHeld?: number;
  startDate?: Date | string | null;
  endDate?: Date | string | null;
  ttlMinutes?: number;
  db?: any;
}) {
  const db = params.db || prisma;
  const entityType = String(params.entityType || 'HOTEL').trim().toUpperCase();
  const itemId = String(params.itemId || '').trim();
  const qty = Math.max(1, Number(params.quantityHeld) || 1);
  const ttlMin = Math.max(5, Math.min(240, Number(params.ttlMinutes) || 30));

  const now = new Date();
  const defaultStart = normalizeUtcDate(params.startDate ?? now);
  const rawEnd = params.endDate != null
    ? normalizeUtcDate(params.endDate)
    : new Date(defaultStart.getTime() + 24 * 60 * 60 * 1000);
  if (rawEnd <= defaultStart || rawEnd.getTime() - defaultStart.getTime() > 60 * 86400000 ||
      (params.quantityHeld != null && (!Number.isInteger(params.quantityHeld) || params.quantityHeld < 1 || params.quantityHeld > 2147483647))) {
    throw new InventoryConflictError('A hold needs a positive quantity and a valid range of 1 to 60 nights.');
  }
  const endDate = rawEnd;
  const stayDates = buildStayDates(defaultStart, endDate);

  const created = await db.$transaction(async (tx: any) => {
    // 1. Clean up stale holds for this item before evaluating remaining availability
    await expireStaleRateHolds(tx, now, itemId);

    // 2. Resolve backing supply entity if it exists in Prisma
    const [hotel, cab, pkg, listing] = await Promise.all([
      entityType === 'HOTEL' || entityType === 'HOUSEBOAT'
        ? tx.hotel.findUnique({ where: { id: itemId } }).catch(() => null)
        : null,
      entityType === 'CAB'
        ? tx.cab.findUnique({ where: { id: itemId } }).catch(() => null)
        : null,
      entityType === 'PACKAGE'
        ? tx.package.findUnique({ where: { id: itemId } }).catch(() => null)
        : null,
      tx.vendorListing.findUnique({ where: { id: itemId } }).catch(() => null),
    ]);
    const supply = hotel || cab || pkg || listing;
    if (supply?.visibilityScope === 'PRIVATE_TENANT' && supply.organizationId !== params.buyerOrgId) {
      throw new InventoryForbiddenError('Forbidden: Private inventory belongs to another organization.');
    }

    const resolvedSupplierOrgId =
      params.supplierOrgId ||
      hotel?.organizationId ||
      cab?.organizationId ||
      pkg?.organizationId ||
      listing?.organizationId ||
      null;

    const resolvedTitle =
      String(params.title || hotel?.name || cab?.name || pkg?.name || listing?.title || `Supply Item ${itemId}`).trim();
    const baseRackRate = Number(
      hotel?.pricePerNight ?? cab?.basePrice ?? pkg?.price ?? listing?.basePrice ?? 0
    );
    const commissionPct = Math.max(0, Math.min(35, Number((params as { commissionPct?: number }).commissionPct ?? 0)));
    const fallbackRate = params.netRate !== undefined ? Number(params.netRate) : 0;
    if (!Number.isFinite(fallbackRate) || fallbackRate < 0) {
      throw new InventoryConflictError(`Invalid tariff supplied for ${resolvedTitle}.`);
    }
    const resolvedRate =
      baseRackRate > 0 ? Math.round(baseRackRate * (1 - commissionPct / 100)) : fallbackRate;

    // 3. Acquire row-level locks on InventoryAllotment records for the date window
    const existingAllotments = await lockedAllotments(tx, entityType, itemId, params.roomCategory, stayDates);

    if (existingAllotments.length > 0) {
      if (hotel && existingAllotments.length !== stayDates.length) {
        throw new InventoryConflictError('The allotment must cover every night of the hold.');
      }
      for (const slot of existingAllotments) {
        if (slot.isBlocked) {
          throw new InventoryConflictError(
            `Inventory blocked for ${resolvedTitle} on ${slot.allotmentDate.toISOString().slice(0, 10)}`,
            { date: slot.allotmentDate, resourceKey: slot.resourceKey }
          );
        }
        const remaining = Number(slot.totalUnits || 0) - Number(slot.bookedUnits || 0) - Number(slot.heldUnits || 0);
        if (remaining < qty) {
          throw new InventoryConflictError(
            `Insufficient allotment for ${resolvedTitle} on ${slot.allotmentDate.toISOString().slice(0, 10)} (${Math.max(0, remaining)} remaining, requested ${qty})`,
            { date: slot.allotmentDate, remaining: Math.max(0, remaining), requested: qty }
          );
        }
      }

      for (const slot of existingAllotments) {
        await tx.inventoryAllotment.update({
          where: { id: slot.id },
          data: { heldUnits: Number(slot.heldUnits || 0) + qty },
        });
      }
    } else if (hotel) {
      const remaining = await remainingPhysicalRooms(tx, hotel.id, stayDates, params.roomCategory);
      if (remaining !== undefined && remaining < qty) {
        throw new InventoryConflictError(
          `Insufficient hotel room capacity at ${hotel.name} (${remaining} remaining, requested ${qty})`,
          { remaining, requested: qty }
        );
      }
    }

    const holdCode = `HOLD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const expiresAt = new Date(now.getTime() + ttlMin * 60 * 1000);

    const holdRow = await tx.rateHold.create({
      data: {
        holdCode,
        buyerOrgId: params.buyerOrgId || null,
        supplierOrgId: resolvedSupplierOrgId,
        heldByUserId: params.heldByUserId || null,
        entityType,
        itemId,
        hotelId: hotel?.id || null,
        cabId: cab?.id || null,
        packageId: pkg?.id || null,
        vendorListingId: listing?.id || null,
        roomCategory: params.roomCategory ? normalizeRoomCategoryKey(params.roomCategory) : null,
        title: resolvedTitle,
        netRate: Number.isFinite(resolvedRate) ? resolvedRate : 0,
        quantityHeld: qty,
        startDate: defaultStart,
        endDate,
        status: 'ACTIVE',
        expiresAt,
      },
    });

    return holdRow;
  }, { maxWait: 10_000, timeout: 20_000 });

  return serializeRateHold(created);
}

export async function releaseRateHold(
  holdIdOrCode: string,
  callerOrgId?: string | null,
  isPrivileged = false,
  db: any = prisma
) {
  const lookup = String(holdIdOrCode || '').trim();
  if (!lookup) return null;

  return db.$transaction(async (tx: any) => {
    const existing = await tx.rateHold.findFirst({
      where: {
        OR: [{ id: lookup }, { holdCode: lookup }],
      },
    });
    if (!existing) return null;

    if (!isPrivileged && existing.buyerOrgId && existing.buyerOrgId !== callerOrgId) {
      throw new InventoryForbiddenError('Forbidden: Cross-tenant rate hold release denied');
    }

    if (existing.status !== 'ACTIVE') {
      return serializeRateHold(existing);
    }

    const released = await tx.rateHold.updateMany({
      where: { id: existing.id, status: 'ACTIVE' },
      data: {
        status: 'RELEASED',
        releasedAt: new Date(),
      },
    });

    if (released.count) await decrementHeldUnitsOnAllotments(tx, existing);
    const updated = await tx.rateHold.findUnique({ where: { id: existing.id } });
    return serializeRateHold(updated);
  }, { maxWait: 10_000, timeout: 20_000 });
}

// Holds, reservations and releases all use the specific category if present,
// otherwise the property's shared STANDARD pool.
async function lockedAllotments(
  tx: Prisma.TransactionClient,
  entityType: string,
  itemId: string,
  roomType: string | null | undefined,
  dates: Date[],
) {
  const primary = buildResourceKey(entityType, itemId, roomType);
  const fallback = buildResourceKey(entityType, itemId);
  const keys = Array.from(new Set([primary, fallback]));
  // Lock before choosing the source of capacity. This also covers missing
  // allotment rows, which cannot themselves be locked against insertion.
  if (entityType === 'HOTEL' || entityType === 'HOUSEBOAT') {
    await tx.$queryRaw`SELECT "id" FROM "Hotel" WHERE "id" = ${itemId} FOR UPDATE`;
  }
  await lockAllotmentsForRange(tx, keys, dates);
  const rows = await tx.inventoryAllotment.findMany({
    where: { resourceKey: { in: keys }, allotmentDate: { in: dates } },
  });
  const specific = rows.filter(row => row.resourceKey === primary);
  return specific.length ? specific : rows;
}

export async function reserveHotelInventoryOrThrow(
  tx: any,
  params: {
    hotelId: string;
    hotelName?: string;
    roomType?: string | null;
    checkIn: Date;
    checkOut: Date;
    roomsCount: number;
    rateHoldCodeOrId?: string | null;
    excludeReservationId?: string;
    buyerOrgId?: string | null;
  }
): Promise<{ allotmentTracked: boolean; physicalRoomTracked: boolean }> {
  const stayDates = buildStayDates(params.checkIn, params.checkOut);
  const duration = normalizeUtcDate(params.checkOut).getTime() - normalizeUtcDate(params.checkIn).getTime();
  if (duration <= 0 || duration > 60 * 86400000 || !Number.isSafeInteger(params.roomsCount) || params.roomsCount < 1) {
    throw new InventoryConflictError('A reservation needs a positive room count and a valid stay of 1 to 60 nights.');
  }
  const rooms = Math.max(1, Number(params.roomsCount) || 1);
  await expireStaleRateHolds(tx, new Date(), params.hotelId);
  let convertingHold: any = null;
  if (params.rateHoldCodeOrId) {
    convertingHold = await tx.rateHold.findFirst({
      where: {
        OR: [{ id: params.rateHoldCodeOrId }, { holdCode: params.rateHoldCodeOrId }],
        hotelId: params.hotelId, status: 'ACTIVE', expiresAt: { gt: new Date() },
        startDate: normalizeUtcDate(params.checkIn), endDate: normalizeUtcDate(params.checkOut),
        quantityHeld: rooms,
      },
    });
    if (!convertingHold || (convertingHold.buyerOrgId && convertingHold.buyerOrgId !== params.buyerOrgId) ||
        normalizeRoomCategoryKey(convertingHold.roomCategory) !== normalizeRoomCategoryKey(params.roomType)) {
      throw new InventoryConflictError('The active hold must match this property, room category, dates and number of rooms.');
    }
    const conversion = await tx.rateHold.updateMany({
      where: { id: convertingHold.id, status: 'ACTIVE', expiresAt: { gt: new Date() } },
      data: { status: 'CONVERTED', releasedAt: new Date() },
    });
    if (!conversion.count) throw new InventoryConflictError('This hold has already expired or been used.');
  }

  const matchedAllotments = await lockedAllotments(tx, 'HOTEL', params.hotelId, params.roomType, stayDates);
  if (matchedAllotments.length > 0) {
    if (matchedAllotments.length !== stayDates.length) {
      throw new InventoryConflictError('The allotment must cover every night of the stay.');
    }
    const releasedFromHold = convertingHold ? Math.min(rooms, Number(convertingHold.quantityHeld || 0)) : 0;

    for (const slot of matchedAllotments) {
      if (slot.isBlocked) {
        throw new InventoryConflictError(
          `Inventory blocked for ${params.hotelName || 'selected hotel'} on ${slot.allotmentDate.toISOString().slice(0, 10)}`
        );
      }
      if (slot.heldUnits < releasedFromHold) {
        throw new InventoryConflictError('The allotment no longer contains all the rooms on this hold.');
      }
      const effectiveHeld = Number(slot.heldUnits || 0) - releasedFromHold;
      const remaining = Number(slot.totalUnits || 0) - Number(slot.bookedUnits || 0) - effectiveHeld;
      if (remaining < rooms) {
        throw new InventoryConflictError(
          `Overbooking prevented: only ${Math.max(0, remaining)} room(s) remaining on ${slot.allotmentDate.toISOString().slice(0, 10)}`
        );
      }
    }

    for (const slot of matchedAllotments) {
      await tx.inventoryAllotment.update({
        where: { id: slot.id },
        data: {
          bookedUnits: Number(slot.bookedUnits || 0) + rooms,
          heldUnits: Math.max(0, Number(slot.heldUnits || 0) - releasedFromHold),
        },
      });
    }

    return { allotmentTracked: true, physicalRoomTracked: false };
  }

  // Fallback: enforce HotelRoom physical count if configured
  const remaining = await remainingPhysicalRooms(tx, params.hotelId, stayDates, params.roomType, {
    reservationId: params.excludeReservationId, holdId: convertingHold?.id,
  });

  if (remaining !== undefined) {
    if (remaining < rooms) {
      throw new InventoryConflictError(
        `Overbooking prevented: ${params.hotelName || 'Hotel'} has only ${remaining} room(s) available for the requested dates`,
        { remaining, requested: rooms }
      );
    }

    return { allotmentTracked: false, physicalRoomTracked: true };
  }

  return { allotmentTracked: false, physicalRoomTracked: false };
}

export async function releaseAssignedRoom(tx: Prisma.TransactionClient, hotelId: string, currentReservationId: string) {
  // Free only the retiring reservation's assignment. Leave maintenance blocks
  // and the housekeeping status intact.
  const where = { hotelId, currentReservationId, operationalStatus: 'RESERVED' };
  await tx.hotelRoom.updateMany({
    where: { ...where, housekeeping: { in: ['CLEAN', 'INSPECTED'] } },
    data: { operationalStatus: 'AVAILABLE_CLEAN', currentReservationId: null },
  });
  await tx.hotelRoom.updateMany({
    where, data: { operationalStatus: 'AVAILABLE_DIRTY', currentReservationId: null },
  });
  await tx.hotelRoom.updateMany({
    where: { hotelId, currentReservationId }, data: { currentReservationId: null },
  });
}

export async function releaseHotelInventory(
  tx: any,
  params: {
    id?: string;
    hotelId: string;
    roomType?: string | null;
    checkIn: Date;
    checkOut: Date;
    roomsCount: number;
  }
): Promise<void> {
  if (params.id) await releaseAssignedRoom(tx, params.hotelId, params.id);
  const stayDates = buildStayDates(params.checkIn, params.checkOut);
  const rooms = Math.max(1, Number(params.roomsCount) || 1);
  const slots = await lockedAllotments(tx, 'HOTEL', params.hotelId, params.roomType, stayDates);

  for (const slot of slots) {
    await tx.inventoryAllotment.update({
      where: { id: slot.id },
      data: { bookedUnits: Math.max(0, Number(slot.bookedUnits || 0) - rooms) },
    });
  }
}

// A new allotment must not silently redirect an existing reservation's
// release or a live hold's conversion away from the pool that funded it.
async function guardNewHotelAllotment(tx: Prisma.TransactionClient, hotelId: string, key: string, dates: Date[]) {
  if (!dates.length) return;
  const start = dates[0];
  const end = new Date(dates[dates.length - 1].getTime() + 86400000);
  const stays = await tx.hotelReservation.findMany({
    where: { hotelId, checkIn: { lt: end }, checkOut: { gt: start }, status: { notIn: ['Cancelled', 'Rejected'] } },
    select: { checkIn: true, checkOut: true, roomType: true },
  });
  const holds = await tx.rateHold.findMany({
    where: { hotelId, startDate: { lt: end }, endDate: { gt: start }, status: 'ACTIVE' },
    select: { startDate: true, endDate: true, roomCategory: true },
  });
  const shared = key === buildResourceKey('HOTEL', hotelId);
  const slots = shared && (stays.length || holds.length) ? await tx.inventoryAllotment.findMany({
    where: { hotelId, allotmentDate: { in: dates } }, select: { resourceKey: true, allotmentDate: true },
  }) : [];
  const conflicts = (from: Date, until: Date, room?: string | null) => {
    const primary = buildResourceKey('HOTEL', hotelId, room);
    if (!shared && primary !== key) return false;
    const first = normalizeUtcDate(from), last = normalizeUtcDate(until);
    return dates.some(day => day >= first && day < last &&
      !slots.some(slot => slot.resourceKey === primary && slot.allotmentDate.getTime() === day.getTime()));
  };
  if (stays.some(stay => conflicts(stay.checkIn, stay.checkOut, stay.roomType)) ||
      holds.some(hold => conflicts(hold.startDate, hold.endDate, hold.roomCategory))) {
    throw new InventoryConflictError('This allotment would change the inventory backing an existing stay or hold.');
  }
}

export async function upsertSupplyAllotment(params: {
  entityType: string;
  itemId: string;
  roomCategory?: string | null;
  organizationId?: string | null;
  startDate: Date | string;
  endDate: Date | string;
  totalUnits: number;
  netRate?: number | null;
  isBlocked?: boolean;
  db?: any;
}) {
  const db = params.db || prisma;
  const entityType = String(params.entityType || 'HOTEL').trim().toUpperCase();
  const itemId = String(params.itemId || '').trim();
  const resourceKey = buildResourceKey(entityType, itemId, params.roomCategory);
  const { totalUnits } = params;
  const duration = normalizeUtcDate(params.endDate).getTime() - normalizeUtcDate(params.startDate).getTime();
  if (duration < 0 || duration > 60 * 86400000 || !Number.isInteger(totalUnits) || totalUnits < 0 || totalUnits > 2147483647 ||
      (params.netRate != null && (!Number.isFinite(params.netRate) || params.netRate < 0))) {
    throw new InventoryConflictError('Use a valid range of up to 60 nights, a non-negative rate and a whole number of units.');
  }
  const dates = buildStayDates(params.startDate, params.endDate);
  const hotel = entityType === 'HOTEL' || entityType === 'HOUSEBOAT';
  return db.$transaction(async (tx: Prisma.TransactionClient) => {
    await expireStaleRateHolds(tx, new Date(), itemId);
    const existing = (await lockedAllotments(tx, entityType, itemId, params.roomCategory, dates))
      .filter(row => row.resourceKey === resourceKey);
    if (existing.some(slot => slot.organizationId && slot.organizationId !== params.organizationId)) {
      throw new InventoryConflictError('The existing allotment belongs to another organization.');
    }
    if (existing.some(slot => slot.bookedUnits + slot.heldUnits > totalUnits)) {
      throw new InventoryConflictError('Capacity cannot be lower than the booked and held units on any night.');
    }
    if (hotel && existing.length < dates.length) {
      const tracked = new Set(existing.map(slot => slot.allotmentDate.getTime()));
      await guardNewHotelAllotment(tx, itemId, resourceKey, dates.filter(date => !tracked.has(date.getTime())));
    }
    const results = [];
    for (const allotmentDate of dates) {
      results.push(await tx.inventoryAllotment.upsert({
        where: { resourceKey_allotmentDate: { resourceKey, allotmentDate } },
        update: {
          totalUnits,
          ...(params.netRate !== undefined ? { netRate: params.netRate } : {}),
          ...(params.isBlocked !== undefined ? { isBlocked: Boolean(params.isBlocked) } : {}),
        },
        create: {
          resourceKey, entityType, allotmentDate, totalUnits,
          organizationId: params.organizationId || null,
          hotelId: hotel ? itemId : null,
          cabId: entityType === 'CAB' ? itemId : null,
          packageId: entityType === 'PACKAGE' ? itemId : null,
          vendorListingId: entityType === 'LISTING' ? itemId : null,
          roomCategoryName: params.roomCategory ? normalizeRoomCategoryKey(params.roomCategory) : null,
          bookedUnits: 0, heldUnits: 0, netRate: params.netRate ?? null, isBlocked: Boolean(params.isBlocked),
        },
      }));
    }
    return results;
  }, { maxWait: 10_000, timeout: 20_000 });
}

export function serializeRateHold(hold: any) {
  if (!hold) return null;
  return {
    id: hold.holdCode || hold.id,
    dbId: hold.id,
    holdCode: hold.holdCode,
    buyerOrgId: hold.buyerOrgId,
    supplierOrgId: hold.supplierOrgId,
    entityType: hold.entityType,
    category: hold.entityType,
    itemId: hold.itemId,
    roomCategory: hold.roomCategory,
    title: hold.title,
    netRate: hold.netRate,
    quantityHeld: hold.quantityHeld,
    startDate: hold.startDate instanceof Date ? hold.startDate.toISOString() : hold.startDate,
    endDate: hold.endDate instanceof Date ? hold.endDate.toISOString() : hold.endDate,
    status: hold.status,
    heldAt: hold.createdAt instanceof Date ? hold.createdAt.toISOString() : hold.createdAt,
    expiresAt: hold.expiresAt instanceof Date ? hold.expiresAt.toISOString() : hold.expiresAt,
  };
}
