import { Router } from 'express';
import { z } from 'zod';
import {
  getHotels,
  getHotelById,
  createHotel,
  updateHotel,
  updateHotelBankDetails,
  deleteHotel,
  getHotelsDashboard,
  getHospitalityAnalytics,
  getRoomCategories,
  createRoomCategory,
  updateRoomCategory,
  deleteRoomCategory,
  getHotelRooms,
  createHotelRoom,
  updateHotelRoom,
  deleteHotelRoom,
  getMaintenanceRequests,
  createMaintenanceRequest,
  updateMaintenanceRequest,
  deleteMaintenanceRequest,
  getVendorSettlements,
  createVendorSettlement,
  updateVendorSettlement,
  deleteVendorSettlement,
  getHotelReviews,
  createHotelReview,
  getHousekeepingTasks,
  createHousekeepingTask,
  updateHousekeepingTask,
  deleteHousekeepingTask,
  getWinterOpsStatus,
  getWinterOpsLogs,
  updateWinterOpsStatus,
  patchWinterOpsLog,
  deleteWinterOpsLog,
  getSettlementLedger,
  getSeasonalRates,
  createSeasonalRate,
  updateSeasonalRate,
  deleteSeasonalRate,
} from '../controllers/hotelController';
import { authenticateToken, optionalAuthenticate } from '../middleware/authMiddleware';
import { authorizeRoles } from '../middleware/roleMiddleware';
import { validateRequest } from '../middleware/validate';
import { cacheResponse, invalidateRouteCache } from '../lib/cache';

const router = Router();

// Role segments per Hospitality RBAC policy
const hospReadRoles = authorizeRoles('admin', 'director', 'operations', 'hospitality', 'finance', 'sales', 'supplier');
const hospMutateRoles = authorizeRoles('admin', 'director', 'operations', 'hospitality', 'supplier');
const financeAdminRoles = authorizeRoles('admin', 'director', 'finance');
const tariffReadRoles = authorizeRoles('admin', 'director', 'operations', 'hospitality', 'finance', 'sales');
const adminOpsRoles = authorizeRoles('admin', 'director', 'operations');

// Zod Schemas
const createHotelSchema = z
  .object({
    name: z.string().trim().min(1, 'Property name is required').max(200),
    location: z.string().trim().min(1, 'Location is required').max(150),
    starRating: z.coerce.number().int().min(1).max(7).optional(),
    pricePerNight: z.coerce.number().min(0).optional(),
    taxRatePct: z.coerce.number().min(0).max(100).optional(),
  })
  .passthrough();

const updateHotelSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    location: z.string().trim().min(1).max(150).optional(),
    starRating: z.coerce.number().int().min(1).max(7).optional(),
    pricePerNight: z.coerce.number().min(0).optional(),
    taxRatePct: z.coerce.number().min(0).max(100).optional(),
  })
  .passthrough();

const bankDetailsSchema = z
  .object({
    bankAccountName: z.string().trim().max(150).optional().nullable(),
    bankName: z.string().trim().max(150).optional().nullable(),
    bankAccountNumber: z.string().trim().max(60).optional().nullable(),
    bankIfsc: z.string().trim().max(30).optional().nullable(),
    ifscCode: z.string().trim().max(30).optional().nullable(),
    paymentTerms: z.string().trim().max(200).optional().nullable(),
    commissionStructure: z.string().trim().max(200).optional().nullable(),
  })
  .passthrough();

const createCategorySchema = z
  .object({
    hotelId: z.string().trim().min(1, 'hotelId is required'),
    name: z.string().trim().min(1, 'Category name is required').max(150),
    basePrice: z.coerce.number().min(0, 'basePrice must be >= 0'),
    capacity: z.coerce.number().int().min(1).max(30).optional(),
    maxOccupancy: z.coerce.number().int().min(1).max(30).optional(),
  })
  .passthrough();

