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

  // Log on response completion
  res.on('finish', () => {
    const duration = req.startTime ? Date.now() - req.startTime : 0;
    const status = res.statusCode;
    const logPrefix = `[HTTP] [${correlationId.slice(0, 8)}]`;
    const path = redactBookingLinks((req.originalUrl || req.url).split('?')[0]);
    const message = `${logPrefix} ${req.method} ${path} - ${status} (${duration}ms)`;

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
