import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { conflictBody } from '../lib/inventoryPolicy';
import { invalidateRouteCache } from '../lib/cache';
import { canAccessTenantRecord, DEFAULT_TENANT_ID, isPlatformPrivilegedUser, resolveWriteTenantId, withTenantScope } from '../lib/tenant';

const ALLOWED_VISIBILITY_SCOPES = ['PRIVATE_TENANT', 'STOREFRONT_ONLY', 'MARKETPLACE_SHARED'] as const;
const ALLOWED_MODERATION_STATUSES = ['PENDING', 'VERIFIED', 'REJECTED', 'SUSPENDED'] as const;

const safeParse = (str: any) => {
  if (!str || typeof str !== 'string') return str || [];
  try {
    return JSON.parse(str);
  } catch (e) {
    return [];
  }
};

const parsePkg = (pkg: any) => ({
  ...pkg,
  highlights: safeParse(pkg.highlights),
  inclusions: safeParse(pkg.inclusions),
  exclusions: safeParse(pkg.exclusions),
  itinerary: safeParse(pkg.itinerary)
});

const stringifyPkg = (data: any) => {
  const result = { ...data };
  if (result.highlights && typeof result.highlights !== 'string') result.highlights = JSON.stringify(result.highlights);
  if (result.inclusions && typeof result.inclusions !== 'string') result.inclusions = JSON.stringify(result.inclusions);
  if (result.exclusions && typeof result.exclusions !== 'string') result.exclusions = JSON.stringify(result.exclusions);
  if (result.itinerary && typeof result.itinerary !== 'string') result.itinerary = JSON.stringify(result.itinerary);
  return result;
};

