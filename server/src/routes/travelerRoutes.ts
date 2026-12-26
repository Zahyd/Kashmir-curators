import { Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware';
import {
  getTravelerNotifications,
  markTravelerNotificationRead,
  markAllTravelerNotificationsRead,
  getTravelerRewards,
  claimTravelerReward,
  getTravelerTripDetails,
  getTravelerTripTracking,
  saveTravelerCompanions,
  submitTravelerInquiryFeedback,
  getTravelerPaymentsLedger,
  getTravelerSupportThread,
  createTravelerSupportMessage,
  getTravelerSessions,
  revokeAllTravelerSessions,
  getTravelerActivity,
  getTravelerRecommendations,
} from '../controllers/travelerController';

const router = Router();

router.use(authenticateToken);

// Notifications strictly scoped to req.user.id
router.get('/notifications', getTravelerNotifications);
router.patch('/notifications/:id/read', markTravelerNotificationRead);
router.post('/notifications/read-all', markAllTravelerNotificationsRead);

// Server-authoritative rewards & redemption ledger
router.get('/rewards', getTravelerRewards);
router.post('/rewards/:rewardId/claim', claimTravelerReward);

// Trip details, companions & real chauffeur GPS tracking
router.get('/trips/:bookingId/details', getTravelerTripDetails);
router.get('/trips/:bookingId/tracking', getTravelerTripTracking);
router.put('/trips/:bookingId/companions', saveTravelerCompanions);

// Proposal revision feedback
router.post('/inquiries/:inquiryId/feedback', submitTravelerInquiryFeedback);

// Financial ledger
router.get('/payments/ledger', getTravelerPaymentsLedger);

// Persistent support inbox
router.get('/support', getTravelerSupportThread);
router.post('/support', createTravelerSupportMessage);

// Active sessions & account activity
router.get('/sessions', getTravelerSessions);
router.post('/sessions/revoke-all', revokeAllTravelerSessions);
router.get('/activity', getTravelerActivity);

// Personalized marketplace recommendations
router.get('/recommendations', getTravelerRecommendations);

export default router;
