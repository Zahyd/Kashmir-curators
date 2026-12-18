import crypto from 'crypto';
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
  const parsed = value instanceof Date ? new Date(value.getTime()) : new Date(String(value));
  if (Number.isNaN(parsed.getTime())) {
    const today = new Date();
    return new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  }
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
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
  for (const key of resourceKeys) {
    try {
      await tx.$queryRaw`
        SELECT "id"
        FROM "InventoryAllotment"
        WHERE "resourceKey" = ${key}
          AND "allotmentDate" >= ${minDate}
          AND "allotmentDate" <= ${maxDate}
        FOR UPDATE
      `;
    } catch {
      // Non-PostgreSQL/in-memory runner falls back safely to JS transaction snapshot isolation
    }
  }
}

async function decrementHeldUnitsOnAllotments(
  tx: any,
  resourceKeys: string[],
  dates: Date[],
  quantity: number
): Promise<void> {
  const qty = Math.max(1, Number(quantity) || 1);
  const rows = await tx.inventoryAllotment.findMany({
    where: {
      resourceKey: { in: resourceKeys },
      allotmentDate: { in: dates },
    },
  });
  for (const row of rows) {
    const nextHeld = Math.max(0, Number(row.heldUnits || 0) - qty);
    await tx.inventoryAllotment.update({
      where: { id: row.id },
      data: { heldUnits: nextHeld },
    });
  }
}

