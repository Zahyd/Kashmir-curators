import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';
import { invalidateMarketplaceMetrics } from '../lib/cache';
import { resolvePreservedPartnerRole, isStaffRole } from '../lib/roleUtils';
import { computePortalAccessForIdentity, emitPermissionSync } from '../lib/portalAccess';
import { DEFAULT_TENANT_ID, canAccessTenantRecord, isPlatformPrivilegedUser, resolveWriteTenantId, withStrictTenantScope } from '../lib/tenant';
import { InventoryConflictError, InventoryForbiddenError, inventoryConflict, inventoryType, normalizeUtcDate, upsertSupplyAllotment } from '../lib/inventoryExchange';
import { authorizeResource, inventoryScope } from '../lib/inventoryAccess';
import { canAccessScopedHotel, parsePermittedHotelIds, reservationSummarySelect, resolveScopedHotelWhere } from '../lib/propertyScope';
import {
  ALLOWED_VENDOR_CATEGORIES,
  formatZodError,
  onboardVendorSchema,
  registerVendorSchema,
  supplyAllotmentSchema,
  updateVendorApplicationSchema,
} from '../validators/vendorValidators';

const ALLOWED_VISIBILITY_SCOPES = ['PRIVATE_TENANT', 'STOREFRONT_ONLY', 'MARKETPLACE_SHARED'] as const;
const ALLOWED_MODERATION_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'] as const;

const JWT_SECRET = process.env.JWT_SECRET!;
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set.');
  process.exit(1);
}

function parseCategoryDetailsSafe(raw: unknown): Record<string, any> | null {
  if (!raw) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function serializeSupplierApplication(supplier: any, latestListing?: any) {
  if (!supplier) return null;
  return {
    id: supplier.id,
    companyName: supplier.companyName,
    contactPerson: supplier.contactPerson,
    email: supplier.email,
    phone: supplier.phone,
    type: supplier.type,
    location: supplier.location || latestListing?.location || 'Srinagar',
    gstin: supplier.gstin || null,
    payoutUpiOrBank: supplier.payoutUpiOrBank || latestListing?.payoutUpiOrBank || null,
    verificationStatus: String(supplier.verificationStatus || 'PENDING').toUpperCase(),
    remarks: supplier.remarks || null,
    reviewedAt: supplier.reviewedAt || null,
    categoryDetails: parseCategoryDetailsSafe(supplier.categoryDetails),
    basePrice: latestListing?.basePrice ?? null,
    description: latestListing?.description ?? null,
    userId: supplier.userId || null,
    createdAt: supplier.createdAt || null,
    updatedAt: supplier.updatedAt || null,
  };
}

/**
 * Public Onboarding endpoint for new Vendors / Suppliers
 */
export const onboardVendor = async (req: Request, res: Response) => {
  try {
    const parsed = onboardVendorSchema.safeParse(req.body);
    if (!parsed.success) {
      const formatted = formatZodError(parsed.error);
      return res.status(400).json({ error: formatted.error, fieldErrors: formatted.fieldErrors });
    }

    const {
      companyName,
      type,
      contactPerson,
      phone,
      email,
      password,
      location,
      description,
      basePrice,
      gstin,
      payoutUpi,
      payoutUpiOrBank,
    } = parsed.data;
    const normalizedDetails = (parsed.data as any).normalizedCategoryDetails || null;
    const normalizedPayout = payoutUpi || payoutUpiOrBank || null;

    // 1. Check if user or supplier already exists — NEVER overwrite an existing user's role or mint a JWT without auth
    const existingUser = await prisma.user.findUnique({ where: { email } });
    const existingSupplierByEmail = await prisma.supplier.findFirst({ where: { email } });

    if (existingUser || existingSupplierByEmail) {
      return res.status(409).json({
        code: 'ACCOUNT_EXISTS',
        existingApplication: Boolean(existingSupplierByEmail),
        error:
          'An account with this email already exists. Please sign in to check your partner application or access your dashboard.',
      });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);

    const user = await prisma.user.create({
      data: {
        name: contactPerson || companyName,
        email,
        phone,
        password: hashedPassword,
        role: 'user',
      },
    });

    // 2. Create Supplier application profile (pending Admin verification before operational partner grant)
    const supplier = await prisma.supplier.create({
      data: {
        companyName,
        type,
        contactPerson: contactPerson || companyName,
        email,
        phone,
        location,
        gstin: gstin || null,
        payoutUpiOrBank: normalizedPayout,
        categoryDetails: normalizedDetails ? JSON.stringify(normalizedDetails) : null,
        verificationStatus: 'PENDING',
        userId: user.id,
      },
    });

    // 3. Create initial PENDING listing when starting rate provided
    let initialListing = null;
    if (basePrice !== undefined && Number.isFinite(basePrice)) {
      initialListing = await prisma.vendorListing.create({
        data: {
          vendorId: user.id,
          title: companyName,
          category: type,
          location,
          description: description || `Kashmir ${type} partner application pending verification.`,
          basePrice,
          images: JSON.stringify(['/favicon.png']),
          amenitiesOrFeatures: JSON.stringify([]),
          inventoryCount: Number(normalizedDetails?.unitCount || normalizedDetails?.seatingCapacity || 1),
          verificationStatus: 'PENDING',
          kycDocuments: JSON.stringify({
            gstin: gstin || null,
            categoryDetails: normalizedDetails || null,
          }),
          contactPhone: phone,
          contactEmail: email,
          payoutUpiOrBank: normalizedPayout || undefined,
        },
      });
    }

    await prisma.notification
      .create({
        data: {
          userId: user.id,
          title: 'Partner Application Submitted',
          message: `${companyName} has been submitted for Srinagar Partner Desk verification.`,
          type: 'INFO',
          link: '/vendor',
        },
      })
      .catch(() => null);

    await prisma.auditLog
      .create({
        data: {
          userId: user.id,
          action: 'VENDOR_ONBOARD_APPLIED',
          details: JSON.stringify({
            supplierId: supplier.id,
            companyName,
            type,
            location,
            hasGstin: Boolean(gstin),
          }),
        },
      })
      .catch(() => null);

    const portalAccess = await computePortalAccessForIdentity(user);

    // 4. Generate JWT auth token (customer role until Admin verifies supplier)
    const token = jwt.sign(
      {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        sessionVersion: Number((user as any).sessionVersion ?? 0),
      },
      JWT_SECRET,
      { expiresIn: '14d', algorithm: 'HS256' }
    );

    res.status(201).json({
      success: true,
      message: 'Partner application submitted and queued for verification.',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        portalAccess,
      },
      portalAccess,
      supplier: serializeSupplierApplication(supplier, initialListing),
      initialListing,
    });
  } catch (error: any) {
    console.error('onboardVendor error:', error.message);
    res.status(500).json({ error: 'Failed to submit partner application: ' + error.message });
  }
};

/**
 * Register existing authenticated user as a vendor
 */
