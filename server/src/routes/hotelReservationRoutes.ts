import { Router, Request, Response } from 'express';
import { z } from 'zod';
import {
  getReservations,
  getReservationById,
  createReservation,
  updateReservation,
  confirmReservation,
  simulateSendQuote,
  deleteReservation,
  getPublicReservation,
  confirmPublicReservation,
  receptionConfirmAvailability,
  receptionConfirmBooking,
  receptionOfferAlternative,
  rejectPublicReservation,
  receptionRequestClarification,
  employeeAcceptAlternative,
  regenerateSecureToken,
  sendReceptionEmail,
  checkInGuest,
  checkOutGuest,
  assignRoom,
  reassignRooms,
  getHospitalityKpis,
  dispatchGuestVoucher,
  resendReservationEmail,
  getReservationEmailLogs,
  releaseInterruptedEmail,
  managerOverrideStatus,
} from '../controllers/hotelReservationController';
import {
  receiveInboundWebhook,
  receiveEmailStatusWebhook,
  parseRawHotelReply,
  getAiAgentLogs,
  triggerSmartFollowUp,
} from '../controllers/inboundEmailController';
import { verifyPortalAccess } from '../controllers/portalAccessController';
import { authenticateToken, AuthRequest } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import { validateRequest } from '../middleware/validate';
import { realtimeBus } from '../lib/realtimeBus';
import { authenticateSseStream } from '../lib/sseTickets';

const router = Router();
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
});
const hospRead = authorizeRoles('admin', 'director', 'operations', 'hospitality', 'finance', 'sales');
const hospMutate = authorizeRoles('admin', 'director', 'operations', 'hospitality');
const hospAdminOps = authorizeRoles('admin', 'director', 'operations');

const optionalPhoneSchema = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (!val) return true;
      if (!/^\+?[0-9\s\-()]+$/.test(val)) return false;
      const digits = val.replace(/\D/g, '');
      return digits.length >= 7 && digits.length <= 15;
    },
    { message: 'Invalid phone number format (7 to 15 digits required)' }
  )
  .optional()
  .nullable();

const createReservationSchema = z
  .object({
    hotelId: z.string().trim().min(1, 'hotelId is required'),
    guestName: z.string().trim().min(1, 'guestName is required').max(150),
    guestPhone: optionalPhoneSchema,
    checkIn: z.string().min(1, 'checkIn is required'),
    checkOut: z.string().min(1, 'checkOut is required'),
    roomsCount: z.coerce.number().int().min(1).max(100).optional(),
    adults: z.coerce.number().int().min(1).max(200).optional(),
    children: z.coerce.number().int().min(0).max(200).optional(),
    contractRate: z.coerce.number().min(0).optional(),
    totalAmount: z.coerce.number().min(0).optional(),
  })
  .passthrough();

const updateReservationSchema = z
  .object({
    guestName: z.string().trim().min(1).max(150).optional(),
    guestPhone: optionalPhoneSchema,
    roomsCount: z.coerce.number().int().min(1).max(100).optional(),
    contractRate: z.coerce.number().min(0).optional(),
    totalAmount: z.coerce.number().min(0).optional(),
  })
  .passthrough();

const checkInSchema = z
  .object({
    assignedRoomNumber: z.string().trim().max(40).optional().nullable(),
    assignedRoomNumbers: z.array(z.string().trim().min(1).max(40)).min(1).max(100).optional(),
    guestIdType: z.string().trim().max(60).optional().nullable(),
    guestIdNumber: z.string().trim().max(80).optional().nullable(),
  })
  .passthrough();

const reassignRoomsSchema = z
  .object({
    roomIds: z.array(z.string().trim().min(1).max(120)).min(1).max(100).optional(),
    roomNumbers: z.array(z.string().trim().min(1).max(40)).min(1).max(100).optional(),
    expectedUpdatedAt: z.string().min(1).max(40).optional(),
  })
  .refine((data) => Boolean(data.roomIds?.length || data.roomNumbers?.length), {
    message: 'Provide roomIds or roomNumbers.',
  });

// Tenant-Scoped Real-Time Hospitality SSE Stream
router.get(
  '/stream',
  authenticateSseStream,
  hospRead,
  (req: AuthRequest, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const clientId = `hosp-sse-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    realtimeBus.addSseClient({
      id: clientId,
      inventoryUser:req.user,
      res,
      userId: String(req.user?.id || ''),
      employeeCode: req.user?.employeeCode || req.user?.code || req.user?.accessKey,
      role: String(req.user?.role || 'hospitality'),
      tenantId: req.tenantId ?? null,
    });

    res.write(
      `event: connected\ndata: ${JSON.stringify({
        status: 'HOSPITALITY_STREAM_CONNECTED',
        clientId,
        tenantId: req.tenantId ?? null,
        timestamp: new Date().toISOString(),
      })}\n\n`
    );

    const heartbeat = setInterval(() => {
      try {
        res.write(`event: heartbeat\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
      } catch {
        clearInterval(heartbeat);
        realtimeBus.removeSseClient(clientId);
      }
    }, 20000);
    if (typeof heartbeat.unref === 'function') heartbeat.unref();

    req.on('close', () => {
      clearInterval(heartbeat);
      realtimeBus.removeSseClient(clientId);
    });
  }
);

