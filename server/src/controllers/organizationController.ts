import { Response } from 'express';
import prisma from '../lib/prisma';
import { TenantRequest } from '../middleware/tenantMiddleware';
import {
  DEFAULT_TENANT,
  DEFAULT_TENANT_ID,
  ensureDefaultOrganization,
  invalidateStorefrontHostCache,
  isPlatformPrivilegedUser,
} from '../lib/tenant';
import { normalizeHostname } from '../lib/storefrontUrl';
import { publicHotelSelect } from '../lib/propertyScope';
import { syncUserOrganizationMembership } from '../lib/tenantBackfill';
import { invalidateRouteCache } from '../lib/cache';

const ALLOWED_PARTNER_ORG_TYPES = new Set(['AGENCY', 'HOTEL_OPERATOR', 'FLEET_PROVIDER']);

function sanitizePublicOrganization(org: any) {
  if (!org) return org;
  let branding: Record<string, any> | undefined;
  if (org.settings) {
    try {
      const parsed = typeof org.settings === 'string' ? JSON.parse(org.settings) : org.settings;
      if (parsed?.branding && typeof parsed.branding === 'object') {
        branding = {
          agencyName: parsed.branding.agencyName,
          agencyTagline: parsed.branding.agencyTagline,
          logoUrl: parsed.branding.logoUrl,
          primaryColor: parsed.branding.primaryColor,
        };
      }
    } catch {
      branding = undefined;
    }
  }
  return {
    id: org.id,
    name: org.name,
    slug: org.slug,
    type: org.type,
    status: org.status,
    city: org.city,
    state: org.state,
    logo: org.logo,
    domain: org.domain,
    createdAt: org.createdAt,
    updatedAt: org.updatedAt,
    ...(branding ? { branding } : {}),
    ...(org.hotels ? { hotels: org.hotels } : {}),
    ...(org.cabs ? { cabs: org.cabs } : {}),
    ...(org._count ? {
      _count: {
        hotels: org._count.hotels ?? 0,
        cabs: org._count.cabs ?? 0,
      },
    } : {}),
  };
}

function canInspectSensitiveOrgData(req: TenantRequest, orgId: string): boolean {
  if (isPlatformPrivilegedUser(req.user)) return true;
  if (req.user?.organizationId && String(req.user.organizationId) === String(orgId)) return true;
  return Array.isArray(req.user?.memberOrganizationIds)
    ? req.user.memberOrganizationIds.map(String).includes(String(orgId))
    : false;
}

function sanitizePartnerBrandingSettings(rawSettings: any, existingRawSettings?: string | null): string | null {
  let prev: Record<string, any> = {};
  if (existingRawSettings) {
    try {
      prev = JSON.parse(existingRawSettings);
    } catch {
      prev = {};
    }
  }
  if (!rawSettings) return existingRawSettings ?? null;
  let incoming: Record<string, any> = {};
  try {
    incoming = typeof rawSettings === 'string' ? JSON.parse(rawSettings) : rawSettings;
  } catch {
    return existingRawSettings ?? null;
  }
  if (!incoming || typeof incoming !== 'object') return existingRawSettings ?? null;

  const incomingBranding = incoming.branding && typeof incoming.branding === 'object' ? incoming.branding : {};
  const merged = {
    ...prev,
    ...(Object.keys(incomingBranding).length > 0 ? {
      branding: {
        ...(prev.branding || {}),
        ...(incomingBranding.agencyName !== undefined ? { agencyName: String(incomingBranding.agencyName) } : {}),
        ...(incomingBranding.agencyTagline !== undefined ? { agencyTagline: String(incomingBranding.agencyTagline) } : {}),
        ...(incomingBranding.logoUrl !== undefined ? { logoUrl: String(incomingBranding.logoUrl) } : {}),
        ...(incomingBranding.primaryColor !== undefined ? { primaryColor: String(incomingBranding.primaryColor) } : {}),
        ...(incomingBranding.phone !== undefined ? { phone: String(incomingBranding.phone) } : {}),
        ...(incomingBranding.website !== undefined ? { website: String(incomingBranding.website) } : {}),
      }
    } : {}),
  };
  return JSON.stringify(merged);
}

