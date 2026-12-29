import type { RequestHandler, Response } from 'express';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/authMiddleware';
import { inventoryConflict, InventoryForbiddenError, normalizeUtcDate } from './inventoryPolicy';

export class RequestError extends Error {
  constructor(public status:400 | 404, message:string) { super(message); }
}

export const resourceId = z.string().trim().min(1).max(120);
export const serviceDay = z.string().trim().min(10).max(35).transform(value => {
  try {
    const day = normalizeUtcDate(value);
    if (day.getUTCFullYear() >= 1 && day.getUTCFullYear() <= 9999) return day;
  } catch { /* The input is invalid, not a capacity race. */ }
  throw new RequestError(400, 'Invalid service date.');
});

export function inventoryHandler(handle:(req:AuthRequest, res:Response)=>Promise<unknown>):RequestHandler {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    try {
      await handle(req, res);
    } catch (error) {
      if (error instanceof RequestError) return res.status(error.status).json({error:error.message});
      if (error instanceof z.ZodError) return res.status(400).json({error:'Invalid request fields.'});
      if (error instanceof InventoryForbiddenError) return res.status(403).json({error:error.message});
      const conflict = inventoryConflict(error);
      if (conflict) return res.status(409).json(conflict);
      console.error('[Inventory] Request failed', req.route?.path, (error as {code?:string})?.code);
      res.status(500).json({error:'Unable to complete the request.'});
    }
  };
}
