import { Router } from 'express';
import { 
  verifyWebhook, 
  receiveMessage, 
  getConversations, 
  getMessagesByPhone, 
  sendMessage, 
  sendTemplateMessage 
} from '../controllers/whatsappController';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';

const router = Router();
const whatsappTeamRoles = authorizeRoles('admin', 'director', 'operations', 'sales', 'marketing', 'agent');

// Meta Webhook Endpoints
router.get('/', verifyWebhook);
router.post('/', receiveMessage);

// Team Inbox & Agent Messaging (Strictly restricted to authorized staff & partner agents)
router.get('/conversations', authenticateToken, whatsappTeamRoles, getConversations);
router.get('/messages/:phone', authenticateToken, whatsappTeamRoles, getMessagesByPhone);
router.post('/send', authenticateToken, whatsappTeamRoles, sendMessage);
router.post('/send-template', authenticateToken, whatsappTeamRoles, sendTemplateMessage);

export default router;
