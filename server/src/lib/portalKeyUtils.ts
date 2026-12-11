import crypto from 'crypto';
import prisma from './prisma';

/**
 * Normalizes a raw Portal Access Key (`KC-...`) to uppercase trimmed form.
 */
export function normalizePortalAccessKey(rawKey: string): string {
  return String(rawKey || '').trim().toUpperCase();
}

/**
 * Computes a deterministic SHA-256 hex digest for storing and querying Portal Access Keys safely.
 */
export function hashPortalAccessKey(rawKey: string): string {
  const normalized = normalizePortalAccessKey(rawKey);
  return crypto.createHash('sha256').update(normalized, 'utf8').digest('hex');
}

/**
 * Extracts a safe display prefix (e.g. `KC-HOSP-****`) without exposing the full secret key.
 */
export function maskPortalAccessKey(rawKey: string): string {
  const normalized = normalizePortalAccessKey(rawKey);
  if (!normalized) return 'KC-****';
  const parts = normalized.split('-');
  if (parts.length >= 3) {
    return `${parts.slice(0, 2).join('-')}-****`;
  }
  return `${normalized.slice(0, 6)}****`;
}

/**
 * Looks up a PortalAccessKey using SHA-256 digest first, falling back to legacy plaintext
 * lookup and automatically backfilling `accessKeyHash` during the Expand transition window.
 */
export async function findPortalAccessKeyByRawKey(rawKey: string, db: any = prisma): Promise<any | null> {
  const normalized = normalizePortalAccessKey(rawKey);
  if (!normalized || !db?.portalAccessKey) return null;

  const accessKeyHash = hashPortalAccessKey(normalized);
  const byHash = await db.portalAccessKey
    .findUnique({ where: { accessKeyHash } })
    .catch(() => null);
  if (byHash) {
    return byHash;
  }

  const byPlain = await db.portalAccessKey
    .findUnique({ where: { accessKey: normalized } })
    .catch(() => null);
  if (byPlain && !byPlain.accessKeyHash) {
    await db.portalAccessKey
      .update({ where: { id: byPlain.id }, data: { accessKeyHash } })
      .catch(() => null);
    byPlain.accessKeyHash = accessKeyHash;
  }
  return byPlain;
}
