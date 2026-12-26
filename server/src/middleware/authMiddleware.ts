import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import * as Sentry from '@sentry/node';
import prisma from '../lib/prisma';
import { extractTenantId, DEFAULT_TENANT_ID } from '../lib/tenant';
import { resolveOrProvisionDriverForPortalKey } from '../lib/driverIdentity';
import { findPortalAccessKeyByRawKey, hashPortalAccessKey } from '../lib/portalKeyUtils';

const isProduction = process.env.NODE_ENV === 'production';

// Tracks explicitly deleted user IDs within the running process so orphaned JWTs fail immediately
const revokedUserIds = new Set<string>();
export function markUserSessionRevoked(userId?: string | null) {
  if (userId) revokedUserIds.add(String(userId));
}
export function clearUserSessionRevoked(userId?: string | null) {
  if (userId) revokedUserIds.delete(String(userId));
}

// SECURITY: Only cryptographically certified secrets from the environment are permitted
const JWT_SECRETS = [process.env.JWT_SECRET, process.env.BETTER_AUTH_SECRET].filter(Boolean) as string[];

const mapPortalRole = (portalType: string): string => {
  const map: Record<string, string> = {
    HOSPITALITY: 'hospitality',
    SALES: 'sales',
    DRIVER: 'driver',
    OPERATIONS: 'operations',
    VENDOR: 'supplier',
  };
  return map[String(portalType).toUpperCase()] || 'hospitality';
};

export interface AuthRequest extends Request {
  user?: any;
  tenantId?: string | null;
  organizationId?: string | null;
}

const syncTenantContext = (req: AuthRequest) => {
  const tenantId = extractTenantId(req);
  req.tenantId = tenantId;
  req.organizationId = tenantId || DEFAULT_TENANT_ID;
  try {
    if (req.user?.id) {
      Sentry.setUser({
        id: String(req.user.id),
        segment: String(req.user.role || 'user'),
      });
    }
    Sentry.setTag('tenantId', String(req.organizationId));
  } catch {
    // Non-blocking telemetry tag
  }
};

