import type { Response } from 'express';
import { z } from 'zod';
import { appCache } from '../lib/cache';
import { inventoryScope } from '../lib/inventoryAccess';
import { inventoryHandler, RequestError } from '../lib/inventoryHttp';
import prisma from '../lib/prisma';
import { DEFAULT_TENANT_ID } from '../lib/tenant';
import type { AuthRequest } from '../middleware/authMiddleware';
import type { TenantRequest } from '../middleware/tenantMiddleware';
import { communityImpact, impactRegions } from '../services/marketplace/communityImpact';
import { reliability } from '../services/marketplace/reliability';

function storefrontId(req:TenantRequest) {
  return req.storefrontTenantId && req.storefrontTenantId!==DEFAULT_TENANT_ID ? req.storefrontTenantId : null;
}

// An indexed journal head invalidates cached inventory outcomes across
// workers. The TTL bounds staleness for updates outside that journal.
async function publicAggregate(req:AuthRequest,res:Response,scope:string|null,parts:string[],compute:()=>Promise<unknown>) {
  const head = await prisma.inventoryChange.findFirst({
    where:scope ? {organizationId:scope} : {}, orderBy:{id:'desc'},select:{id:true},
  });
  const key = 'market-metrics:'+JSON.stringify([scope,String(head?.id ?? 0),...parts]);
  const cached = req.get('Cache-Control')==='no-cache' || req.query._refresh==='true' ? null : appCache.get(key);
  const result = cached ?? await compute();
  if (!cached) appCache.set(key,result,30);
  res.setHeader('X-Cache',cached ? 'HIT' : 'MISS');
  res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
  res.vary('X-Storefront-Host');
  res.vary('X-Forwarded-Host');
  res.json(result);
}

export const operatorReliability = inventoryHandler(async (req,res)=>{
  const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{0,119}$/).parse(req.params.slug);
  const storefront = storefrontId(req);
  const operator = await prisma.organization.findFirst({
    where:{slug,status:'ACTIVE',...(storefront ? {id:storefront} : {})},select:{id:true,updatedAt:true},
  });
  if (!operator) throw new RequestError(404,'Operator not found.');
  await publicAggregate(req,res,operator.id,['reliability',operator.updatedAt.toISOString()],
    ()=>reliability(prisma,{organizationId:operator.id,publicView:true}));
});

export const vendorReliability = inventoryHandler(async (req,res)=>{
  const result = await prisma.$transaction(async tx=>{
    const {organizationId,supplierIds,hotels} = await inventoryScope(tx,req);
    return reliability(tx,{organizationId,supplierIds,hotels,publicView:false});
  },{isolationLevel:'RepeatableRead'});
  res.json(result);
});

export const getCommunityImpact = inventoryHandler(async (req,res)=>{
  const names = impactRegions(req.query.regions);
  const storefront = storefrontId(req);
  await publicAggregate(req,res,storefront,['community',...names],()=>communityImpact(names,storefront));
});
