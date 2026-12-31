import { Router } from 'express';
import { 
  getInquiries, 
  createInquiry, 
  updateInquiry, 
  sendProposal, 
  getDynamicQuote, 
  getPublicInquiryItinerary, 
  getInquiryItinerary,
  shareInquiryItineraryWhatsApp,
  deleteInquiry,
  captureQuickLead,
  enrichLeadProfile,
  requestInstantCallback,
  trackCustomerSearchIntent,
  getCustomerSearchIntents,
  triggerDirectSearchNudge
} from '../controllers/inquiryController';
import { authenticateToken } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import prisma from '../lib/prisma';

const router = Router();
const crmRoles = authorizeRoles('admin', 'director', 'operations', 'sales', 'marketing');
const crmOrAgentRoles = authorizeRoles('admin', 'director', 'operations', 'sales', 'marketing', 'agent');

async function ensureAgentOwnsInquiry(req: any, res: any, next: any) {
  const role = String(req.user?.role || '').toLowerCase();
  if (['admin', 'director', 'operations', 'sales', 'marketing'].includes(role)) return next();
  try {
    const inq = await prisma.inquiry.findUnique({
      where: { id: String(req.params.id) },
      select: { id: true, agentId: true, userId: true, organizationId: true, assignedTo: true },
    });
    if (!inq) return res.status(404).json({ error: 'Inquiry not found' });
    const uid = String(req.user?.id || '');
    const email = String(req.user?.email || '').toLowerCase();
    const orgId = req.user?.organizationId ? String(req.user.organizationId) : null;
    const owns =
      inq.agentId === uid ||
      inq.userId === uid ||
      (email && String(inq.assignedTo || '').toLowerCase() === email) ||
      (orgId && orgId !== 'kc-primary-dmc' && inq.organizationId === orgId);
    if (!owns) return res.status(403).json({ error: 'Forbidden: Inquiry outside your agency workspace' });
    return next();
  } catch {
    return res.status(500).json({ error: 'Unable to verify inquiry access' });
  }
}

// Public Lead Capture Engine Routes (Frictionless, No Auth Wall)
router.post('/quick-capture', captureQuickLead);
router.patch('/:id/enrich', enrichLeadProfile);
router.post('/callback-request', requestInstantCallback);
router.post('/track-search', trackCustomerSearchIntent);
router.get('/search-intents', authenticateToken, crmRoles, getCustomerSearchIntents);
router.post('/search-intents/:id/nudge-now', authenticateToken, crmRoles, triggerDirectSearchNudge);

router.get('/public/:id', getPublicInquiryItinerary);
router.get('/', authenticateToken, crmRoles, getInquiries);
router.get('/:id/itinerary', authenticateToken, crmOrAgentRoles, ensureAgentOwnsInquiry, getInquiryItinerary);
router.post('/:id/share-whatsapp', authenticateToken, crmOrAgentRoles, ensureAgentOwnsInquiry, shareInquiryItineraryWhatsApp);
router.patch('/:id', authenticateToken, crmOrAgentRoles, ensureAgentOwnsInquiry, updateInquiry);
router.delete('/:id', authenticateToken, authorizeRoles('admin', 'director', 'operations'), deleteInquiry);
router.post('/:id/send-proposal', authenticateToken, crmOrAgentRoles, ensureAgentOwnsInquiry, sendProposal);
router.post('/quote', getDynamicQuote);

/**
 * @swagger
 * /api/inquiries:
 *   post:
 *     summary: Submit a new trip inquiry
 *     tags: [Inquiries]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [customerName, email, destination]
 *             properties:
 *               customerName: { type: string }
 *               email: { type: string }
 *               phone: { type: string }
 *               destination: { type: string }
 *               duration: { type: string }
 *               travelers: { type: string }
 *               budget: { type: string }
 *               accommodation: { type: string }
 *     responses:
 *       201:
 *         description: Inquiry submitted successfully
 */
router.post('/', createInquiry);

export default router;
