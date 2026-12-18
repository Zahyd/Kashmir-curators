import { Router } from 'express';
import {
  getMarketplaceHome,
  searchMarketplaceCatalog,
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

const router = Router();
const adminRoles = authorizeRoles('admin', 'operations', 'marketing');
const quoteOperatorRoles = authorizeRoles('agent', 'supplier', 'sales', 'operations', 'admin');

// Public marketplace home & paginated search (CDN/in-memory cacheable by storefront host)
router.get('/home', optionalAuthenticate, tenantMiddleware, cacheResponse(120), getMarketplaceHome);
router.get('/catalog', optionalAuthenticate, tenantMiddleware, cacheResponse(60), searchMarketplaceCatalog);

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