export const authenticateToken = async (req: AuthRequest, res: Response, next: NextFunction, isOptional = false) => {
  const authHeader = (req.headers['authorization'] || '').trim();
  const portalKeyHeader = ((req.headers['x-portal-key'] as string) || '').trim();
  
  let bearerToken = '';
  if (authHeader) {
    if (authHeader.toLowerCase().startsWith('bearer ')) {
      bearerToken = authHeader.slice(7).trim();
    } else {
      bearerToken = authHeader;
    }
  }

  if (bearerToken === 'null' || bearerToken === 'undefined') {
    bearerToken = '';
  }

  const cleanPortalKey = (portalKeyHeader === 'null' || portalKeyHeader === 'undefined') ? '' : portalKeyHeader;

  // Collect viable credential candidates (portal key, bearer token)
  const candidates = [cleanPortalKey, bearerToken].filter(Boolean);

  if (candidates.length === 0) {
    if (isOptional) {
      syncTenantContext(req);
      return next();
    }
    return res.status(401).json({ error: 'Access denied. No authentication token or portal key provided.' });
  }

  const p = prisma as any;

  // 1. Direct Portal Access Key check (e.g. KC-HOSP-ALPHA1)
  const portalCandidate = candidates.find(c => c.toUpperCase().startsWith('KC-'));
  if (portalCandidate) {
    try {
      const normalizedKey = portalCandidate.trim().toUpperCase();
      let keyRecord = await findPortalAccessKeyByRawKey(normalizedKey, p);

      // SECURITY: Auto-provisioning dev fallback key is strictly disabled in production
      if (!isProduction && !keyRecord && normalizedKey === 'KC-HOSP-ALPHA1') {
        keyRecord = await p.portalAccessKey.upsert({
          where: { accessKey: 'KC-HOSP-ALPHA1' },
          update: {
            status: 'ACTIVE',
            accessKeyHash: hashPortalAccessKey('KC-HOSP-ALPHA1'),
            organizationId: DEFAULT_TENANT_ID,
          },
          create: {
            portalType: 'HOSPITALITY',
            accessKey: 'KC-HOSP-ALPHA1',
            accessKeyHash: hashPortalAccessKey('KC-HOSP-ALPHA1'),
            organizationId: DEFAULT_TENANT_ID,
            assignedName: 'Reservation Desk Officer',
            assignedContact: 'operations@kashmircurators.com',
            designation: 'Senior Reservation Officer',
            propertyScope: 'ALL',
            status: 'ACTIVE'
          }
        });
      }

      if (keyRecord && keyRecord.status === 'ACTIVE') {
        if (keyRecord.expiresAt && new Date() > new Date(keyRecord.expiresAt)) {
          return res.status(403).json({
            error: 'This Portal Access Key has expired. Please request renewal from Superadmin.'
          });
        }
        let resolvedId = keyRecord.id;
        let resolvedRole = mapPortalRole(keyRecord.portalType);
        let driverProfileId: string | undefined;

        if (String(keyRecord.portalType).toUpperCase() === 'DRIVER') {
          const driverIdentity = await resolveOrProvisionDriverForPortalKey(keyRecord).catch(() => null);
          if (driverIdentity?.user) {
            resolvedId = driverIdentity.user.id;
            resolvedRole = driverIdentity.user.role || 'driver';
            driverProfileId = driverIdentity.driverProfile?.id;
          }
        }

        req.user = {
          id: resolvedId,
          accessKey: keyRecord.accessKey,
          employeeCode: keyRecord.accessKey,
          name: keyRecord.assignedName,
          designation: keyRecord.designation,
          role: resolvedRole,
          portalType: keyRecord.portalType,
          propertyScope: keyRecord.propertyScope || 'ALL',
          organizationId: keyRecord.organizationId || DEFAULT_TENANT_ID,
          driverProfileId,
        };
        syncTenantContext(req);
        return next();
      }
      if (keyRecord && keyRecord.status !== 'ACTIVE' && candidates.length === 1) {
        return res.status(403).json({
          error: `Portal Access Key is ${keyRecord.status.toLowerCase()}. Access denied.`
        });
      }
    } catch (err) {
      console.error('[AuthMiddleware] Portal key direct check error:', err);
    }
  }

  // 1b. Hashed B2B Enterprise API Key check (kcb2b_live_*) — scoped to API feed read-only
  const b2bKeyCandidate = candidates.find(c => c.startsWith('kcb2b_live_'));
  if (b2bKeyCandidate && /^\/api\/agents\/api-feed(\?|$)/.test(req.originalUrl || '')) {
    try {
      const cryptoMod = await import('crypto');
      const incomingHash = cryptoMod.createHash('sha256').update(b2bKeyCandidate).digest('hex');
      const orgs = await p.organization.findMany({
        where: { status: 'ACTIVE', tier: 'ENTERPRISE' },
        select: { id: true, name: true, tier: true, settings: true },
      });
      const matchedOrg = orgs.find((org: any) => {
        try {
          const parsed = typeof org.settings === 'string' ? JSON.parse(org.settings || '{}') : (org.settings || {});
          if (!parsed?.apiKeyHash) return false;
          const a = Buffer.from(String(parsed.apiKeyHash), 'hex');
          const b = Buffer.from(incomingHash, 'hex');
          return a.length > 0 && a.length === b.length && cryptoMod.timingSafeEqual(a, b);
        } catch {
          return false;
        }
      });
      if (matchedOrg) {
        const owner = await p.agentProfile.findFirst({
          where: { organizationId: matchedOrg.id, status: 'APPROVED' },
          select: { userId: true },
        });
        req.user = {
          id: owner?.userId || matchedOrg.id,
          name: matchedOrg.name,
          role: 'agent',
          organizationId: matchedOrg.id,
          isApiKeyAuth: true,
        };
        syncTenantContext(req);
        return next();
      }
      return res.status(401).json({ error: 'Invalid or revoked B2B API key.' });
    } catch (err) {
      console.error('[AuthMiddleware] B2B API key check error:', err);
      return res.status(500).json({ error: 'API key verification failed.' });
    }
  }

  // 2. Dev environment bypass tokens (strictly disabled in production)
  if (!isProduction) {
    const devToken = candidates.find(c => c === 'dev_admin_token' || c === 'dev_token' || c.startsWith('dev_'));
    if (devToken) {
      req.user = { id: 'dev-admin-id', email: 'admin@thekashmircurators.com', role: 'admin', code: 'ADMIN001', name: 'SuperAdmin' };
      syncTenantContext(req);
      return next();
    }
  }

  // 3. Better-Auth Database Session Token check
  for (const candidate of candidates) {
    try {
      const sessionRecord = await p.session.findUnique({
        where: { token: candidate },
        include: { user: true }
      });
      if (sessionRecord && sessionRecord.user && new Date(sessionRecord.expiresAt) > new Date()) {
        req.user = {
          id: sessionRecord.user.id,
          email: sessionRecord.user.email,
          name: sessionRecord.user.name,
          role: sessionRecord.user.role || 'user',
          code: sessionRecord.user.employeeCode || undefined,
          employeeCode: sessionRecord.user.employeeCode || undefined,
          organizationId: sessionRecord.user.organizationId || undefined
        };
        syncTenantContext(req);
        return next();
      }
    } catch (sessionErr) {
      // Continue to next check
    }
  }

  // 4. JWT Verification across known secrets (restricted to HS256) with live DB revalidation
  for (const candidate of candidates) {
    for (const secret of JWT_SECRETS) {
      let decoded: any = null;
      try {
        decoded = jwt.verify(candidate, secret, { algorithms: ['HS256'] }) as any;
      } catch {
        decoded = null;
      }
      if (!decoded || decoded.tokenUse === 'sse_ticket') continue;

      if (decoded.id && revokedUserIds.has(String(decoded.id))) {
        if (isOptional) return next();
        return res.status(401).json({ error: 'Account session revoked or removed.' });
      }

      // Live revalidation for Portal Access Key JWT sessions (immediate revocation & expiry enforcement)
      if (decoded.accessKey && p.portalAccessKey) {
        const keyRecord = await findPortalAccessKeyByRawKey(String(decoded.accessKey), p);
        if (!keyRecord || keyRecord.status !== 'ACTIVE' || (keyRecord.expiresAt && new Date() > new Date(keyRecord.expiresAt))) {
          if (isOptional) return next();
          return res.status(403).json({
            error: keyRecord?.status === 'REVOKED'
              ? 'This Portal Access Key has been revoked. Access denied.'
              : 'Portal Access Key is invalid or expired. Please re-authenticate.',
            code: 'PORTAL_KEY_REVOKED'
          });
        }
        let resolvedRole = mapPortalRole(keyRecord.portalType);
        let driverProfileId = decoded.driverProfileId;
        if (String(keyRecord.portalType).toUpperCase() === 'DRIVER') {
          const driverIdentity = await resolveOrProvisionDriverForPortalKey(keyRecord).catch(() => null);
          if (driverIdentity?.user) {
            resolvedRole = driverIdentity.user.role || 'driver';
            driverProfileId = driverIdentity.driverProfile?.id || driverProfileId;
          }
        }
        req.user = {
          ...decoded,
          role: resolvedRole,
          portalType: keyRecord.portalType,
          propertyScope: keyRecord.propertyScope || 'ALL',
          organizationId: keyRecord.organizationId || decoded.organizationId || undefined,
          driverProfileId,
        };
        syncTenantContext(req);
        return next();
      }

      // Live DB user revalidation so role changes, partner approvals, and revocations take immediate effect
      if (decoded.id && p.user) {
        const dbUser = await p.user
          .findUnique({
            where: { id: String(decoded.id) },
            select: {
              id: true,
              email: true,
              name: true,
              role: true,
              employeeCode: true,
              organizationId: true,
              sessionVersion: true,
            }
          })
          .catch(() => null);

        if (dbUser) {
          const dbSessionVersion = Number(dbUser.sessionVersion ?? 0);
          const tokenSessionVersion = decoded.sessionVersion !== undefined ? Number(decoded.sessionVersion) : undefined;
          if (
            (dbSessionVersion > 0 && tokenSessionVersion !== dbSessionVersion) ||
            (tokenSessionVersion !== undefined && tokenSessionVersion !== dbSessionVersion)
          ) {
            if (isOptional) {
              syncTenantContext(req);
              return next();
            }
            return res.status(401).json({ error: 'Session expired or revoked after security update. Please sign in again.' });
          }

          const activeMemberships = p.organizationMembership
            ? await p.organizationMembership
                .findMany({
                  where: { userId: String(dbUser.id), status: 'ACTIVE' },
                  select: { organizationId: true },
                })
                .catch(() => [])
            : [];
          const memberOrganizationIds = Array.from(
            new Set(
              [
                dbUser.organizationId ? String(dbUser.organizationId) : null,
                ...activeMemberships.map((m: any) => String(m.organizationId)),
              ].filter(Boolean)
            )
          );

          req.user = {
            ...decoded,
            id: dbUser.id,
            email: dbUser.email,
            name: dbUser.name,
            role: dbUser.role || 'user',
            employeeCode: dbUser.employeeCode || undefined,
            code: dbUser.employeeCode || decoded.code || undefined,
            organizationId: dbUser.organizationId || undefined,
            memberOrganizationIds,
            sessionVersion: dbSessionVersion,
          };
          syncTenantContext(req);
          return next();
        }

        if (process.env.NODE_ENV !== 'test' || process.env.STRICT_DB_USER_LOOKUP === 'true') {
          if (isOptional) {
            syncTenantContext(req);
            return next();
          }
          return res.status(401).json({ error: 'User account not found or session no longer valid.' });
        }
      }

      if (process.env.NODE_ENV !== 'test' || process.env.STRICT_DB_USER_LOOKUP === 'true') {
        if (isOptional) {
          syncTenantContext(req);
          return next();
        }
        return res.status(401).json({ error: 'Invalid session identity.' });
      }

      req.user = decoded;
      syncTenantContext(req);
      return next();
    }
  }

  if (isOptional) {
    return next();
  }

  return res.status(401).json({ error: 'Invalid or expired session token. Please re-authenticate your hospitality desk session.' });
};

export const optionalAuthenticate = (req: AuthRequest, res: Response, next: NextFunction) => {
  return authenticateToken(req, res, next, true);
};
