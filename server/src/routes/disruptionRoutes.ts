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
import { approveRecoveryProposal, createRecoveryProposal } from '../services/recoveryProposals';

const router = Router();
const adminOps = authorizeRoles('admin', 'director', 'operations');

router.get('/status', getDisruptionStatus);
router.get('/policies', getKashmirFlexPolicies);
router.get('/affected-bookings', authenticateToken, adminOps, getAffectedBookings);
router.post('/evaluate', authenticateToken, adminOps, triggerDisruptionEvaluation);
router.post('/resolve', authenticateToken, adminOps, resolveDisruption);
router.post('/:impactId/proposals', authenticateToken, adminOps, createRecoveryProposal);
router.post('/:impactId/proposals/:proposalId/approve', authenticateToken, approveRecoveryProposal);

export default router;
