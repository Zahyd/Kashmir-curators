import { Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import {
  addCartItem,
  applyCartCoupon,
  checkoutCart,
  createCoupon,
  deleteCoupon,
  getCart,
  getInvoiceHtml,
  issueBookingInvoice,
  issueCreditNote,
  listCoupons,
  listInvoicesAdmin,
  listMyInvoices,
  previewBookingCancellation,
  removeCartItem,
  updateCartItem,
  updateCoupon,
  validateCoupon,
} from '../controllers/commerceController';

const router = Router();

// Coupons
router.post('/coupons/validate', validateCoupon);
router.get('/coupons', authenticateToken, authorizeRoles('admin', 'director', 'finance', 'marketing'), listCoupons);
router.post('/coupons', authenticateToken, authorizeRoles('admin', 'director'), createCoupon);
router.patch('/coupons/:id', authenticateToken, authorizeRoles('admin', 'director'), updateCoupon);
router.delete('/coupons/:id', authenticateToken, authorizeRoles('admin', 'director'), deleteCoupon);

// Unified Cart & Atomic Checkout
router.get('/cart', authenticateToken, getCart);
router.post('/cart/items', authenticateToken, addCartItem);
router.patch('/cart/items/:id', authenticateToken, updateCartItem);
router.delete('/cart/items/:id', authenticateToken, removeCartItem);
router.post('/cart/coupon', authenticateToken, applyCartCoupon);
router.post('/cart/checkout', authenticateToken, checkoutCart);

// GST Tax Invoices & Credit Notes
router.get('/invoices/my', authenticateToken, listMyInvoices);
router.get('/invoices', authenticateToken, authorizeRoles('admin', 'director', 'finance'), listInvoicesAdmin);
router.post('/invoices/booking/:bookingId', authenticateToken, issueBookingInvoice);
router.post('/invoices/:id/credit-note', authenticateToken, authorizeRoles('admin', 'director', 'finance'), issueCreditNote);
router.get('/invoices/:id/html', authenticateToken, getInvoiceHtml);

// Tiered Cancellation Preview
router.get('/bookings/:bookingId/cancellation-preview', authenticateToken, previewBookingCancellation);

export default router;
