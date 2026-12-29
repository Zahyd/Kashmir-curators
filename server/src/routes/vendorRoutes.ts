import { Router, type RequestHandler } from 'express';
import {
  onboardVendor,
  registerVendor,
  getMyVendorApplication,
  updateMyVendorApplication,
  getMyListings,
  getAllListings,
  createListing,
  updateListing,
  deleteListing,
  getModerationListings,
  moderateListing,
  getSupplyAllotments,
  saveSupplyAllotments,
  getVendorBookings,
  requestVendorPayout,
  reportGroundDisruption,
  getVendorDashboardStats,
  verifyVendor
} from '../controllers/vendorController';
import { authenticateToken } from '../middleware/authMiddleware';
import { listingSeasonalRates } from '../controllers/listingSeasonController';
import { vendorReliability } from '../controllers/marketplaceMetricsController';
import { publishEmergencyAllotment } from '../services/emergencyAllotments';
import { authorizeRoles, requireVerifiedVendorOrStaff } from '../middleware/roleMiddleware';

const router = Router();

// Public marketplace and onboarding routes
router.get('/listings', getAllListings);
router.post('/onboard', onboardVendor);

// Authenticated partner application & status routes
router.post('/register', authenticateToken, registerVendor);
router.get('/my-application', authenticateToken, getMyVendorApplication);
router.put('/my-application', authenticateToken, updateMyVendorApplication);

// Verified vendor & operations console routes (enforces live Supplier status & role in DB)
router.get('/my-listings', authenticateToken, requireVerifiedVendorOrStaff, getMyListings);
router.get('/listings/moderation-queue', authenticateToken, authorizeRoles('admin', 'director', 'operations'), getModerationListings);
router.patch('/listings/:id/moderate', authenticateToken, authorizeRoles('admin', 'director', 'operations'), moderateListing);
router.post('/listings', authenticateToken, requireVerifiedVendorOrStaff, createListing);
router.patch('/listings/:id', authenticateToken, requireVerifiedVendorOrStaff, updateListing);
router.delete('/listings/:id', authenticateToken, requireVerifiedVendorOrStaff, deleteListing);
const seasons = '/listings/:id/seasonal-rates';
router.get(seasons, authenticateToken, requireVerifiedVendorOrStaff, listingSeasonalRates);
router.post(seasons, authenticateToken, requireVerifiedVendorOrStaff, listingSeasonalRates);
router.patch(`${seasons}/:rateId`, authenticateToken, requireVerifiedVendorOrStaff, listingSeasonalRates);
router.delete(`${seasons}/:rateId`, authenticateToken, requireVerifiedVendorOrStaff, listingSeasonalRates);
router.get('/bookings', authenticateToken, requireVerifiedVendorOrStaff, getVendorBookings);
router.post('/payout-request', authenticateToken, requireVerifiedVendorOrStaff, requestVendorPayout);
router.post('/report-disruption', authenticateToken, requireVerifiedVendorOrStaff, reportGroundDisruption);
router.get('/stats', authenticateToken, requireVerifiedVendorOrStaff, getVendorDashboardStats);
router.get('/reliability', authenticateToken, requireVerifiedVendorOrStaff, vendorReliability);
// Only the calendar endpoints accept reception credentials. The controller
// verifies the live property grant again inside the publication transaction.
const calendarAccess: RequestHandler = (req, res, next) => {
  if ((req as any).user?.role==='hospitality') return next();
  return requireVerifiedVendorOrStaff(req,res,next);
};
router.get('/allotments', authenticateToken, calendarAccess, getSupplyAllotments);
router.post('/allotments', authenticateToken, calendarAccess, saveSupplyAllotments);
router.post('/emergency-allotments', authenticateToken, requireVerifiedVendorOrStaff, publishEmergencyAllotment);
router.patch('/:id/verify', authenticateToken, authorizeRoles('admin', 'director', 'operations'), verifyVendor);

export default router;