export const registerVendor = async (req: any, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    const parsed = registerVendorSchema.safeParse(req.body);
    if (!parsed.success) {
      const formatted = formatZodError(parsed.error);
      return res.status(400).json({ error: formatted.error, fieldErrors: formatted.fieldErrors });
    }

    const {
      companyName,
      type,
      contactPerson,
      phone,
      email,
      location,
      basePrice,
      gstin,
      payoutUpi,
      payoutUpiOrBank,
      description,
      resubmit,
    } = parsed.data;
    const normalizedDetails = (parsed.data as any).normalizedCategoryDetails || null;
    const normalizedPayout = payoutUpi || payoutUpiOrBank || null;

    const existingUser = await prisma.user.findUnique({
      where: { id: String(userId) },
      select: { id: true, email: true, name: true, role: true },
    });
    const resolvedEmail = email || existingUser?.email || `${phone.replace(/\D/g, '')}@partner.kashmircurators.com`;

    // Check duplicate or existing supplier application
    const existingSupplier = await prisma.supplier.findFirst({
      where: {
        OR: [{ userId: String(userId) }, { email: resolvedEmail }],
      },
    });

    if (existingSupplier) {
      const currentStatus = String((existingSupplier as any).verificationStatus || 'PENDING').toUpperCase();
      const serialized = serializeSupplierApplication(existingSupplier);

      if (currentStatus === 'VERIFIED' || String(existingUser?.role || '').toLowerCase() === 'supplier') {
        return res.status(409).json({
          code: 'ALREADY_VERIFIED',
          status: 'VERIFIED',
          error: 'Your business is already verified as a Kashmir Curators partner.',
          supplier: serialized,
        });
      }

      if (['PENDING', 'UNDER_REVIEW'].includes(currentStatus)) {
        return res.status(409).json({
          code: 'DUPLICATE_APPLICATION',
          status: currentStatus,
          error: 'A partner application is already submitted for this account and is currently under review.',
          supplier: serialized,
        });
      }

      if (!resubmit) {
        return res.status(409).json({
          code: 'APPLICATION_NEEDS_UPDATE',
          status: currentStatus,
          error: 'An existing partner application was found. Update your details and resubmit instead.',
          supplier: serialized,
        });
      }
    }

    // SECURITY: Preserve existing staff/admin roles; never immediately elevate normal 'user' to 'supplier' before Admin verification
    if (existingUser && isStaffRole(existingUser.role)) {
      await prisma.user.update({
        where: { id: existingUser.id },
        data: { role: resolvePreservedPartnerRole(existingUser.role, 'supplier') },
      });
    }

    const supplier = existingSupplier
      ? await prisma.supplier.update({
          where: { id: existingSupplier.id },
          data: {
            companyName,
            type,
            contactPerson: contactPerson || existingUser?.name || companyName,
            email: resolvedEmail,
            phone,
            location,
            gstin: gstin || null,
            payoutUpiOrBank: normalizedPayout,
            categoryDetails: normalizedDetails ? JSON.stringify(normalizedDetails) : null,
            verificationStatus: 'PENDING',
            remarks: null,
          },
        })
      : await prisma.supplier.create({
          data: {
            companyName,
            type,
            contactPerson: contactPerson || existingUser?.name || companyName,
            email: resolvedEmail,
            phone,
            location,
            gstin: gstin || null,
            payoutUpiOrBank: normalizedPayout,
            categoryDetails: normalizedDetails ? JSON.stringify(normalizedDetails) : null,
            verificationStatus: 'PENDING',
            userId: String(userId),
          },
        });

    if (basePrice !== undefined && Number.isFinite(basePrice)) {
      await prisma.vendorListing
        .create({
          data: {
            vendorId: String(userId),
            title: companyName,
            category: type,
            location,
            description: description || `Kashmir ${type} partner application pending verification.`,
            basePrice,
            images: JSON.stringify(['/favicon.png']),
            amenitiesOrFeatures: JSON.stringify([]),
            inventoryCount: Number(normalizedDetails?.unitCount || normalizedDetails?.seatingCapacity || 1),
            verificationStatus: 'PENDING',
            contactPhone: phone,
            contactEmail: resolvedEmail,
            payoutUpiOrBank: normalizedPayout || undefined,
          },
        })
        .catch(() => null);
    }

    await prisma.notification
      .create({
        data: {
          userId: String(userId),
          title: 'Partner Application Pending Review',
          message: `Application for ${companyName} submitted and awaiting Partner Desk verification.`,
          type: 'INFO',
          link: '/vendor',
        },
      })
      .catch(() => null);

    await prisma.auditLog
      .create({
        data: {
          userId: String(userId),
          action: existingSupplier ? 'VENDOR_APPLICATION_RESUBMITTED' : 'VENDOR_REGISTER_APPLICATION',
          details: JSON.stringify({ supplierId: supplier.id, companyName, type, location }),
        },
      })
      .catch(() => null);

    const portalAccess = await emitPermissionSync((req as any).io, String(userId), 'VENDOR_APPLICATION_SUBMITTED', {
      supplierId: supplier.id,
    });

    res.status(201).json({
      success: true,
      message: 'Partner application submitted and queued for verification.',
      supplier: serializeSupplierApplication(supplier),
      portalAccess,
    });
  } catch (error: any) {
    console.error('registerVendor error:', error.message);
    res.status(500).json({ error: 'Failed to submit partner application: ' + error.message });
  }
};

/**
 * GET /api/vendors/my-application
 * Returns the authenticated user's Partner Hub application status and submitted details.
 */
export const getMyVendorApplication = async (req: any, res: Response) => {
  try {
    const userId = String(req.user?.id || '');
    const email = String(req.user?.email || '').trim().toLowerCase();
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const supplier = await prisma.supplier.findFirst({
      where: {
        OR: [{ userId }, ...(email ? [{ email }] : [])],
      },
    });

    const portalAccess = await computePortalAccessForIdentity(req.user);

    if (!supplier) {
      return res.json({
        status: 'NONE',
        application: null,
        portalAccess,
      });
    }

    const latestListing = await prisma.vendorListing
      .findFirst({
        where: { vendorId: userId },
        orderBy: { createdAt: 'desc' },
      })
      .catch(() => null);

    const serialized = serializeSupplierApplication(supplier, latestListing);
    return res.json({
      status: portalAccess?.partnerProfiles?.supplier?.status || serialized?.verificationStatus || 'PENDING',
      application: serialized,
      portalAccess,
    });
  } catch (error: any) {
    console.error('getMyVendorApplication error:', error.message);
    return res.status(500).json({ error: 'Failed to fetch partner application status' });
  }
};

/**
 * PUT /api/vendors/my-application
 * Lets an applicant update and resubmit a non-verified application without self-elevating privileges.
 */