/**
 * GET /api/organizations
 * List organizations with type and status filtering
 */
export const getOrganizations = async (req: TenantRequest, res: Response): Promise<any> => {
  try {
    const { type, status, search } = req.query;
    const where: any = {};

    if (type && type !== 'ALL') {
      where.type = String(type).toUpperCase();
    }
    if (status && status !== 'ALL') {
      where.status = String(status).toUpperCase();
    }
    if (search) {
      where.OR = [
        { name: { contains: String(search), mode: 'insensitive' } },
        { slug: { contains: String(search), mode: 'insensitive' } },
        { city: { contains: String(search), mode: 'insensitive' } },
        { email: { contains: String(search), mode: 'insensitive' } }
      ];
    }

    const isPlatformAdmin = isPlatformPrivilegedUser(req.user);

    const organizations = await prisma.organization.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        _count: {
          select: {
            users: true,
            hotels: true,
            cabs: true,
            inquiries: true,
            bookings: true
          }
        }
      }
    });

    const sanitized = organizations.map((org: any) => {
      const canViewSensitive = isPlatformAdmin || canInspectSensitiveOrgData(req, org.id);
      return canViewSensitive ? org : sanitizePublicOrganization(org);
    });

    res.json({ organizations: sanitized });
  } catch (error: any) {
    console.warn('getOrganizations fallback notice:', error.message);
    res.json({ organizations: [DEFAULT_TENANT] });
  }
};

/**
 * GET /api/organizations/current
 * Resolves current active organization context safely
 */
export const getCurrentOrganization = async (req: TenantRequest, res: Response): Promise<any> => {
  try {
    const resolvedTenantId = req.user
      ? (req.tenantId || req.user?.organizationId || DEFAULT_TENANT_ID)
      : (req.storefrontTenantId || req.tenantId || DEFAULT_TENANT_ID);

    const org = await prisma.organization.findUnique({
      where: { id: resolvedTenantId },
      include: {
        _count: {
          select: {
            users: true,
            hotels: true,
            cabs: true,
            inquiries: true,
            bookings: true
          }
        }
      }
    });

    if (!org) {
      const defaultOrg = await ensureDefaultOrganization();
      return res.json({ organization: req.user ? defaultOrg : sanitizePublicOrganization(defaultOrg) });
    }

    const canViewSensitive = Boolean(req.user) && canInspectSensitiveOrgData(req, org.id);
    res.json({ organization: canViewSensitive ? org : sanitizePublicOrganization(org) });
  } catch (error: any) {
    console.error('getCurrentOrganization error:', error.message);
    res.json({ organization: DEFAULT_TENANT });
  }
};

/**
 * GET /api/organizations/:id
 * Retrieve details of a specific organization
 */
export const getOrganizationById = async (req: TenantRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id);
    const isPrivilegedViewer = Boolean(req.user) && canInspectSensitiveOrgData(req, id);

    const org = await prisma.organization.findUnique({
      where: { id },
      include: {
        ...(isPrivilegedViewer
          ? {
              users: {
                select: { id: true, name: true, email: true, role: true, isOnline: true },
                take: 20
              }
            }
          : {}),
        hotels: {
          ...(!isPrivilegedViewer ? { where: {
            isActive: true, moderationStatus: 'VERIFIED', visibilityScope: { not: 'PRIVATE_TENANT' },
          } } : {}),
          select: { id: true, name: true, location: true, starRating: true, isActive: true },
          take: 20
        },
        cabs: {
          select: { id: true, name: true, type: true, capacity: true, isActive: true },
          take: 20
        },
        _count: {
          select: {
            users: true,
            hotels: true,
            cabs: true,
            inquiries: true,
            bookings: true,
            hotelReservations: true
          }
        }
      }
    });

    if (!org) {
      return res.status(404).json({ error: 'Organization not found' });
    }

    if (isPrivilegedViewer && org.settings) {
      try {
        const parsedSettings =
          typeof org.settings === 'string'
            ? (JSON.parse(org.settings) as Record<string, unknown>)
            : typeof org.settings === 'object' && org.settings !== null
              ? { ...(org.settings as Record<string, unknown>) }
              : null;
        if (parsedSettings && typeof parsedSettings === 'object') {
          if (parsedSettings.apiKey) {
            parsedSettings.apiKeyPrefix =
              parsedSettings.apiKeyPrefix || `${String(parsedSettings.apiKey).slice(0, 18)}••••`;
            delete parsedSettings.apiKey;
          }
          delete parsedSettings.apiKeyHash;
          (org as { settings?: unknown }).settings =
            typeof org.settings === 'string' ? JSON.stringify(parsedSettings) : parsedSettings;
        }
      } catch {
        // Leave unparseable settings untouched
      }
    }

    res.json({ organization: isPrivilegedViewer ? org : sanitizePublicOrganization(org) });
  } catch (error: any) {
    console.error('getOrganizationById error:', error.message);
    res.status(500).json({ error: 'Failed to retrieve organization' });
  }
};

