import { Router } from 'express';
import {
  getMarketplaceHome,
  searchMarketplaceCatalog,
  suggestMarketplaceCatalog,
  getAuthenticatedPartnerContacts,
  revalidateMarketplaceOffer,
  getOperatorStorefront,
  getWishlist,
  addWishlistItem,
  mergeWishlistItems,
  removeWishlistItem,
  createMarketplaceQuoteRequest,
  getMyTripQuoteRequests,
  submitOperatorQuote,
  acceptInquiryQuote,
  recordMarketplaceEvent,
  listAdminCollections,
  createAdminCollection,
  updateAdminCollection,
  deleteAdminCollection,
} from '../controllers/marketplaceController';
import { authenticateToken, optionalAuthenticate } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import { tenantMiddleware } from '../middleware/tenantMiddleware';
import { cacheResponse } from '../lib/cache';
import { getCommunityImpact, operatorReliability } from '../controllers/marketplaceMetricsController';

const router = Router();
const adminRoles = authorizeRoles('admin', 'director', 'operations', 'marketing');
const quoteOperatorRoles = authorizeRoles('agent', 'supplier', 'sales', 'operations', 'admin', 'director');

// Public marketplace home, autocomplete & paginated search (CDN/in-memory cacheable by storefront host; NO partner PII)
router.get('/operators/:slug/reliability', tenantMiddleware, operatorReliability);
router.get('/community/impact', tenantMiddleware, getCommunityImpact);
router.get('/home', optionalAuthenticate, tenantMiddleware, cacheResponse(120), getMarketplaceHome);
const cachedCatalog = cacheResponse(60);
router.get('/catalog', optionalAuthenticate, tenantMiddleware, (req,res,next) => {
  if (req.query.checkIn !== undefined || req.query.checkOut !== undefined) {
    res.setHeader('Cache-Control','no-store');
    return next();
  }
  return cachedCatalog(req,res,next);
}, searchMarketplaceCatalog);
router.get('/suggest', optionalAuthenticate, tenantMiddleware, cacheResponse(30), suggestMarketplaceCatalog);

// Authenticated-only partner contact card reveal (NEVER cached, strictly omits bank/payout/commission fields)
router.get('/contacts', authenticateToken, getAuthenticatedPartnerContacts);

// Authoritative uncached pre-checkout offer revalidation against live DB inventory
router.post('/offers/revalidate', optionalAuthenticate, tenantMiddleware, revalidateMarketplaceOffer);

// Verified Operator Storefront public profile + catalog
router.get('/operators/:slug', optionalAuthenticate, tenantMiddleware, cacheResponse(120), getOperatorStorefront);

// Tourist persistent wishlist
router.get('/wishlist', authenticateToken, getWishlist);
router.post('/wishlist', authenticateToken, addWishlistItem);
router.post('/wishlist/merge', authenticateToken, mergeWishlistItems);
router.delete('/wishlist/:itemType/:itemId', authenticateToken, removeWishlistItem);

// Centralized quotation request & comparison funnel
router.post('/quotes/request', optionalAuthenticate, tenantMiddleware, createMarketplaceQuoteRequest);
router.get('/my-requests', authenticateToken, getMyTripQuoteRequests);
router.post('/inquiries/:inquiryId/quotes', authenticateToken, quoteOperatorRoles, submitOperatorQuote);
router.post('/quotes/:quoteId/accept', authenticateToken, acceptInquiryQuote);

// Consent-aware marketplace analytics
router.post('/analytics/event', optionalAuthenticate, recordMarketplaceEvent);

// Admin Homepage Collection Engine
router.get('/admin/collections', authenticateToken, adminRoles, listAdminCollections);
router.post('/admin/collections', authenticateToken, adminRoles, createAdminCollection);
router.patch('/admin/collections/:id', authenticateToken, adminRoles, updateAdminCollection);
router.delete('/admin/collections/:id', authenticateToken, adminRoles, deleteAdminCollection);

export default router;
