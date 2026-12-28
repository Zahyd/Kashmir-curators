import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { authenticateToken, AuthRequest } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';

const router = Router();

// GET /api/audit-logs - Fetch paginated audit trail
router.get('/', authenticateToken, authorizeRoles('admin', 'director', 'operations', 'finance'), async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 50));
    const offset = Math.max(0, parseInt(req.query.offset as string) || 0);
    const actionFilter = req.query.action as string;
    const search = (req.query.search as string || '').trim().toLowerCase();

    const whereClause: any = {};
    if (actionFilter && actionFilter !== 'ALL') {
      whereClause.action = { contains: actionFilter, mode: 'insensitive' };
    }

    if (search) {
      whereClause.OR = [
        { action: { contains: search, mode: 'insensitive' } },
        { userId: { contains: search, mode: 'insensitive' } },
        { details: { contains: search, mode: 'insensitive' } }
      ];
    }

    const [total, logs] = await Promise.all([
      p.auditLog.count({ where: whereClause }),
      p.auditLog.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset
      })
    ]);

    res.json({
      total,
      logs
    });
  } catch (error: any) {
    console.error('[AuditLogs] Error fetching logs:', error.message);
    res.status(500).json({ error: 'Failed to fetch audit trail' });
  }
});

// POST /api/audit-logs - Record an administrative audit event (privileged staff only)
router.post('/', authenticateToken, authorizeRoles('admin', 'director', 'operations', 'finance'), async (req: AuthRequest, res: Response) => {
  try {
    const p = prisma as any;
    const { action, details, module, status = 'SUCCESS' } = req.body;

    if (!action) {
      return res.status(400).json({ error: 'Action is required' });
    }

    const empCode = (req.user as any)?.employeeCode || (req.user as any)?.code;
    const userLabel = empCode
      ? `${empCode} (${req.user?.role || 'Admin'})`
      : req.user?.name || req.user?.email || 'ADMIN';

    const logDetails = typeof details === 'object' 
      ? JSON.stringify({ ...details, module, status }) 
      : JSON.stringify({ message: details, module, status });

    const newLog = await p.auditLog.create({
      data: {
        userId: userLabel,
        action,
        details: logDetails
      }
    });

    res.status(201).json(newLog);
  } catch (error: any) {
    console.error('[AuditLogs] Error creating log:', error.message);
    res.status(500).json({ error: 'Failed to record audit event' });
  }
});

export default router;
