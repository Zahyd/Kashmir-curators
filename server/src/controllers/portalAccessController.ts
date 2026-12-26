import { Request, Response } from 'express';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';
import { AuthRequest } from '../middleware/authMiddleware';
import { resolveOrProvisionDriverForPortalKey } from '../lib/driverIdentity';
import { emitPermissionSync } from '../lib/portalAccess';
import { realtimeBus } from '../lib/realtimeBus';
import { findPortalAccessKeyByRawKey, hashPortalAccessKey, maskPortalAccessKey } from '../lib/portalKeyUtils';
import { canAccessTenantRecord, DEFAULT_TENANT_ID, isPlatformPrivilegedUser, withStrictTenantScope } from '../lib/tenant';
import { syncUserOrganizationMembership } from '../lib/tenantBackfill';

// SECURITY: JWT_SECRET is mandatory — fail fast if unconfigured
const JWT_SECRET = process.env.JWT_SECRET!;
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set.');
  process.exit(1);
}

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

// Format unique key by portal prefix
const generateKeyCode = (portalType: string): string => {
  const prefixMap: Record<string, string> = {
    HOSPITALITY: 'KC-HOSP',
    SALES: 'KC-SALE',
    DRIVER: 'KC-DRV',
    VENDOR: 'KC-VND',
    OPERATIONS: 'KC-OPS'
  };
  const prefix = prefixMap[portalType.toUpperCase()] || 'KC-PORTAL';
  const randomSuffix = crypto.randomBytes(6).toString('hex').toUpperCase(); // 12 chars hex (48-bit entropy)
  return `${prefix}-${randomSuffix}`;
};

// 1. Verify Access Key (Public endpoint for teammates logging into a portal)
export const verifyPortalAccess = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const { accessKey, portalType } = req.body;

    if (!accessKey) {
      return res.status(400).json({ error: 'Please enter your unique Portal Access Key' });
    }

    const trimmedKey = accessKey.trim().toUpperCase();

    let keyRecord = await findPortalAccessKeyByRawKey(trimmedKey, p);

    // SECURITY: Auto-provisioning default dev key is strictly disabled in production
    if (process.env.NODE_ENV !== 'production' && !keyRecord && trimmedKey === 'KC-HOSP-ALPHA1') {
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

    if (!keyRecord) {
      return res.status(404).json({ 
        error: 'Invalid Portal Access Key. Please check the code provided by Superadmin or request a new key.' 
      });
    }

    if (keyRecord.status === 'REVOKED') {
      return res.status(403).json({ 
        error: 'This Portal Access Key has been revoked by the Superadmin. Access denied.' 
      });
    }

    if (keyRecord.expiresAt && new Date() > new Date(keyRecord.expiresAt)) {
      await p.portalAccessKey.update({
        where: { id: keyRecord.id },
        data: { status: 'EXPIRED' }
      });
      return res.status(403).json({ 
        error: 'This Portal Access Key has expired. Please ask the Superadmin to extend validity.' 
      });
    }

    if (portalType && keyRecord.portalType.toUpperCase() !== portalType.toUpperCase()) {
      return res.status(403).json({ 
        error: `This key is authorized for ${keyRecord.portalType} portal only, not for ${portalType}.` 
      });
    }

    // Record login usage
    const updated = await p.portalAccessKey.update({
      where: { id: keyRecord.id },
      data: {
        lastUsedAt: new Date(),
        usageCount: { increment: 1 }
      }
    });

    let resolvedId = updated.id;
    let resolvedRole = mapPortalRole(updated.portalType);
    let driverProfile: Record<string, any> | null = null;

    if (String(updated.portalType).toUpperCase() === 'DRIVER') {
      const driverIdentity = await resolveOrProvisionDriverForPortalKey(updated).catch(() => null);
      if (driverIdentity?.user) {
        resolvedId = driverIdentity.user.id;
        resolvedRole = driverIdentity.user.role || 'driver';
        driverProfile = driverIdentity.driverProfile;
        const orgTarget = updated.organizationId || (driverIdentity.user as any).organizationId || DEFAULT_TENANT_ID;
        await syncUserOrganizationMembership(driverIdentity.user.id, orgTarget, resolvedRole, p).catch(() => null);
      }
    }

    // Generate authenticated JWT session for the portal
    const sessionToken = jwt.sign(
      {
        id: resolvedId,
        accessKey: updated.accessKey,
        employeeCode: updated.accessKey,
        name: updated.assignedName,
        designation: updated.designation,
        role: resolvedRole,
        portalType: updated.portalType,
        propertyScope: updated.propertyScope || 'ALL',
        organizationId: updated.organizationId || undefined,
        driverProfileId: driverProfile?.id,
      },
      JWT_SECRET,
      { expiresIn: '30d', algorithm: 'HS256' }
    );

    res.json({
      success: true,
      message: `Access granted to ${keyRecord.portalType} portal.`,
      token: sessionToken,
      session: {
        id: resolvedId,
        portalKeyId: updated.id,
        accessKey: updated.accessKey,
        assignedName: updated.assignedName,
        assignedContact: updated.assignedContact,
        designation: updated.designation,
        portalType: updated.portalType,
        role: resolvedRole,
        propertyScope: updated.propertyScope || 'ALL',
        organizationId: updated.organizationId || null,
        driverProfileId: driverProfile?.id || null,
        approvalStatus: driverProfile?.approvalStatus || null,
        loginTime: new Date().toISOString()
      }
    });
  } catch (error: any) {
    console.error('[PortalAccessController] Verify error:', error);
    res.status(500).json({ error: 'Failed to verify portal access key' });
  }
};