/**
 * POST /api/organizations
 * Create a new tenant organization (Platform admins configure tier/status; partners default to STARTER/PENDING)
 */
export const createOrganization = async (req: TenantRequest, res: Response): Promise<any> => {
  try {
    const {
      name,
      slug,
      type = 'AGENCY',
      tier = 'STARTER',
      status = 'ACTIVE',
      email,
      phone,
      address,
      city,
      state,
      logo,
      domain,
      settings
    } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Organization name is required' });
    }

    const isPlatformAdmin = isPlatformPrivilegedUser(req.user);

    if (!isPlatformAdmin) {
      const dbUser = req.user?.id
        ? await prisma.user.findUnique({ where: { id: req.user.id }, select: { organizationId: true } }).catch(() => null)
        : null;
      const existingOrgId = dbUser?.organizationId || req.user?.organizationId;
      if (existingOrgId && existingOrgId !== DEFAULT_TENANT_ID) {
        return res.status(403).json({ error: 'Forbidden: Account is already assigned to an organization' });
      }
    }

    const requestedType = String(type || 'AGENCY').toUpperCase();
    const safeType = isPlatformAdmin
      ? requestedType
      : ALLOWED_PARTNER_ORG_TYPES.has(requestedType)
        ? requestedType
        : 'AGENCY';
    const safeTier = isPlatformAdmin ? String(tier || 'STARTER').toUpperCase() : 'STARTER';
    const safeStatus = isPlatformAdmin ? String(status || 'ACTIVE').toUpperCase() : 'PENDING';
    const safeDomain = isPlatformAdmin ? (domain?.trim() || null) : null;
    const safeSettings = isPlatformAdmin
      ? (settings ? (typeof settings === 'string' ? settings : JSON.stringify(settings)) : null)
      : sanitizePartnerBrandingSettings(settings, null);

    const generatedSlug = (slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')) +
      `-${Math.floor(100 + Math.random() * 900)}`;

    const newOrg = await prisma.organization.create({
      data: {
        name: name.trim(),
        slug: generatedSlug,
        type: safeType,
        tier: safeTier,
        email: email?.trim() || null,
        phone: phone?.trim() || null,
        address: address?.trim() || null,
        city: city?.trim() || 'Srinagar',
        state: state?.trim() || 'Jammu & Kashmir',
        logo: logo || null,
        domain: safeDomain,
        settings: safeSettings,
        status: safeStatus
      }
    });

    // If caller is an authenticated user without an organization, link them + sync OrganizationMembership
    if (req.user?.id && !req.user?.organizationId) {
      await prisma.user.update({
        where: { id: req.user.id },
        data: { organizationId: newOrg.id }
      }).catch(() => null);
      await syncUserOrganizationMembership(
        String(req.user.id),
        newOrg.id,
        req.user?.role === 'admin' ? 'admin' : 'owner'
      ).catch(() => null);
    }

    res.status(201).json({
      success: true,
      message: 'Organization registered successfully',
      organization: newOrg
    });
  } catch (error: any) {
    console.error('createOrganization error:', error.message);
    res.status(500).json({ error: error.message || 'Failed to create organization' });
  }
};

/**
 * PATCH /api/organizations/:id
 * Update organization profile (tier/status/type/domain/credit settings restricted strictly to platform admins)
 */
