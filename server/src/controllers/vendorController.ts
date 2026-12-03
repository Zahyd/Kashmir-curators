import { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';
import { resolvePreservedPartnerRole, isStaffRole } from '../lib/roleUtils';
import { emitPermissionSync } from '../lib/portalAccess';

const JWT_SECRET = process.env.JWT_SECRET!;
if (!JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is not set.');
  process.exit(1);
}

/**
 * Public Onboarding endpoint for new Vendors / Suppliers
 */
export const onboardVendor = async (req: Request, res: Response) => {
  try {
    const {
      companyName,
      type = 'HOTEL',
      contactPerson,
      phone,
      email,
      password,
      location = 'Srinagar',
      description,
      basePrice,
      gstin,
      payoutUpiOrBank
    } = req.body;

    if (!companyName || !phone || !email) {
      return res.status(400).json({ error: 'Company name, phone, and email are required.' });
    }

    // 1. Check if user exists — NEVER overwrite an existing user's role or mint a JWT without auth
    let user = await prisma.user.findUnique({ where: { email } });

    if (user) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please sign in first and register as a partner from your authenticated session.'
      });
    }

    if (!password || String(password).length < 6) {
      return res.status(400).json({ error: 'A password of at least 6 characters is required for vendor onboarding.' });
    }

    const hashedPassword = await bcrypt.hash(String(password), 10);

    user = await prisma.user.create({
      data: {
        name: contactPerson || companyName,
        email,
        phone,
        password: hashedPassword,
        role: 'user'
      }
    });

    // 2. Create or update Supplier profile (pending Admin verification before operational partner grant)
    let supplier = await prisma.supplier.findFirst({
      where: { OR: [{ userId: user.id }, { email }] }
    });

    if (!supplier) {
      supplier = await prisma.supplier.create({
        data: {
          companyName,
          type: type.toUpperCase(),
          contactPerson: contactPerson || companyName,
          email,
          phone,
          userId: user.id
        }
      });
    }

    // 3. Create initial PENDING listing if details provided
    let initialListing = null;
    if (basePrice) {
      initialListing = await prisma.vendorListing.create({
        data: {
          vendorId: user.id,
          title: companyName,
          category: type.toUpperCase(),
          location,
          description: description || `Kashmir ${type} provider application pending verification.`,
          basePrice: parseFloat(basePrice),
          images: JSON.stringify(['https://images.unsplash.com/photo-1582719478250-c89cae4dc85b']),
          amenitiesOrFeatures: JSON.stringify(['High-speed WiFi', 'Central Heating', 'Scenic Mountain View']),
          inventoryCount: 3,
          verificationStatus: 'PENDING',
          contactPhone: phone,
          contactEmail: email,
          payoutUpiOrBank: typeof payoutUpiOrBank === 'string' ? payoutUpiOrBank : JSON.stringify(payoutUpiOrBank || {})
        }
      });
    }

    await prisma.notification.create({
      data: {
        userId: user.id,
        title: 'Vendor Application Submitted',
        message: `${companyName} has been submitted for Admin partner verification.`,
        type: 'INFO',
        link: '/vendor'
      }
    }).catch(() => null);

    await prisma.auditLog.create({
      data: {
        userId: user.id,
        action: 'VENDOR_ONBOARD_APPLIED',
        details: JSON.stringify({ supplierId: supplier.id, companyName, type: type.toUpperCase() })
      }
    }).catch(() => null);

    // 4. Generate JWT auth token (customer role until Admin verifies supplier)
    const token = jwt.sign(
      { id: user.id, email: user.email, name: user.name, role: user.role },
      JWT_SECRET,
      { expiresIn: '14d', algorithm: 'HS256' }
    );

    res.status(201).json({
      success: true,
      message: 'Vendor application registered and queued for Admin verification.',
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role
      },
      supplier,
      initialListing
    });
  } catch (error: any) {
    console.error('onboardVendor error:', error.message);
    res.status(500).json({ error: 'Failed to onboard vendor: ' + error.message });
  }
};

/**
 * Register existing authenticated user as a vendor
 */
