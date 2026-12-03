import { Response, NextFunction } from 'express';
import prisma from '../lib/prisma';
import { AuthRequest } from './authMiddleware';

export const authorizeRoles = (...allowedRoles: string[]) => {
  const normalizedAllowed = new Set(allowedRoles.map((r) => String(r).toLowerCase()));
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Access denied. User not authenticated.' });
    }
    const role = String(req.user.role || '');
    if (!normalizedAllowed.has(role.toLowerCase())) {
      return res.status(403).json({ error: `Access denied. Role '${role}' is not authorized.` });
    }
    next();
  };
};

const BLOCKED_PARTNER_STATUSES = new Set(['REJECTED', 'SUSPENDED', 'REVOKED']);

/**
 * Ensures non-staff agent accounts have not been rejected, suspended, or revoked
 * and blocks regular unapproved users even if cached client state lags.
 */
export const requireApprovedAgentOrStaff = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Access denied. User not authenticated.' });
  }
  const role = String(req.user.role || '').toLowerCase();
  if (['admin', 'director', 'operations'].includes(role)) {
    return next();
  }
  if (role !== 'agent') {
    return res.status(403).json({
      error: `Access denied. Role '${role}' is not authorized for B2B Agent workspace.`,
      code: 'AGENT_ROLE_REQUIRED',
    });
  }
  try {
    const profile = await prisma.agentProfile.findUnique({
      where: { userId: String(req.user.id) },
      select: { status: true },
    });
    const status = String(profile?.status || '').trim().toUpperCase();
    if (profile && BLOCKED_PARTNER_STATUSES.has(status)) {
      return res.status(403).json({
        error: `Agent workspace access is ${status.toLowerCase()}. Please contact Kashmir Curators partner support.`,
        code: 'AGENT_ACCESS_REVOKED',
        status,
      });
    }
    return next();
  } catch (err) {
    console.error('[RBAC] Agent workspace verification error:', err);
    return res.status(500).json({ error: 'Failed to verify agent workspace authorization.' });
  }
};

/**
 * Same check for shared multi-role routes (such as /api/agents/leads) where
 * internal sales/marketing staff may also operate alongside approved agents.
 */
export const requireApprovedAgentIfApplicable = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (String(req.user?.role || '').toLowerCase() === 'agent') {
    return requireApprovedAgentOrStaff(req, res, next);
  }
  return next();
};