export async function expireStaleRateHolds(db: any = prisma, now: Date = new Date()): Promise<number> {
  const expired = await db.rateHold.findMany({
    where: {
      status: 'ACTIVE',
      expiresAt: { lte: now },
    },
  });

  let expiredCount = 0;
  for (const hold of expired) {
    await db.$transaction(async (tx: any) => {
      const transitioned = await tx.rateHold.updateMany({
        where: { id: hold.id, status: 'ACTIVE' },
        data: { status: 'EXPIRED', releasedAt: now },
      });
      if ((transitioned?.count || 0) === 0) return;

      const dates = buildStayDates(hold.startDate, hold.endDate);
      const keys = [
        buildResourceKey(hold.entityType, hold.itemId, hold.roomCategory),
        buildResourceKey(hold.entityType, hold.itemId, 'STANDARD'),
      ];
      await decrementHeldUnitsOnAllotments(tx, Array.from(new Set(keys)), dates, hold.quantityHeld);
      expiredCount += 1;
    });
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
  const defaultStart = normalizeUtcDate(params.startDate || now);
  const rawEnd = params.endDate
    ? normalizeUtcDate(params.endDate)
    : new Date(defaultStart.getTime() + 24 * 60 * 60 * 1000);
  const endDate = rawEnd > defaultStart
    ? rawEnd
    : new Date(defaultStart.getTime() + 24 * 60 * 60 * 1000);
  const stayDates = buildStayDates(defaultStart, endDate);

  const primaryKey = buildResourceKey(entityType, itemId, params.roomCategory);
  const fallbackKey = buildResourceKey(entityType, itemId, 'STANDARD');
  const candidateKeys = Array.from(new Set([primaryKey, fallbackKey]));

  const created = await db.$transaction(async (tx: any) => {
    // 1. Clean up stale holds for this item before evaluating remaining availability
    const staleHolds = await tx.rateHold.findMany({
      where: {
        itemId,
        status: 'ACTIVE',
        expiresAt: { lte: now },
      },
    });
    for (const stale of staleHolds) {
      const closed = await tx.rateHold.updateMany({
        where: { id: stale.id, status: 'ACTIVE' },
        data: { status: 'EXPIRED', releasedAt: now },
      });
      if ((closed?.count || 0) > 0) {
        const staleDates = buildStayDates(stale.startDate, stale.endDate);
        await decrementHeldUnitsOnAllotments(tx, candidateKeys, staleDates, stale.quantityHeld);
      }
    }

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

    const resolvedSupplierOrgId =
      params.supplierOrgId ||
      hotel?.organizationId ||
      cab?.organizationId ||
      pkg?.organizationId ||
      listing?.organizationId ||
      null;

    const resolvedTitle =
      String(params.title || hotel?.name || cab?.name || pkg?.name || listing?.title || `Supply Item ${itemId}`).trim();
    const resolvedRate = Number(
      params.netRate ?? hotel?.pricePerNight ?? cab?.basePrice ?? pkg?.price ?? listing?.basePrice ?? 0
    );

    // 3. Acquire row-level locks on InventoryAllotment records for the date window
    await lockAllotmentsForRange(tx, candidateKeys, stayDates);

    const existingAllotments = await tx.inventoryAllotment.findMany({
      where: {
        resourceKey: { in: candidateKeys },
        allotmentDate: { in: stayDates },
      },
    });

    if (existingAllotments.length > 0) {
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
      // Fallback check against physical HotelRoom inventory if configured on the property
      const totalRooms = await tx.hotelRoom.count({
        where: {
          hotelId: hotel.id,
          status: { not: 'MAINTENANCE' },
        },
      });
      if (totalRooms > 0) {
        const overlappingRes = await tx.hotelReservation.findMany({
          where: {
            hotelId: hotel.id,
            status: { notIn: ['Cancelled', 'Rejected'] },
            confirmationStage: { notIn: ['REJECTED', 'CANCELLED'] },
            checkIn: { lt: endDate },
            checkOut: { gt: defaultStart },
          },
          select: { roomsCount: true },
        });
        const overlappingHolds = await tx.rateHold.findMany({
          where: {
            hotelId: hotel.id,
            status: 'ACTIVE',
            expiresAt: { gt: now },
            startDate: { lt: endDate },
            endDate: { gt: defaultStart },
          },
          select: { quantityHeld: true },
        });
        const occupied =
          overlappingRes.reduce((acc: number, r: any) => acc + (Number(r.roomsCount) || 1), 0) +
          overlappingHolds.reduce((acc: number, h: any) => acc + (Number(h.quantityHeld) || 1), 0);
        const remaining = Math.max(0, totalRooms - occupied);
        if (remaining < qty) {
          throw new InventoryConflictError(
            `Insufficient hotel room capacity at ${hotel.name} (${remaining} remaining, requested ${qty})`,
            { remaining, requested: qty }
          );
        }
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
  });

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

    if (!isPrivileged && existing.buyerOrgId && callerOrgId && existing.buyerOrgId !== callerOrgId) {
      throw new InventoryForbiddenError('Forbidden: Cross-tenant rate hold release denied');
    }

    if (existing.status !== 'ACTIVE') {
      return serializeRateHold(existing);
    }

    const updated = await tx.rateHold.update({
      where: { id: existing.id },
      data: {
        status: 'RELEASED',
        releasedAt: new Date(),
      },
    });

    const dates = buildStayDates(existing.startDate, existing.endDate);
    const keys = [
      buildResourceKey(existing.entityType, existing.itemId, existing.roomCategory),
      buildResourceKey(existing.entityType, existing.itemId, 'STANDARD'),
    ];
    await decrementHeldUnitsOnAllotments(tx, Array.from(new Set(keys)), dates, existing.quantityHeld);

    return serializeRateHold(updated);
  });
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
  }
): Promise<{ allotmentTracked: boolean; physicalRoomTracked: boolean }> {
  const stayDates = buildStayDates(params.checkIn, params.checkOut);
  const rooms = Math.max(1, Number(params.roomsCount) || 1);
  const primaryKey = buildResourceKey('HOTEL', params.hotelId, params.roomType);
  const fallbackKey = buildResourceKey('HOTEL', params.hotelId, 'STANDARD');
  const candidateKeys = Array.from(new Set([primaryKey, fallbackKey]));

  await expireStaleRateHolds(tx, new Date());
  await lockAllotmentsForRange(tx, candidateKeys, stayDates);

  let convertingHold: any = null;
  if (params.rateHoldCodeOrId) {
    convertingHold = await tx.rateHold.findFirst({
      where: {
        OR: [{ id: params.rateHoldCodeOrId }, { holdCode: params.rateHoldCodeOrId }],
        status: 'ACTIVE',
      },
    });
  }

  const primaryAllotments = await tx.inventoryAllotment.findMany({
    where: { resourceKey: primaryKey, allotmentDate: { in: stayDates } },
  });
  const matchedAllotments = primaryAllotments.length > 0
    ? primaryAllotments
    : await tx.inventoryAllotment.findMany({
        where: { resourceKey: fallbackKey, allotmentDate: { in: stayDates } },
      });

  if (matchedAllotments.length > 0) {
    const releasedFromHold = convertingHold ? Math.min(rooms, Number(convertingHold.quantityHeld || 0)) : 0;

    for (const slot of matchedAllotments) {
      if (slot.isBlocked) {
        throw new InventoryConflictError(
          `Inventory blocked for ${params.hotelName || 'selected hotel'} on ${slot.allotmentDate.toISOString().slice(0, 10)}`
        );
      }
      const effectiveHeld = Math.max(0, Number(slot.heldUnits || 0) - releasedFromHold);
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

    if (convertingHold) {
      await tx.rateHold.update({
        where: { id: convertingHold.id },
        data: { status: 'CONVERTED', releasedAt: new Date() },
      });
    }

    return { allotmentTracked: true, physicalRoomTracked: false };
  }

  // Fallback: enforce HotelRoom physical count if configured
  const totalPhysicalRooms = await tx.hotelRoom.count({
    where: {
      hotelId: params.hotelId,
      status: { not: 'MAINTENANCE' },
    },
  });

  if (totalPhysicalRooms > 0) {
    const overlapping = await tx.hotelReservation.findMany({
      where: {
        hotelId: params.hotelId,
        ...(params.excludeReservationId ? { id: { not: params.excludeReservationId } } : {}),
        status: { notIn: ['Cancelled', 'Rejected'] },
        confirmationStage: { notIn: ['REJECTED', 'CANCELLED'] },
        checkIn: { lt: params.checkOut },
        checkOut: { gt: params.checkIn },
      },
      select: { roomsCount: true },
    });

    const activeHolds = await tx.rateHold.findMany({
      where: {
        hotelId: params.hotelId,
        ...(convertingHold ? { id: { not: convertingHold.id } } : {}),
        status: 'ACTIVE',
        expiresAt: { gt: new Date() },
        startDate: { lt: params.checkOut },
        endDate: { gt: params.checkIn },
      },
      select: { quantityHeld: true },
    });

    const committedRooms =
      overlapping.reduce((sum: number, r: any) => sum + (Number(r.roomsCount) || 1), 0) +
      activeHolds.reduce((sum: number, h: any) => sum + (Number(h.quantityHeld) || 1), 0);

    const remaining = Math.max(0, totalPhysicalRooms - committedRooms);
    if (remaining < rooms) {
      throw new InventoryConflictError(
        `Overbooking prevented: ${params.hotelName || 'Hotel'} has only ${remaining} room(s) available for the requested dates`,
        { totalPhysicalRooms, committedRooms, requested: rooms }
      );
    }

    if (convertingHold) {
      await tx.rateHold.update({
        where: { id: convertingHold.id },
        data: { status: 'CONVERTED', releasedAt: new Date() },
      });
    }

    return { allotmentTracked: false, physicalRoomTracked: true };
  }

  return { allotmentTracked: false, physicalRoomTracked: false };
}

export async function releaseHotelInventory(
  tx: any,
  params: {
    hotelId: string;
    roomType?: string | null;
    checkIn: Date;
    checkOut: Date;
    roomsCount: number;
  }
): Promise<void> {
  const stayDates = buildStayDates(params.checkIn, params.checkOut);
  const rooms = Math.max(1, Number(params.roomsCount) || 1);
  const candidateKeys = Array.from(
    new Set([
      buildResourceKey('HOTEL', params.hotelId, params.roomType),
      buildResourceKey('HOTEL', params.hotelId, 'STANDARD'),
    ])
  );

  const slots = await tx.inventoryAllotment.findMany({
    where: {
      resourceKey: { in: candidateKeys },
      allotmentDate: { in: stayDates },
    },
  });

  for (const slot of slots) {
    await tx.inventoryAllotment.update({
      where: { id: slot.id },
      data: { bookedUnits: Math.max(0, Number(slot.bookedUnits || 0) - rooms) },
    });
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
  const dates = buildStayDates(params.startDate, params.endDate);
  const totalUnits = Math.max(0, Math.floor(Number(params.totalUnits) || 0));

  const results: any[] = [];
  for (const allotmentDate of dates) {
    const slot = await db.inventoryAllotment.upsert({
      where: {
        resourceKey_allotmentDate: {
          resourceKey,
          allotmentDate,
        },
      },
      update: {
        totalUnits,
        ...(params.netRate !== undefined ? { netRate: params.netRate } : {}),
        ...(params.isBlocked !== undefined ? { isBlocked: Boolean(params.isBlocked) } : {}),
      },
      create: {
        resourceKey,
        entityType,
        organizationId: params.organizationId || null,
        hotelId: entityType === 'HOTEL' || entityType === 'HOUSEBOAT' ? itemId : null,
        cabId: entityType === 'CAB' ? itemId : null,
        packageId: entityType === 'PACKAGE' ? itemId : null,
        vendorListingId: entityType === 'LISTING' ? itemId : null,
        roomCategoryName: params.roomCategory ? normalizeRoomCategoryKey(params.roomCategory) : null,
        allotmentDate,
        totalUnits,
        bookedUnits: 0,
        heldUnits: 0,
        netRate: params.netRate ?? null,
        isBlocked: Boolean(params.isBlocked),
      },
    });
    results.push(slot);
  }
  return results;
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