export const registerVendor = async (req: any, res: Response) => {
  try {
    const userId = req.user?.id;
    const {
      companyName,
      type,
      contactPerson,
      phone,
      email,
      kycDetails
    } = req.body;

    if (!companyName || !type || !phone) {
      return res.status(400).json({ error: 'companyName, type, and phone are required' });
    }

    // SECURITY: Preserve existing staff/admin roles; never immediately elevate normal 'user' to 'supplier' before Admin verification
    if (userId) {
      const existingUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { role: true }
      });
      if (isStaffRole(existingUser?.role)) {
        await prisma.user.update({
          where: { id: userId },
          data: { role: resolvePreservedPartnerRole(existingUser?.role, 'supplier') }
        });
      }
    }

    let supplier = await prisma.supplier.findFirst({
      where: { OR: [{ userId }, { email: email || '' }] }
    });

    if (!supplier) {
      supplier = await prisma.supplier.create({
        data: {
          companyName,
          type: type.toUpperCase(),
          contactPerson: contactPerson || companyName,
          email: email || `${phone}@vendor.kashmirconnect.in`,
          phone,
          userId: userId || null
        }
      });
    }

    if (userId) {
      await prisma.notification.create({
        data: {
          userId,
          title: 'Vendor Application Pending Verification',
          message: `Application for ${companyName} submitted and awaiting Admin verification.`,
          type: 'INFO',
          link: '/vendor'
        }
      }).catch(() => null);
      await prisma.auditLog.create({
        data: {
          userId,
          action: 'VENDOR_REGISTER_APPLICATION',
          details: JSON.stringify({ supplierId: supplier.id, companyName, type: type.toUpperCase() })
        }
      }).catch(() => null);
      await emitPermissionSync((req as any).io, userId, 'VENDOR_APPLICATION_SUBMITTED', { supplierId: supplier.id });
    }

    res.status(201).json({
      success: true,
      message: 'Vendor application registered and queued for Admin verification.',
      supplier
    });
  } catch (error: any) {
    console.error('registerVendor error:', error.message);
    res.status(500).json({ error: 'Failed to register vendor: ' + error.message });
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
    const { category, location, minPrice, maxPrice, search } = req.query;

    const listings = await prisma.vendorListing.findMany({
      where: {
        isActive: true,
        verificationStatus: 'VERIFIED',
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
      orderBy: { rating: 'desc' }
    });

    res.json(listings);
  } catch (error: any) {
    console.error('getAllListings error:', error.message);
    res.status(500).json({ error: 'Failed to fetch marketplace listings' });
  }
};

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
      payoutUpiOrBank
    } = req.body;

    if (!title || !category || !location || basePrice === undefined) {
      return res.status(400).json({ error: 'title, category, location, and basePrice are required' });
    }

    const listing = await prisma.vendorListing.create({
      data: {
        vendorId: userId || 'vendor-direct',
        title,
        category: String(category).toUpperCase(),
        location,
        description: description || '',
        basePrice: parseFloat(basePrice),
        images: typeof images === 'string' ? images : JSON.stringify(images),
        amenitiesOrFeatures: typeof amenitiesOrFeatures === 'string' ? amenitiesOrFeatures : JSON.stringify(amenitiesOrFeatures),
        inventoryCount: parseInt(inventoryCount) || 1,
        verificationStatus: 'VERIFIED',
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

    const isStaff = ['admin', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    if (existing.vendorId !== req.user?.id && !isStaff) {
      return res.status(403).json({ error: 'Forbidden: You do not own this listing' });
    }

    const {
      title,
      description,
      basePrice,
      inventoryCount,
      blackoutDates,
      isActive,
      verificationStatus
    } = req.body;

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
        ...(verificationStatus !== undefined && isStaff ? { verificationStatus: String(verificationStatus) } : {})
      }
    });

    res.json(listing);
  } catch (error: any) {
    console.error('updateListing error:', error.message);
    res.status(500).json({ error: 'Failed to update listing: ' + error.message });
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

    const isStaff = ['admin', 'operations'].includes(String(req.user?.role || '').toLowerCase());
    if (existing.vendorId !== req.user?.id && !isStaff) {
      return res.status(403).json({ error: 'Forbidden: You do not own this listing' });
    }

    await prisma.vendorListing.delete({
      where: { id }
    });

    res.json({ success: true, message: 'Listing deleted successfully' });
  } catch (error: any) {
    console.error('deleteListing error:', error.message);
    res.status(500).json({ error: 'Failed to delete listing' });
  }
};

