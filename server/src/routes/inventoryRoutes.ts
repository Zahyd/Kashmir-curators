import { Router, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { authenticateToken, type AuthRequest } from '../middleware/authMiddleware';
import { authenticateSseStream } from '../lib/sseTickets';
import prisma from '../lib/prisma';
import { acquireHoldInTransaction, acquireSupplyHold, expireStaleRateHolds, inspectInventory, inventoryConflict, InventoryConflictError, InventoryForbiddenError, normalizeUtcDate,
  releaseRateHold, serializeRateHold, SERVICE_TYPES, SLOT_TIME } from '../lib/inventoryExchange';
import { updateSupplierCommitment } from '../lib/inventoryCommitments';
import { authorizeConversion, authorizeResource, eventFilter, inventoryScope } from '../lib/inventoryAccess';

const router = Router();
const selection = z.object({
  entityType:z.enum(SERVICE_TYPES),itemId:z.string().trim().min(1).max(120),
  roomCategory:z.string().trim().min(1).max(120).optional(),slotStart:z.string().regex(SLOT_TIME).optional(),
  startDate:z.string().min(10).max(35),endDate:z.string().min(10).max(35).optional(),
  quantityHeld:z.number().int().positive().max(10000).default(1),
  partySize:z.number().int().positive().max(10000).optional(),ttlMinutes:z.number().int().positive().optional(),
  expectedVersion:z.string().regex(/^[a-f0-9]{64}$/).optional(),
}).strict();
const guest = z.object({name:z.string().trim().min(1).max(200),phone:z.string().max(40).optional(),
  pickup:z.string().trim().min(1).max(250).optional(),drop:z.string().trim().min(1).max(250).optional()}).strict();
router.use((_req,res,next)=>{res.setHeader('Cache-Control','private, no-store, no-transform'); next();});

const retryKey = z.string().trim().min(1).max(160);
const holdSelection = selection.extend({requestKey:retryKey.optional()});
const priceFreezeSelection = selection.extend({
  requestKey:retryKey.optional(),
  ttlMinutes:z.number().int().min(60).max(2880).default(2880),
});
async function requestSelection(req:AuthRequest,data:z.infer<typeof selection>) {
  const scope = await inventoryScope(prisma,req);
  await authorizeResource(prisma,scope,data.entityType,data.itemId);
  return {scope,params:{...data,buyerOrgId:scope.organizationId,heldByUserId:scope.userId}};
}

router.post('/availability',authenticateToken,async (req:AuthRequest,res)=>{
  const {params} = await requestSelection(req,selection.parse(req.body));
  if (normalizeUtcDate(params.startDate)<normalizeUtcDate(new Date())) throw new InventoryConflictError('Choose a current or future date.');
  const view = await prisma.$transaction(async tx=>(await inspectInventory(tx,params)).view,{isolationLevel:'RepeatableRead'});
  res.json(view);
});
router.post('/holds',authenticateToken,async (req:AuthRequest,res)=>{
  const {requestKey,...data} = holdSelection.parse(req.body);
  const {params,scope} = await requestSelection(req,data);
  if (scope.role!=='agent' || scope.hotels) throw new InventoryForbiddenError('An approved agency is required.');
  const idempotencyKey = retryKey.parse(req.get('Idempotency-Key') ?? requestKey);
  if (requestKey && requestKey!==idempotencyKey) return res.status(400).json({error:'Conflicting request keys.'});
  const hold = await acquireSupplyHold({...params,idempotencyKey});
  res.status(201).json({hold});
});
router.delete('/holds/:code',authenticateToken,async (req:AuthRequest,res)=>{
  const scope = await inventoryScope(prisma,req);
  if (scope.role!=='agent' || scope.hotels) throw new InventoryForbiddenError('Agency access required.');
  const hold = await releaseRateHold(String(req.params.code),scope.organizationId,false,prisma,scope.userId);
  if (!hold) return res.status(404).json({error:'Unknown hold.'});
  res.json({hold});
});

// 48-Hour Traveller Price-Freeze Holds (real RateHold engine, anti-hoarding cap of 2 active per user)
router.get('/price-freeze/mine',authenticateToken,async (req:AuthRequest,res)=>{
  const userId = String(req.user?.id || '');
  if (!userId) return res.status(401).json({error:'Authentication required.'});
  await prisma.$transaction(async tx=>{
    const active = await tx.rateHold.findMany({
      where:{heldByUserId:userId,holdKind:'PRICE_FREEZE',status:'ACTIVE',expiresAt:{lte:new Date()}},
      select:{itemId:true},
    });
    for (const row of new Set(active.map(r=>r.itemId))) {
      await expireStaleRateHolds(tx,new Date(),row);
    }
  });
  const rows = await prisma.rateHold.findMany({
    where:{heldByUserId:userId,holdKind:'PRICE_FREEZE'},
    orderBy:{createdAt:'desc'},
    take:20,
  });
  res.json({freezes:rows.map(serializeRateHold)});
});

router.post('/price-freeze',authenticateToken,async (req:AuthRequest,res)=>{
  const userId = String(req.user?.id || '');
  if (!userId) return res.status(401).json({error:'Authentication required.'});
  const {requestKey,...data} = priceFreezeSelection.parse(req.body);
  const idempotencyKey = retryKey.parse(req.get('Idempotency-Key') ?? requestKey ?? `pf-${userId}-${data.itemId}-${data.startDate}`);
  if (requestKey && requestKey!==idempotencyKey) return res.status(400).json({error:'Conflicting request keys.'});
  const now = new Date();
  const startDay = normalizeUtcDate(data.startDate);
  if (startDay<normalizeUtcDate(now)) throw new InventoryConflictError('Choose a current or future date.');

  const hold = await prisma.$transaction(async tx=>{
    const stale = await tx.rateHold.findMany({
      where:{heldByUserId:userId,holdKind:'PRICE_FREEZE',status:'ACTIVE',expiresAt:{lte:now}},
      select:{itemId:true},
    });
    for (const itemId of new Set(stale.map(s=>s.itemId))) {
      await expireStaleRateHolds(tx,now,itemId);
    }
    const duplicate = await tx.rateHold.findFirst({
      where:{heldByUserId:userId,holdKind:'PRICE_FREEZE',status:'ACTIVE',itemId:data.itemId,startDate:startDay,expiresAt:{gt:now}},
      select:{id:true,holdCode:true},
    });
    if (duplicate) {
      throw new InventoryConflictError('You already have an active price freeze for these dates.',{holdCode:duplicate.holdCode});
    }
    const activeCount = await tx.rateHold.count({
      where:{heldByUserId:userId,holdKind:'PRICE_FREEZE',status:'ACTIVE',expiresAt:{gt:now}},
    });
    if (activeCount>=2) {
      throw new InventoryConflictError('You can hold up to 2 active price freezes at a time. Release one to freeze another.');
    }
    return acquireHoldInTransaction(tx,{
      ...data,
      buyerOrgId:null,
      heldByUserId:userId,
      holdKind:'PRICE_FREEZE',
      ttlMinutes:data.ttlMinutes,
      idempotencyKey,
    });
  });
  res.status(201).json({freeze:hold});
});

router.delete('/price-freeze/:code',authenticateToken,async (req:AuthRequest,res)=>{
  const userId = String(req.user?.id || '');
  if (!userId) return res.status(401).json({error:'Authentication required.'});
  const code = String(req.params.code || '').trim();
  const existing = await prisma.rateHold.findFirst({
    where:{OR:[{id:code},{holdCode:code}],holdKind:'PRICE_FREEZE'},
    select:{id:true,holdCode:true,heldByUserId:true},
  });
  if (!existing) return res.status(404).json({error:'Price freeze not found.'});
  if (existing.heldByUserId!==userId) return res.status(403).json({error:'Forbidden: this price freeze belongs to another account.'});
  const hold = await releaseRateHold(existing.holdCode,null,false,prisma,userId);
  res.json({freeze:hold});
});
router.post('/holds/:code/reserve',authenticateToken,async (req:AuthRequest,res)=>{
  res.json(await updateSupplierCommitment(String(req.params.code),guest.parse(req.body),
    (tx,hold)=>authorizeConversion(tx,req,hold)));
});
router.delete('/reservations/:code',authenticateToken,async (req:AuthRequest,res)=>{
  res.json(await updateSupplierCommitment(String(req.params.code),null,(tx,hold)=>authorizeConversion(tx,req,hold)));
});

function readCursor(req:AuthRequest) {
  const value = req.get('Last-Event-ID') ?? req.query.after;
  if (value===undefined) return undefined;
  return z.string().regex(/^(0|[1-9]\d{0,18})$/).transform(v=>BigInt(v))
    .refine(v=>v<=9223372036854775807n).parse(value);
}

export async function changes(db:Prisma.TransactionClient,req:AuthRequest,after?:bigint,limit=100) {
  const scope = await inventoryScope(db,req);
  const where = await eventFilter(db,scope);
  // An absent or pruned anchor requires an API snapshot. Return its high-water
  // mark first, so a concurrent commit during revalidation is replayed.
  if (after===undefined || (after!==0n && !await db.inventoryChange.findFirst({where:{...where,id:after},select:{id:true}}))) {
    const head = await db.inventoryChange.findFirst({where,orderBy:{id:'desc'},select:{id:true}});
    const cursor = String(head?.id ?? 0);
    return {reset:true,snapshotRequired:true,cursor,nextCursor:cursor,events:[],more:false,hasMore:false};
  }
  const rows = await db.inventoryChange.findMany({where:{...where,id:{gt:after}},orderBy:{id:'asc'},take:limit+1,
    select:{id:true,eventName:true,entityType:true,itemId:true,createdAt:true}});
  const events = rows.slice(0,limit).map(({id,...row})=>({...row,id:String(id)}));
  const cursor = events[events.length-1]?.id ?? String(after);
  const hasMore = rows.length>limit;
  return {reset:false,snapshotRequired:after===0n,cursor,nextCursor:cursor,events,more:hasMore,hasMore};
}
const batch = (req:AuthRequest,after?:bigint,limit?:number) =>
  prisma.$transaction(tx=>changes(tx,req,after,limit),{isolationLevel:'RepeatableRead'});
router.get(['/events','/sync'],authenticateToken,async (req:AuthRequest,res)=>{
  const limit = z.string().regex(/^[1-9]\d{0,2}$/).transform(Number).pipe(z.number().max(100)).optional().parse(req.query.limit);
  res.json(await batch(req,readCursor(req),limit));
});
router.get('/stream',authenticateSseStream,async (req:AuthRequest,res)=>{
  let after = readCursor(req);
  let timer:NodeJS.Timeout|undefined;
  let closed = false;
  res.on('close',()=>{closed=true;clearTimeout(timer);});
  const send = async () => {
    const page = await batch(req,after);
    if (closed) return;
    if (!res.headersSent) {
      res.set({'Content-Type':'text/event-stream','X-Accel-Buffering':'no'});
      res.flushHeaders();
    }
    let data = page.reset ? `id: ${page.cursor}\nevent: inventory.reset\ndata: {"cursor":"${page.cursor}"}\n\n` : '';
    for (const event of page.events) data += `id: ${event.id}\nevent: inventory.changed\ndata: ${JSON.stringify(event)}\n\n`;
    after = BigInt(page.cursor);
    const resume = () => {
      if (!closed) timer = setTimeout(()=>void send().catch(()=>res.end()),page.more ? 0 : 2000);
    };
    if (res.write(data || ': connected\n\n')) resume();
    else res.once('drain',resume);
  };
  await send();
});
router.use((error:unknown,_req:AuthRequest,res:Response,next:NextFunction)=>{
  if (error instanceof z.ZodError) return res.status(400).json({error:'Invalid inventory request.',issues:error.issues});
  if (error instanceof InventoryForbiddenError) {
    return res.status(error.statusCode).json({error:error.message,code:error.code});
  }
  const conflict = inventoryConflict(error);
  if (conflict) return res.status(409).json(conflict);
  next(error);
});
export default router;
