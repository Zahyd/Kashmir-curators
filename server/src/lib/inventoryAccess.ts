import type { Prisma, RateHold } from '@prisma/client';
import type { AuthRequest } from '../middleware/authMiddleware';
import { InventoryForbiddenError, inventoryType } from './inventoryPolicy';
import { DEFAULT_TENANT_ID } from './tenant';
import { parsePermittedHotelIds } from './propertyScope';
import { findPortalAccessKeyByRawKey } from './portalKeyUtils';

const denied = () => new InventoryForbiddenError('Inventory access denied.');
type DB = Prisma.TransactionClient;

// Long-lived streams must not retain permissions from an old ticket. Re-read
// both identity and tenant grants on each batch, including during reconnect.
export async function inventoryScope(db:DB, req:Pick<AuthRequest,'user'|'tenantId'>) {
  const user = req.user;
  // A short-lived SSE ticket authenticates the handshake. Subsequent batches
  // still require the current key/session version, role and active membership.
  if (!user?.id || (user.exp && user.tokenUse!=='sse_ticket' && user.exp*1000<=Date.now())) throw denied();
  const organizationId = req.tenantId || user.organizationId || DEFAULT_TENANT_ID;
  const role = String(user.role).toLowerCase();
  let hotels = parsePermittedHotelIds(user.propertyScope);
  let supplierIds:string[]|undefined;
  let commissionPct = 0;
  if (user.accessKey) {
    const key = await findPortalAccessKeyByRawKey(user.accessKey,db);
    if (!key || key.status!=='ACTIVE' || (key.expiresAt && key.expiresAt<=new Date()) ||
        (key.organizationId || DEFAULT_TENANT_ID)!==organizationId ||
        !((key.portalType==='HOSPITALITY' && role==='hospitality') || (key.portalType==='OPERATIONS' && role==='operations'))) throw denied();
    const live = parsePermittedHotelIds(key.propertyScope);
    if (live) hotels = hotels ? hotels.filter(id=>live.includes(id)) : live;
  } else {
    if (user.inventorySessionId && !await db.session.findFirst({
      where:{id:user.inventorySessionId,userId:user.id,expiresAt:{gt:new Date()}},select:{id:true},
    })) throw denied();
    const current = await db.user.findUnique({where:{id:user.id},select:{role:true,organizationId:true,sessionVersion:true}});
    if (!current || current.role.toLowerCase()!==role ||
        (user.sessionVersion!==undefined && Number(user.sessionVersion)!==current.sessionVersion)) throw denied();
    const membership = await db.organizationMembership.findFirst({where:{userId:user.id,organizationId}});
    if (membership && membership.status!=='ACTIVE') throw denied();
    const primary = current.organizationId || (['admin','operations'].includes(role) ? DEFAULT_TENANT_ID : null);
    if (primary!==organizationId && (!membership || membership.role!==role)) throw denied();
    if (role==='supplier' || role==='vendor') {
      const supplier = await db.supplier.findUnique({where:{userId:user.id}});
      if (!supplier || supplier.organizationId!==organizationId || !['APPROVED','VERIFIED'].includes(supplier.verificationStatus)) throw denied();
      supplierIds = [user.id,supplier.id];
    } else if (role==='agent') {
      const profile = await db.agentProfile.findUnique({where:{userId:user.id}});
      if (!profile || profile.organizationId!==organizationId || profile.status!=='APPROVED') throw denied();
      commissionPct = profile.commissionPct;
    } else if (!['admin','director','operations','hospitality'].includes(role)) throw denied();
  }
  const org = await db.organization.findUnique({where:{id:organizationId},select:{status:true,type:true}});
  if (org?.status!=='ACTIVE' || (role==='agent' && org.type!=='AGENCY')) throw denied();
  return {role,organizationId:String(organizationId),hotels,supplierIds,userId:String(user.id),commissionPct};
}
type Scope = Awaited<ReturnType<typeof inventoryScope>>;

export async function authorizeResource(db:DB, scope:Scope, entityType:string, itemId:string) {
  const type = inventoryType(entityType);
  if ((scope.hotels || scope.role==='hospitality') &&
      (type!=='HOTEL' || (scope.hotels && !scope.hotels.includes(itemId)))) throw denied();
  if (scope.role==='agent') return; // Distribution is checked under lock by inspectInventory.
  const where = {id:itemId};
  const source = type==='HOTEL' ? await db.hotel.findUnique({where}) : type==='CAB' ? await db.cab.findUnique({where}) :
    type==='PACKAGE' ? await db.package.findUnique({where}) : await db.vendorListing.findUnique({where});
  if (!source || (source.organizationId || DEFAULT_TENANT_ID)!==scope.organizationId ||
      ('vendorId' in source && scope.supplierIds && !scope.supplierIds.includes(source.vendorId))) throw denied();
}

export async function authorizeConversion(tx:DB,req:AuthRequest,hold:RateHold) {
  const scope = await inventoryScope(tx,req);
  if (scope.role==='agent' || scope.organizationId!==(hold.supplierOrgId ?? DEFAULT_TENANT_ID)) throw denied();
  await authorizeResource(tx,scope,hold.entityType,hold.itemId);
}

export async function permittedListings(db:DB,scope:Scope) {
  if (!scope.supplierIds) return null;
  const rows = await db.vendorListing.findMany({where:{organizationId:scope.organizationId,
    vendorId:{in:scope.supplierIds}},select:{id:true}});
  return new Set(rows.map(l=>l.id));
}

export async function eventFilter(db:DB,scope:Scope):Promise<Prisma.InventoryChangeWhereInput> {
  const where:Prisma.InventoryChangeWhereInput = {organizationId:scope.organizationId};
  if (scope.hotels || scope.role==='hospitality') {
    where.entityType = 'HOTEL';
    if (scope.hotels) where.itemId = {in:scope.hotels};
  } else if (scope.supplierIds) {
    const listings = await permittedListings(db,scope);
    where.OR = [{entityType:{not:'LISTING'}},{entityType:'LISTING',itemId:{in:[...listings!]}}];
  }
  return where;
}
