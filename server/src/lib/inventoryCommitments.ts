import type { CabReservation, Prisma, RateHold } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { allocationRows, changeUnits, claimHold, inspectInventory, InventoryConflictError,
  IST_OFFSET, releaseHotelInventory, reserveHotelInventoryOrThrow, serializeRateHold } from './inventoryExchange';
import { lockSource } from './inventoryCapacity';
import prisma from './prisma';

type DB = Prisma.TransactionClient;
type Guest = { name: string; phone?: string | null; pickup?: string; drop?: string; inquiryId?: string; userId?: string };

// Re-read the commitment under the resource lock. A supplier can fulfil an
// agency's hold without acquiring access to the agency's other reservations.
export async function lockedCommitment(tx:DB, code:string) {
  const where = {OR:[{holdCode:code},{id:code}]};
  const first = await tx.rateHold.findFirst({where});
  if (!first) throw new InventoryConflictError('Unknown hold.');
  await lockSource(tx,first.entityType,first.itemId);
  return tx.rateHold.findUniqueOrThrow({where:{id:first.id}});
}

export async function commitService(tx:DB, hold:RateHold, guest:Guest, bookingId?:string) {
  const checked = await inspectInventory(tx,{...hold,partySize:hold.partySize ?? undefined,
    storefrontId:hold.supplierOrgId},true,hold);
  if (!checked.view.canHold || checked.source.organizationId !== hold.supplierOrgId ||
      (checked.driverProfileId ?? null) !== hold.driverProfileId ||
      (checked.rows[0]?.resourceKey ?? null) !== hold.resourceKey) {
    throw new InventoryConflictError('Supplier, driver or inventory has changed.');
  }
  const reservationId = randomUUID();
  if (hold.entityType === 'HOTEL') {
    const roomType = hold.roomCategory || 'Standard';
    await reserveHotelInventoryOrThrow(tx,{hotelId:hold.itemId,roomType,checkIn:hold.startDate,checkOut:hold.endDate,
      roomsCount:hold.quantityHeld,rateHoldCodeOrId:hold.id,buyerOrgId:hold.buyerOrgId,
      partySize:hold.partySize ?? hold.quantityHeld,reservationId});
    await tx.hotelReservation.create({data:{
      id:reservationId,organizationId:hold.supplierOrgId,hotelId:hold.itemId,roomType,guestName:guest.name,
      guestPhone:guest.phone,checkIn:hold.startDate,checkOut:hold.endDate,roomsCount:hold.quantityHeld,
      adults:hold.partySize ?? hold.quantityHeld,mealPlan:'To be confirmed',idempotencyKey:`inventory:${hold.id}`,
      bookingReference:hold.holdCode,bookingSource:'B2B_PORTAL',status:'Pending',confirmationStage:'PENDING_RESPONSE',
      contractRate:hold.netRate,hotelDues:Number((hold.priceSnapshot as {totalPaise:number}).totalPaise)/100,
    }});
  } else {
    await claimHold(tx,hold,{bookingId,reservationId});
    if (hold.entityType === 'CAB') {
      if (!guest.pickup || !guest.drop) throw new InventoryConflictError('Choose pickup and drop locations.');
      await tx.cabReservation.create({data:{
        id:reservationId,bookingId,inquiryId:guest.inquiryId,userId:guest.userId,organizationId:hold.supplierOrgId,
        cabId:hold.itemId,driverProfileId:hold.driverProfileId,passengerName:guest.name,passengerPhone:guest.phone,
        travelersCount:hold.partySize ?? 1,pickupLocation:guest.pickup,dropLocation:guest.drop,
        startDate:new Date(+hold.startDate-IST_OFFSET),endDate:new Date(+hold.endDate-IST_OFFSET),
        status:'PENDING_DISPATCH',voucherReference:hold.holdCode,contractRate:hold.netRate,
      }});
    }
    // For listings and packages the converted hold is the reservation.
    await changeUnits(tx,checked.rows,-hold.quantityHeld,hold.quantityHeld);
  }
  return reservationId;
}

