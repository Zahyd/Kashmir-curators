import { Router } from 'express';
import { 
  getTestimonials, 
  createTestimonial, 
  updateTestimonial, 
  deleteTestimonial 
} from '../controllers/testimonialController';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';

const router = Router();
const cmsEditorRoles = authorizeRoles('admin', 'director', 'operations', 'marketing');

router.get('/', getTestimonials);
router.post('/', authenticateToken, cmsEditorRoles, createTestimonial);
router.patch('/:id', authenticateToken, cmsEditorRoles, updateTestimonial);
router.delete('/:id', authenticateToken, cmsEditorRoles, deleteTestimonial);

export default router;
