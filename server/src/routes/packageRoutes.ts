import { Router } from 'express';
import { 
  getPackages, 
  getPackageById, 
  createPackage, 
  updatePackage, 
  deletePackage,
  getPackageReviews,
  createPackageReview
} from '../controllers/packageController';
import { authenticateToken, optionalAuthenticate } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import { tenantMiddleware } from '../middleware/tenantMiddleware';
import { cacheResponse, invalidateRouteCache } from '../lib/cache';

const router = Router();
const pkgAdminRoles = authorizeRoles('admin', 'director', 'operations', 'marketing');

router.get('/', optionalAuthenticate, tenantMiddleware, cacheResponse(300), getPackages);
router.get('/:id', optionalAuthenticate, tenantMiddleware, cacheResponse(300), getPackageById);
router.post('/', authenticateToken, pkgAdminRoles, (req, res, next) => {
  invalidateRouteCache('/packages');
  invalidateRouteCache('/marketplace');
  next();
}, createPackage);
router.patch('/:id', authenticateToken, pkgAdminRoles, (req, res, next) => {
  invalidateRouteCache('/packages');
  invalidateRouteCache('/marketplace');
  next();
}, updatePackage);
router.delete('/:id', authenticateToken, pkgAdminRoles, (req, res, next) => {
  invalidateRouteCache('/packages');
  invalidateRouteCache('/marketplace');
  next();
}, deletePackage);

router.get('/:id/reviews', getPackageReviews);
router.post('/:id/reviews', authenticateToken, (req, res, next) => {
  invalidateRouteCache('/packages');
  next();
}, createPackageReview);

export default router;