export const updateOrganization = async (req: TenantRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id);
    const {
      name,
      type,
      status,
      tier,
      email,
      phone,
      address,
      city,
      state,
      logo,
      domain,
      settings,
      isMarketplaceVerified
    } = req.body;

    const existing = await prisma.organization.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Organization not found' });
    }

    const isPlatformAdmin = isPlatformPrivilegedUser(req.user);
    if (!isPlatformAdmin && req.user?.id) {
      const dbUser = await prisma.user.findUnique({ where: { id: req.user.id }, select: { organizationId: true } });
      const activeMembership = await (prisma as any).organizationMembership
        ?.findUnique({
          where: { userId_organizationId: { userId: String(req.user.id), organizationId: id } },
          select: { status: true },
        })
        .catch(() => null);
      const isMember = dbUser?.organizationId === id || activeMembership?.status === 'ACTIVE';
      if (!isMember) {
        return res.status(403).json({ error: 'Forbidden: You can only update your own organization' });
      }
      if (tier !== undefined || status !== undefined || type !== undefined || domain !== undefined || isMarketplaceVerified !== undefined) {
        return res.status(403).json({
          error: 'Forbidden: Subscription tier, status, type, marketplace verification, and verified domain are controlled by platform billing and governance.',
          code: 'ORG_PRIVILEGED_FIELD_DENIED',
        });
      }
    }

    const updateData: any = {};
    if (name !== undefined) updateData.name = name.trim();
    if (isPlatformAdmin && type !== undefined) updateData.type = String(type).toUpperCase();
    if (isPlatformAdmin && status !== undefined) updateData.status = String(status).toUpperCase();
    if (isPlatformAdmin && tier !== undefined) updateData.tier = String(tier).toUpperCase();
    if (email !== undefined) updateData.email = email?.trim() || null;
    if (phone !== undefined) updateData.phone = phone?.trim() || null;
    if (address !== undefined) updateData.address = address?.trim() || null;
    if (city !== undefined) updateData.city = city?.trim() || null;
    if (state !== undefined) updateData.state = state?.trim() || null;
    if (logo !== undefined) updateData.logo = logo;
    if (isPlatformAdmin && domain !== undefined) {
      const normalized = domain ? normalizeHostname(String(domain)) : null;
      updateData.domain = normalized;
      if (normalized !== normalizeHostname(existing.domain)) {
        updateData.domainVerifiedAt = req.body.domainVerifiedAt ? new Date(req.body.domainVerifiedAt) : null;
      }
    }
    if (isPlatformAdmin && req.body.domainVerified !== undefined) {
      updateData.domainVerifiedAt = req.body.domainVerified ? new Date() : null;
    }
    if (isPlatformAdmin && isMarketplaceVerified !== undefined) {
      updateData.isMarketplaceVerified = Boolean(isMarketplaceVerified);
    }
    if (settings !== undefined) {
      updateData.settings = isPlatformAdmin
        ? (typeof settings === 'string' ? settings : JSON.stringify(settings))
        : sanitizePartnerBrandingSettings(settings, existing.settings);
    }

    const updated = await prisma.organization.update({
      where: { id },
      data: updateData
    });

    if (existing.domain) invalidateStorefrontHostCache(existing.domain);
    if (updated.domain) invalidateStorefrontHostCache(updated.domain);
    invalidateRouteCache('/marketplace');

    res.json({
      success: true,
      message: 'Organization updated successfully',
      organization: updated
    });
  } catch (error: any) {
    console.error('updateOrganization error:', error.message);
    res.status(500).json({ error: 'Failed to update organization' });
  }
};

/**
 * GET /api/organizations/:id/stats
 * Organization-scoped operational metrics (requires membership or platform admin)
 */
export const getOrganizationStats = async (req: TenantRequest, res: Response): Promise<any> => {
  try {
    const id = String(req.params.id);
    if (!canInspectSensitiveOrgData(req, id)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant organization stats access denied' });
    }

    const [inquiriesCount, activeBookingsCount, hotelsCount, cabsCount] = await Promise.all([
      prisma.inquiry.count({ where: { organizationId: id } }),
      prisma.booking.count({ where: { organizationId: id, status: 'confirmed' } }),
      prisma.hotel.count({ where: { organizationId: id, isActive: true } }),
      prisma.cab.count({ where: { organizationId: id, isActive: true } })
    ]);

    res.json({
      stats: {
        organizationId: id,
        inquiriesCount,
        activeBookingsCount,
        hotelsCount,
        cabsCount
      }
    });
  } catch (error: any) {
    console.error('getOrganizationStats error:', error.message);
    res.status(500).json({ error: 'Failed to fetch organization statistics' });
  }
};