export const updateMyVendorApplication = async (req: any, res: Response) => {
  try {
    const userId = String(req.user?.id || '');
    const email = String(req.user?.email || '').trim().toLowerCase();
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const parsed = updateVendorApplicationSchema.safeParse(req.body);
    if (!parsed.success) {
      const formatted = formatZodError(parsed.error);
      return res.status(400).json({ error: formatted.error, fieldErrors: formatted.fieldErrors });
    }

    const existing = await prisma.supplier.findFirst({
      where: {
        OR: [{ userId }, ...(email ? [{ email }] : [])],
      },
    });

    if (!existing) {
      return res.status(404).json({ error: 'No partner application found for this account.' });
    }

    const currentStatus = String((existing as any).verificationStatus || 'PENDING').toUpperCase();
    if (currentStatus === 'VERIFIED' || String(req.user?.role || '').toLowerCase() === 'supplier') {
      return res.status(409).json({
        code: 'ALREADY_VERIFIED',
        error: 'Verified partners can manage listings directly inside the Partner Console.',
      });
    }

    const { companyName, type, contactPerson, phone, location, gstin, payoutUpi, payoutUpiOrBank } = parsed.data;
    const normalizedDetails = (parsed.data as any).normalizedCategoryDetails || null;
    const normalizedPayout = payoutUpi || payoutUpiOrBank || null;

    const updated = await prisma.supplier.update({
      where: { id: existing.id },
      data: {
        companyName,
        type,
        contactPerson,
        phone,
        location,
        gstin: gstin || null,
        payoutUpiOrBank: normalizedPayout,
        categoryDetails: normalizedDetails ? JSON.stringify(normalizedDetails) : null,
        verificationStatus: 'PENDING',
        remarks: null,
      },
    });

    await prisma.auditLog
      .create({
        data: {
          userId,
          action: 'VENDOR_APPLICATION_UPDATED',
          details: JSON.stringify({ supplierId: updated.id, companyName, type, location }),
        },
      })
      .catch(() => null);

    const portalAccess = await emitPermissionSync((req as any).io, userId, 'VENDOR_APPLICATION_UPDATED', {
      supplierId: updated.id,
    });

    return res.json({
      success: true,
      status: 'PENDING',
      message: 'Partner application updated and queued for review.',
      application: serializeSupplierApplication(updated),
      portalAccess,
    });
  } catch (error: any) {
    console.error('updateMyVendorApplication error:', error.message);
    return res.status(500).json({ error: 'Failed to update partner application.' });
  }
};

/**
 * Get current vendor's listings
 */
export const getMyListings = async (req: any, res: Response) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const listings = await prisma.vendorListing.findMany({
      where: { vendorId: userId },
      orderBy: { createdAt: 'desc' }
    });

    res.json(listings);
  } catch (error: any) {
    console.error('getMyListings error:', error.message);
    res.status(500).json({ error: 'Failed to fetch vendor listings' });
  }
};

/**
 * Get all active verified marketplace listings (public or agent search)
 */
export const getAllListings = async (req: Request, res: Response) => {
  try {
    const { category, location, minPrice, maxPrice, search, visibilityScope, hotelId, cabId, packageId } = req.query;

    const requestedScope = visibilityScope ? String(visibilityScope).trim().toUpperCase() : null;
    if (requestedScope && requestedScope === 'PRIVATE_TENANT') {
      return res.status(403).json({ error: 'Private tenant inventory is not exposed on the public marketplace feed' });
    }
    if (requestedScope && !ALLOWED_VISIBILITY_SCOPES.includes(requestedScope as any)) {
      return res.status(400).json({ error: 'Invalid visibilityScope filter' });
    }

    const listings = await prisma.vendorListing.findMany({
      where: {
        isActive: true,
        verificationStatus: 'VERIFIED',
        visibilityScope: requestedScope ? requestedScope : { not: 'PRIVATE_TENANT' },
        ...(hotelId ? { hotelId: String(hotelId) } : {}),
        ...(cabId ? { cabId: String(cabId) } : {}),
        ...(packageId ? { packageId: String(packageId) } : {}),
        ...(category ? { category: String(category).toUpperCase() } : {}),
        ...(location ? { location: { contains: String(location), mode: 'insensitive' } } : {}),
        ...(minPrice || maxPrice ? {
          basePrice: {
            ...(minPrice ? { gte: parseFloat(String(minPrice)) } : {}),
            ...(maxPrice ? { lte: parseFloat(String(maxPrice)) } : {})
          }
        } : {}),
        ...(search ? {
          OR: [
            { title: { contains: String(search), mode: 'insensitive' } },
            { description: { contains: String(search), mode: 'insensitive' } }
          ]
        } : {})
      },
      include: {
        hotel: { select: { id: true, name: true, location: true } },
        cab: { select: { id: true, name: true, type: true } },
        package: { select: { id: true, name: true, destination: true } },
      },
      orderBy: { rating: 'desc' }
    });

    res.json(listings);
  } catch (error: any) {
    console.error('getAllListings error:', error.message);
    res.status(500).json({ error: 'Failed to fetch marketplace listings' });
  }
};

async function validateListingSupplyReferences(
  req: any,
  refs: { hotelId?: string | null; cabId?: string | null; packageId?: string | null }
): Promise<{ status: number; error: string } | null> {
  const isPrivileged = isPlatformPrivilegedUser(req.user);
  const callerOrgId = req.user?.organizationId ? String(req.user.organizationId) : req.tenantId ? String(req.tenantId) : null;
  const userId = String(req.user?.id || '');

  if (refs.hotelId) {
    const hotel = await prisma.hotel.findUnique({ where: { id: refs.hotelId } });
    if (!hotel) return { status: 404, error: 'Referenced hotel not found' };
    if (!isPrivileged && (!callerOrgId || !hotel.organizationId || hotel.organizationId !== callerOrgId)) {
      return { status: 403, error: 'Forbidden: Cross-tenant hotel reference denied' };
    }
  }
  if (refs.cabId) {
    const cab = await prisma.cab.findUnique({
      where: { id: refs.cabId },
      include: { driverProfile: { select: { userId: true } } },
    });
    if (!cab) return { status: 404, error: 'Referenced cab not found' };
    const ownsDriverCab = cab.driverProfile?.userId && cab.driverProfile.userId === userId;
    if (!isPrivileged && !ownsDriverCab && (!callerOrgId || !cab.organizationId || cab.organizationId !== callerOrgId)) {
      return { status: 403, error: 'Forbidden: Cross-tenant cab reference denied' };
    }
  }
  if (refs.packageId) {
    const pkg = await prisma.package.findUnique({ where: { id: refs.packageId } });
    if (!pkg) return { status: 404, error: 'Referenced package not found' };
    if (!isPrivileged && (!callerOrgId || !pkg.organizationId || pkg.organizationId !== callerOrgId)) {
      return { status: 403, error: 'Forbidden: Cross-tenant package reference denied' };
    }
  }
  return null;
}

/**
 * Create a new inventory listing
 */