export const getPackages = async (req: any, res: Response) => {
  try {
    const { all, visibilityScope, moderationStatus } = req.query;
    const isStaff = isPlatformPrivilegedUser(req.user) || ['admin', 'operations', 'marketing'].includes(String(req.user?.role || '').toLowerCase());

    if (all === 'true') {
      const where: any = req.user && !isPlatformPrivilegedUser(req.user)
        ? withTenantScope({}, req.tenantId)
        : {};
      if (moderationStatus) {
        where.moderationStatus = String(moderationStatus).toUpperCase();
      }
      const packages = await prisma.package.findMany({
        where,
        orderBy: { createdAt: 'desc' },
      });
      return res.json(packages.map(parsePkg));
    }

    const reqScope = visibilityScope ? String(visibilityScope).toUpperCase() : null;
    if (reqScope === 'PRIVATE_TENANT' && !isStaff) {
      return res.status(403).json({ error: 'Private packages cannot be listed publicly' });
    }

    const storefrontTenantId = req.storefrontTenantId as string | undefined;
    const isOperatorStorefront = Boolean(storefrontTenantId && storefrontTenantId !== DEFAULT_TENANT_ID);

    const where: any = isOperatorStorefront
      ? {
          isActive: true,
          moderationStatus: 'VERIFIED',
          organizationId: storefrontTenantId,
          visibilityScope: reqScope && ALLOWED_VISIBILITY_SCOPES.includes(reqScope as any) ? reqScope : { not: 'PRIVATE_TENANT' },
        }
      : {
          isActive: true,
          moderationStatus: 'VERIFIED',
          visibilityScope: reqScope && ALLOWED_VISIBILITY_SCOPES.includes(reqScope as any) ? reqScope : 'MARKETPLACE_SHARED',
        };

    const packages = await prisma.package.findMany({
      where,
      include: {
        organization: {
          select: { id: true, name: true, slug: true, domain: true, domainVerifiedAt: true, isMarketplaceVerified: true },
        },
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(packages.map(parsePkg));
  } catch (error) {
    console.error('Packages fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch packages' });
  }
};

export const getPackageById = async (req: any, res: Response) => {
  try {
    const pkg = await prisma.package.findUnique({ where: { id: req.params.id as string } });
    if (!pkg) return res.status(404).json({ error: 'Package not found' });
    if (
      pkg.visibilityScope === 'PRIVATE_TENANT' &&
      (!req.user || !canAccessTenantRecord(req, pkg.organizationId))
    ) {
      return res.status(404).json({ error: 'Package not found' });
    }
    res.json(parsePkg(pkg));
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch package' });
  }
};

export const createPackage = async (req: any, res: Response) => {
  try {
    const {
      name,
      destination,
      duration,
      price,
      originalPrice,
      rating,
      reviewCount,
      imageUrl,
      highlights,
      inclusions,
      exclusions,
      itinerary,
      bestSeason,
      difficulty,
      isActive,
      isFeatured,
      visibilityScope,
      moderationStatus,
      cancellationPolicy,
      taxRatePct,
      category,
    } = req.body;

    const normalizedScope = visibilityScope ? String(visibilityScope).toUpperCase() : 'MARKETPLACE_SHARED';
    if (!ALLOWED_VISIBILITY_SCOPES.includes(normalizedScope as any)) {
      return res.status(400).json({ error: 'Invalid visibilityScope value' });
    }

    const userRole = String(req.user?.role || '').toLowerCase();
    const canApproveDirectly = ['admin', 'operations', 'marketing'].includes(userRole) && isPlatformPrivilegedUser(req.user);
    const requestedModeration = moderationStatus ? String(moderationStatus).toUpperCase() : null;
    if (requestedModeration && !ALLOWED_MODERATION_STATUSES.includes(requestedModeration as any)) {
      return res.status(400).json({ error: 'Invalid moderationStatus value' });
    }

    const resolvedModeration = canApproveDirectly
      ? (requestedModeration || 'VERIFIED')
      : ['admin', 'operations', 'marketing'].includes(userRole) && !req.body?.organizationId
        ? 'VERIFIED'
        : 'PENDING';

    const organizationId = resolveWriteTenantId(req);

    const data = {
      name: String(name),
      destination: String(destination || 'Kashmir'),
      duration: String(duration),
      price: Number(price),
      originalPrice: Number(originalPrice || price),
      rating: Number(reviewCount || 0) > 0 && rating !== undefined ? Number(rating) : 0,
      reviewCount: Number(reviewCount || 0),
      category: category ? String(category) : 'Holiday Packages',
      image: imageUrl || '',
      highlights: JSON.stringify(Array.isArray(highlights) ? highlights : []),
      inclusions: JSON.stringify(Array.isArray(inclusions) ? inclusions : []),
      exclusions: JSON.stringify(Array.isArray(exclusions) ? exclusions : []),
      itinerary: JSON.stringify(Array.isArray(itinerary) ? itinerary : []),
      bestSeason: String(bestSeason || 'All Season'),
      difficulty: String(difficulty || 'Easy'),
      isActive: isActive !== undefined ? Boolean(isActive) : true,
      isFeatured: isFeatured !== undefined ? Boolean(isFeatured) : false,
      organizationId,
      visibilityScope: normalizedScope,
      moderationStatus: resolvedModeration,
      cancellationPolicy: cancellationPolicy !== undefined ? String(cancellationPolicy) : null,
      taxRatePct: taxRatePct !== undefined ? Number(taxRatePct) : 5.0,
    };

    const pkg = await prisma.package.create({ data });
    
    if (req.io) {
      req.io.to('admin-room').emit('new-system-event', {
        type: 'CREATE',
        message: `New package: ${pkg.name}`,
        booking: { ...pkg, entityType: 'package' }
      });
    }
    
    res.status(201).json(pkg);
  } catch (error) {
    console.error('Package creation error:', error);
    res.status(500).json({ error: (error as any).message || 'Failed to create package' });
  }
};

export const updatePackage = async (req: any, res: Response) => {
  try {
    const id = String(req.params.id || '');
    const existing = await prisma.package.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Package not found' });
    if (!isPlatformPrivilegedUser(req.user) && !canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant package modification denied' });
    }

    const updateData: any = {};
    
    if (req.body.name !== undefined) updateData.name = String(req.body.name);
    if (req.body.destination !== undefined) updateData.destination = String(req.body.destination);
    if (req.body.duration !== undefined) updateData.duration = String(req.body.duration);
    if (req.body.price !== undefined) updateData.price = Number(req.body.price);
    if (req.body.originalPrice !== undefined) updateData.originalPrice = Number(req.body.originalPrice);
    if (req.body.rating !== undefined) updateData.rating = Number(req.body.rating);
    if (req.body.reviewCount !== undefined) updateData.reviewCount = Number(req.body.reviewCount);
    if (req.body.imageUrl !== undefined) updateData.image = req.body.imageUrl || '';
    if (req.body.highlights !== undefined) updateData.highlights = JSON.stringify(Array.isArray(req.body.highlights) ? req.body.highlights : []);
    if (req.body.inclusions !== undefined) updateData.inclusions = JSON.stringify(Array.isArray(req.body.inclusions) ? req.body.inclusions : []);
    if (req.body.exclusions !== undefined) updateData.exclusions = JSON.stringify(Array.isArray(req.body.exclusions) ? req.body.exclusions : []);
    if (req.body.itinerary !== undefined) updateData.itinerary = JSON.stringify(Array.isArray(req.body.itinerary) ? req.body.itinerary : []);
    if (req.body.bestSeason !== undefined) updateData.bestSeason = String(req.body.bestSeason);
    if (req.body.difficulty !== undefined) updateData.difficulty = String(req.body.difficulty);
    if (req.body.isActive !== undefined) updateData.isActive = Boolean(req.body.isActive);
    if (req.body.isFeatured !== undefined) updateData.isFeatured = Boolean(req.body.isFeatured);
    if (req.body.cancellationPolicy !== undefined) updateData.cancellationPolicy = String(req.body.cancellationPolicy);
    if (req.body.taxRatePct !== undefined) updateData.taxRatePct = Number(req.body.taxRatePct);
    if (req.body.category !== undefined) updateData.category = String(req.body.category);
    if (req.body.visibilityScope !== undefined) {
      const scope = String(req.body.visibilityScope).toUpperCase();
      if (!ALLOWED_VISIBILITY_SCOPES.includes(scope as any)) {
        return res.status(400).json({ error: 'Invalid visibilityScope value' });
      }
      updateData.visibilityScope = scope;
    }
    if (req.body.moderationStatus !== undefined) {
      if (!isPlatformPrivilegedUser(req.user)) {
        return res.status(403).json({ error: 'Forbidden: Only platform moderators may change package moderationStatus' });
      }
      const mod = String(req.body.moderationStatus).toUpperCase();
      if (!ALLOWED_MODERATION_STATUSES.includes(mod as any)) {
        return res.status(400).json({ error: 'Invalid moderationStatus value' });
      }
      updateData.moderationStatus = mod;
    }
    
    const pkg = await prisma.package.update({
      where: { id },
      data: updateData
    });
    invalidateRouteCache('/packages');
    invalidateRouteCache('/marketplace');
    
    if (req.io) {
      req.io.to('admin-room').emit('new-system-event', {
        type: 'UPDATE',
        message: `Package ${pkg.name} updated`,
        booking: { ...pkg, entityType: 'package' }
      });
    }
    
    res.json(pkg);
  } catch (error) {
    console.error('Package update error:', error);
    res.status(500).json({ error: (error as any).message || 'Failed to update package' });
  }
};

export const deletePackage = async (req: any, res: Response) => {
  try {
    const id = String(req.params.id || '');
    const existing = await prisma.package.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Package not found' });
    if (!isPlatformPrivilegedUser(req.user) && !canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant package deletion denied' });
    }

    await prisma.package.delete({ where: { id } });
    
    if (req.io) {
      req.io.to('admin-room').emit('new-system-event', {
        type: 'DELETE',
        message: `Package deleted`,
        booking: { id, entityType: 'package' }
      });
    }
    
    res.status(204).send();
  } catch (error) {
    if (error instanceof Error && error.message.includes('INVENTORY_CONFLICT:')) return res.status(409).json(conflictBody('This package has outstanding holds or reservations.'));
    res.status(500).json({ error: 'Failed to delete package' });
  }
};

export const getPackageReviews = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const reviews = await prisma.packageReview.findMany({
      where: { packageId: String(id) },
      orderBy: { date: 'desc' }
    });
    res.json(reviews);
  } catch (error: any) {
    console.error('Reviews fetch error:', error.message);
    res.status(500).json({ error: 'Failed to fetch reviews' });
  }
};

