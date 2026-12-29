import type { Booking, DisruptionImpact, Prisma, RecoveryProposal } from '@prisma/client';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { inventoryScope } from '../lib/inventoryAccess';
import { acquireHoldInTransaction, inspectInventory, InventoryConflictError, InventoryForbiddenError,
  normalizeRoomCategoryKey, normalizeUtcDate } from '../lib/inventoryExchange';
import { inventoryHandler, RequestError, resourceId } from '../lib/inventoryHttp';
import prisma from '../lib/prisma';
import { DEFAULT_TENANT_ID } from '../lib/tenant';
import type { AuthRequest } from '../middleware/authMiddleware';
import { continuityResource, lockedAdvisory, serviceFields, validateWindow } from './continuityResources';

type DB = Prisma.TransactionClient;
const staff = ['admin','director','operations'];
const proposalInput = z.object({
  ...serviceFields,
  quantity:z.number().int().positive().max(10000),
  partySize:z.number().int().positive().max(10000),
}).strict();
const deny = ()=>new InventoryForbiddenError('Access to this recovery is denied.');
const unavailable = ()=>new InventoryConflictError('The replacement is no longer available. Request a new proposal.');

async function assignedAgent(tx:DB,impact:DisruptionImpact,booking:Booking,organizationId:string,agentId:string) {
  // Booking.details may contain customer-supplied JSON. Only a persisted
  // impact link or a converted checkout commitment establishes assignment.
  let inquiryId = impact.inquiryId;
  if (!inquiryId) {
    const commitment = await tx.rateHold.findFirst({
      where:{bookingId:booking.id,supplierOrgId:organizationId,status:'CONVERTED',heldByUserId:booking.userId},
      select:{quoteId:true},
    });
    if (!commitment?.quoteId) return false;
    const quote = await tx.inquiryQuote.findFirst({
      where:{id:commitment.quoteId,organizationId,status:'ACCEPTED'},select:{inquiryId:true},
    });
    inquiryId = quote?.inquiryId ?? null;
  }
  if (!inquiryId) return false;
  await tx.$queryRaw`SELECT id FROM "Inquiry" WHERE id=${inquiryId} FOR SHARE`;
  return !!await tx.inquiry.findFirst({where:{id:inquiryId,userId:booking.userId,organizationId,agentId,
    leadStage:{notIn:['LOST','CANCELLED','COMPLETED']}},select:{id:true}});
}

async function recoveryContext(tx:DB, req:AuthRequest, impactId:string, approving:boolean) {
  await tx.$queryRaw`SELECT id FROM "DisruptionImpact" WHERE id=${impactId} FOR UPDATE`;
  const impact = await tx.disruptionImpact.findUnique({where:{id:impactId}});
  if (!impact?.bookingId) throw new RequestError(404,'Booking impact not found.');
  // A booking can be affected by more than one advisory. Serialize approvals
  // across *all* its impacts, including approvals for different assets.
  await tx.$queryRaw`SELECT id FROM "Booking" WHERE id=${impact.bookingId} FOR UPDATE`;
  const booking = await tx.booking.findUnique({where:{id:impact.bookingId}});
  if (!booking) throw new RequestError(404,'Original booking not found.');
  const organizationId = booking.organizationId ?? DEFAULT_TENANT_ID;
  if (impact.organizationId!=null && impact.organizationId!==organizationId) throw deny();
  const user = req.user;
  const role = String(user?.role).toLowerCase();
  if (approving && ['user','customer','traveller','tourist'].includes(role)) {
    if (user.accessKey || user.id!==booking.userId || (user.organizationId && req.tenantId!==organizationId)) throw deny();
    const current = await tx.user.findUnique({where:{id:booking.userId},select:{role:true,organizationId:true,sessionVersion:true}});
    if (!current || current.role.toLowerCase()!==role ||
        (user.sessionVersion!==undefined && current.sessionVersion!==user.sessionVersion)) throw deny();
    const membership = await tx.organizationMembership.findFirst({where:{userId:booking.userId,organizationId}});
    if ((membership && membership.status!=='ACTIVE') ||
        (current.organizationId && current.organizationId!==organizationId && !membership)) throw deny();
    const operator = await tx.organization.findUnique({where:{id:organizationId},select:{status:true}});
    if (operator?.status!=='ACTIVE') throw deny();
  } else {
    const scope = await inventoryScope(tx,req);
    // A hotel-only grant cannot authorize a change to the whole trip.
    if (scope.organizationId!==organizationId || scope.hotels) throw deny();
    if (!staff.includes(scope.role) && !(approving && scope.role==='agent' &&
        await assignedAgent(tx,impact,booking,organizationId,scope.userId))) throw deny();
  }
  return {impact,booking,organizationId};
}