export async function cancelService(tx:DB, hold:RateHold) {
  if (hold.status!=='CONVERTED') return;
  if (hold.entityType==='HOTEL') throw new InventoryConflictError('Cancel this stay through reception.');
  const released = await tx.rateHold.updateMany({where:{id:hold.id,status:'CONVERTED'},
    data:{status:'RELEASED',releasedAt:new Date()}});
  if (!released.count) return;
  if (hold.cabId && hold.reservationId) {
    const trip = await tx.cabReservation.findFirst({where:{id:hold.reservationId,cabId:hold.cabId}});
    if (!trip) throw new InventoryConflictError('Review this trip with dispatch before cancelling.');
    await cancelDispatch(tx,trip);
  }
  await changeUnits(tx,await allocationRows(tx,hold),0,-hold.quantityHeld);
}

// A standby vehicle, the open bids and the assigned driver's duty state must
// change together. The caller has already locked and checked the booking.
export async function cancelDispatch(tx:DB, trip:CabReservation) {
  if (trip.status==='CANCELLED') return trip;
  if (!['SEARCHING','OFFERED','PENDING_DISPATCH','ALLOCATED','DISPATCHED','AT_PICKUP','EXPIRED'].includes(trip.status) ||
      await tx.rateHold.findFirst({where:{reservationId:trip.id,status:'CONVERTED'},select:{id:true}})) {
    throw new InventoryConflictError('Cancel through the original reservation or contact dispatch.');
  }
  const updated = await tx.cabReservation.update({
    where:{id:trip.id,status:trip.status,updatedAt:trip.updatedAt},data:{status:'CANCELLED'},
  });
  await tx.cabDispatchOffer.updateMany({where:{reservationId:trip.id,status:{not:'ACCEPTED'}},data:{status:'EXPIRED'}});
  if (trip.driverProfileId && ['DISPATCHED','AT_PICKUP'].includes(trip.status)) {
    const id = trip.driverProfileId;
    await tx.$queryRaw`SELECT id FROM "DriverProfile" WHERE id=${id} FOR UPDATE`;
    if (!await tx.cabReservation.findFirst({where:{driverProfileId:id,status:{in:['DISPATCHED','AT_PICKUP','ON_TRIP','IN_PROGRESS']}}})) {
      await tx.driverProfile.updateMany({where:{id,status:'ON_TRIP'},data:{status:'AVAILABLE'}});
    }
  }
  return updated;
}

export async function updateSupplierCommitment(code:string, guest:Guest|null, authorize:(tx:DB,h:RateHold)=>Promise<void>) {
  return prisma.$transaction(async tx=>{
    const hold = await lockedCommitment(tx,code);
    await authorize(tx,hold);
    if (hold.quoteId || hold.bookingId || !hold.buyerOrgId || !hold.requestHash) {
      throw new InventoryConflictError('Use the original checkout or reservation to update this commitment.');
    }
    if (guest) {
      if (hold.status!=='CONVERTED') await commitService(tx,hold,guest);
    } else {
      if (!['CONVERTED','RELEASED'].includes(hold.status)) throw new InventoryConflictError('No reservation to cancel.');
      await cancelService(tx,hold);
    }
    const updated = await tx.rateHold.findUniqueOrThrow({where:{id:hold.id}});
    return {...serializeRateHold(updated),reservationId:updated.reservationId};
  },{timeout:20000});
}

// Desk holds already occupy bookedUnits. Expire only explicitly timed,
// unpaid desk holds. A paid supplier request remains an operations decision.
export async function expireDeskHolds(now = new Date()) {
  const candidates = await prisma.hotelReservation.findMany({
    where:{status:'Hold',holdUntil:{lte:now},advanceReceived:0,paymentStatus:'Unpaid'},
    orderBy:{holdUntil:'asc'},take:200,
  });
  for (const stay of candidates) {
    if (stay.idempotencyKey?.startsWith('marketplace:')) continue;
    await prisma.$transaction(async tx=>{
      const claim = await tx.hotelReservation.updateMany({where:{id:stay.id,status:'Hold',updatedAt:stay.updatedAt,holdUntil:{lte:now}},
        data:{status:'Cancelled',lifecycleStatus:'EXPIRED',confirmationStage:'EXPIRED',secureToken:null}});
      if (claim.count) await releaseHotelInventory(tx,stay);
    });
  }
}