// 2. List All Portal Access Keys (Superadmin)
export const listPortalKeys = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { portalType, status, search } = req.query;

    const where: any = {};
    if (portalType && portalType !== 'ALL') {
      where.portalType = portalType as string;
    }
    if (status && status !== 'ALL') {
      where.status = status as string;
    }
    if (search) {
      where.OR = [
        { accessKey: { contains: search as string, mode: 'insensitive' } },
        { assignedName: { contains: search as string, mode: 'insensitive' } },
        { assignedContact: { contains: search as string, mode: 'insensitive' } },
        { designation: { contains: search as string, mode: 'insensitive' } }
      ];
    }

    const keys = await p.portalAccessKey.findMany({
      where: withStrictTenantScope(where, req.tenantId),
      orderBy: { createdAt: 'desc' }
    });

    const sanitizedKeys = keys.map((k: any) => {
      const { accessKey, accessKeyHash, ...safe } = k;
      return {
        ...safe,
        accessKeyMasked: maskPortalAccessKey(accessKey),
      };
    });

    res.json(sanitizedKeys);
  } catch (error: any) {
    console.error('[PortalAccessController] List error:', error);
    res.status(500).json({ error: 'Failed to fetch portal access keys' });
  }
};

// 3. Generate New Portal Access Key(s) (Superadmin)
export const generatePortalKey = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const {
      portalType = 'HOSPITALITY',
      assignedName,
      assignedContact,
      designation,
      propertyScope = 'ALL',
      expiryDays,
      count = 1,
      notes
    } = req.body;

    if (!assignedName && Number(count) <= 1) {
      return res.status(400).json({ error: 'Teammate / Assignee name is required' });
    }

    const numCount = Math.min(Math.max(1, Number(count) || 1), 20); // between 1 and 20
    const expiryDate = expiryDays && Number(expiryDays) > 0
      ? new Date(Date.now() + Number(expiryDays) * 24 * 60 * 60 * 1000)
      : null;

    const createdKeys = [];

    const targetOrgId = isPlatformPrivilegedUser(req.user)
      ? (req.body?.organizationId ? String(req.body.organizationId) : req.tenantId || DEFAULT_TENANT_ID)
      : (req.user?.organizationId || req.tenantId || DEFAULT_TENANT_ID);

    for (let i = 0; i < numCount; i++) {
      let uniqueKey = generateKeyCode(portalType);
      
      // Ensure collision safety
      let exists = await p.portalAccessKey.findUnique({ where: { accessKey: uniqueKey } });
      while (exists) {
        uniqueKey = generateKeyCode(portalType);
        exists = await p.portalAccessKey.findUnique({ where: { accessKey: uniqueKey } });
      }

      const labelName = numCount > 1 
        ? `${assignedName || 'Desk Teammate'} #${i + 1}`
        : (assignedName || 'Reservation Desk Officer');

      const keyRecord = await p.portalAccessKey.create({
        data: {
          portalType: portalType.toUpperCase(),
          accessKey: uniqueKey,
          accessKeyHash: hashPortalAccessKey(uniqueKey),
          organizationId: targetOrgId,
          assignedName: labelName,
          assignedContact: assignedContact || null,
          designation: designation || (portalType === 'HOSPITALITY' ? 'Reservation Officer' : 'Portal Operator'),
          propertyScope: propertyScope || 'ALL',
          status: 'ACTIVE',
          expiresAt: expiryDate,
          createdByName: req.user?.name || req.user?.email || 'SuperAdmin',
          notes: notes || null
        }
      });

      createdKeys.push(keyRecord);
    }

    await prisma.auditLog.create({
      data: {
        userId: String(req.user?.id || 'ADMIN'),
        action: 'PORTAL_KEYS_GENERATED',
        details: JSON.stringify({
          portalType: portalType.toUpperCase(),
          count: createdKeys.length,
          organizationId: targetOrgId,
          propertyScope: propertyScope || 'ALL',
        })
      }
    }).catch(() => null);

    res.status(201).json({
      success: true,
      message: `Successfully generated ${createdKeys.length} access key(s) for ${portalType} portal.`,
      keys: createdKeys
    });
  } catch (error: any) {
    console.error('[PortalAccessController] Generate error:', error);
    res.status(500).json({ error: error.message || 'Failed to generate portal access key' });
  }
};