/**
 * Get bookings/reservations assigned to this vendor
 */
export const getVendorBookings = async (req: any, res: Response) => {
  try {
    const reservations = await prisma.hotelReservation.findMany({
      take: 20,
      orderBy: { createdAt: 'desc' },
      include: {
        hotel: true
      }
    });

    const bookings = await prisma.booking.findMany({
      take: 20,
      orderBy: { createdAt: 'desc' },
      include: {
        user: { select: { name: true, email: true, phone: true } }
      }
    });

    res.json({ reservations, bookings });
  } catch (error: any) {
    console.error('getVendorBookings error:', error.message);
    res.status(500).json({ error: 'Failed to fetch vendor bookings' });
  }
};

/**
 * Request instant payout settlement
 */
export const requestVendorPayout = async (req: any, res: Response) => {
  try {
    const userId = req.user?.id;
    const { amount, upiOrBankNotes } = req.body;

    if (!amount || amount <= 0) {
      return res.status(400).json({ error: 'Valid settlement amount is required' });
    }

    const firstHotel = await prisma.hotel.findFirst();
    if (!firstHotel) {
      return res.json({
        success: true,
        message: `Payout request of ₹${parseFloat(amount).toLocaleString()} initiated. Settlement will credit within 2-4 hours.`
      });
    }

    const settlement = await prisma.vendorSettlement.create({
      data: {
        hotelId: firstHotel.id,
        amount: parseFloat(amount),
        commissionDues: parseFloat(amount) * 0.10,
        netPaid: parseFloat(amount) * 0.90,
        status: 'PENDING',
        notes: `Requested by ${req.user?.email || 'vendor'} to ${upiOrBankNotes || 'UPI'}`
      }
    });

    res.status(201).json({
      success: true,
      message: `Payout request of ₹${parseFloat(amount).toLocaleString()} initiated. Settlement will credit within 2-4 hours.`,
      settlement
    });
  } catch (error: any) {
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

    // Create a ground advisory report
    const advisory = await prisma.travelAdvisory.create({
      data: {
        location,
        status: condition || 'Caution',
        severity: condition === 'Closed' ? 'SEVERE' : 'WARNING',
        category: category || 'ROAD_HIGHWAY',
        corridors: JSON.stringify([location]),
        source: `Verified Ground Vendor (${req.user?.name || 'Local Partner'})`,
        message,
        recommendedAction: 'Caution advised. Alternative transit routes standing by.',
        isVerified: true,
        emergencyModeActive: false,
        lastUpdated: new Date()
      }
    });

    if (req.io) {
      req.io.emit('advisory-created', advisory);
      req.io.emit('ground-disruption-reported', { location, message, vendor: req.user?.name });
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
    const listingsCount = await prisma.vendorListing.count({
      where: userId ? { vendorId: userId } : undefined
    });

    const settlements = await prisma.vendorSettlement.findMany({
      take: 10,
      orderBy: { payoutDate: 'desc' }
    });

    const reservations = await prisma.hotelReservation.findMany({
      take: 10,
      orderBy: { createdAt: 'desc' }
    });

    const totalPayoutsCompleted = settlements
      .filter((s) => s.status === 'COMPLETED')
      .reduce((sum, s) => sum + (Number(s.netPaid) || 0), 0);
    const pendingSettlements = settlements.filter((s) => s.status === 'PENDING').length;
    const totalPendingAmount = settlements
      .filter((s) => s.status === 'PENDING')
      .reduce((sum, s) => sum + (Number(s.netPaid) || Number(s.amount) || 0), 0);

    res.json({
      activeListings: listingsCount,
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
    console.error('verifyVendor error:', error.message);
    return res.status(500).json({ error: 'Failed to update vendor verification status' });
  }
};
