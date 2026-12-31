import { Router } from 'express';
import { register, login, logout, getMe, getPortalAccess, issueSseTicketSession, teamLogin, teamSendOtp, teamVerifyOtp, updateProfile, googleLogin, googleRealtimeLogin, requestPasswordRecovery, completePasswordRecovery } from '../controllers/authController';
import { deleteMyAccount } from '../controllers/dpdpController';
import { authenticateToken } from '../middleware/authMiddleware';
import { toNodeHandler } from 'better-auth/node';
import { auth } from '../lib/auth';

const router = Router();

/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     summary: Register a new user
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password, name]
 *             properties:
 *               email: { type: string }
 *               password: { type: string }
 *               name: { type: string }
 *     responses:
 *       201:
 *         description: User registered successfully
 */
router.post('/register', register);

/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Login a user
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [email, password]
 *             properties:
 *               email: { type: string }
 *               password: { type: string }
 *     responses:
 *       200:
 *         description: Login successful
 */
router.post('/login', login);

/**
 * @swagger
 * /api/auth/google-login:
 *   post:
 *     summary: Google OAuth token verification and sign in
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               credentialToken: { type: string }
 *               accessToken: { type: string }
 *     responses:
 *       200:
 *         description: Login successful
 */
router.post('/google-login', googleLogin);

/**
 * @swagger
 * /api/auth/google-realtime:
 *   post:
 *     summary: Live Google OAuth identity token verification
 *     tags: [Auth]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [credentialToken]
 *             properties:
 *               credentialToken: { type: string }
 *     responses:
 *       200:
 *         description: Login successful
 */
router.post('/google-realtime', googleRealtimeLogin);

/**
 * @swagger
 * /api/auth/me:
 *   get:
 *     summary: Get current user profile
 *     tags: [Auth]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: User profile retrieved
 */
router.get('/me', authenticateToken, getMe);
router.post('/logout', authenticateToken, logout);
router.get('/portal-access', authenticateToken, getPortalAccess);
router.post('/sse-ticket', authenticateToken, issueSseTicketSession);
router.put('/profile', authenticateToken, updateProfile);
router.delete('/account', authenticateToken, deleteMyAccount);
router.post('/team-login', teamLogin);
router.post('/team-send-otp', teamSendOtp);
router.post('/team-verify-otp', teamVerifyOtp);
router.post('/forgot-password', requestPasswordRecovery);
router.post('/reset-password', completePasswordRecovery);

// Neon / Better Auth standard handler for session management, social OAuth, and credential sign-ins
router.use(toNodeHandler(auth));

export default router;