// Inbound Email Webhook (Publicly accessible for Resend / Cloudflare webhooks)
router.post('/webhooks/inbound-email', receiveInboundWebhook);
router.post('/webhooks/email-status', receiveEmailStatusWebhook);

// AI Agent Manual Parsing & Smart Actions (Authenticated for Staff)
router.post('/ai/parse-reply', authenticateToken, hospMutate, parseRawHotelReply);
router.get('/ai/agent-logs', authenticateToken, hospMutate, getAiAgentLogs);
router.post('/ai/smart-followup/:reservationId', authenticateToken, hospMutate, triggerSmartFollowUp);

// Hospitality Authentication Gate & Key Verification
router.post('/verify-access', verifyPortalAccess);

// Public routes for Hotel Reception Confirmation Portal (no JWT required, secured by expiring token/id)
router.get(['/public/:tokenOrId', '/reservations/public/:tokenOrId'], getPublicReservation);
router.post(['/public/:tokenOrId/confirm-availability', '/reservations/public/:tokenOrId/confirm-availability'], receptionConfirmAvailability);
router.post(['/public/:tokenOrId/confirm-booking', '/reservations/public/:tokenOrId/confirm-booking'], receptionConfirmBooking);
router.post(['/public/:tokenOrId/confirm', '/reservations/public/:tokenOrId/confirm'], confirmPublicReservation);
router.post(['/public/:tokenOrId/propose-alternative', '/reservations/public/:tokenOrId/propose-alternative'], receptionOfferAlternative);
router.post(['/public/:tokenOrId/reject', '/reservations/public/:tokenOrId/reject'], rejectPublicReservation);
router.post(['/public/:tokenOrId/clarification', '/reservations/public/:tokenOrId/clarification'], receptionRequestClarification);

// Operational KPI Summary
router.get('/operations/kpi-summary', authenticateToken, hospRead, getHospitalityKpis);

// Authenticated private operations routes
router.get(['/', '/reservations'], authenticateToken, hospRead, getReservations);
router.get(['/:id', '/reservations/:id'], authenticateToken, hospRead, getReservationById);
router.get(['/:id/email-logs', '/reservations/:id/email-logs'], authenticateToken, hospMutate, getReservationEmailLogs);
router.post('/reservations/:id/email-logs/:dispatchId/release', authenticateToken, hospMutate, releaseInterruptedEmail);
router.post(['/', '/reservations'], authenticateToken, hospMutate, validateRequest({ body: createReservationSchema }), createReservation);
router.patch(['/:id', '/reservations/:id'], authenticateToken, hospMutate, validateRequest({ body: updateReservationSchema }), updateReservation);
router.post(['/:id/confirm', '/reservations/:id/confirm'], authenticateToken, hospMutate, confirmReservation);
router.post(['/:id/check-in', '/reservations/:id/check-in'], authenticateToken, hospMutate, validateRequest({ body: checkInSchema }), checkInGuest);
router.post(['/:id/check-out', '/reservations/:id/check-out'], authenticateToken, hospMutate, checkOutGuest);
router.post(['/:id/assign-room', '/reservations/:id/assign-room'], authenticateToken, hospMutate, assignRoom);
router.post(['/:id/reassign-rooms', '/reservations/:id/reassign-rooms'], authenticateToken, hospMutate, validateRequest({ body: reassignRoomsSchema }), reassignRooms);
router.post(['/:id/send', '/reservations/:id/send'], authenticateToken, hospMutate, simulateSendQuote);
router.post(['/:id/send-reception-email', '/reservations/:id/send-reception-email'], authenticateToken, hospMutate, sendReceptionEmail);
router.post(['/:id/resend-email', '/reservations/:id/resend-email'], authenticateToken, hospMutate, resendReservationEmail);
router.post(['/:id/dispatch-guest-voucher', '/reservations/:id/dispatch-guest-voucher'], authenticateToken, hospMutate, dispatchGuestVoucher);
router.post(['/:id/override-status', '/reservations/:id/override-status'], authenticateToken, hospAdminOps, managerOverrideStatus);
router.post(['/:id/accept-alternative', '/reservations/:id/accept-alternative'], authenticateToken, hospMutate, employeeAcceptAlternative);
router.post(['/:id/regenerate-token', '/reservations/:id/regenerate-token'], authenticateToken, hospMutate, regenerateSecureToken);
router.delete(['/:id', '/reservations/:id'], authenticateToken, hospAdminOps, deleteReservation);

export default router;