const createRoomSchema = z
  .object({
    hotelId: z.string().trim().min(1, 'hotelId is required'),
    categoryId: z.string().trim().min(1, 'categoryId is required'),
    roomNumber: z.string().trim().min(1, 'roomNumber is required').max(40),
  })
  .passthrough();

const createTariffSchema = z
  .object({
    categoryId: z.string().trim().min(1, 'categoryId is required'),
    seasonName: z.string().trim().min(1).max(120).optional(),
    name: z.string().trim().min(1).max(120).optional(),
    startDate: z.string().min(1, 'startDate is required'),
    endDate: z.string().min(1, 'endDate is required'),
    multiplier: z.coerce.number().min(0.1, 'multiplier must be > 0').max(20).optional(),
    flatRate: z.union([z.coerce.number().min(0), z.literal(''), z.null()]).optional(),
  })
  .passthrough()
  .refine((data) => Boolean((data.seasonName || data.name || '').trim()), {
    message: 'seasonName is required',
  });

const updateTariffSchema = z
  .object({
    seasonName: z.string().trim().min(1).max(120).optional(),
    startDate: z.string().optional(),
    endDate: z.string().optional(),
    multiplier: z.coerce.number().min(0.1).max(20).optional(),
    flatRate: z.union([z.coerce.number().min(0), z.literal(''), z.null()]).optional(),
  })
  .passthrough();

const createSettlementSchema = z
  .object({
    hotelId: z.string().trim().min(1, 'hotelId is required'),
    amount: z.coerce.number().min(0, 'amount must be >= 0'),
    commissionDues: z.coerce.number().min(0).optional(),
    netPaid: z.coerce.number().min(0).optional(),
    status: z.enum(['COMPLETED', 'PENDING', 'REJECTED']).optional(),
  })
  .passthrough();

const updateSettlementSchema = z
  .object({
    amount: z.coerce.number().min(0).optional(),
    commissionDues: z.coerce.number().min(0).optional(),
    netPaid: z.coerce.number().min(0).optional(),
    status: z.enum(['COMPLETED', 'PENDING', 'REJECTED']).optional(),
  })
  .passthrough();

// Dashboard Operations & KPIs
router.get('/operations/dashboard', authenticateToken, hospReadRoles, getHotelsDashboard);
router.get('/operations/analytics', authenticateToken, hospReadRoles, getHospitalityAnalytics);

// Room Categories
router.get('/operations/categories', authenticateToken, hospReadRoles, getRoomCategories);
router.post('/operations/categories', authenticateToken, hospMutateRoles, validateRequest({ body: createCategorySchema }), createRoomCategory);
router.patch('/operations/categories/:id', authenticateToken, hospMutateRoles, updateRoomCategory);
router.delete('/operations/categories/:id', authenticateToken, hospMutateRoles, deleteRoomCategory);

// Seasonal Tariffs & Dynamic Rates (Finance/Admin only for mutations)
router.get('/operations/tariffs', authenticateToken, tariffReadRoles, getSeasonalRates);
router.post('/operations/tariffs', authenticateToken, financeAdminRoles, validateRequest({ body: createTariffSchema }), createSeasonalRate);
router.patch('/operations/tariffs/:id', authenticateToken, financeAdminRoles, validateRequest({ body: updateTariffSchema }), updateSeasonalRate);
router.delete('/operations/tariffs/:id', authenticateToken, financeAdminRoles, deleteSeasonalRate);

// Physical Hotel Rooms & Housekeeping
router.get('/operations/rooms', authenticateToken, hospReadRoles, getHotelRooms);
router.post('/operations/rooms', authenticateToken, hospMutateRoles, validateRequest({ body: createRoomSchema }), createHotelRoom);
router.patch('/operations/rooms/:id', authenticateToken, hospMutateRoles, validateRequest({ body: createRoomSchema.partial() }), updateHotelRoom);
router.delete('/operations/rooms/:id', authenticateToken, hospMutateRoles, deleteHotelRoom);

