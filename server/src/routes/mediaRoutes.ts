import { Router } from 'express';
import { uploadMedia, getMedia, deleteMedia, upload } from '../controllers/mediaController';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';

const router = Router();
const mediaLibraryRoles = authorizeRoles('admin', 'director', 'operations', 'marketing', 'sales');

// Apply auth middleware to all media routes
router.use(authenticateToken);

router.post('/upload', upload.single('file'), uploadMedia);
router.get('/', mediaLibraryRoles, getMedia);
router.delete('/:id', deleteMedia);

export default router;
