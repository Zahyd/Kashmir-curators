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

const BLOCKED_PARTNER_STATUSES = new Set(['PENDING', 'UNDER_REVIEW', 'REJECTED', 'SUSPENDED', 'REVOKED']);

/**
 * Ensures non-staff agent accounts hold an explicitly APPROVED profile (fail-closed)
 * and blocks missing, pending, rejected, suspended, or revoked profiles immediately.
 */
export const requireApprovedAgentOrStaff = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Access denied. User not authenticated.' });
  }
  const role = String(req.user.role || '').trim().toLowerCase();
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
    if (!profile || BLOCKED_PARTNER_STATUSES.has(status) || status !== 'APPROVED') {
      return res.status(403).json({
        error: profile
          ? `Agent workspace access is ${status.toLowerCase()}. Please contact Kashmir Curators partner support.`
          : 'Approved B2B Agent profile is required to access workspace operations.',
        code: 'AGENT_ACCESS_REVOKED',
        status: status || 'MISSING',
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

const VENDOR_ALLOWED_ROLES = new Set(['admin', 'director', 'operations', 'supplier', 'vendor']);
const VENDOR_BLOCKED_STATUSES = new Set(['PENDING', 'UNDER_REVIEW', 'REJECTED', 'SUSPENDED', 'REVOKED']);

/**
 * Ensures non-staff vendor/supplier callers hold verified supplier status
 * and are immediately blocked if pending review, rejected, suspended, or revoked.
 */
export const requireVerifiedVendorOrStaff = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Access denied. User not authenticated.' });
  }
  const role = String(req.user.role || '').trim().toLowerCase();
  if (!VENDOR_ALLOWED_ROLES.has(role)) {
    return res.status(403).json({
      error: `Access denied. Role '${role}' is not authorized for the Partner Hub Console.`,
      code: 'VENDOR_ROLE_REQUIRED',
    });
  }
  if (['admin', 'director', 'operations'].includes(role)) {
    return next();
  }
  try {
    const supplier = await prisma.supplier.findFirst({
      where: { userId: String(req.user.id) },
      select: { id: true, verificationStatus: true },
    });
    const status = String((supplier as any)?.verificationStatus || '').trim().toUpperCase();
    if (!supplier || VENDOR_BLOCKED_STATUSES.has(status) || (status !== 'VERIFIED' && status !== 'APPROVED')) {
      return res.status(403).json({
        error: supplier
          ? `Vendor partner access is ${status.toLowerCase()}. Please check your Partner Hub application status.`
          : 'Verified supplier profile is required to access Partner Hub console operations.',
        code: 'VENDOR_ACCESS_BLOCKED',
        status: status || 'MISSING',
      });
    }
    return next();
  } catch (err) {
    console.error('[RBAC] Vendor verification check error:', err);
    return res.status(500).json({ error: 'Failed to verify vendor partner authorization.' });
  }
};

