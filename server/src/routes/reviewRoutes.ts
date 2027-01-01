import { Router, type Response } from 'express';
import { authenticateToken, type AuthRequest } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import { tenantMiddleware } from '../middleware/tenantMiddleware';
import { DEFAULT_TENANT_ID } from '../lib/tenant';
import {
  getEligibleServicesForUser,
  getModerationQueue,
  getPublishedReviewsForEntity,
  getUserSubmittedReviews,
  moderateReviewById,
  normalizeReviewEntityType,
  ReviewHttpError,
  submitVerifiedReview,
} from '../services/reviewService';

const router = Router();
const modRoles = authorizeRoles('admin', 'director', 'operations');

function handleReviewError(res: Response, err: unknown) {
  if (err instanceof ReviewHttpError) {
    return res.status(err.status).json({ error: err.message, code: err.code });
  }
  const anyErr = err as { code?: string; message?: string };
  if (anyErr?.code === 'P2021') {
    return res.status(503).json({
      error: 'Review system schema migration is pending.',
      code: 'SCHEMA_NOT_READY',
      retryAfterSeconds: 30,
    });
  }
  console.error('[Reviews API] Unexpected error:', anyErr?.message || err);
  return res.status(500).json({ error: 'Unable to process review request.' });
}

// Authenticated traveller self-service routes (placed BEFORE /:entityType/:itemId)
router.get('/eligible', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const items = await getEligibleServicesForUser(String(req.user!.id));
    return res.json({ eligible: items });
  } catch (err) {
    return handleReviewError(res, err);
  }
});

router.get('/mine', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const reviews = await getUserSubmittedReviews(String(req.user!.id));
    return res.json({ reviews });
  } catch (err) {
    return handleReviewError(res, err);
  }
});

// Admin & operations moderation console
router.get('/admin/queue', authenticateToken, tenantMiddleware, modRoles, async (req: AuthRequest, res: Response) => {
  try {
    const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const data = await getModerationQueue(tenantId, req.query);
    return res.json(data);
  } catch (err) {
    return handleReviewError(res, err);
  }
});

router.post(
  '/admin/:entityType/:id/moderate',
  authenticateToken,
  tenantMiddleware,
  modRoles,
  async (req: AuthRequest, res: Response) => {
    try {
      const tenantId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
      const result = await moderateReviewById(
        req.user!,
        tenantId,
        String(req.params.entityType),
        String(req.params.id),
        req.body
      );
      return res.json(result);
    } catch (err) {
      return handleReviewError(res, err);
    }
  }
);

// Submit a verified review (enters PENDING moderation queue)
router.post('/', authenticateToken, async (req: AuthRequest, res: Response) => {
  try {
    const result = await submitVerifiedReview(req.user!, req.body);
    return res.status(201).json(result);
  } catch (err) {
    return handleReviewError(res, err);
  }
});

// Public published-only review retrieval for any entity type
router.get('/:entityType/:itemId', async (req, res: Response) => {
  try {
    const entityType = normalizeReviewEntityType(req.params.entityType);
    if (!entityType) {
      return res.status(400).json({ error: 'Unsupported review target type.', code: 'INVALID_ENTITY_TYPE' });
    }
    const itemId = String(req.params.itemId || '').trim();
    if (!itemId || itemId.length > 120) {
      return res.status(400).json({ error: 'Invalid item identifier.' });
    }
    const limit = Number(req.query.limit || 50);
    const summary = await getPublishedReviewsForEntity(entityType, itemId, Number.isFinite(limit) ? limit : 50);
    return res.json(summary);
  } catch (err) {
    return handleReviewError(res, err);
  }
});

export default router;
