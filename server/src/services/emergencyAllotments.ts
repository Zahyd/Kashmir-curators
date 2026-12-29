import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { authorizeResource, inventoryScope } from '../lib/inventoryAccess';
import { blackoutDates, buildStayDates, fleetAvailability, InventoryConflictError, InventoryForbiddenError,
  normalizeRoomCategoryKey, physicalAvailability, SLOT_TIME, upsertSupplyAllotment } from '../lib/inventoryExchange';
import { inventoryHandler, RequestError, resourceId } from '../lib/inventoryHttp';
import { DEFAULT_TENANT_ID } from '../lib/tenant';
import { continuityResource, lockedAdvisory, requireEmergencyAdvisory, serviceFields, validateWindow } from './continuityResources';

// A release is an explicit new ceiling. A retry cannot increment the same
// capacity twice, unblock a closed pool or change any existing tariff.
const publication = z.object({
  ...serviceFields,
  advisoryId:resourceId,
  totalUnits:z.number().int().positive().max(10000),
  slotEnd:z.string().regex(SLOT_TIME).optional(),
}).strict();

export const publishEmergencyAllotment = inventoryHandler(async (req,res)=>{
  const {advisoryId,...data} = publication.parse(req.body);
  const {entityType:type,itemId:id,slotStart,slotEnd,totalUnits} = data;
  validateWindow(data,totalUnits);
  if (!!slotStart!==!!slotEnd || (slotStart && slotEnd && slotStart>=slotEnd)) {
    throw new RequestError(400,'Choose a complete service slot.');
  }
  const organizationId = String(req.tenantId || req.user.organizationId || DEFAULT_TENANT_ID);
  const actionId = randomUUID();
  const days = buildStayDates(data.startDate,data.endDate);
  let release: {supplierId:string|null;locations:string[];actor:string} | undefined;
  const rows = await upsertSupplyAllotment({
    ...data,organizationId,
    authorize:async tx=>{
      const scope = await inventoryScope(tx,req);
      if (scope.organizationId!==organizationId || scope.role==='agent') throw new InventoryForbiddenError('Access denied.');
      await authorizeResource(tx,scope,type,id);
      const asset = await continuityResource(tx,organizationId,type,id,scope.supplierIds);
      const advisory = await lockedAdvisory(tx,advisoryId);
      requireEmergencyAdvisory(advisory,asset.locations,data);
      const blocked = blackoutDates(asset.blackouts);
      if (days.some(day=>blocked.includes(day.toISOString().slice(0,10)))) {
        throw new InventoryConflictError('A blackout prevents emergency publication.');
      }
      release = {...asset,actor:scope.userId};
    },
    onPublished:async (tx,before,after)=>{
      if (!release || after.length!==days.length ||
          before.some(row=>row.isBlocked || row.totalUnits>=totalUnits || (row.slotEnd ?? null)!==(slotEnd ?? null))) {
        throw new InventoryConflictError('Emergency inventory must increase every selected open pool without changing its slots.');
      }
      if (type==='HOTEL') {
        const category = normalizeRoomCategoryKey(data.roomCategory);
        const daily = new Map<string,number[]>();
        await physicalAvailability(tx,[id],days,{categories:new Map([[id,category]]),daily});
        const free = daily.get(id);
        if (free && after.some((r,i)=>r.totalUnits-r.heldUnits-r.bookedUnits>free[i])) {
          throw new InventoryConflictError('The physical room register cannot support this release.');
        }
      } else if (type==='CAB') {
        const cab = await tx.cab.findUnique({where:{id},select:{driverProfileId:true}});
        if (cab?.driverProfileId) await tx.$queryRaw`SELECT id FROM "DriverProfile" WHERE id=${cab.driverProfileId} FOR UPDATE`;
        if ((await fleetAvailability(tx,[id],days)).get(id)!==1) {
          throw new InventoryConflictError('The vehicle or driver is unavailable.');
        }
      }
      const {supplierId,actor,locations} = release;
      requireEmergencyAdvisory(await lockedAdvisory(tx,advisoryId),locations,data);
      const previous = new Map(before.map(row=>[row.id,row.totalUnits]));
      await tx.emergencyAllotment.createMany({data:after.map(row=>({
        actionId,advisoryId,organizationId,supplierId,authorizedById:actor,allotmentId:row.id,
        resourceKey:row.resourceKey,allotmentDate:row.allotmentDate,previousUnits:previous.get(row.id) ?? 0,totalUnits,
      }))});
    },
  });
  res.status(201).json({actionId,advisoryId,allotments:rows.map(({id,resourceKey,allotmentDate,totalUnits})=>
    ({id,resourceKey,allotmentDate,totalUnits}))});
});