export const createListing = async (req: any, res: Response) => {
  try {
    const userId = req.user?.id;
    const {
      title,
      category,
      location,
      description,
      basePrice,
      images = [],
      amenitiesOrFeatures = [],
      inventoryCount = 1,
      contactPhone,
      contactEmail,
      payoutUpiOrBank,
      hotelId,
      cabId,
      packageId,
      visibilityScope,
    } = req.body;

    if (!title || !category || !location || basePrice === undefined) {
      return res.status(400).json({ error: 'title, category, location, and basePrice are required' });
    }
    const normalizedCategory = String(category).trim().toUpperCase();
    if (!ALLOWED_VENDOR_CATEGORIES.includes(normalizedCategory as any)) {
      return res.status(400).json({ error: 'Invalid listing category' });
    }
    const parsedPrice = Number(basePrice);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return res.status(400).json({ error: 'Valid non-negative basePrice is required' });
    }

    const normalizedScope = visibilityScope ? String(visibilityScope).trim().toUpperCase() : 'MARKETPLACE_SHARED';
    if (!ALLOWED_VISIBILITY_SCOPES.includes(normalizedScope as any)) {
      return res.status(400).json({ error: 'Invalid visibilityScope value' });
    }

    const refError = await validateListingSupplyReferences(req, {
      hotelId: hotelId ? String(hotelId) : null,
      cabId: cabId ? String(cabId) : null,
      packageId: packageId ? String(packageId) : null,
    });
    if (refError) {
      return res.status(refError.status).json({ error: refError.error });
    }

    const userRole = String(req.user?.role || '').toLowerCase();
    const isStaff = ['admin', 'operations'].includes(userRole);
    const requestedVerification = req.body?.verificationStatus
      ? String(req.body.verificationStatus).trim().toUpperCase()
      : 'PENDING';

    // Non-staff listing submissions ignore client-supplied verification overrides and always enter PENDING moderation
    const resolvedStatus = isStaff && ALLOWED_MODERATION_STATUSES.includes(requestedVerification as any)
      ? requestedVerification
      : 'PENDING';

    const organizationId = resolveWriteTenantId(req);

    const listing = await prisma.vendorListing.create({
      data: {
        vendorId: userId,
        organizationId,
        hotelId: hotelId ? String(hotelId) : null,
        cabId: cabId ? String(cabId) : null,
        packageId: packageId ? String(packageId) : null,
        title: String(title).trim(),
        category: normalizedCategory,
        location: String(location).trim(),
        description: description || '',
        basePrice: parsedPrice,
        images: typeof images === 'string' ? images : JSON.stringify(images),
        amenitiesOrFeatures: typeof amenitiesOrFeatures === 'string' ? amenitiesOrFeatures : JSON.stringify(amenitiesOrFeatures),
        inventoryCount: parseInt(inventoryCount) || 1,
        verificationStatus: resolvedStatus,
        visibilityScope: normalizedScope,
        ...(isStaff && resolvedStatus !== 'PENDING'
          ? { moderatedBy: String(userId || ''), moderatedAt: new Date() }
          : {}),
        contactPhone,
        contactEmail,
        payoutUpiOrBank: typeof payoutUpiOrBank === 'string' ? payoutUpiOrBank : JSON.stringify(payoutUpiOrBank || {})
      }
    });

    res.status(201).json(listing);
  } catch (error: any) {
    console.error('createListing error:', error.message);
    res.status(500).json({ error: 'Failed to create listing: ' + error.message });
  }
};

/**
 * Update an existing listing (price, blackout dates, status)
 */
export const updateListing = async (req: any, res: Response) => {
  try {
    const id = String(req.params.id || '');
    if (!id) return res.status(400).json({ error: 'Listing ID is required' });

    const existing = await prisma.vendorListing.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Listing not found' });

    const isStaff = ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    if (existing.vendorId !== req.user?.id && !isStaff) {
      return res.status(403).json({ error: 'Forbidden: You do not own this listing' });
    }
    if (isStaff && !canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant listing deletion denied' });
    }
    if (!canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant listing update denied' });
    }

    const {
      title,
      description,
      basePrice,
      inventoryCount,
      blackoutDates,
      isActive,
      verificationStatus,
      visibilityScope,
      hotelId,
      cabId,
      packageId,
    } = req.body;

    if (verificationStatus !== undefined && !isStaff) {
      return res.status(403).json({ error: 'Forbidden: Only platform moderators can modify verification status' });
    }
    if (visibilityScope !== undefined && !ALLOWED_VISIBILITY_SCOPES.includes(String(visibilityScope).toUpperCase() as any)) {
      return res.status(400).json({ error: 'Invalid visibilityScope value' });
    }

    const refError = await validateListingSupplyReferences(req, {
      hotelId: hotelId !== undefined ? (hotelId ? String(hotelId) : null) : undefined,
      cabId: cabId !== undefined ? (cabId ? String(cabId) : null) : undefined,
      packageId: packageId !== undefined ? (packageId ? String(packageId) : null) : undefined,
    });
    if (refError) {
      return res.status(refError.status).json({ error: refError.error });
    }

    const listing = await prisma.vendorListing.update({
      where: { id },
      data: {
        ...(title !== undefined ? { title: String(title) } : {}),
        ...(description !== undefined ? { description: String(description) } : {}),
        ...(basePrice !== undefined ? { basePrice: parseFloat(basePrice) } : {}),
        ...(inventoryCount !== undefined ? { inventoryCount: parseInt(inventoryCount) } : {}),
        ...(blackoutDates !== undefined ? {
          blackoutDates: typeof blackoutDates === 'string' ? blackoutDates : JSON.stringify(blackoutDates)
        } : {}),
        ...(isActive !== undefined ? { isActive: Boolean(isActive) } : {}),
        ...(visibilityScope !== undefined ? { visibilityScope: String(visibilityScope).toUpperCase() } : {}),
        ...(hotelId !== undefined ? { hotelId: hotelId ? String(hotelId) : null } : {}),
        ...(cabId !== undefined ? { cabId: cabId ? String(cabId) : null } : {}),
        ...(packageId !== undefined ? { packageId: packageId ? String(packageId) : null } : {}),
        ...(verificationStatus !== undefined && isStaff ? {
          verificationStatus: String(verificationStatus).toUpperCase(),
          moderatedBy: String(req.user?.id || ''),
          moderatedAt: new Date(),
        } : {})
      }
    });

    res.json(listing);
  } catch (error: any) {
    console.error('updateListing error:', error.message);
    res.status(500).json({ error: 'Failed to update listing: ' + error.message });
  }
};

/**
 * Admin / Operations listing moderation queue & status transition
 */
