import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { withStrictTenantScope, resolveWriteTenantId, canAccessTenantRecord } from '../lib/tenant';
import { markUserSessionRevoked } from '../middleware/authMiddleware';
import { emitPermissionSync } from '../lib/portalAccess';
import { syncUserOrganizationMembership } from '../lib/tenantBackfill';

const isPrivilegedTeamManager = (user: any): boolean =>
  ['admin', 'director'].includes(String(user?.role || '').toLowerCase());

export const getAllUsers = async (req: Request, res: Response) => {
  try {
    const users = await prisma.user.findMany({
      where: withStrictTenantScope({}, (req as any).tenantId),
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        employeeCode: true,
        isOnline: true,
        leadCapacity: true,
        uploadedDocuments: true,
        createdAt: true,
        bookings: {
          select: {
            id: true,
            type: true,
            itemName: true,
            bookingDate: true,
            status: true,
            stage: true,
            totalAmount: true,
            details: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' }
        },
        inquiries: {
          select: {
            id: true,
            destination: true,
            duration: true,
            travelers: true,
            budget: true,
            status: true,
            leadStage: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'desc' }
        },
        agentProfile: true,
        driverProfile: true,
        _count: {
          select: {
            bookings: true,
            inquiries: true,
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    res.json(users);
  } catch (error) {
    console.error('Failed to fetch users:', error);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
};

export const getUserStats = async (req: Request, res: Response) => {
  try {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const tenantScope = withStrictTenantScope({}, (req as any).tenantId);
    const [totalUsers, activeTravelers, newThisMonth] = await Promise.all([
      prisma.user.count({ where: tenantScope }),
      prisma.user.count({
        where: {
          ...tenantScope,
          bookings: {
            some: {}
          }
        }
      }),
      prisma.user.count({
        where: {
          ...tenantScope,
          createdAt: { gte: startOfMonth }
        }
      })
    ]);

    const pct = totalUsers > 0 ? Math.round((activeTravelers / totalUsers) * 100) : 0;

    res.json({
      totalUsers,
      activeTravelers,
      newThisMonth,
      conversionRate: `${pct}%`
    });
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch user stats' });
  }
};

const TEAM_MEMBER_SELECT = {
  id: true,
  name: true,
  email: true,
  phone: true,
  role: true,
  employeeCode: true,
  isOnline: true,
  leadCapacity: true,
  emailVerified: true,
  organizationId: true,
  createdAt: true,
};

export const createTeamMember = async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  if (!isPrivilegedTeamManager(adminUser)) {
    return res.status(403).json({ error: 'Forbidden. Only administrators can create team members.' });
  }

  const { name, email, phone, role, employeeCode, leadCapacity } = req.body;

  if (!name || !email || !role || !employeeCode) {
    return res.status(400).json({ error: 'Name, email, role, and employee code are required' });
  }

  try {
    const existingEmail = await prisma.user.findUnique({ where: { email } });
    if (existingEmail) {
      return res.status(400).json({ error: 'A user with this email address already exists' });
    }

    const existingCode = await prisma.user.findUnique({ where: { employeeCode: employeeCode.toUpperCase() } });
    if (existingCode) {
      return res.status(400).json({ error: 'A team member with this Employee Code already exists' });
    }

    const organizationId = resolveWriteTenantId(req as any);
    const newTeamMember = await (prisma.user as any).create({
      data: {
        name,
        email,
        phone: phone || null,
        role: role.toLowerCase(),
        employeeCode: employeeCode.toUpperCase(),
        leadCapacity: leadCapacity ? parseInt(leadCapacity) : 5,
        emailVerified: true,
        organizationId
      },
      select: TEAM_MEMBER_SELECT
    });

    if (organizationId) {
      await syncUserOrganizationMembership(newTeamMember.id, organizationId, newTeamMember.role).catch(() => null);
    }

    res.status(201).json(newTeamMember);
  } catch (error: any) {
    console.error('Failed to create team member:', error);
    res.status(500).json({ error: error.message || 'Failed to create team member' });
  }
};

export const deleteUser = async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  if (!isPrivilegedTeamManager(adminUser)) {
    return res.status(403).json({ error: 'Forbidden. Only administrators can remove profiles.' });
  }

  const { id } = req.params;

  if (adminUser.id && String(adminUser.id) === String(id)) {
    return res.status(400).json({ error: 'You cannot delete your own active administrator account.' });
  }

  try {
    const existing = await prisma.user.findUnique({ where: { id: id as string } });
    if (!existing) {
      return res.status(404).json({ error: 'User profile not found' });
    }
    if (!canAccessTenantRecord(req as any, (existing as any).organizationId)) {
      return res.status(403).json({ error: 'Cross-tenant access denied' });
    }
    if (isPrivilegedTeamManager(existing)) {
      const adminCount = await prisma.user.count({
        where: { role: { in: ['admin', 'director'] } }
      });
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot delete the last remaining administrator account.' });
      }
    }

    await prisma.user.delete({
      where: { id: id as string }
    });
    markUserSessionRevoked(String(id));
    await prisma.auditLog.create({
      data: {
        userId: String(adminUser.id || existing.id),
        action: 'DELETE_USER',
        details: JSON.stringify({ deletedUserId: id, email: existing.email, role: existing.role })
      }
    }).catch(() => null);
    res.json({ success: true, message: 'Profile successfully removed' });
  } catch (error: any) {
    console.error('Failed to delete user:', error);
    res.status(500).json({ error: error.message || 'Failed to remove profile' });
  }
};

export const updateUser = async (req: Request, res: Response) => {
  const adminUser = (req as any).user;
  if (!isPrivilegedTeamManager(adminUser)) {
    return res.status(403).json({ error: 'Forbidden. Only administrators can update profiles.' });
  }

  const { id } = req.params;
  const { name, phone, role, leadCapacity, employeeCode, organizationId } = req.body;

  try {
    const existing = await prisma.user.findUnique({ where: { id: id as string } });
    if (!existing) {
      return res.status(404).json({ error: 'User profile not found' });
    }
    if (!canAccessTenantRecord(req as any, (existing as any).organizationId)) {
      return res.status(403).json({ error: 'Cross-tenant access denied' });
    }

    const nextRoleNormalized = role ? String(role).trim().toLowerCase() : null;
    if (nextRoleNormalized && String(adminUser.id) === String(id) && !['admin', 'director'].includes(nextRoleNormalized)) {
      return res.status(400).json({ error: 'You cannot demote your own active administrator account.' });
    }
    if (
      nextRoleNormalized &&
      isPrivilegedTeamManager(existing) &&
      !['admin', 'director'].includes(nextRoleNormalized)
    ) {
      const adminCount = await prisma.user.count({
        where: { role: { in: ['admin', 'director'] } }
      });
      if (adminCount <= 1) {
        return res.status(400).json({ error: 'Cannot demote the last remaining administrator account.' });
      }
    }

    const updated = await prisma.user.update({
      where: { id: id as string },
      data: {
        ...(name && { name }),
        ...(phone !== undefined && { phone }),
        ...(nextRoleNormalized && { role: nextRoleNormalized }),
        ...(leadCapacity !== undefined && { leadCapacity: parseInt(leadCapacity) }),
        ...(employeeCode !== undefined && { employeeCode: employeeCode ? String(employeeCode).trim().toUpperCase() : null }),
        ...(organizationId !== undefined && { organizationId: organizationId || null }),
        ...(nextRoleNormalized || organizationId !== undefined ? { sessionVersion: { increment: 1 } } : {}),
      },
      select: TEAM_MEMBER_SELECT
    });

    await prisma.auditLog.create({
      data: {
        userId: String(adminUser.id || updated.id),
        action: 'UPDATE_USER_ROLE',
        details: JSON.stringify({
          targetUserId: updated.id,
          previousRole: existing.role,
          nextRole: updated.role,
          employeeCode: updated.employeeCode,
          organizationId: (updated as any).organizationId || null,
        })
      }
    }).catch(() => null);

    if ((updated as any).organizationId) {
      await syncUserOrganizationMembership(
        updated.id,
        String((updated as any).organizationId),
        updated.role || 'member'
      ).catch(() => null);
    } else if (organizationId === null && (existing as any).organizationId) {
      await (prisma as any).organizationMembership
        ?.updateMany({
          where: { userId: updated.id, organizationId: String((existing as any).organizationId) },
          data: { status: 'REVOKED' },
        })
        .catch(() => null);
    }

    await emitPermissionSync((req as any).io, updated.id, 'ADMIN_USER_UPDATE', {
      previousRole: existing.role,
      nextRole: updated.role,
    });

    res.json(updated);
  } catch (error: any) {
    console.error('Failed to update user profile:', error);
    res.status(500).json({ error: error.message || 'Failed to update user profile' });
  }
};
