import { Router } from 'express';
import { 
  getFAQs, 
  createFAQ, 
  updateFAQ, 
  deleteFAQ 
} from '../controllers/faqController';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';

const router = Router();
const cmsEditorRoles = authorizeRoles('admin', 'director', 'operations', 'marketing');

router.get('/', getFAQs);
router.post('/', authenticateToken, cmsEditorRoles, createFAQ);
router.patch('/:id', authenticateToken, cmsEditorRoles, updateFAQ);
router.delete('/:id', authenticateToken, cmsEditorRoles, deleteFAQ);

export default router;
