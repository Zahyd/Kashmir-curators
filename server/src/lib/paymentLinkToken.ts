import crypto from 'crypto';

const DEFAULT_TTL_SECONDS = 14 * 24 * 60 * 60; // 14 days
const DOMAIN_TAG = 'kc-payment-link-v1';

function getSigningKey(): Buffer {
  const baseSecret = process.env.PAYMENT_LINK_SECRET || process.env.JWT_SECRET;
  if (!baseSecret) {
    throw new Error('Server signing secret missing for payment request tokens.');
  }
  return crypto.createHash('sha256').update(`${DOMAIN_TAG}:${baseSecret}`).digest();
}

function timingSafeHexEqual(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generates an unguessable, expiring HMAC-SHA256 token bound to a specific `paymentId`.
 * Format: `<expUnixBase36>.<hmacHex>`
 */
export function signPaymentRequestToken(
  paymentId: string,
  ttlSeconds: number = DEFAULT_TTL_SECONDS,
  nowMs: number = Date.now()
): string {
  const cleanId = String(paymentId || '').trim();
  if (!cleanId) {
    throw new Error('paymentId is required to sign payment token.');
  }
  const expSeconds = Math.floor(nowMs / 1000) + Math.max(60, Math.floor(ttlSeconds));
  const expPart = expSeconds.toString(36);
  const sig = crypto
    .createHmac('sha256', getSigningKey())
    .update(`${cleanId}:${expPart}`)
    .digest('hex');
  return `${expPart}.${sig}`;
}

/**
 * Verifies a payment request token in constant time and checks expiration.
 */
export function verifyPaymentRequestToken(
  paymentId: string,
  token: unknown,
  nowMs: number = Date.now()
): boolean {
  if (typeof token !== 'string' || !token.includes('.')) return false;
  const cleanId = String(paymentId || '').trim();
  if (!cleanId) return false;

  const parts = token.trim().split('.');
  if (parts.length !== 2) return false;
  const [expPart, providedSig] = parts;
  if (!expPart || !/^[0-9a-f]{64}$/i.test(providedSig)) return false;

  const expSeconds = parseInt(expPart, 36);
  if (!Number.isFinite(expSeconds) || expSeconds <= Math.floor(nowMs / 1000)) {
    return false;
  }

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey())
    .update(`${cleanId}:${expPart}`)
    .digest('hex');

  return timingSafeHexEqual(expectedSig, providedSig.toLowerCase());
}

/**
 * Explicit test/E2E-only order ID generator (never used in development, staging, or production).
 */
export function isExplicitPaymentTestMode(): boolean {
  return process.env.NODE_ENV === 'test' || process.env.E2E_TEST === 'true';
}
