import { Router } from 'express';
import multer from 'multer';
import {
  registerAgent,
  getAgents,
  verifyAgent,
  verifyAgentLicense,
  getAgentStats,
  getAgentPlans,
  submitAgencyApplication,
  getApplicationStatus,
  getApplications,
  reviewApplication,
  sseQueryTokenBridge,
  streamAgentEvents,
  getAgentRealtimeHealth,
  getAgentBranding,
  updateAgentBranding,
  getAgentTeamSeats,
  createAgentTeamSeat,
  deleteAgentTeamSeat,
  getAgentSupply,
  holdAgentSupplyRate,
  getAgentSupplyHolds,
  releaseAgentSupplyHold,
  getAgentApiFeed,
  regenerateAgentApiKey,
  getAgentDomain,
  updateAgentDomain,
  verifyAgentDomain,
  getAgentCreditLedger,
  getPublicAgentVerification,
  downgradeAgentPlan,
  getAgentPackages,
  createAgentPackage,
  updateAgentPackage,
  deleteAgentPackage
} from '../controllers/agentController';
import { createCRMLead } from '../controllers/crmController';
import { invalidateRouteCache } from '../lib/cache';
import { authenticateToken, optionalAuthenticate } from '../middleware/authMiddleware';
import { authorizeRoles, requireApprovedAgentOrStaff, requireApprovedAgentIfApplicable } from '../middleware/roleMiddleware';

const router = Router();
const uploadLicense = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

const AGENT_WORKSPACE_ROLES = ['agent', 'admin', 'operations'] as const;
const agentWorkspaceGuard = [authorizeRoles(...AGENT_WORKSPACE_ROLES), requireApprovedAgentOrStaff] as const;

// Public Agency Onboarding, Plans, Trust Verification & Application Status
router.get('/plans', getAgentPlans);
router.get('/verify/:agentCode', getPublicAgentVerification);
router.post('/apply', optionalAuthenticate, submitAgencyApplication);
router.get('/application-status/:query', getApplicationStatus);

// Real-Time Agent SSE Stream & Diagnostics
router.get('/stream', sseQueryTokenBridge, ...agentWorkspaceGuard, streamAgentEvents);
router.get('/realtime/health', authenticateToken, ...agentWorkspaceGuard, getAgentRealtimeHealth);

// Agent Profile Registration (pending application — does NOT elevate customer role until Admin approval)
router.post('/register', authenticateToken, registerAgent);
// Protected Agent Workspace Telemetry & Operations
router.get('/stats', authenticateToken, ...agentWorkspaceGuard, getAgentStats);
router.post(
  '/verify-license',
  authenticateToken,
  authorizeRoles(...AGENT_WORKSPACE_ROLES),
  (req, res, next) => {
    if (req.is('multipart/form-data')) {
      return uploadLicense.single('licenseFile')(req, res, next);
    }
    next();
  },
  verifyAgentLicense
);

// Persisted B2B Agent Leads & Workspace Operations
router.post('/leads', authenticateToken, authorizeRoles('agent', 'admin', 'director', 'operations', 'sales', 'marketing'), requireApprovedAgentIfApplicable, createCRMLead);

router.get('/branding', authenticateToken, ...agentWorkspaceGuard, getAgentBranding);
router.put('/branding', authenticateToken, ...agentWorkspaceGuard, updateAgentBranding);

router.get('/team', authenticateToken, ...agentWorkspaceGuard, getAgentTeamSeats);
router.post('/team', authenticateToken, ...agentWorkspaceGuard, createAgentTeamSeat);
router.delete('/team/:memberId', authenticateToken, ...agentWorkspaceGuard, deleteAgentTeamSeat);

router.get('/supply', authenticateToken, ...agentWorkspaceGuard, getAgentSupply);
router.post('/supply/hold', authenticateToken, ...agentWorkspaceGuard, holdAgentSupplyRate);
router.get('/supply/holds', authenticateToken, ...agentWorkspaceGuard, getAgentSupplyHolds);
router.delete('/supply/holds/:holdId', authenticateToken, ...agentWorkspaceGuard, releaseAgentSupplyHold);

router.get('/api-feed', authenticateToken, ...agentWorkspaceGuard, getAgentApiFeed);
router.post('/api-keys/regenerate', authenticateToken, ...agentWorkspaceGuard, regenerateAgentApiKey);

router.get('/domain', authenticateToken, ...agentWorkspaceGuard, getAgentDomain);
router.put('/domain', authenticateToken, ...agentWorkspaceGuard, updateAgentDomain);
router.post('/domain/verify', authenticateToken, ...agentWorkspaceGuard, verifyAgentDomain);

router.get('/credit', authenticateToken, ...agentWorkspaceGuard, getAgentCreditLedger);
router.post('/plan/downgrade', authenticateToken, ...agentWorkspaceGuard, downgradeAgentPlan);

// Agent-owned public/storefront packages (enters PENDING admin moderation)
router.get('/packages', authenticateToken, ...agentWorkspaceGuard, getAgentPackages);
router.post('/packages', authenticateToken, ...agentWorkspaceGuard, (req, _res, next) => {
  invalidateRouteCache('/packages');
  invalidateRouteCache('/marketplace');
  next();
}, createAgentPackage);
router.patch('/packages/:id', authenticateToken, ...agentWorkspaceGuard, (req, _res, next) => {
  invalidateRouteCache('/packages');
  invalidateRouteCache('/marketplace');
  next();
}, updateAgentPackage);
router.delete('/packages/:id', authenticateToken, ...agentWorkspaceGuard, (req, _res, next) => {
  invalidateRouteCache('/packages');
  invalidateRouteCache('/marketplace');
  next();
}, deleteAgentPackage);

// Admin Review & Oversight
router.get('/applications', authenticateToken, authorizeRoles('admin', 'director', 'operations'), getApplications);
router.patch('/applications/:id/review', authenticateToken, authorizeRoles('admin', 'director'), reviewApplication);
router.get('/', authenticateToken, authorizeRoles('admin', 'director'), getAgents);
router.patch('/:id/verify', authenticateToken, authorizeRoles('admin', 'director'), verifyAgent);

export default router;