async function requireOpenRecovery(tx:DB, impact:DisruptionImpact, booking:Booking) {
  if (!['DETECTED','NOTIFIED','ALTERNATIVE_PROPOSED'].includes(impact.status) ||
      !['pending','confirmed'].includes(booking.status.toLowerCase()) ||
      ['CANCELLED','COMPLETED','PAYMENT_PENDING','REFUNDED'].includes(booking.stage)) {
    throw new InventoryConflictError('This impact or original booking is no longer open for recovery.');
  }
  await lockedAdvisory(tx,impact.advisoryId);
  const winner = await tx.recoveryProposal.findFirst({
    where:{bookingId:booking.id,status:{in:['APPROVED','SUPPLIER_CONFIRMED','RECOVERED']}},
  });
  if (!winner) return;
  const prior = winner.holdId ? await tx.rateHold.findUnique({where:{id:winner.holdId}}) : null;
  if (winner.status==='APPROVED' && prior && (['RELEASED','EXPIRED'].includes(prior.status) ||
      (prior.status==='ACTIVE' && prior.expiresAt<=new Date()))) {
    await tx.recoveryProposal.updateMany({where:{id:winner.id,status:'APPROVED'},data:{status:'EXPIRED'}});
    return;
  }
  throw new InventoryConflictError('A replacement has already been approved for this booking.');
}

export function proposalView(p:RecoveryProposal, hold?:{status:string;expiresAt:Date}|null) {
  const elapsed = (p.status==='PROPOSED' && p.expiresAt<=new Date()) ||
    (p.status==='APPROVED' && hold &&
      (['RELEASED','EXPIRED'].includes(hold.status) || (hold.status==='ACTIVE' && hold.expiresAt<=new Date())));
  return {proposal:{
    id:p.id,impactId:p.impactId,bookingId:p.bookingId,entityType:p.entityType,itemId:p.itemId,
    startDate:p.startDate.toISOString().slice(0,10),endDate:p.endDate.toISOString().slice(0,10),
    quantity:p.quantity,partySize:p.partySize,roomCategory:p.roomCategory,slotStart:p.slotStart,
    priceSnapshot:p.priceSnapshot,status:elapsed ? 'EXPIRED' : p.status,expiresAt:p.expiresAt,
    approvedAt:p.approvedAt,holdExpiresAt:hold?.expiresAt ?? null,
  }};
}

export const createRecoveryProposal = inventoryHandler(async (req,res)=>{
  const impactId = resourceId.parse(req.params.impactId);
  const data = proposalInput.parse(req.body);
  validateWindow(data,data.quantity);
  const result = await prisma.$transaction(async tx=>{
    const {impact,booking,organizationId} = await recoveryContext(tx,req,impactId,false);
    await requireOpenRecovery(tx,impact,booking);
    const {entityType:type,itemId} = data;
    const {supplierId} = await continuityResource(tx,organizationId,type,itemId);
    const original = await tx.rateHold.findFirst({where:{bookingId:booking.id,status:'CONVERTED'},
      select:{entityType:true,itemId:true}});
    if (original?.entityType===type && original.itemId===itemId) {
      throw new InventoryConflictError('Choose a different replacement resource.');
    }
    const roomCategory = data.roomCategory ? normalizeRoomCategoryKey(data.roomCategory) : null;
    const selection = {...data,roomCategory,quantityHeld:data.quantity,storefrontId:organizationId};
    const {view,rows,driverProfileId} = await inspectInventory(tx,selection);
    if (!view.canHold) throw unavailable();
    if (roomCategory && roomCategory!=='STANDARD' && !rows.some(r=>r.roomCategoryName===roomCategory)) {
      const categories = await tx.roomCategory.findMany({where:{hotelId:itemId},select:{name:true}});
      if (!categories.some(c=>normalizeRoomCategoryKey(c.name)===roomCategory)) throw unavailable();
    }
    const proposal = await tx.recoveryProposal.create({data:{
      ...data,roomCategory,impactId,organizationId,bookingId:booking.id,
      supplierId,resourceKey:rows[0]?.resourceKey ?? null,driverProfileId:driverProfileId ?? null,
      hotelId:type==='HOTEL' ? itemId : null,cabId:type==='CAB' ? itemId : null,
      vendorListingId:type==='LISTING' ? itemId : null,priceSnapshot:view.price,
      createdById:String(req.user.id),status:'PROPOSED',expiresAt:new Date(Date.now()+30*60_000),
    }});
    return proposalView(proposal);
  });
  res.status(201).json(result);
});

