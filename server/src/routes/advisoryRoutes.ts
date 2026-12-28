import { Router } from 'express';
import {
  getAdvisories,
  createAdvisory,
  updateAdvisory,
  deleteAdvisory,
  toggleEmergencyMode
} from '../controllers/advisoryController';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';

const router = Router();
const adminOps = authorizeRoles('admin', 'director', 'operations');

router.get('/', getAdvisories);
router.post('/', authenticateToken, adminOps, createAdvisory);
router.patch('/:id', authenticateToken, adminOps, updateAdvisory);
router.delete('/:id', authenticateToken, adminOps, deleteAdvisory);
router.post('/emergency-mode', authenticateToken, adminOps, toggleEmergencyMode);

export default router;
