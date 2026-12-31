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

function isMissingJournalError(error: unknown): boolean {
  const err = error as { code?: string; message?: string } | null;
  if (err?.code === 'P2021') return true;
  const msg = String(err?.message || '').toLowerCase();
  return msg.includes('does not exist') && msg.includes('inventorychange');
}

let running = false;
export function startInventoryRealtime() {
  if (running) return;
  running = true;
  let cursor:bigint|undefined;
  let consecutiveFailures = 0;
  let missingSchemaLogged = false;
  const tick = async () => {
    let delay = 2000;
    try {
      if (cursor===undefined) {
        const head = await prisma.inventoryChange.findFirst({orderBy:{id:'desc'},select:{id:true}});
        cursor = head?.id ?? 0n;
      }
      if (missingSchemaLogged || consecutiveFailures > 0) {
        console.log('[Inventory] Journal recovered; live delivery resumed.');
        missingSchemaLogged = false;
        consecutiveFailures = 0;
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
    } catch (error) {
      consecutiveFailures += 1;
      delay = Math.min(60000, 10000 * 2 ** Math.min(consecutiveFailures - 1, 3));
      if (isMissingJournalError(error)) {
        if (!missingSchemaLogged || consecutiveFailures % 10 === 0) {
          missingSchemaLogged = true;
          console.error(
            `[Inventory] Schema pending migration (public.InventoryChange missing). Backing off live delivery to ${Math.round(delay / 1000)}s. Run \`npm run migrate:deploy\` in server/.`
          );
        }
      } else if (consecutiveFailures === 1 || consecutiveFailures % 5 === 0) {
        console.warn(`[Inventory] Journal unavailable (retry #${consecutiveFailures} in ${Math.round(delay / 1000)}s).`);
      }
    } finally {
      setTimeout(tick,delay).unref();
    }
  };
  void tick();
}
