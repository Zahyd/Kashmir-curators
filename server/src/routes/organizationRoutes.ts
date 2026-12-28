import { Router } from 'express';
import {
  getOrganizations,
  getCurrentOrganization,
  getOrganizationById,
  createOrganization,
  updateOrganization,
  getOrganizationStats,
  resolveStorefront
} from '../controllers/organizationController';
import { authenticateToken, optionalAuthenticate } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import { tenantMiddleware } from '../middleware/tenantMiddleware';

const router = Router();

// Authenticate optionally BEFORE tenant resolution so req.user is populated for extractTenantId
router.use(optionalAuthenticate, tenantMiddleware);

// Public / Authenticated read routes (redacted cleanly for unauthenticated/non-member callers)
router.get('/storefronts/resolve', resolveStorefront);
router.get('/storefronts/:slugOrDomain', resolveStorefront);
router.get('/current', getCurrentOrganization);
router.get('/', getOrganizations);
router.get('/:id', getOrganizationById);
router.get('/:id/stats', authenticateToken, getOrganizationStats);

// Protected mutation routes
router.post('/', authenticateToken, authorizeRoles('admin', 'director', 'operations', 'agent', 'hospitality', 'supplier'), createOrganization);
router.patch('/:id', authenticateToken, authorizeRoles('admin', 'director', 'operations', 'agent', 'hospitality', 'supplier'), updateOrganization);

export default router;