export const createPackageReview = async (req: any, res: Response) => {
  try {
    const { id } = req.params;
    const { userName, userAvatar, rating, text, tripType } = req.body;
    const userId = req.user?.id || null;

    let isVerified = false;
    let bookingId: string | null = null;
    if (userId) {
      const packageObj = await prisma.package.findUnique({ where: { id: String(id) } });
      if (packageObj) {
        const completedBooking = await prisma.booking.findFirst({
          where: {
            userId,
            itemName: packageObj.name,
            status: 'confirmed',
          },
          select: { id: true },
        });
        if (completedBooking) {
          isVerified = true;
          bookingId = completedBooking.id;
        }
      }
    }

    const review = await prisma.packageReview.create({
      data: {
        packageId: String(id),
        userId,
        bookingId,
        verifiedBooking: isVerified,
        userName: String(userName || req.user?.name || 'Verified Traveler'),
        userAvatar: userAvatar || '',
        rating: Math.min(5, Math.max(1, Number(rating) || 5)),
        text: String(text),
        tripType: tripType || 'Leisure',
        isVerified,
      },
    });

    const verifiedReviews = await prisma.packageReview.findMany({
      where: { packageId: String(id), isVerified: true },
    });
    const avgRating =
      verifiedReviews.length > 0
        ? Number((verifiedReviews.reduce((sum, r) => sum + r.rating, 0) / verifiedReviews.length).toFixed(1))
        : 0;

    await prisma.package.update({
      where: { id: String(id) },
      data: {
        rating: avgRating,
        reviewCount: verifiedReviews.length,
      },
    });

    if (req.io) {
      req.io.to('admin-room').emit('new-system-event', {
        type: 'CREATE',
        message: `New review for package. Verified: ${isVerified}`,
        booking: { ...review, entityType: 'review' }
      });
    }

    res.status(201).json(review);
  } catch (error: any) {
    console.error('Review creation error:', error.message);
    res.status(500).json({ error: 'Failed to submit review' });
  }
};