// 4. Toggle Key Status (Active <-> Revoked)
export const toggleKeyStatus = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;

    const existing = await p.portalAccessKey.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Key not found' });
    if (!canAccessTenantRecord(req as any, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant portal key management denied' });
    }
    if (existing.status === 'EXPIRED' || (existing.expiresAt && new Date() > new Date(existing.expiresAt))) {
      return res.status(400).json({ error: 'Expired portal access keys cannot be reactivated. Issue a new key instead.' });
    }

    const newStatus = existing.status === 'ACTIVE' ? 'REVOKED' : 'ACTIVE';

    const updated = await p.portalAccessKey.update({
      where: { id },
      data: { status: newStatus }
    });

    await prisma.auditLog.create({
      data: {
        userId: String(req.user?.id || existing.userId || existing.id),
        action: 'PORTAL_KEY_STATUS_TOGGLED',
        details: JSON.stringify({
          portalKeyId: updated.id,
          accessKeyMasked: maskPortalAccessKey(updated.accessKey),
          portalType: updated.portalType,
          previousStatus: existing.status,
          newStatus,
        })
      }
    }).catch(() => null);

    const ioRef = realtimeBus.getIo((req as any).io);
    realtimeBus.publish(
      'portal-key-status-updated',
      {
        accessKey: updated.accessKey,
        portalType: updated.portalType,
        status: newStatus,
        userId: updated.userId || null,
        timestamp: new Date().toISOString(),
      },
      {
        io: ioRef,
        userIds: updated.userId ? [String(updated.userId)] : undefined,
        tenantId: updated.organizationId || null,
      }
    );

    if (updated.userId) {
      await emitPermissionSync(ioRef, updated.userId, 'PORTAL_KEY_STATUS_CHANGED', {
        accessKey: updated.accessKey,
        portalType: updated.portalType,
        status: newStatus,
      });
    }

    res.json({
      success: true,
      message: `Key ${updated.accessKey} is now ${newStatus}.`,
      key: updated
    });
  } catch (error: any) {
    console.error('[PortalAccessController] Toggle error:', error);
    res.status(500).json({ error: 'Failed to update key status' });
  }
};

// 5. Delete Portal Key
export const deletePortalKey = async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;

    const existing = await p.portalAccessKey.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Key not found' });
    if (!canAccessTenantRecord(req as any, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant portal key deletion denied' });
    }

    await p.portalAccessKey.delete({ where: { id } });

    await prisma.auditLog.create({
      data: {
        userId: String(req.user?.id || 'ADMIN'),
        action: 'PORTAL_KEY_DELETED',
        details: JSON.stringify({
          portalKeyId: existing.id,
          accessKeyMasked: maskPortalAccessKey(existing.accessKey),
          portalType: existing.portalType,
          assignedName: existing.assignedName,
        })
      }
    }).catch(() => null);

    res.json({ success: true, message: 'Portal access key deleted permanently' });
  } catch (error: any) {
    console.error('[PortalAccessController] Delete error:', error);
    res.status(500).json({ error: 'Failed to delete access key' });
  }
};
