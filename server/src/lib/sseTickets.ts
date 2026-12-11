import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import { NextFunction, Request, Response } from 'express';
import prisma from './prisma';
import { findPortalAccessKeyByRawKey } from './portalKeyUtils';
import { DEFAULT_TENANT_ID, extractTenantId } from './tenant';
import { authenticateToken } from '../middleware/authMiddleware';

const SSE_TICKET_TTL_SECONDS = 60;

function getSseSigningSecret(): string {
  const baseSecret = process.env.SSE_TICKET_SECRET || process.env.JWT_SECRET || process.env.BETTER_AUTH_SECRET || '';
  return crypto.createHash('sha256').update(`kc-sse-ticket:${baseSecret}`).digest('hex');
}

export interface SseTicketPayload {
  id: string;
  email?: string;
  role: string;
  name?: string;
  code?: string;
  employeeCode?: string;
  organizationId?: string;
  memberOrganizationIds?: string[];
  portalType?: string;
  propertyScope?: string;
  driverProfileId?: string;
  accessKey?: string;
  sessionVersion?: number;
  tokenUse: 'sse_ticket';
  jti: string;
}

/**
 * Mints a short-lived (60s) stream-scoped SSE ticket so long-lived JWTs or static
 * Portal Access Keys never appear in query-string access logs or browser history.
 */
export function issueSseTicket(user: Record<string, any>): {
  ticket: string;
  expiresInSeconds: number;
  expiresAt: string;
} {
  const payload: SseTicketPayload = {
    id: String(user.id || ''),
    email: user.email ? String(user.email) : undefined,
    role: String(user.role || 'user'),
    name: user.name ? String(user.name) : undefined,
    code: user.code ? String(user.code) : undefined,
    employeeCode: user.employeeCode ? String(user.employeeCode) : undefined,
    organizationId: user.organizationId ? String(user.organizationId) : undefined,
    memberOrganizationIds: Array.isArray(user.memberOrganizationIds)
      ? user.memberOrganizationIds.map(String)
      : undefined,
    portalType: user.portalType ? String(user.portalType) : undefined,
    propertyScope: user.propertyScope ? String(user.propertyScope) : undefined,
    driverProfileId: user.driverProfileId ? String(user.driverProfileId) : undefined,
    accessKey: user.accessKey ? String(user.accessKey) : undefined,
    sessionVersion: user.sessionVersion !== undefined ? Number(user.sessionVersion) : undefined,
    tokenUse: 'sse_ticket',
    jti: crypto.randomBytes(12).toString('hex'),
  };

  const ticket = jwt.sign(payload, getSseSigningSecret(), {
    expiresIn: SSE_TICKET_TTL_SECONDS,
    algorithm: 'HS256',
  });

  return {
    ticket,
    expiresInSeconds: SSE_TICKET_TTL_SECONDS,
    expiresAt: new Date(Date.now() + SSE_TICKET_TTL_SECONDS * 1000).toISOString(),
  };
}

/**
 * Verifies an ephemeral SSE ticket and revalidates live DB sessionVersion / portal key status.
 */
export async function verifyAndResolveSseTicket(rawTicket: string): Promise<Record<string, any> | null> {
  const token = String(rawTicket || '').trim();
  if (!token) return null;

  let decoded: SseTicketPayload;
  try {
    decoded = jwt.verify(token, getSseSigningSecret(), { algorithms: ['HS256'] }) as SseTicketPayload;
  } catch {
    return null;
  }

  if (!decoded || decoded.tokenUse !== 'sse_ticket') {
    return null;
  }

  const p = prisma as any;
  if (decoded.accessKey && p.portalAccessKey) {
    const keyRecord = await findPortalAccessKeyByRawKey(decoded.accessKey, p).catch(() => null);
    if (!keyRecord || keyRecord.status !== 'ACTIVE' || (keyRecord.expiresAt && new Date() > new Date(keyRecord.expiresAt))) {
      return null;
    }
    return {
      ...decoded,
      organizationId: keyRecord.organizationId || decoded.organizationId,
      propertyScope: keyRecord.propertyScope || decoded.propertyScope || 'ALL',
      portalType: keyRecord.portalType || decoded.portalType,
    };
  }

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
        },
      })
      .catch(() => null);

    if (dbUser) {
      const dbVersion = Number(dbUser.sessionVersion ?? 0);
      const tickVersion = decoded.sessionVersion !== undefined ? Number(decoded.sessionVersion) : undefined;
      if (
        (dbVersion > 0 && tickVersion !== dbVersion) ||
        (tickVersion !== undefined && tickVersion !== dbVersion)
      ) {
        return null;
      }
      return {
        ...decoded,
        id: dbUser.id,
        email: dbUser.email,
        name: dbUser.name,
        role: dbUser.role || decoded.role,
        employeeCode: dbUser.employeeCode || decoded.employeeCode,
        organizationId: dbUser.organizationId || decoded.organizationId,
        sessionVersion: dbVersion,
      };
    }

    if (process.env.NODE_ENV !== 'test' || process.env.STRICT_DB_USER_LOOKUP === 'true') {
      return null;
    }
  }

  return decoded;
}

/**
 * Shared SSE authentication middleware replacing legacy query-string ?token= / ?portalKey= auth.
 * Accepts:
 *   1. Ephemeral `?ticket=` minted via `POST /api/auth/sse-ticket`
 *   2. Standard `Authorization: Bearer ...` or `x-portal-key` headers
 */
export async function authenticateSseStream(
  req: Request & { user?: any; tenantId?: string | null; organizationId?: string | null },
  res: Response,
  next: NextFunction
) {
  const ticketParam = typeof req.query.ticket === 'string' ? req.query.ticket.trim() : '';
  if (ticketParam) {
    const resolved = await verifyAndResolveSseTicket(ticketParam);
    if (!resolved) {
      return res.status(401).json({
        error: 'Invalid or expired SSE stream ticket. Request a fresh ticket via POST /api/auth/sse-ticket.',
        code: 'INVALID_SSE_TICKET',
      });
    }
    req.user = resolved;
    const tenantId = extractTenantId(req);
    req.tenantId = tenantId;
    req.organizationId = tenantId || DEFAULT_TENANT_ID;
    return next();
  }

  const hasAuthHeader = Boolean(req.headers['authorization'] || req.headers['x-portal-key']);
  if (hasAuthHeader) {
    return authenticateToken(req, res, next);
  }

  const hasLegacyQueryCred =
    (typeof req.query.token === 'string' && req.query.token.trim().length > 0) ||
    (typeof req.query.portalKey === 'string' && req.query.portalKey.trim().length > 0);

  if (hasLegacyQueryCred) {
    if (process.env.ALLOW_LEGACY_SSE_QUERY_TOKEN === 'true') {
      if (typeof req.query.token === 'string' && req.query.token.trim()) {
        const raw = req.query.token.trim();
        if (raw.toUpperCase().startsWith('KC-')) {
          req.headers['x-portal-key'] = raw;
        } else {
          req.headers.authorization = `Bearer ${raw}`;
        }
      }
      if (!req.headers['x-portal-key'] && typeof req.query.portalKey === 'string' && req.query.portalKey.trim()) {
        req.headers['x-portal-key'] = req.query.portalKey.trim();
      }
      return authenticateToken(req, res, next);
    }

    return res.status(401).json({
      error: 'Query-string credential authentication on SSE streams is disabled. Exchange credentials via POST /api/auth/sse-ticket first.',
      code: 'SSE_QUERY_TOKEN_DEPRECATED',
    });
  }

  return res.status(401).json({ error: 'Access denied. SSE stream authentication required.' });
}