export const getModerationListings = async (req: any, res: Response) => {
  try {
    const statusFilter = String(req.query.status || 'PENDING').toUpperCase();
    const where: any = statusFilter === 'ALL' ? {} : { verificationStatus: statusFilter };

    const listings = await prisma.vendorListing.findMany({
      where: isPlatformPrivilegedUser(req.user) && !req.headers['x-tenant-id']
        ? where
        : withStrictTenantScope(where, req.tenantId),
      include: {
        hotel: { select: { id: true, name: true, location: true } },
        cab: { select: { id: true, name: true, type: true } },
        package: { select: { id: true, name: true, destination: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    return res.json(listings);
  } catch (error: any) {
    console.error('getModerationListings error:', error.message);
    return res.status(500).json({ error: 'Failed to load moderation queue' });
  }
};

export const moderateListing = async (req: any, res: Response) => {
  try {
    const id = String(req.params.id || '');
    const { verificationStatus, visibilityScope, moderationNotes } = req.body || {};

    const nextStatus = String(verificationStatus || '').trim().toUpperCase();
    if (!ALLOWED_MODERATION_STATUSES.includes(nextStatus as any)) {
      return res.status(400).json({
        error: `Invalid verificationStatus. Must be one of: ${ALLOWED_MODERATION_STATUSES.join(', ')}`,
      });
    }

    if (visibilityScope !== undefined && !ALLOWED_VISIBILITY_SCOPES.includes(String(visibilityScope).toUpperCase() as any)) {
      return res.status(400).json({ error: 'Invalid visibilityScope value' });
    }

    const existing = await prisma.vendorListing.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Listing not found' });
    if (!isPlatformPrivilegedUser(req.user) && !canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant moderation denied' });
    }

    const updated = await prisma.vendorListing.update({
      where: { id },
      data: {
        verificationStatus: nextStatus,
        ...(visibilityScope !== undefined ? { visibilityScope: String(visibilityScope).toUpperCase() } : {}),
        moderatedBy: String(req.user?.id || 'system'),
        moderatedAt: new Date(),
        moderationNotes: moderationNotes !== undefined ? String(moderationNotes) : existing.moderationNotes,
      },
    });

    await prisma.auditLog.create({
      data: {
        userId: String(req.user?.id || existing.vendorId),
        action: 'MODERATE_VENDOR_LISTING',
        details: JSON.stringify({
          listingId: id,
          previousStatus: existing.verificationStatus,
          verificationStatus: nextStatus,
          visibilityScope: updated.visibilityScope,
          moderationNotes: moderationNotes || null,
        }),
      },
    }).catch(() => null);

    if (existing.vendorId) {
      await prisma.notification.create({
        data: {
          userId: existing.vendorId,
          title: `Listing ${nextStatus}: ${existing.title}`,
          message:
            nextStatus === 'VERIFIED'
              ? `Your listing "${existing.title}" has been verified and published.`
              : `Your listing "${existing.title}" status is now ${nextStatus}.${moderationNotes ? ` Note: ${moderationNotes}` : ''}`,
          type: nextStatus === 'VERIFIED' ? 'SUCCESS' : 'WARNING',
          link: '/vendor/portal',
        },
      }).catch(() => null);
    }

    if (req.io) {
      req.io.to('admin-room').emit('new-system-event', {
        type: 'UPDATE',
        message: `Listing "${updated.title}" moderated to ${nextStatus}`,
        booking: { ...updated, entityType: 'vendorListing' },
      });
    }

    return res.json({ success: true, listing: updated });
  } catch (error: any) {
    console.error('moderateListing error:', error.message);
    return res.status(500).json({ error: 'Failed to moderate listing' });
  }
};

/**
 * Delete a listing
 */
export const deleteListing = async (req: any, res: Response) => {
  try {
    const id = String(req.params.id || '');
    if (!id) return res.status(400).json({ error: 'Listing ID is required' });

    const existing = await prisma.vendorListing.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Listing not found' });

    const isStaff = ['admin', 'director', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    if (existing.vendorId !== req.user?.id && !isStaff) {
      return res.status(403).json({ error: 'Forbidden: You do not own this listing' });
    }
    if (isStaff && !canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant listing deletion denied' });
    }

    await prisma.vendorListing.delete({
      where: { id }
    });

    res.json({ success: true, message: 'Listing deleted successfully' });
  } catch (error: any) {
    if (error.message?.includes('INVENTORY_CONFLICT:')) return res.status(409).json(inventoryConflict(error));
    console.error('deleteListing error:', error.message);
    res.status(500).json({ error: 'Failed to delete listing' });
  }
};

async function resolveVendorOwnershipScope(req: any) {
  const userId = String(req.user?.id || '');
  const userEmail = String(req.user?.email || '').trim().toLowerCase();
  const userOrgId = req.user?.organizationId ? String(req.user.organizationId) : null;
  const userRole = String(req.user?.role || '').trim().toLowerCase();
  const isStaff = ['admin', 'operations', 'finance'].includes(userRole);

  if (isStaff) {
    const hotels = await prisma.hotel.findMany({
      where: resolveScopedHotelWhere(withStrictTenantScope({}, req.tenantId), req.user, null, 'id').where,
      select: { id: true },
    });
    return {
      isStaff: true,
      userId,
      hotelIds: hotels.map((h) => h.id),
      listingIds: [] as string[],
      tenantId: req.tenantId || null,
    };
  }

  const supplier = userId
    ? await prisma.supplier.findFirst({ where: { OR: [{ userId }, ...(userEmail ? [{ email: userEmail }] : [])] } })
    : null;
  const listings = userId
    ? await prisma.vendorListing.findMany({ where: { vendorId: { in: await listingOwnerIds(userId) } }, select: { id: true } })
    : [];

  const hotelOwnershipOr: any[] = [];
  if (userOrgId && userOrgId !== DEFAULT_TENANT_ID) {
    hotelOwnershipOr.push({ organizationId: userOrgId });
  }
  const candidateEmails = Array.from(
    new Set([userEmail, supplier?.email ? String(supplier.email).trim().toLowerCase() : ''].filter(Boolean))
  );
  for (const em of candidateEmails) {
    hotelOwnershipOr.push(
      { contactEmail: { equals: em, mode: 'insensitive' } },
      { reservationsEmail: { equals: em, mode: 'insensitive' } },
      { receptionEmail: { equals: em, mode: 'insensitive' } }
    );
  }

  const ownedHotels = hotelOwnershipOr.length > 0
    ? await prisma.hotel.findMany({ where: { OR: hotelOwnershipOr }, select: { id: true } })
    : [];

  return {
    isStaff: false,
    userId,
    hotelIds: ownedHotels.filter(h => canAccessScopedHotel(req.user, h.id)).map(h => h.id),
    listingIds: listings.map((l) => l.id),
    tenantId: userOrgId,
  };
}

/**
 * Get bookings/reservations strictly scoped to this vendor's properties/listings (or staff tenant scope)
 */
export const getVendorBookings = async (req: any, res: Response) => {
  try {
    const scope = await resolveVendorOwnershipScope(req);

    const reservations =
      scope.hotelIds.length > 0
        ? await prisma.hotelReservation.findMany({
            where: { hotelId: { in: scope.hotelIds } },
            take: 25,
            orderBy: { createdAt: 'desc' },
            select: reservationSummarySelect,
          })
        : [];

    let bookings: any[] = [];
    if (scope.isStaff && !parsePermittedHotelIds(req.user?.propertyScope)) {
      bookings = await prisma.booking.findMany({
        where: withStrictTenantScope({}, scope.tenantId),
        take: 25,
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { name: true, email: true, phone: true } },
        },
      });
    } else if (scope.hotelIds.length > 0 || scope.listingIds.length > 0) {
      const refOrClauses: any[] = [
        ...scope.hotelIds.map((hid) => ({ details: { contains: hid } })),
        ...scope.listingIds.map((lid) => ({ details: { contains: lid } })),
      ];
      bookings = await prisma.booking.findMany({
        where: { OR: refOrClauses },
        take: 25,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          type: true,
          itemName: true,
          bookingDate: true,
          totalAmount: true,
          status: true,
          stage: true,
          createdAt: true,
        },
      });
    }

    res.setHeader('Cache-Control', 'private, no-store');
    res.json({ reservations, bookings });
  } catch (error: any) {
    console.error('getVendorBookings error:', error.message);
    res.status(500).json({ error: 'Failed to fetch vendor bookings' });
  }
};

/**
 * Request payout settlement against verified vendor-owned hotel ledger balance
 */
export const requestVendorPayout = async (req: any, res: Response) => {
  try {
    const { amount, upiOrBankNotes, hotelId: requestedHotelId } = req.body || {};
    const parsedAmount = Number(amount);

    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({ error: 'Valid positive settlement amount is required' });
    }

    const scope = await resolveVendorOwnershipScope(req);
    const targetHotelId = requestedHotelId
      ? scope.hotelIds.find((id) => id === String(requestedHotelId))
      : scope.hotelIds[0];

    if (!targetHotelId) {
      return res.status(400).json({
        error: 'No verified property payout ledger is linked to this vendor account. Contact operations to link your property.',
      });
    }

    const settlement = await prisma.$transaction(async (tx: any) => {
      const earnedReservations = await tx.hotelReservation.findMany({
        where: {
          hotelId: targetHotelId,
          status: { in: ['Confirmed', 'Checked-In', 'Checked-Out', 'Completed', 'confirmed', 'completed'] },
        },
        select: { hotelDues: true, totalAmount: true, contractRate: true },
      });
      const existingSettlements = await tx.vendorSettlement.findMany({
        where: {
          hotelId: targetHotelId,
          status: { notIn: ['REJECTED', 'CANCELLED'] },
        },
        select: { amount: true },
      });

      const grossEarned = earnedReservations.reduce(
        (sum: number, r: any) => sum + Number(r.hotelDues ?? r.contractRate ?? 0),
        0
      );
      const alreadyRequested = existingSettlements.reduce(
        (sum: number, s: any) => sum + Number(s.amount || 0),
        0
      );
      const availableBalance = Math.max(0, grossEarned - alreadyRequested);

      if (!scope.isStaff && parsedAmount > availableBalance) {
        const err: any = new Error(
          `Requested ₹${parsedAmount.toLocaleString('en-IN')} exceeds verified available balance ₹${availableBalance.toLocaleString('en-IN')}.`
        );
        err.statusCode = 400;
        throw err;
      }

      const hotelRec = await tx.hotel.findUnique({
        where: { id: targetHotelId },
        select: { id: true, organizationId: true },
      });
      const orgPolicy = hotelRec?.organizationId
        ? await tx.organization.findUnique({
            where: { id: hotelRec.organizationId },
            select: { defaultMarkupPct: true },
          }).catch(() => null)
        : null;
      const commissionRate = Math.min(
        Math.max(Number(orgPolicy?.defaultMarkupPct ?? process.env.DEFAULT_PLATFORM_COMMISSION_PCT ?? 15) / 100, 0),
        0.5
      );
      const commissionDues = Math.round(parsedAmount * commissionRate * 100) / 100;
      const netPaid = Math.round((parsedAmount - commissionDues) * 100) / 100;

      return tx.vendorSettlement.create({
        data: {
          hotelId: targetHotelId,
          amount: parsedAmount,
          commissionDues,
          netPaid,
          status: 'PENDING',
          notes: `Requested by ${req.user?.email || 'vendor'} to ${upiOrBankNotes || 'Bank/UPI'} (${Math.round(commissionRate * 100)}% commission basis)`,
        },
      });
    });

    res.status(201).json({
      success: true,
      message: `Payout request of ₹${parsedAmount.toLocaleString()} submitted for settlement reconciliation.`,
      settlement,
    });
  } catch (error: any) {
    if (error?.statusCode === 400) {
      return res.status(400).json({ error: error.message });
    }
    console.error('requestVendorPayout error:', error.message);
    res.status(500).json({ error: 'Failed to submit payout request: ' + error.message });
  }
};

/**
 * Report ground disruption directly to central ops desk
 */
export const reportGroundDisruption = async (req: any, res: Response) => {
  try {
    const { location, category, condition, message } = req.body;

    if (!location || !message) {
      return res.status(400).json({ error: 'Location and message are required' });
    }

    const isPrivilegedDisruptionReporter = ['admin', 'director', 'operations'].includes(
      String(req.user?.role || '').toLowerCase()
    );
    // Non-staff partner reports enter an unverified queue pending operations moderation.
    const advisory = await prisma.travelAdvisory.create({
      data: {
        location,
        status: condition || 'Caution',
        severity: condition === 'Closed' ? 'SEVERE' : 'WARNING',
        category: category || 'ROAD_HIGHWAY',
        corridors: JSON.stringify([location]),
        source: `Ground Partner Report (${req.user?.name || 'Partner'})`,
        message,
        recommendedAction: 'Pending operations desk verification.',
        isVerified: isPrivilegedDisruptionReporter,
        emergencyModeActive: false,
        lastUpdated: new Date()
      }
    });

    if (req.io) {
      if (isPrivilegedDisruptionReporter) {
        req.io.emit('advisory-created', advisory);
      } else {
        req.io.to('admin-room').emit('advisory-pending-review', advisory);
      }
      req.io.to('admin-room').emit('ground-disruption-reported', {
        location,
        message,
        vendor: req.user?.name,
        verified: isPrivilegedDisruptionReporter,
      });
    }

    res.status(201).json({
      success: true,
      message: 'On-ground operational alert dispatched to Kashmir Connect Command Center.',
      advisory
    });
  } catch (error: any) {
    console.error('reportGroundDisruption error:', error.message);
    res.status(500).json({ error: 'Failed to report disruption' });
  }
};

/**
 * Get dashboard stats for vendor
 */
export const getVendorDashboardStats = async (req: any, res: Response) => {
  try {
    const userId = req.user?.id;
    const scope = await resolveVendorOwnershipScope(req);
    const listingsCount = await prisma.vendorListing.count({
      where: userId ? { vendorId: userId } : undefined
    });

    const settlements =
      scope.hotelIds.length > 0
        ? await prisma.vendorSettlement.findMany({
            where: { hotelId: { in: scope.hotelIds } },
            take: 15,
            orderBy: { payoutDate: 'desc' },
          })
        : [];

    const reservations =
      scope.hotelIds.length > 0
        ? await prisma.hotelReservation.findMany({
            where: { hotelId: { in: scope.hotelIds } },
            take: 15,
            orderBy: { createdAt: 'desc' },
            select: reservationSummarySelect,
          })
        : [];

    const totalPayoutsCompleted = settlements
      .filter((s) => s.status === 'COMPLETED')
      .reduce((sum, s) => sum + (Number(s.netPaid) || 0), 0);
    const pendingSettlements = settlements.filter((s) => s.status === 'PENDING').length;
    const totalPendingAmount = settlements
      .filter((s) => s.status === 'PENDING')
      .reduce((sum, s) => sum + (Number(s.netPaid) || Number(s.amount) || 0), 0);

    res.json({
      activeListings: listingsCount,
      // Payout history has no authoritative earned-revenue recognition entry.
      recognizedRevenueInr: null,
      totalPayoutsCompleted,
      pendingSettlements,
      settlementBalance: totalPendingAmount,
      settlements,
      recentBookings: reservations
    });
  } catch (error: any) {
    console.error('getVendorDashboardStats error:', error.message);
    res.status(500).json({ error: 'Failed to fetch vendor dashboard stats' });
  }
};

/**
 * PATCH /api/vendors/:id/verify
 * Admin/Ops transactional verification or revocation of Supplier/Vendor partner account
 */
export const verifyVendor = async (req: any, res: Response) => {
  try {
    const id = String(req.params.id);
    const { status, remarks } = req.body || {};
    const normalizedStatus = String(status || '').trim().toUpperCase();
    if (!['VERIFIED', 'APPROVED', 'REJECTED', 'PENDING', 'SUSPENDED', 'REVOKED'].includes(normalizedStatus)) {
      return res.status(400).json({ error: 'Invalid vendor verification status' });
    }

    const mappedListingStatus = normalizedStatus === 'APPROVED' ? 'VERIFIED' : normalizedStatus;

    const txResult = await prisma.$transaction(async (tx: any) => {
      let supplier = await tx.supplier.findUnique({ where: { id } }).catch(() => null);
      if (!supplier) {
        supplier = await tx.supplier.findFirst({ where: { userId: id } }).catch(() => null);
      }
      if (!supplier) return null;
      if (!canAccessTenantRecord(req, supplier.organizationId)) {
        const err: any = new Error('Forbidden: Cross-tenant vendor verification denied');
        err.statusCode = 403;
        throw err;
      }

      supplier = await tx.supplier.update({
        where: { id: supplier.id },
        data: {
          verificationStatus: mappedListingStatus,
          remarks: remarks !== undefined ? String(remarks) : mappedListingStatus === 'VERIFIED' ? null : supplier.remarks,
          reviewedAt: new Date(),
          reviewedBy: String(req.user?.id || 'ADMIN'),
        },
      });

      let updatedUser: any = null;
      if (supplier.userId) {
        const linkedUser = await tx.user.findUnique({
          where: { id: supplier.userId },
          select: { id: true, role: true }
        });
        if (linkedUser) {
          const nextRole =
            mappedListingStatus === 'VERIFIED'
              ? resolvePreservedPartnerRole(linkedUser.role, 'supplier')
              : isStaffRole(linkedUser.role)
                ? linkedUser.role
                : 'user';
          updatedUser = await tx.user.update({
            where: { id: linkedUser.id },
            data: { role: nextRole }
          });
        }

        const listings = await tx.vendorListing.findMany({ where: { vendorId: supplier.userId } });
        for (const listing of listings) {
          await tx.vendorListing.update({
            where: { id: listing.id },
            data: { verificationStatus: mappedListingStatus }
          });
        }

        await tx.notification.create({
          data: {
            userId: supplier.userId,
            title: `Vendor Partner Status: ${mappedListingStatus}`,
            message:
              mappedListingStatus === 'VERIFIED'
                ? `${supplier.companyName} is now verified for the Vendor Partner Console.`
                : `Vendor verification status for ${supplier.companyName} updated to ${mappedListingStatus}.${remarks ? ` Note: ${remarks}` : ''}`,
            type: mappedListingStatus === 'VERIFIED' ? 'SUCCESS' : 'WARNING',
            link: mappedListingStatus === 'VERIFIED' ? '/vendor/portal' : '/vendor'
          }
        }).catch(() => null);
      }

      await tx.auditLog.create({
        data: {
          userId: String(req.user?.id || supplier.userId || supplier.id),
          action: 'VERIFY_VENDOR',
          details: JSON.stringify({ supplierId: supplier.id, status: mappedListingStatus, remarks })
        }
      }).catch(() => null);

      return { supplier, updatedUser };
    });

    if (!txResult) {
      return res.status(404).json({ error: 'Vendor supplier profile not found' });
    }

    invalidateMarketplaceMetrics();
    if (txResult.supplier.userId) {
      await emitPermissionSync((req as any).io, txResult.supplier.userId, 'VENDOR_STATUS_UPDATED', {
        status: mappedListingStatus,
        supplierId: txResult.supplier.id,
      });
    }

    return res.json({
      success: true,
      message: `Vendor status updated to ${mappedListingStatus}`,
      supplier: txResult.supplier,
      status: mappedListingStatus
    });
  } catch (error: any) {
    if (error?.statusCode === 403) {
      return res.status(403).json({ error: error.message });
    }
    console.error('verifyVendor error:', error.message);
    return res.status(500).json({ error: 'Failed to update vendor verification status' });
  }
};

// Older listings use a Supplier ID; newer listings use its User ID.
async function listingOwnerIds(userId: string) {
  const suppliers = await prisma.supplier.findMany({ where: { userId }, select: { id: true } });
  return [userId, ...suppliers.map(supplier => supplier.id)];
}

export const getSupplyAllotments = async (req: any, res: Response) => {
  try {
    res.setHeader('Cache-Control','private, no-store');
    const { itemId, entityType } = req.query;
    const role = String(req.user?.role || '').toLowerCase();
    const isStaff = ['admin','director','operations','hospitality'].includes(role);
    const scope = req.user.accessKey || role==='hospitality' ? await inventoryScope(prisma,req) : null;
    const organizationId = req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID;
    const membership = await prisma.organizationMembership.findFirst({where:{userId:req.user.id,organizationId}});
    const owner = await prisma.organization.findUnique({where:{id:organizationId},select:{status:true}});
    if ((membership && membership.status!=='ACTIVE') || (owner && owner.status!=='ACTIVE')) {
      return res.status(403).json({error:'Active inventory access required.'});
    }
    if (!isStaff && req.user?.organizationId!==organizationId) return res.status(403).json({error:'Supplier organization required.'});
    const where: any = isStaff ? withStrictTenantScope({}, organizationId) : { organizationId };
    const permittedHotels = scope?.hotels ?? parsePermittedHotelIds(req.user?.propertyScope);
    if (permittedHotels) where.hotelId = { in: permittedHotels };
    if (permittedHotels || role==='hospitality') {
      if (entityType && inventoryType(String(entityType))!=='HOTEL') return res.status(403).json({error:'Hotel access only.'});
      where.entityType = 'HOTEL';
    }
    if (!isStaff) {
      const supplier = await prisma.supplier.findUnique({where:{userId:req.user.id},select:{id:true,organizationId:true}});
      if (!supplier || supplier.organizationId!==organizationId) return res.status(403).json({error:'Supplier organization required.'});
      const listings = await prisma.vendorListing.findMany({
        where: { organizationId, vendorId: { in: [req.user.id,supplier.id] } }, select: { id: true },
      });
      where.AND = [{ OR: [
        { vendorListingId: null },
        { vendorListingId: { in: listings.map(listing => listing.id) } },
      ] }];
    }

    if (entityType) where.entityType = inventoryType(String(entityType));
    if (itemId) {
      where.OR = [
        { hotelId: String(itemId) },
        { cabId: String(itemId) },
        { packageId: String(itemId) },
        { vendorListingId: String(itemId) },
      ];
    }

    const {startDate,endDate} = req.query;
    if (startDate || endDate) {
      const gte = startDate ? normalizeUtcDate(startDate) : undefined;
      const lt = endDate ? normalizeUtcDate(endDate) : undefined;
      if (gte && lt && gte>=lt) return res.status(400).json({error:'Invalid calendar range.'});
      where.allotmentDate = {gte,lt};
    }
    const allotments = await prisma.inventoryAllotment.findMany({
      where,
      orderBy: [{allotmentDate:'asc'},{resourceKey:'asc'}],
      take: 120,
    });

    return res.json(allotments);
  } catch (error: any) {
    if (error instanceof InventoryConflictError) return res.status(400).json({error:error.message});
    if (error instanceof InventoryForbiddenError) return res.status(403).json({error:error.message});
    console.error('getSupplyAllotments error:', error.message);
    return res.status(500).json({ error: 'Failed to fetch inventory allotments' });
  }
};

export const saveSupplyAllotments = async (req: any, res: Response) => {
  try {
    res.setHeader('Cache-Control','private, no-store');
    const parsed = supplyAllotmentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json(formatZodError(parsed.error));
    const { itemId: id, startDate, endDate } = parsed.data;
    const normalizedType = inventoryType(parsed.data.entityType);

    if (normalizedType!=='HOTEL' && (req.user.role==='hospitality' || parsePermittedHotelIds(req.user?.propertyScope))) {
      return res.status(403).json({ error: 'Only the assigned properties can be managed with this key.' });
    }
    const isStaff = ['admin','director','operations','hospitality'].includes(String(req.user?.role || '').toLowerCase());
    const callerOrg = req.user?.organizationId ? String(req.user.organizationId) : req.tenantId || null;

    let entityOrgId: string | null = callerOrg;
    if (normalizedType === 'HOTEL' || normalizedType === 'HOUSEBOAT') {
      const h = await prisma.hotel.findUnique({ where: { id } });
      if (!h) return res.status(404).json({ error: 'Hotel not found' });
      if (!canAccessTenantRecord(req, h.organizationId) || !canAccessScopedHotel(req.user, id) ||
          (!isStaff && (!h.organizationId || h.organizationId !== req.user?.organizationId))) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant allotment mutation denied' });
      }
      entityOrgId = h.organizationId || DEFAULT_TENANT_ID;
    } else if (normalizedType === 'CAB') {
      const c = await prisma.cab.findUnique({ where: { id } });
      if (!c) return res.status(404).json({ error: 'Cab not found' });
      if (!canAccessTenantRecord(req, c.organizationId) || (!isStaff && (!c.organizationId || c.organizationId !== req.user?.organizationId))) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant allotment mutation denied' });
      }
      entityOrgId = c.organizationId || DEFAULT_TENANT_ID;
    } else if (normalizedType === 'PACKAGE') {
      const pkg = await prisma.package.findUnique({ where: { id } });
      if (!pkg) return res.status(404).json({ error: 'Package not found' });
      if (!canAccessTenantRecord(req, pkg.organizationId) || (!isStaff && (!pkg.organizationId || pkg.organizationId !== req.user?.organizationId))) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant allotment mutation denied' });
      }
      entityOrgId = pkg.organizationId || DEFAULT_TENANT_ID;
    } else if (normalizedType === 'LISTING') {
      const vl = await prisma.vendorListing.findUnique({ where: { id } });
      if (!vl) return res.status(404).json({ error: 'Listing not found' });
      if (!canAccessTenantRecord(req, vl.organizationId) ||
          (!isStaff && !(await listingOwnerIds(req.user.id)).includes(vl.vendorId))) {
        return res.status(403).json({ error: 'Forbidden: Cross-tenant allotment mutation denied' });
      }
      entityOrgId = vl.organizationId || DEFAULT_TENANT_ID;
    } else {
      return res.status(400).json({ error: 'Invalid entityType for allotment' });
    }

    const updated = await upsertSupplyAllotment({
      ...parsed.data,
      organizationId: entityOrgId,
      endDate: endDate ?? startDate,
      authorize: async tx => {
        if (req.user.accessKey || req.user.role==='hospitality') {
          await authorizeResource(tx,await inventoryScope(tx,req),normalizedType,id);
        }
        const where = {id};
        const resource = normalizedType==='HOTEL' ? await tx.hotel.findUnique({where}) :
          normalizedType==='CAB' ? await tx.cab.findUnique({where}) : normalizedType==='PACKAGE' ?
          await tx.package.findUnique({where}) : await tx.vendorListing.findUnique({where});
        if (!resource || (resource.organizationId ?? DEFAULT_TENANT_ID) !== entityOrgId ||
            !canAccessTenantRecord(req,resource.organizationId)) throw new InventoryForbiddenError('Inventory owner changed.');
        const membership = await tx.organizationMembership.findFirst({where:{userId:req.user.id,organizationId:entityOrgId!}});
        const owner = await tx.organization.findUnique({where:{id:entityOrgId!},select:{status:true}});
        if ((membership && membership.status!=='ACTIVE') || (owner && owner.status!=='ACTIVE')) {
          throw new InventoryForbiddenError('Active inventory access required.');
        }
        if (!isStaff && req.user.role !== 'director') {
          const supplier = await tx.supplier.findUnique({where:{userId:req.user.id}});
          if (!supplier || !['VERIFIED','APPROVED'].includes(supplier.verificationStatus) ||
              !supplier.organizationId || supplier.organizationId !== entityOrgId ||
              ('vendorId' in resource && ![req.user.id,supplier.id].includes(resource.vendorId))) {
            throw new InventoryForbiddenError('Verified resource ownership required.');
          }
        }
        const buyers = Object.keys(parsed.data.buyerRates ?? {});
        if (buyers.length) {
          const approved = await tx.agentProfile.findMany({where:{organizationId:{in:buyers},status:'APPROVED'},select:{organizationId:true}});
          if (new Set(approved.map(a=>a.organizationId)).size!==buyers.length ||
              await tx.organization.count({where:{id:{in:buyers},status:'ACTIVE',type:'AGENCY'}})!==buyers.length) {
            throw new InventoryForbiddenError('Negotiated prices require approved active agencies.');
          }
        }
      },
    });

    return res.status(200).json({ success: true, allotments: updated });
  } catch (error: any) {
    if (error instanceof InventoryForbiddenError) return res.status(403).json({ error:error.message, code:error.code });
    const conflict = inventoryConflict(error);
    if (conflict) return res.status(409).json(conflict);
    console.error('saveSupplyAllotments error:', error.message);
    return res.status(500).json({ error: 'Failed to save inventory allotments' });
  }
};