/**
 * GET /api/organizations/storefronts/resolve or /api/organizations/storefronts/:slugOrDomain
 * Public multi-tenant digital storefront bootstrap (verified domain or active operator slug).
 */
export const resolveStorefront = async (req: TenantRequest, res: Response): Promise<any> => {
  try {
    const paramTarget = req.params?.slugOrDomain ? String(req.params.slugOrDomain).trim() : '';
    const querySlug = req.query?.slug ? String(req.query.slug).trim().toLowerCase() : '';
    const queryHost = req.query?.host ? normalizeHostname(String(req.query.host)) : '';
    const headerHost = normalizeHostname(
      (req.headers['x-storefront-host'] as string) || (req.headers['x-forwarded-host'] as string) || ''
    );

    const candidateHost = queryHost || (!paramTarget && !querySlug ? headerHost : '');
    let org: any = null;

    if (paramTarget) {
      const normalizedParam = paramTarget.toLowerCase();
      org = await prisma.organization.findFirst({
        where: {
          status: 'ACTIVE',
          OR: [
            { slug: normalizedParam },
            { domain: { equals: normalizeHostname(paramTarget), mode: 'insensitive' }, domainVerifiedAt: { not: null } },
          ],
        },
      });
    } else if (querySlug) {
      org = await prisma.organization.findFirst({
        where: { status: 'ACTIVE', slug: querySlug },
      });
    } else if (candidateHost) {
      org = await prisma.organization.findFirst({
        where: {
          status: 'ACTIVE',
          domain: { equals: candidateHost, mode: 'insensitive' },
          domainVerifiedAt: { not: null },
        },
      });
    } else if (req.storefrontTenantId) {
      org = await prisma.organization.findFirst({
        where: { status: 'ACTIVE', id: req.storefrontTenantId },
      });
    } else {
      org = await prisma.organization.findUnique({ where: { id: DEFAULT_TENANT_ID } });
    }

    if (!org) {
      return res.status(404).json({ error: 'Operator storefront not found or domain not verified' });
    }

    const [packages, hotels, listings, siteRows] = await Promise.all([
      prisma.package.findMany({
        where: {
          organizationId: org.id,
          isActive: true,
          moderationStatus: 'VERIFIED',
          visibilityScope: { not: 'PRIVATE_TENANT' },
        },
        orderBy: { createdAt: 'desc' },
        take: 24,
      }),
      prisma.hotel.findMany({
        select: publicHotelSelect,
        where: {
          organizationId: org.id,
          isActive: true,
          moderationStatus: 'VERIFIED',
          visibilityScope: { not: 'PRIVATE_TENANT' },
        },
        orderBy: { rating: 'desc' },
        take: 24,
      }),
      prisma.vendorListing.findMany({
        where: {
          organizationId: org.id,
          isActive: true,
          verificationStatus: 'VERIFIED',
          visibilityScope: { not: 'PRIVATE_TENANT' },
        },
        orderBy: { rating: 'desc' },
        take: 24,
      }),
      prisma.siteContent.findMany({
        where: { organizationId: org.id },
      }),
    ]);

    const contentMap: Record<string, any> = {};
    for (const row of siteRows || []) {
      if (!row?.sectionKey || String(row.sectionKey).startsWith('__')) continue;
      contentMap[row.sectionKey] = {
        id: row.id,
        section_key: row.sectionKey,
        title: row.title,
        subtitle: row.subtitle,
        content: row.content,
        image_url: row.imageUrl,
      };
    }

    return res.json({
      storefront: sanitizePublicOrganization(org),
      packages,
      hotels,
      listings,
      siteContent: contentMap,
    });
  } catch (error: any) {
    console.error('resolveStorefront error:', error?.message || error);
    return res.status(500).json({ error: 'Failed to resolve storefront configuration' });
  }
};
