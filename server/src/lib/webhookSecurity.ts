import crypto from 'crypto';
import { Request } from 'express';

export interface WebhookSignatureCheckResult {
  valid: boolean;
  statusCode?: number;
  error?: string;
}

/**
 * Extracts raw payload bytes attached by express.json verify hook or falls back only in non-production.
 */
export function getRawWebhookPayload(req: Request): Buffer | null {
  const rawBody = (req as any).rawBody;
  if (rawBody !== undefined && rawBody !== null) {
    return Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
  }
  if (process.env.NODE_ENV === 'production') {
    return null;
  }
  return Buffer.from(JSON.stringify(req.body || {}), 'utf8');
}

/**
 * Verifies Meta-style `x-hub-signature-256: sha256=<hex>` HMAC signatures in constant time.
 */
export function verifyMetaHmacSignature(
  req: Request,
  secret: string | undefined,
  options?: { allowUnverifiedEnvFlag?: string }
): WebhookSignatureCheckResult {
  const allowUnverified = options?.allowUnverifiedEnvFlag
    ? process.env[options.allowUnverifiedEnvFlag] === 'true'
    : false;

  if (!secret) {
    if (process.env.NODE_ENV === 'production' && !allowUnverified) {
      return {
        valid: false,
        statusCode: 503,
        error: 'Webhook signing secret is not configured on server',
      };
    }
    return { valid: true };
  }

  const signatureHeader = String(req.headers['x-hub-signature-256'] || '').trim();
  if (!signatureHeader.startsWith('sha256=')) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Missing or malformed x-hub-signature-256 header',
    };
  }

  const rawBody = getRawWebhookPayload(req);
  if (!rawBody) {
    return {
      valid: false,
      statusCode: 400,
      error: 'Raw request body unavailable for cryptographic verification',
    };
  }

  const expectedHex = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const providedHex = signatureHeader.slice('sha256='.length);

  const expectedBuf = Buffer.from(expectedHex, 'utf8');
  const providedBuf = Buffer.from(providedHex, 'utf8');
  if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return {
      valid: false,
      statusCode: 401,
      error: 'Invalid webhook HMAC signature',
    };
  }

  return { valid: true };
}

/**
 * Constant-time string comparison utility for signatures, recovery tokens, and webhook secrets.
 */
export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}
