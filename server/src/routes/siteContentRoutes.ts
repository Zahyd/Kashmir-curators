import { Router } from 'express';
import { 
  getSiteContent, 
  getLandingLiveSummary,
  saveSiteContentSection, 
  saveBatchSiteContent, 
  getRevisions, 
  revertRevision, 
  resetToDefaults 
} from '../controllers/siteContentController';
import { authenticateToken, optionalAuthenticate } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import { tenantMiddleware } from '../middleware/tenantMiddleware';
import { cacheResponse } from '../lib/cache';

const router = Router();
// Agents are restricted inside siteContentController to non-privileged sections on their OWN non-default tenant storefront.
const cmsEditorRoles = authorizeRoles('admin', 'director', 'operations', 'marketing', 'agent');
router.use(optionalAuthenticate, tenantMiddleware);

/**
 * @swagger
 * /api/site-content:
 *   get:
 *     summary: Fetch all site content sections
 *     tags: [SiteContent]
 */
router.get('/', getSiteContent);

/**
 * @swagger
 * /api/site-content/live-summary:
 *   get:
 *     summary: Fetch live database inventory counts, floor tariffs, and road advisory summary
 *     tags: [SiteContent]
 */
router.get('/live-summary', cacheResponse(60), getLandingLiveSummary);

/**
 * @swagger
 * /api/site-content/revisions:
 *   get:
 *     summary: Get historical CMS revisions for rollback
 *     tags: [SiteContent]
 */
router.get('/revisions', authenticateToken, cmsEditorRoles, getRevisions);

/**
 * @swagger
 * /api/site-content/batch:
 *   post:
 *     summary: Save multiple site content sections simultaneously
 *     tags: [SiteContent]
 */
router.post('/batch', authenticateToken, cmsEditorRoles, saveBatchSiteContent);

/**
 * @swagger
 * /api/site-content/revert:
 *   post:
 *     summary: Revert a section to a previous revision
 *     tags: [SiteContent]
 */
router.post('/revert', authenticateToken, cmsEditorRoles, revertRevision);

/**
 * @swagger
 * /api/site-content/reset/{sectionKey}:
 *   post:
 *     summary: Reset a section to original default template
 *     tags: [SiteContent]
 */
router.post('/reset/:sectionKey', authenticateToken, cmsEditorRoles, resetToDefaults);

/**
 * @swagger
 * /api/site-content/{sectionKey}:
 *   post:
 *     summary: Save or update a site content section (Admin only)
 *     tags: [SiteContent]
 */
router.post('/:sectionKey', authenticateToken, cmsEditorRoles, saveSiteContentSection);

export default router;