export const approveRecoveryProposal = inventoryHandler(async (req,res)=>{
  const impactId = resourceId.parse(req.params.impactId);
  const id = resourceId.parse(req.params.proposalId);
  z.object({}).strict().parse(req.body ?? {});
  const result = await prisma.$transaction(async tx=>{
    const {impact,booking,organizationId} = await recoveryContext(tx,req,impactId,true);
    const proposal = await tx.recoveryProposal.findFirst({where:{id,impactId,organizationId,bookingId:booking.id}});
    if (!proposal) throw new RequestError(404,'Replacement proposal not found.');
    // Authorization precedes replay. An expired approval never buys another hold.
    if (proposal.holdId) {
      const hold = await tx.rateHold.findUnique({where:{id:proposal.holdId},select:{status:true,expiresAt:true}});
      return proposalView(proposal,hold);
    }
    if (proposal.status!=='PROPOSED' || proposal.expiresAt<=new Date() ||
        proposal.startDate<normalizeUtcDate(new Date()) ||
        (proposal.hotelId ?? proposal.cabId ?? proposal.vendorListingId)!==proposal.itemId) throw unavailable();
    await requireOpenRecovery(tx,impact,booking);
    const {entityType,itemId,roomCategory,slotStart,quantity,partySize,startDate,endDate} = proposal;
    let held;
    try {
      const resource = await continuityResource(tx,organizationId,entityType,itemId);
      if (resource.supplierId!==proposal.supplierId) throw unavailable();
      // No buyer organization: a traveller's recovery must use the retail
      // tariff and cannot be converted through the supplier B2B endpoint.
      held = await acquireHoldInTransaction(tx,{
        entityType,itemId,roomCategory,slotStart,quantityHeld:quantity,partySize,startDate,endDate,
        storefrontId:organizationId,heldByUserId:booking.userId,requestKey:`recovery:${id}`,
        onCreated:async (_tx,hold)=>{
          if (hold.resourceKey!==proposal.resourceKey || (hold.driverProfileId ?? null)!==proposal.driverProfileId) {
            throw unavailable();
          }
        },
      });
    } catch (error) {
      if (error instanceof InventoryForbiddenError || error instanceof RequestError) throw unavailable();
      throw error;
    }
    if (held.status!=='ACTIVE' || held.supplierOrgId!==organizationId ||
        !isDeepStrictEqual(held.price,proposal.priceSnapshot)) {
      throw new InventoryConflictError('Replacement terms have changed. Request a new proposal.');
    }
    const approvedAt = new Date();
    if (proposal.expiresAt<=approvedAt || new Date(held.expiresAt)<=approvedAt) throw unavailable();
    const claimed = await tx.recoveryProposal.updateMany({
      where:{id,status:'PROPOSED',holdId:null,expiresAt:{gt:approvedAt}},
      data:{status:'APPROVED',approvedAt,approvedById:String(req.user.id),holdId:held.dbId},
    });
    if (claimed.count !== 1) throw unavailable();
    const updated = await tx.recoveryProposal.findUnique({where:{id}});
    if (!updated) throw unavailable();
    return proposalView(updated,{status:held.status,expiresAt:new Date(held.expiresAt)});
  });
  res.json(result);
});
