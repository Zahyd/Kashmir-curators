import type { InventoryChange } from '@prisma/client';
import { inventoryScope, permittedListings } from './inventoryAccess';
import { InventoryForbiddenError } from './inventoryPolicy';
import prisma from './prisma';
import { realtimeBus, type InventoryTarget } from './realtimeBus';

const roles = new Set(['hospitality','operations','admin','director','agent','supplier','vendor']);
const pageSize = 200;
type Change = Pick<InventoryChange,'id'|'organizationId'|'entityType'|'itemId'|'eventName'>;

// Each transport has exactly one target. Multiple tabs with the same live
// grant share one authorization check per batch, independent of event count.
export async function deliverChanges(rows:Change[], targets:InventoryTarget[]) {
  const latest = new Map<string,Change>();
  for (const row of rows) latest.set(JSON.stringify([row.organizationId,row.entityType,row.itemId]),row);
  const changes = [...latest.values()].sort((a,b)=>a.id<b.id?-1:1);
  const tenants = new Set(rows.map(r=>r.organizationId));
  const groups = new Map<string,InventoryTarget[]>();
  for (const target of targets) {
    const {tenantId,user} = target;
    if (!tenants.has(tenantId) || !roles.has(user.role)) continue;
    const key = JSON.stringify([tenantId,user.id,user.role,user.sessionVersion,user.accessKey,user.propertyScope,
      user.inventorySessionId,user.tokenUse,user.exp]);
    const group = groups.get(key) ?? [];
    group.push(target);
    groups.set(key,group);
  }
  for (const group of groups.values()) {
    try {
      const scope = await inventoryScope(prisma,group[0]);
      const listings = await permittedListings(prisma,scope);
      for (const row of changes) {
        if (row.organizationId!==scope.organizationId ||
            ((scope.hotels || scope.role==='hospitality') && row.entityType!=='HOTEL') ||
            (scope.hotels && !scope.hotels.includes(row.itemId)) ||
            (listings && row.entityType==='LISTING' && !listings.has(row.itemId))) continue;
        for (const target of group) {
          realtimeBus.publishInventory(target,row.eventName,{id:String(row.id),entityType:row.entityType,itemId:row.itemId});
        }
      }
    } catch (error) {
      if (!(error instanceof InventoryForbiddenError)) console.warn('[Inventory] Could not authorize live delivery; replay available.');
    }
  }
}

let running = false;
export function startInventoryRealtime() {
  if (running) return;
  running = true;
  let cursor:bigint|undefined;
  const tick = async () => {
    let delay = 2000;
    try {
      if (cursor===undefined) {
        const head = await prisma.inventoryChange.findFirst({orderBy:{id:'desc'},select:{id:true}});
        cursor = head?.id ?? 0n;
      }
      const targets = realtimeBus.inventoryTargets().filter(t=>roles.has(t.user.role));
      if (!targets.length) return;
      const rows = await prisma.inventoryChange.findMany({
        where:{id:{gt:cursor},organizationId:{in:[...new Set(targets.map(t=>t.tenantId))]}},
        select:{id:true,organizationId:true,itemId:true,entityType:true,eventName:true},orderBy:{id:'asc'},take:pageSize,
      });
      if (rows.length) {
        await deliverChanges(rows,targets);
        cursor = rows[rows.length-1].id;
        if (rows.length===pageSize) delay = 50;
      }
    } catch {
      delay = 10000;
      console.warn('[Inventory] Journal unavailable. Retrying live delivery.');
    } finally {
      setTimeout(tick,delay).unref();
    }
  };
  void tick();
}
