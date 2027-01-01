import { Router, type Response } from 'express';
import { authenticateToken, type AuthRequest } from '../middleware/authMiddleware';
import { tenantMiddleware } from '../middleware/tenantMiddleware';
import { DEFAULT_TENANT_ID } from '../lib/tenant';
import {
  buildChargebackEvidencePack,
  createSupportTicket,
  getPrivateAttachmentForUser,
  getSupportTicketDetail,
  listSupportTickets,
  renderChargebackEvidenceHtml,
  replyToSupportTicket,
  resolveReliabilityAppeal,
  SupportHttpError,
  updateSupportTicket,
} from '../services/supportService';

const router = Router();
router.use(authenticateToken, tenantMiddleware);

function handleSupportError(res: Response, err: unknown) {
  if (err instanceof SupportHttpError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  const anyErr = err as { code?: string; message?: string };
  if (anyErr?.code === 'P2021') {
    return res.status(503).json({
      error: 'Support system schema migration is pending.',
      code: 'SCHEMA_NOT_READY',
      retryAfterSeconds: 30,
    });
  }
  console.error('[Support API] Unexpected error:', anyErr?.message || err);
  return res.status(500).json({ error: 'Unable to process support request.' });
}

router.get('/tickets', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const data = await listSupportTickets(req.user!, tenantId, req.query);
    return res.json(data);
  } catch (err) {
    return handleSupportError(res, err);
  }
});

router.post('/tickets', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const data = await createSupportTicket(req.user!, tenantId, req.body);
    return res.status(201).json(data);
  } catch (err) {
    return handleSupportError(res, err);
  }
});

router.post('/appeals', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const data = await createSupportTicket(req.user!, tenantId, {
      ...(req.body || {}),
      category: 'RELIABILITY_APPEAL',
    });
    return res.status(201).json(data);
  } catch (err) {
    return handleSupportError(res, err);
  }
});

router.get('/tickets/:id', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const data = await getSupportTicketDetail(req.user!, tenantId, String(req.params.id));
    return res.json(data);
  } catch (err) {
    return handleSupportError(res, err);
  }
});

router.post('/tickets/:id/messages', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const data = await replyToSupportTicket(req.user!, tenantId, String(req.params.id), req.body);
    return res.status(201).json(data);
  } catch (err) {
    return handleSupportError(res, err);
  }
});

router.patch('/tickets/:id', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const data = await updateSupportTicket(req.user!, tenantId, String(req.params.id), req.body);
    return res.json(data);
  } catch (err) {
    return handleSupportError(res, err);
  }
});

router.post('/tickets/:id/resolve-appeal', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const data = await resolveReliabilityAppeal(req.user!, tenantId, String(req.params.id), req.body);
    return res.json(data);
  } catch (err) {
    return handleSupportError(res, err);
  }
});

router.get('/tickets/:id/chargeback-evidence', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const evidence = await buildChargebackEvidencePack(req.user!, tenantId, String(req.params.id));
    if (String(req.query.format || 'json').toLowerCase() === 'html') {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'private, no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return res.send(renderChargebackEvidenceHtml(evidence));
    }
    res.setHeader('Cache-Control', 'private, no-store');
    return res.json(evidence);
  } catch (err) {
    return handleSupportError(res, err);
  }
});

router.get('/attachments/:id', async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const att = await getPrivateAttachmentForUser(req.user!, tenantId, String(req.params.id));
    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${att.fileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(Buffer.from(att.content));
  } catch (err) {
    return handleSupportError(res, err);
  }
});

export default router;
