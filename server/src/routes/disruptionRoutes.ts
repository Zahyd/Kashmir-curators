import { Router } from 'express';
import {
  getDisruptionStatus,
  getAffectedBookings,
  triggerDisruptionEvaluation,
  resolveDisruption,
  getKashmirFlexPolicies
} from '../controllers/disruptionController';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import {
  approveRecoveryProposal,
  completeRecoveryProposal,
  confirmRecoveryProposal,
  createRecoveryProposal,
  expireRecoveryProposal,
  getAgentRecoveryProposals,
  getMyRecoveryProposals,
  getSupplierRecoveryProposals,
} from '../services/recoveryProposals';

const router = Router();
const adminOps = authorizeRoles('admin', 'director', 'operations');

router.get('/status', getDisruptionStatus);
router.get('/policies', getKashmirFlexPolicies);
router.get('/my-proposals', authenticateToken, getMyRecoveryProposals);
router.get('/agent-proposals', authenticateToken, getAgentRecoveryProposals);
router.get('/supplier-proposals', authenticateToken, getSupplierRecoveryProposals);
router.get('/affected-bookings', authenticateToken, adminOps, getAffectedBookings);
router.post('/evaluate', authenticateToken, adminOps, triggerDisruptionEvaluation);
router.post('/resolve', authenticateToken, adminOps, resolveDisruption);
router.post('/:impactId/proposals', authenticateToken, adminOps, createRecoveryProposal);
router.post('/:impactId/proposals/:proposalId/approve', authenticateToken, approveRecoveryProposal);
router.post('/:impactId/proposals/:proposalId/confirm', authenticateToken, confirmRecoveryProposal);
router.post('/:impactId/proposals/:proposalId/complete', authenticateToken, adminOps, completeRecoveryProposal);
router.post('/:impactId/proposals/:proposalId/expire', authenticateToken, expireRecoveryProposal);

export default router;