// Maintenance Request logging
router.get('/operations/maintenance', authenticateToken, hospReadRoles, getMaintenanceRequests);
router.post('/operations/maintenance', authenticateToken, hospMutateRoles, createMaintenanceRequest);
router.patch('/operations/maintenance/:id', authenticateToken, hospMutateRoles, updateMaintenanceRequest);
router.delete('/operations/maintenance/:id', authenticateToken, hospMutateRoles, deleteMaintenanceRequest);

// Settlements & Commissions (Strictly Finance / Admin only)
router.get('/operations/settlements/ledger', authenticateToken, financeAdminRoles, getSettlementLedger);
router.get('/operations/settlements', authenticateToken, financeAdminRoles, getVendorSettlements);
router.post('/operations/settlements', authenticateToken, financeAdminRoles, validateRequest({ body: createSettlementSchema }), createVendorSettlement);
router.patch('/operations/settlements/:id', authenticateToken, financeAdminRoles, validateRequest({ body: updateSettlementSchema }), updateVendorSettlement);
router.delete('/operations/settlements/:id', authenticateToken, financeAdminRoles, deleteVendorSettlement);

// Housekeeping Tasks
router.get('/operations/housekeeping', authenticateToken, hospReadRoles, getHousekeepingTasks);
router.post('/operations/housekeeping', authenticateToken, hospMutateRoles, createHousekeepingTask);
router.patch('/operations/housekeeping/:id', authenticateToken, hospMutateRoles, updateHousekeepingTask);
router.delete('/operations/housekeeping/:id', authenticateToken, hospMutateRoles, deleteHousekeepingTask);

// Winter Operations & Heating
router.get('/operations/winter-ops', authenticateToken, hospReadRoles, getWinterOpsStatus);
router.get('/operations/winter-ops/logs', authenticateToken, hospReadRoles, getWinterOpsLogs);
router.post('/operations/winter-ops', authenticateToken, hospMutateRoles, updateWinterOpsStatus);
router.patch('/operations/winter-ops/:id', authenticateToken, hospMutateRoles, patchWinterOpsLog);
router.delete('/operations/winter-ops/:id', authenticateToken, hospMutateRoles, deleteWinterOpsLog);

// Hotel Reviews
router.get('/operations/reviews', authenticateToken, hospReadRoles, getHotelReviews);
router.post('/operations/reviews', authenticateToken, hospMutateRoles, createHotelReview);

// Staff use the same directory URLs as the storefront. Only anonymous
// public listings may use the shared cache, even within a single tenant.
const publicHotelCache = cacheResponse(300);
const hotelDirectory: import('express').RequestHandler = (req, res, next) => {
  if (req.headers.authorization || req.headers['x-portal-key'] || (req as any).user) {
    res.setHeader('Cache-Control', 'private, no-store');
    return optionalAuthenticate(req, res, next);
  }
  return publicHotelCache(req, res, next);
};
router.get('/', hotelDirectory, getHotels);
router.get('/:id', hotelDirectory, getHotelById);
router.post(
  '/',
  authenticateToken,
  adminOpsRoles,
  validateRequest({ body: createHotelSchema }),
  (req, res, next) => {
    invalidateRouteCache('/hotels');
    next();
  },
  createHotel
);
router.patch(
  '/:id/bank-details',
  authenticateToken,
  financeAdminRoles,
  validateRequest({ body: bankDetailsSchema }),
  (req, res, next) => {
    invalidateRouteCache('/hotels');
    next();
  },
  updateHotelBankDetails
);
router.patch(
  '/:id',
  authenticateToken,
  adminOpsRoles,
  validateRequest({ body: updateHotelSchema }),
  (req, res, next) => {
    invalidateRouteCache('/hotels');
    next();
  },
  updateHotel
);
router.delete(
  '/:id',
  authenticateToken,
  adminOpsRoles,
  (req, res, next) => {
    invalidateRouteCache('/hotels');
    next();
  },
  deleteHotel
);

export default router;
