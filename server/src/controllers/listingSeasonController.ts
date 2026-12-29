import type { ListingSeasonalRate, Prisma } from '@prisma/client';
import { z } from 'zod';
import { inventoryScope, authorizeResource } from '../lib/inventoryAccess';
import { lockSource } from '../lib/inventoryCapacity';
import { inventoryHandler, RequestError, resourceId, serviceDay } from '../lib/inventoryHttp';
import { InventoryConflictError, InventoryForbiddenError, validMoney } from '../lib/inventoryPolicy';
import prisma from '../lib/prisma';
import type { AuthRequest } from '../middleware/authMiddleware';

const fields = z.object({
  seasonName:z.string().trim().min(1).max(100),
  startDate:serviceDay, endDate:serviceDay,
  flatRate:z.number().refine(validMoney).nullish(),
  multiplier:z.number().positive().max(10).refine(n=>Number(n.toFixed(4))===n).nullish(),
  isActive:z.boolean().optional(),
}).strict();
const changes = fields.partial().extend({expectedUpdatedAt:z.string().datetime().optional()});

function serialize(rate:ListingSeasonalRate) {
  return {...rate, startDate:rate.startDate.toISOString().slice(0,10), endDate:rate.endDate.toISOString().slice(0,10),
    flatRate:rate.flatRate==null ? null : Number(rate.flatRate),
    multiplier:rate.multiplier==null ? null : Number(rate.multiplier)};
}

async function authorize(tx:Prisma.TransactionClient, req:AuthRequest, id:string) {
  const scope = await inventoryScope(tx,req);
  const listing = await tx.vendorListing.findUnique({where:{id},select:{organizationId:true}});
  if (!listing) throw new RequestError(404,'Listing not found.');
  if (listing.organizationId!==scope.organizationId || scope.role==='agent') {
    throw new InventoryForbiddenError('Listing access denied.');
  }
  await authorizeResource(tx,scope,'LISTING',id);
}

export const listingSeasonalRates = inventoryHandler(async (req,res)=>{
  const listingId = resourceId.parse(req.params.id);
  const rateId = req.params.rateId===undefined ? undefined : resourceId.parse(req.params.rateId);
  const result = await prisma.$transaction(async tx=>{
    if (req.method==='GET' || req.method==='HEAD') {
      await authorize(tx,req,listingId);
      const rates = await tx.listingSeasonalRate.findMany({where:{listingId},orderBy:[{startDate:'asc'},{id:'asc'}]});
      return rates.map(serialize);
    }

    // Read the revision before waiting on the parent. A racing PATCH/DELETE
    // must still match it after the lock, including within the same millisecond.
    const previous = rateId ? await tx.listingSeasonalRate.findFirst({where:{id:rateId,listingId}}) : null;
    await lockSource(tx,'LISTING',listingId);
    await authorize(tx,req,listingId);
    if (rateId && !previous) throw new RequestError(404,'Seasonal rate not found.');
    const revision = previous && {id:previous.id, listingId, updatedAt:previous.updatedAt};
    if (req.method==='DELETE' && revision) {
      const expected = z.string().datetime().optional().parse(req.query.expectedUpdatedAt);
      if (expected && +new Date(expected)!==+revision.updatedAt) throw new InventoryConflictError('Rate changed. Refresh the calendar.');
      await tx.listingSeasonalRate.delete({where:revision});
      return {success:true};
    }
    const {expectedUpdatedAt,...input} = changes.parse(req.body);
    if (!previous) fields.parse(req.body);
    if (!Object.keys(input).length) throw new RequestError(400,'Provide a seasonal rate change.');
    if (expectedUpdatedAt && (!previous || +new Date(expectedUpdatedAt)!==+previous.updatedAt)) {
      throw new InventoryConflictError('Rate changed. Refresh the calendar.');
    }
    const startDate = input.startDate ?? previous?.startDate;
    const endDate = input.endDate ?? previous?.endDate;
    const seasonName = input.seasonName ?? previous?.seasonName;
    const isActive = input.isActive ?? previous?.isActive ?? true;
    if (!startDate || !endDate || endDate<startDate || !seasonName) {
      throw new RequestError(400,'Provide a season name and an ordered date range.');
    }
    const flatRate = input.flatRate!==undefined ? input.flatRate : input.multiplier!=null ? null : previous?.flatRate ?? null;
    const multiplier = input.multiplier!==undefined ? input.multiplier : input.flatRate!=null ? null : previous?.multiplier ?? null;
    if ((flatRate==null)===(multiplier==null)) throw new RequestError(400,'Choose exactly one flat rate or multiplier.');
    if (isActive && await tx.listingSeasonalRate.findFirst({
      where:{listingId,isActive:true,startDate:{lte:endDate},endDate:{gte:startDate},...(rateId ? {id:{not:rateId}} : {})},
      select:{id:true},
    })) throw new InventoryConflictError('An active season already covers part of this date range.');
    const data = {seasonName,startDate,endDate,flatRate,multiplier,isActive};
    const saved = revision
      ? await tx.listingSeasonalRate.update({where:revision,data:{...data,updatedAt:new Date(Math.max(Date.now(),+revision.updatedAt+1))}})
      : await tx.listingSeasonalRate.create({data:{...data,listingId}});
    return serialize(saved);
  },{isolationLevel:req.method==='GET' || req.method==='HEAD' ? 'RepeatableRead' : 'ReadCommitted'});
  res.status(req.method==='POST' ? 201 : 200).json(result);
});
