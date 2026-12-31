import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';
import { redactBookingLinks } from '../lib/sentryScrub';

export interface CorrelatedRequest extends Request {
  correlationId?: string;
  startTime?: number;
}

/**
 * Attaches a unique correlation ID to every incoming request
 * and logs request completion with duration and status code.
 */
export const requestCorrelationMiddleware = (req: CorrelatedRequest, res: Response, next: NextFunction) => {
  const correlationId = (req.headers['x-correlation-id'] as string) || randomUUID();
  req.correlationId = correlationId;
  req.startTime = Date.now();

  res.setHeader('X-Correlation-ID', correlationId);

  // Log on response completion (structured JSON in production for Render/log aggregation)
  res.on('finish', () => {
    const durationMs = req.startTime ? Date.now() - req.startTime : 0;
    const status = res.statusCode;
    const path = redactBookingLinks((req.originalUrl || req.url).split('?')[0]);
    const isProd = process.env.NODE_ENV === 'production';

    if (isProd && status >= 400) {
      const entry = JSON.stringify({
        ts: new Date().toISOString(),
        level: status >= 500 ? 'error' : 'warn',
        event: 'http_request',
        correlationId,
        method: req.method,
        path,
        status,
        durationMs,
        ...(typeof (req as { tenantId?: string }).tenantId === 'string'
          ? { tenantId: (req as { tenantId?: string }).tenantId }
          : {}),
      });
      if (status >= 500) console.error(entry);
      else console.warn(entry);
      return;
    }

    const logPrefix = `[HTTP] [${correlationId.slice(0, 8)}]`;
    const message = `${logPrefix} ${req.method} ${path} - ${status} (${durationMs}ms)`;

    if (status >= 500) {
      console.error(message);
    } else if (status >= 400) {
      console.warn(message);
    } else if (process.env.NODE_ENV === 'development') {
      console.log(message);
    }
  });

  next();
};

export default requestCorrelationMiddleware;
