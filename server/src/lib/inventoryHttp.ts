import type { RequestHandler, Response } from 'express';
import { z } from 'zod';
import type { AuthRequest } from '../middleware/authMiddleware';
import type { CorrelatedRequest } from '../middleware/requestCorrelation';
import { inventoryConflict, InventoryForbiddenError, normalizeUtcDate } from './inventoryPolicy';

export class RequestError extends Error {
  constructor(public status:400 | 404, message:string) { super(message); }
}

export function isSchemaNotReadyError(error: unknown): boolean {
  const err = error as { code?: string; meta?: { code?: string }; message?: string } | null;
  const code = err?.code || err?.meta?.code;
  if (code === 'P2021' || code === 'P2022' || code === '42P01' || code === '42883') return true;
  const msg = String(err?.message || '').toLowerCase();
  return (
    (msg.includes('does not exist') &&
      (msg.includes('table') || msg.includes('relation') || msg.includes('column') || msg.includes('function'))) ||
    msg.includes('kc_settlement_members')
  );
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
    const correlationId = (req as CorrelatedRequest).correlationId || 'unknown';
    try {
      await handle(req, res);
    } catch (error) {
      if (error instanceof RequestError) return res.status(error.status).json({error:error.message, correlationId});
      if (error instanceof z.ZodError) return res.status(400).json({error:'Invalid request fields.', correlationId});
      if (error instanceof InventoryForbiddenError) return res.status(403).json({error:error.message, correlationId});
      const conflict = inventoryConflict(error);
      if (conflict) return res.status(409).json({...conflict, correlationId});
      if (isSchemaNotReadyError(error)) {
        console.error('[Inventory] Schema not ready', JSON.stringify({
          correlationId,
          route: req.route?.path || req.path,
          code: (error as { code?: string })?.code || 'SCHEMA_NOT_READY',
        }));
        return res.status(503).json({
          error: 'This service is temporarily unavailable while database migrations are pending.',
          code: 'SCHEMA_NOT_READY',
          correlationId,
        });
      }
      console.error('[Inventory] Request failed', JSON.stringify({
        correlationId,
        route: req.route?.path || req.path,
        code: (error as { code?: string })?.code,
      }));
      res.status(500).json({error:'Unable to complete the request.', correlationId});
    }
  };
}
