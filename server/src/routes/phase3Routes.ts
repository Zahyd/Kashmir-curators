import { Router } from 'express';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import {
  acceptTeamInvite,
  cancelSubscriptionAtPeriodEnd,
  createTeamInvite,
  disableMfa,
  enableMfa,
  getCurrentSubscription,
  getFxRates,
  getMfaStatus,
  handleDunningWebhook,
  listSubscriptionsAdmin,
  listTeamMembersAndInvites,
  refreshFxRatesAdmin,
  revokeTeamInvite,
  setFxRateAdmin,
  setupMfa,
  verifyMfa,
} from '../controllers/phase3Controller';

const router = Router();

// 1. Recurring SaaS Subscriptions & Dunning Webhook
router.post('/subscriptions/dunning-webhook', handleDunningWebhook);
router.get('/subscriptions/current', authenticateToken, getCurrentSubscription);
router.post('/subscriptions/cancel-at-period-end', authenticateToken, authorizeRoles('admin', 'director', 'agent', 'owner'), cancelSubscriptionAtPeriodEnd);
router.get('/subscriptions', authenticateToken, authorizeRoles('admin', 'director', 'finance'), listSubscriptionsAdmin);

// 2. Live Multi-Currency FX Rates
router.get('/fx/rates', getFxRates);
router.put('/fx/rates', authenticateToken, authorizeRoles('admin', 'director', 'finance'), setFxRateAdmin);
router.post('/fx/refresh', authenticateToken, authorizeRoles('admin', 'director', 'finance'), refreshFxRatesAdmin);

// 3. Relational Team Invites -> OrganizationMembership
router.get('/team/members', authenticateToken, listTeamMembersAndInvites);
router.post('/team/invites', authenticateToken, authorizeRoles('admin', 'director', 'agent', 'owner'), createTeamInvite);
router.post('/team/invites/accept', authenticateToken, acceptTeamInvite);
router.delete('/team/invites/:id', authenticateToken, authorizeRoles('admin', 'director', 'agent', 'owner'), revokeTeamInvite);

// 4. Privileged MFA / TOTP 2FA
router.get('/mfa/status', authenticateToken, getMfaStatus);
router.post('/mfa/setup', authenticateToken, setupMfa);
router.post('/mfa/enable', authenticateToken, enableMfa);
router.post('/mfa/verify', authenticateToken, verifyMfa);
router.post('/mfa/disable', authenticateToken, disableMfa);

export default router;
