import crypto from 'crypto';
import { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import {
  DEFAULT_TENANT_ID,
  canAccessTenantRecord,
  isPlatformPrivilegedUser,
} from '../lib/tenant';
import { CRMService } from '../services/crmService';
import { LeadScoringService } from '../services/leadScoringService';
import { realtimeBus } from '../lib/realtimeBus';
import { invalidateRouteCache } from '../lib/cache';

const CORE_DESTINATIONS = [
  'Srinagar',
  'Gulmarg',
  'Pahalgam',
  'Sonamarg',
  'Yusmarg',
  'Doodhpathri',
] as const;

const MARKETPLACE_CATEGORIES = [
  { slug: 'holiday-packages', label: 'Holiday Packages', tab: 'packages', queryValue: 'Holiday Packages' },
  { slug: 'hotels', label: 'Hotels', tab: 'stays', queryValue: 'HOTEL' },
  { slug: 'houseboats', label: 'Houseboats', tab: 'stays', queryValue: 'HOMESTAY' },
  { slug: 'experiences', label: 'Experiences', tab: 'experiences', queryValue: 'ACTIVITY' },
  { slug: 'adventure', label: 'Adventure', tab: 'packages', queryValue: 'Adventure' },
  { slug: 'transportation', label: 'Transportation', tab: 'transport', queryValue: 'CAB' },
  { slug: 'honeymoon', label: 'Honeymoon', tab: 'packages', queryValue: 'Honeymoon' },
  { slug: 'group-tours', label: 'Group Tours', tab: 'packages', queryValue: 'Group Tours' },
  { slug: 'luxury', label: 'Luxury', tab: 'packages', queryValue: 'Luxury' },
  { slug: 'offbeat-kashmir', label: 'Offbeat Kashmir', tab: 'packages', queryValue: 'Offbeat Kashmir' },
] as const;

const WISHLIST_ITEM_TYPES = ['PACKAGE', 'HOTEL', 'CAB', 'LISTING'] as const;

const MARKETPLACE_EVENT_TYPES = [
  'SEARCH',
  'CATEGORY_CLICK',
  'IMPRESSION',
  'PRODUCT_CLICK',
  'WISHLIST_ADD',
  'WISHLIST_REMOVE',
  'COMPARE_ADD',
  'QUOTE_REQUEST',
  'OPERATOR_VIEW',
  'PARTNER_CTA_CLICK',
] as const;

const COLLECTION_SECTION_TYPES = [
  'FEATURED_PRODUCTS',
  'SEASONAL_BANNER',
  'DESTINATION_GRID',
  'CATEGORY_CONFIG',
  'STAYS_SHOWCASE',
  'EXPERIENCES_CAROUSEL',
  'OPERATORS_SHOWCASE',
] as const;

const COLLECTION_VISIBILITY_RULES = ['ALL', 'LOGGED_IN', 'GUEST'] as const;

function safeParseArray(val: unknown): string[] {
  if (Array.isArray(val)) return val.map((v) => String(v)).filter(Boolean);
  if (typeof val !== 'string' || !val.trim()) return [];
  try {
    const parsed = JSON.parse(val);
    if (Array.isArray(parsed)) return parsed.map((v) => String(v)).filter(Boolean);
  } catch {
    return val
      .split(',')
      .map((v) => v.trim())
      .filter(Boolean);
  }
  return [];
}

function safeParseBranding(settingsRaw: unknown): Record<string, any> | null {
  if (!settingsRaw || typeof settingsRaw !== 'string') return null;
  try {
    const parsed = JSON.parse(settingsRaw);
    if (!parsed || typeof parsed !== 'object') return null;
    const b = parsed.branding || {};
    return {
      agencyName: b.agencyName || null,
      tagline: b.tagline || null,
      primaryColor: b.primaryColor || null,
      supportPhone: b.phone || null,
      supportEmail: b.supportEmail || null,
      logoUrl: b.logoUrl || null,
      licenseNumber: b.licenseNumber || null,
      operatingSince: b.operatingSince || null,
      cancellationSummary: b.cancellationSummary || null,
    };
  } catch {
    return null;
  }
}

export function toPublicOrganization(org: any) {
  if (!org) return null;
  const branding = safeParseBranding(org.settings);
  return {
    id: String(org.id),
    name: branding?.agencyName || String(org.name || 'Kashmir Curators Partner'),
    slug: String(org.slug || ''),
    type: String(org.type || 'AGENCY'),
    city: org.city || 'Srinagar',
    logo: branding?.logoUrl || org.logo || null,
    isMarketplaceVerified: Boolean(org.isMarketplaceVerified),
    domain: org.domainVerifiedAt ? org.domain || null : null,
    domainVerified: Boolean(org.domainVerifiedAt),
    branding,
  };
}

function resolveRatingState(ratingRaw: unknown, reviewCountRaw: unknown) {
  const reviewCount = Number(reviewCountRaw || 0);
  const rawRating = Number(ratingRaw || 0);
  const hasRealReviews = Number.isFinite(reviewCount) && reviewCount > 0 && Number.isFinite(rawRating) && rawRating > 0;
  return {
    rating: hasRealReviews ? Number(rawRating.toFixed(1)) : null,
    reviewCount: Number.isFinite(reviewCount) && reviewCount > 0 ? Math.floor(reviewCount) : 0,
    isNewListing: !hasRealReviews,
  };
}

function getStorefrontFilter(req: any) {
  const storefrontTenantId = req.storefrontTenantId as string | undefined;
  const isOperatorStorefront = Boolean(storefrontTenantId && storefrontTenantId !== DEFAULT_TENANT_ID);
  return { storefrontTenantId, isOperatorStorefront };
}

function buildPublicVisibilityWhere(req: any) {
  const { storefrontTenantId, isOperatorStorefront } = getStorefrontFilter(req);
  if (isOperatorStorefront) {
    return {
      isActive: true,
      organizationId: storefrontTenantId,
      visibilityScope: { not: 'PRIVATE_TENANT' },
    };
  }
  return {
    isActive: true,
    visibilityScope: 'MARKETPLACE_SHARED',
  };
}

export function formatMarketplacePackage(pkg: any) {
  const org = toPublicOrganization(pkg.organization);
  const { rating, reviewCount, isNewListing } = resolveRatingState(pkg.rating, pkg.reviewCount);
  const highlights = safeParseArray(pkg.highlights);
  const inclusions = safeParseArray(pkg.inclusions);
  return {
    id: pkg.id,
    itemType: 'PACKAGE' as const,
    title: pkg.name,
    category: pkg.category || 'Holiday Packages',
    destination: pkg.destination || 'Kashmir',
    durationLabel: pkg.duration || 'Multi-day',
    bestSeason: pkg.bestSeason || 'All Season',
    difficulty: pkg.difficulty || 'Easy',
    image: pkg.image || '',
    images: pkg.image ? [pkg.image] : [],
    priceInr: Number(pkg.price || 0),
    originalPriceInr: Number(pkg.originalPrice || pkg.price || 0),
    priceUnitLabel: 'per person',
    taxRatePct: Number(pkg.taxRatePct ?? 5),
    rating,
    reviewCount,
    isNewListing,
    highlights,
    inclusions,
    cancellationPolicy: pkg.cancellationPolicy || null,
    verifiedOperator: Boolean(org?.isMarketplaceVerified || pkg.moderationStatus === 'VERIFIED'),
    organization: org,
    detailHref: `/packages/${pkg.id}`,
    isFeatured: Boolean(pkg.isFeatured),
    createdAt: pkg.createdAt,
  };
}

export function formatMarketplaceHotel(hotel: any) {
  const org = toPublicOrganization(hotel.organization);
  const { rating, reviewCount, isNewListing } = resolveRatingState(hotel.rating, hotel.reviewCount);
  const amenities = safeParseArray(hotel.amenities);
  const isHouseboat =
    String(hotel.name || '').toLowerCase().includes('houseboat') ||
    String(hotel.description || '').toLowerCase().includes('houseboat');
  return {
    id: hotel.id,
    itemType: 'HOTEL' as const,
    title: hotel.name,
    category: isHouseboat ? 'Houseboats' : 'Hotels',
    destination: hotel.location || 'Srinagar',
    durationLabel: `${Number(hotel.starRating || 4)}-Star Stay`,
    bestSeason: 'Year-Round',
    image: hotel.image || '',
    images: hotel.image ? [hotel.image] : [],
    priceInr: Number(hotel.pricePerNight || 0),
    originalPriceInr: Number(hotel.pricePerNight || 0),
    priceUnitLabel: 'per night',
    taxRatePct: Number(hotel.taxRatePct ?? 12),
    rating,
    reviewCount,
    isNewListing,
    highlights: amenities.slice(0, 4),
    inclusions: amenities,
    cancellationPolicy: hotel.cancellationPolicy || null,
    verifiedOperator: Boolean(org?.isMarketplaceVerified || hotel.moderationStatus === 'VERIFIED'),
    organization: org,
    detailHref: `/hotels?highlight=${encodeURIComponent(hotel.id)}`,
    isFeatured: Number(hotel.starRating || 0) >= 4,
    createdAt: hotel.createdAt,
  };
}

export function formatMarketplaceCab(cab: any) {
  const org = toPublicOrganization(cab.organization);
  const features = safeParseArray(cab.features);
  return {
    id: cab.id,
    itemType: 'CAB' as const,
    title: cab.name,
    category: 'Transportation',
    destination: 'Srinagar • Gulmarg • Pahalgam',
    durationLabel: `${cab.capacity || 4} Seats${cab.fourWheelDrive ? ' • 4x4 Snow Capable' : ''}`,
    bestSeason: cab.snowChains ? 'All-Weather / Snow Chains' : 'All Season',
    image: cab.image || '',
    images: cab.image ? [cab.image] : [],
    priceInr: Number(cab.basePrice || 0),
    originalPriceInr: Number(cab.basePrice || 0),
    priceUnitLabel: 'per day',
    taxRatePct: 5,
    rating: null,
    reviewCount: 0,
    isNewListing: true,
    highlights: features.slice(0, 4),
    inclusions: features,
    cancellationPolicy: null,
    verifiedOperator: Boolean(cab.verificationStatus === 'APPROVED' && (org?.isMarketplaceVerified ?? true)),
    organization: org,
    detailHref: `/cabs?highlight=${encodeURIComponent(cab.id)}`,
    isFeatured: Boolean(cab.fourWheelDrive),
    createdAt: cab.createdAt,
  };
}

export function formatMarketplaceListing(listing: any) {
  const org = toPublicOrganization(listing.organization);
  const { rating, reviewCount, isNewListing } = resolveRatingState(listing.rating, listing.reviewCount);
  const images = safeParseArray(listing.images);
  const features = safeParseArray(listing.amenitiesOrFeatures);
  const catUpper = String(listing.category || 'ACTIVITY').toUpperCase();
  const displayCategory =
    catUpper === 'HOMESTAY'
      ? 'Houseboats & Homestays'
      : catUpper === 'HOTEL'
        ? 'Hotels'
        : catUpper === 'CAB'
          ? 'Transportation'
          : catUpper === 'GUIDE'
            ? 'Guided Experiences'
            : catUpper === 'RESTAURANT'
              ? 'Wazwan & Dining'
              : 'Experiences';
  return {
    id: listing.id,
    itemType: 'LISTING' as const,
    listingCategory: catUpper,
    title: listing.title,
    category: displayCategory,
    destination: listing.location || 'Kashmir',
    durationLabel: displayCategory,
    bestSeason: 'All Season',
    image: images[0] || '',
    images,
    priceInr: Number(listing.basePrice || 0),
    originalPriceInr: Number(listing.basePrice || 0),
    priceUnitLabel: catUpper === 'HOTEL' || catUpper === 'HOMESTAY' ? 'per night' : 'per experience',
    taxRatePct: 5,
    rating,
    reviewCount,
    isNewListing,
    highlights: features.slice(0, 4),
    inclusions: features,
    cancellationPolicy: null,
    verifiedOperator: Boolean(listing.verificationStatus === 'VERIFIED'),
    organization: org,
    detailHref:
      catUpper === 'HOTEL' || catUpper === 'HOMESTAY'
        ? listing.hotelId
          ? `/hotels?highlight=${encodeURIComponent(listing.hotelId)}`
          : `/experiences?category=${encodeURIComponent(catUpper)}&listing=${encodeURIComponent(listing.id)}`
        : `/experiences?category=${encodeURIComponent(catUpper)}&listing=${encodeURIComponent(listing.id)}`,
    isFeatured: false,
    createdAt: listing.createdAt,
  };
}

/**
 * GET /api/marketplace/home
 * Single consolidated marketplace homepage payload eliminating multi-endpoint fan-out.
 */
export const getMarketplaceHome = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const now = new Date();
    const { storefrontTenantId, isOperatorStorefront } = getStorefrontFilter(req);
    const visWhere = buildPublicVisibilityWhere(req);

    const orgSelect = {
      id: true,
      name: true,
      slug: true,
      type: true,
      city: true,
      logo: true,
      domain: true,
      domainVerifiedAt: true,
      isMarketplaceVerified: true,
      settings: true,
    };

    const [
      collections,
      packages,
      hotels,
      cabs,
      experienceListings,
      stayListings,
      campaigns,
      operators,
      advisories,
      pkgCount,
      hotelCount,
      listingCount,
      operatorCount,
    ] = await Promise.all([
      p.homepageCollection
        ? p.homepageCollection
            .findMany({
              where: {
                isActive: true,
                ...(isOperatorStorefront ? { organizationId: storefrontTenantId } : {}),
              },
              orderBy: { sortOrder: 'asc' },
            })
            .catch(() => [])
        : Promise.resolve([]),
      prisma.package.findMany({
        where: { ...visWhere, moderationStatus: 'VERIFIED' },
        include: { organization: { select: orgSelect } },
        orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
        take: 16,
      }),
      prisma.hotel.findMany({
        where: { ...visWhere, moderationStatus: 'VERIFIED' },
        include: { organization: { select: orgSelect } },
        orderBy: [{ starRating: 'desc' }, { createdAt: 'desc' }],
        take: 12,
      }),
      prisma.cab.findMany({
        where: { ...visWhere, verificationStatus: 'APPROVED' },
        include: { organization: { select: orgSelect } },
        orderBy: [{ fourWheelDrive: 'desc' }, { createdAt: 'desc' }],
        take: 8,
      }),
      prisma.vendorListing.findMany({
        where: {
          ...visWhere,
          verificationStatus: 'VERIFIED',
          category: { in: ['ACTIVITY', 'GUIDE', 'RESTAURANT'] },
        },
        include: { organization: { select: orgSelect } },
        orderBy: [{ createdAt: 'desc' }],
        take: 12,
      }),
      prisma.vendorListing.findMany({
        where: {
          ...visWhere,
          verificationStatus: 'VERIFIED',
          category: { in: ['HOTEL', 'HOMESTAY'] },
        },
        include: { organization: { select: orgSelect } },
        orderBy: [{ createdAt: 'desc' }],
        take: 8,
      }),
      prisma.seasonalCampaign.findMany({
        where: {
          isActive: true,
          ...(isOperatorStorefront ? { organizationId: storefrontTenantId } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
      prisma.organization.findMany({
        where: {
          status: 'ACTIVE',
          isMarketplaceVerified: true,
          ...(isOperatorStorefront ? { id: storefrontTenantId } : {}),
        },
        select: orgSelect,
        orderBy: { createdAt: 'asc' },
        take: 6,
      }),
      prisma.travelAdvisory.findMany({
        where: { isVerified: true },
        orderBy: { lastUpdated: 'desc' },
        take: 4,
      }),
      prisma.package.count({ where: { ...visWhere, moderationStatus: 'VERIFIED' } }),
      prisma.hotel.count({ where: { ...visWhere, moderationStatus: 'VERIFIED' } }),
      prisma.vendorListing.count({ where: { ...visWhere, verificationStatus: 'VERIFIED' } }),
      prisma.organization.count({
        where: {
          status: 'ACTIVE',
          isMarketplaceVerified: true,
          ...(isOperatorStorefront ? { id: storefrontTenantId } : {}),
        },
      }),
    ]);

    const activeCollections = (collections || []).filter((col: any) => {
      const startOk = !col.startsAt || new Date(col.startsAt) <= now;
      const endOk = !col.endsAt || new Date(col.endsAt) >= now;
      if (!startOk || !endOk) return false;
      const rule = String(col.visibilityRule || 'ALL').toUpperCase();
      if (rule === 'LOGGED_IN' && !req.user) return false;
      if (rule === 'GUEST' && req.user) return false;
      return true;
    });

    const activeCampaigns = (campaigns || []).filter((c: any) => {
      const startOk = !c.startDate || new Date(c.startDate) <= now;
      const endOk = !c.endDate || new Date(c.endDate) >= now;
      return startOk && endOk;
    });

    const formattedPackages = packages.map(formatMarketplacePackage);
    const formattedHotels = hotels.map(formatMarketplaceHotel);
    const formattedStayListings = stayListings
      .filter((sl) => !hotels.some((h) => h.id === sl.hotelId))
      .map(formatMarketplaceListing);
    const formattedStays = [...formattedHotels, ...formattedStayListings].slice(0, 8);
    const formattedExperiences = experienceListings.map(formatMarketplaceListing);
    const formattedTransport = cabs.map(formatMarketplaceCab);

    const allPriced = [...formattedPackages, ...formattedStays, ...formattedExperiences];
    const destinations = CORE_DESTINATIONS.map((name) => {
      const lower = name.toLowerCase();
      const matching = allPriced.filter((item) =>
        String(item.destination || '').toLowerCase().includes(lower)
      );
      const positivePrices = matching.map((m) => m.priceInr).filter((pVal) => pVal > 0);
      return {
        name,
        slug: lower.replace(/\s+/g, '-'),
        listingCount: matching.length,
        startingPriceInr: positivePrices.length > 0 ? Math.min(...positivePrices) : null,
      };
    });

    const operatorIds = operators.map((o) => o.id);
    const [opPkgCounts, opHotelCounts, opListingCounts] = operatorIds.length
      ? await Promise.all([
          Promise.all(
            operatorIds.map((oid) =>
              prisma.package.count({
                where: { organizationId: oid, isActive: true, moderationStatus: 'VERIFIED' },
              })
            )
          ),
          Promise.all(
            operatorIds.map((oid) =>
              prisma.hotel.count({
                where: { organizationId: oid, isActive: true, moderationStatus: 'VERIFIED' },
              })
            )
          ),
          Promise.all(
            operatorIds.map((oid) =>
              prisma.vendorListing.count({
                where: { organizationId: oid, isActive: true, verificationStatus: 'VERIFIED' },
              })
            )
          ),
        ])
      : [[], [], []];

    const operatorStorefronts = operators.map((org, idx) => ({
      ...toPublicOrganization(org),
      counts: {
        packages: opPkgCounts[idx] || 0,
        hotels: opHotelCounts[idx] || 0,
        experiences: opListingCounts[idx] || 0,
        total: (opPkgCounts[idx] || 0) + (opHotelCounts[idx] || 0) + (opListingCounts[idx] || 0),
      },
    }));

    return res.json({
      categories: MARKETPLACE_CATEGORIES,
      collections: activeCollections,
      trendingPackages: formattedPackages.slice(0, 8),
      stays: formattedStays,
      experiences: formattedExperiences.slice(0, 8),
      transport: formattedTransport.slice(0, 4),
      seasonalCampaigns: activeCampaigns,
      destinations,
      operators: operatorStorefronts,
      advisories: advisories.map((a) => ({
        id: a.id,
        location: a.location,
        status: a.status,
        severity: a.severity,
        message: a.message,
        lastUpdated: a.lastUpdated,
      })),
      stats: {
        packagesCount: pkgCount,
        hotelsCount: hotelCount,
        listingsCount: listingCount,
        verifiedOperatorsCount: operatorCount,
      },
      syncedAt: now.toISOString(),
    });
  } catch (error: any) {
    console.error('[Marketplace:Home] Failed:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load marketplace home data' });
  }
};

/**
 * GET /api/marketplace/catalog
 * Unified server-filtered & paginated search across Packages, Stays, Experiences, Transport.
 */
export const searchMarketplaceCatalog = async (req: any, res: Response) => {
  try {
    const tab = String(req.query.tab || 'all').toLowerCase();
    const category = req.query.category ? String(req.query.category).trim() : '';
    const destination = req.query.destination ? String(req.query.destination).trim() : '';
    const search = req.query.search ? String(req.query.search).trim() : '';
    const duration = req.query.duration ? String(req.query.duration).trim() : '';
    const operatorSlug = req.query.operatorSlug ? String(req.query.operatorSlug).trim() : '';
    const verifiedOnly = String(req.query.verifiedOnly || '').toLowerCase() === 'true';
    const minPrice = req.query.minPrice !== undefined ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice !== undefined ? Number(req.query.maxPrice) : null;
    const sort = String(req.query.sort || 'recommended').toLowerCase();
    const page = Math.max(1, parseInt(String(req.query.page || '1'), 10) || 1);
    const limit = Math.min(48, Math.max(1, parseInt(String(req.query.limit || '12'), 10) || 12));

    const visWhere = buildPublicVisibilityWhere(req);
    const orgSelect = {
      id: true,
      name: true,
      slug: true,
      type: true,
      city: true,
      logo: true,
      domain: true,
      domainVerifiedAt: true,
      isMarketplaceVerified: true,
      settings: true,
    };

    let operatorOrgId: string | null = null;
    if (operatorSlug) {
      const org = await prisma.organization.findFirst({
        where: { slug: operatorSlug, status: 'ACTIVE' },
        select: { id: true },
      });
      if (!org) {
        return res.json({
          items: [],
          total: 0,
          page,
          limit,
          totalPages: 1,
          facets: { destinations: CORE_DESTINATIONS, categories: MARKETPLACE_CATEGORIES },
        });
      }
      operatorOrgId = org.id;
    }

    const baseOrgFilter = operatorOrgId ? { organizationId: operatorOrgId } : {};
    const wantPackages = tab === 'all' || tab === 'packages';
    const wantStays = tab === 'all' || tab === 'stays';
    const wantExperiences = tab === 'all' || tab === 'experiences';
    const wantTransport = tab === 'all' || tab === 'transport';

    const [pkgs, hotels, listings, cabs] = await Promise.all([
      wantPackages
        ? prisma.package.findMany({
            where: { ...visWhere, ...baseOrgFilter, moderationStatus: 'VERIFIED' },
            include: { organization: { select: orgSelect } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      wantStays
        ? prisma.hotel.findMany({
            where: { ...visWhere, ...baseOrgFilter, moderationStatus: 'VERIFIED' },
            include: { organization: { select: orgSelect } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      wantExperiences || wantStays
        ? prisma.vendorListing.findMany({
            where: {
              ...visWhere,
              ...baseOrgFilter,
              verificationStatus: 'VERIFIED',
              category: {
                in: [
                  ...(wantExperiences ? ['ACTIVITY', 'GUIDE', 'RESTAURANT'] : []),
                  ...(wantStays ? ['HOTEL', 'HOMESTAY'] : []),
                ],
              },
            },
            include: { organization: { select: orgSelect } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      wantTransport
        ? prisma.cab.findMany({
            where: { ...visWhere, ...baseOrgFilter, verificationStatus: 'APPROVED' },
            include: { organization: { select: orgSelect } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    const normalizedItems = [
      ...pkgs.map(formatMarketplacePackage),
      ...hotels.map(formatMarketplaceHotel),
      ...listings
        .filter((l) => !hotels.some((h) => h.id === l.hotelId))
        .map(formatMarketplaceListing),
      ...cabs.map(formatMarketplaceCab),
    ];

    const destLower = destination.toLowerCase();
    const searchLower = search.toLowerCase();
    const catLower = category.toLowerCase();
    const durLower = duration.toLowerCase();

    const filtered = normalizedItems.filter((item) => {
      if (verifiedOnly && !item.organization?.isMarketplaceVerified && !item.verifiedOperator) {
        return false;
      }
      if (destLower && !String(item.destination || '').toLowerCase().includes(destLower)) {
        if (!String(item.title || '').toLowerCase().includes(destLower)) {
          return false;
        }
      }
      if (searchLower) {
        const haystack = [
          item.title,
          item.destination,
          item.category,
          item.organization?.name || '',
          ...item.highlights,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(searchLower)) return false;
      }
      if (catLower && catLower !== 'all') {
        const itemCat = String(item.category || '').toLowerCase();
        const listingCat = String((item as any).listingCategory || '').toLowerCase();
        const titleLower = String(item.title || '').toLowerCase();
        if (
          !itemCat.includes(catLower) &&
          !listingCat.includes(catLower) &&
          !titleLower.includes(catLower)
        ) {
          return false;
        }
      }
      if (minPrice !== null && Number.isFinite(minPrice) && item.priceInr < minPrice) return false;
      if (maxPrice !== null && Number.isFinite(maxPrice) && maxPrice > 0 && item.priceInr > maxPrice) return false;
      if (durLower) {
        const dText = String(item.durationLabel || '').toLowerCase();
        if (durLower === '2-3' && !/[23]\s*(n|d|night|day)/.test(dText)) return false;
        if (durLower === '4-5' && !/[45]\s*(n|d|night|day)/.test(dText)) return false;
        if (durLower === '6-7' && !/[67]\s*(n|d|night|day)/.test(dText)) return false;
        if (durLower === '8+' && !/([89]|\d{2,})\s*(n|d|night|day)/.test(dText)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sort === 'price_asc') return a.priceInr - b.priceInr;
      if (sort === 'price_desc') return b.priceInr - a.priceInr;
      if (sort === 'rating') return (b.rating || 0) - (a.rating || 0) || b.reviewCount - a.reviewCount;
      // Recommended: featured + verified org + reviews + newest
      const scoreA = (a.isFeatured ? 10 : 0) + (a.organization?.isMarketplaceVerified ? 5 : 0) + a.reviewCount;
      const scoreB = (b.isFeatured ? 10 : 0) + (b.organization?.isMarketplaceVerified ? 5 : 0) + b.reviewCount;
      return scoreB - scoreA;
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / limit));
    const safePage = Math.min(page, totalPages);
    const items = filtered.slice((safePage - 1) * limit, safePage * limit);

    return res.json({
      items,
      total,
      page: safePage,
      limit,
      totalPages,
      facets: {
        destinations: CORE_DESTINATIONS,
        categories: MARKETPLACE_CATEGORIES,
      },
    });
  } catch (error: any) {
    console.error('[Marketplace:Catalog] Failed:', error?.message || error);
    return res.status(500).json({ error: 'Failed to search marketplace catalog' });
  }
};

/**
 * GET /api/operators/:slug
 * Sanitized public verified operator storefront profile & catalog.
 */
export const getOperatorStorefront = async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    if (!slug) return res.status(400).json({ error: 'Operator slug is required' });

    const org = await prisma.organization.findFirst({
      where: { slug, status: 'ACTIVE' },
      select: {
        id: true,
        name: true,
        slug: true,
        type: true,
        city: true,
        state: true,
        logo: true,
        domain: true,
        domainVerifiedAt: true,
        isMarketplaceVerified: true,
        settings: true,
        createdAt: true,
      },
    });

    if (!org) return res.status(404).json({ error: 'Verified operator storefront not found' });

    const orgSelect = {
      id: true,
      name: true,
      slug: true,
      type: true,
      city: true,
      logo: true,
      domain: true,
      domainVerifiedAt: true,
      isMarketplaceVerified: true,
      settings: true,
    };

    const [packages, hotels, cabs, listings] = await Promise.all([
      prisma.package.findMany({
        where: {
          organizationId: org.id,
          isActive: true,
          moderationStatus: 'VERIFIED',
          visibilityScope: { not: 'PRIVATE_TENANT' },
        },
        include: { organization: { select: orgSelect } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.hotel.findMany({
        where: {
          organizationId: org.id,
          isActive: true,
          moderationStatus: 'VERIFIED',
          visibilityScope: { not: 'PRIVATE_TENANT' },
        },
        include: { organization: { select: orgSelect } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.cab.findMany({
        where: {
          organizationId: org.id,
          isActive: true,
          verificationStatus: 'APPROVED',
          visibilityScope: { not: 'PRIVATE_TENANT' },
        },
        include: { organization: { select: orgSelect } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.vendorListing.findMany({
        where: {
          organizationId: org.id,
          isActive: true,
          verificationStatus: 'VERIFIED',
          visibilityScope: { not: 'PRIVATE_TENANT' },
        },
        include: { organization: { select: orgSelect } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);

    const pkgIds = packages.map((p) => p.id);
    const reviews = pkgIds.length
      ? await prisma.packageReview.findMany({
          where: { packageId: { in: pkgIds }, isVerified: true },
          orderBy: { date: 'desc' },
          take: 20,
        })
      : [];

    const avgRating =
      reviews.length > 0
        ? Number((reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1))
        : null;

    return res.json({
      operator: {
        ...toPublicOrganization(org),
        state: org.state || 'Jammu & Kashmir',
        createdAt: org.createdAt,
        rating: avgRating,
        reviewCount: reviews.length,
      },
      packages: packages.map(formatMarketplacePackage),
      hotels: hotels.map(formatMarketplaceHotel),
      cabs: cabs.map(formatMarketplaceCab),
      experiences: listings
        .filter((l) => ['ACTIVITY', 'GUIDE', 'RESTAURANT'].includes(String(l.category).toUpperCase()))
        .map(formatMarketplaceListing),
      reviews,
    });
  } catch (error: any) {
    console.error('[Marketplace:OperatorStorefront] Failed:', error?.message || error);
    return res.status(500).json({ error: 'Failed to load operator storefront' });
  }
};

// ---------------------------------------------------------------------------
// Authenticated Persistent Wishlist (/api/wishlist)
// ---------------------------------------------------------------------------
const wishlistItemSchema = z.object({
  itemType: z.enum(WISHLIST_ITEM_TYPES),
  itemId: z.string().min(1).max(120),
  organizationId: z.string().optional().nullable(),
  titleSnapshot: z.string().max(240).optional().nullable(),
  priceSnapshot: z.number().nonnegative().optional().nullable(),
  imageSnapshot: z.string().max(600).optional().nullable(),
});

export const getWishlist = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const items = await p.wishlistItem.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ items });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to load wishlist' });
  }
};

export const addWishlistItem = async (req: any, res: Response) => {
  try {
    const parsed = wishlistItemSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid wishlist item payload', details: parsed.error.flatten() });
    }
    const p = prisma as any;
    const { itemType, itemId, organizationId, titleSnapshot, priceSnapshot, imageSnapshot } = parsed.data;

    const item = await p.wishlistItem.upsert({
      where: {
        userId_itemType_itemId: {
          userId: req.user.id,
          itemType,
          itemId,
        },
      },
      update: {
        titleSnapshot: titleSnapshot ?? undefined,
        priceSnapshot: priceSnapshot ?? undefined,
        imageSnapshot: imageSnapshot ?? undefined,
      },
      create: {
        userId: req.user.id,
        itemType,
        itemId,
        organizationId: organizationId || null,
        titleSnapshot: titleSnapshot || null,
        priceSnapshot: priceSnapshot ?? null,
        imageSnapshot: imageSnapshot || null,
      },
    });
    return res.status(201).json({ item });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to save wishlist item' });
  }
};

export const mergeWishlistItems = async (req: any, res: Response) => {
  try {
    const schema = z.object({ items: z.array(wishlistItemSchema).max(50) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid merge payload' });
    }
    const p = prisma as any;
    for (const entry of parsed.data.items) {
      await p.wishlistItem.upsert({
        where: {
          userId_itemType_itemId: {
            userId: req.user.id,
            itemType: entry.itemType,
            itemId: entry.itemId,
          },
        },
        update: {},
        create: {
          userId: req.user.id,
          itemType: entry.itemType,
          itemId: entry.itemId,
          organizationId: entry.organizationId || null,
          titleSnapshot: entry.titleSnapshot || null,
          priceSnapshot: entry.priceSnapshot ?? null,
          imageSnapshot: entry.imageSnapshot || null,
        },
      });
    }
    const items = await p.wishlistItem.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ items });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to merge wishlist' });
  }
};

export const removeWishlistItem = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const itemType = String(req.params.itemType || '').toUpperCase();
    const itemId = String(req.params.itemId || '');
    if (!WISHLIST_ITEM_TYPES.includes(itemType as any) || !itemId) {
      return res.status(400).json({ error: 'Invalid itemType or itemId' });
    }
    const existing = await p.wishlistItem.findFirst({
      where: { userId: req.user.id, itemType, itemId },
    });
    if (!existing) return res.status(404).json({ error: 'Wishlist item not found' });
    await p.wishlistItem.delete({ where: { id: existing.id } });
    return res.json({ removed: true });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to remove wishlist item' });
  }
};

// ---------------------------------------------------------------------------
// Centralized Marketplace Quotation Funnel (/api/marketplace/quotes/*)
// ---------------------------------------------------------------------------
const quoteRequestSchema = z.object({
  customerName: z.string().min(2).max(120),
  phone: z.string().min(6).max(32),
  email: z.string().email().optional().or(z.literal('')),
  destination: z.string().min(2).max(120),
  duration: z.string().max(60).optional(),
  adultsCount: z.number().int().min(1).max(40).optional(),
  childrenCount: z.number().int().min(0).max(20).optional(),
  budget: z.string().max(80).optional(),
  accommodation: z.string().max(120).optional(),
  notes: z.string().max(2000).optional(),
  targetOperatorSlug: z.string().max(120).optional(),
  consentAccepted: z.boolean().refine((v) => v === true, {
    message: 'Consent must be accepted before submitting a quote request',
  }),
  utmSource: z.string().max(120).optional(),
  utmMedium: z.string().max(120).optional(),
  utmCampaign: z.string().max(120).optional(),
});

export const createMarketplaceQuoteRequest = async (req: any, res: Response) => {
  try {
    const parsed = quoteRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid quote request payload', details: parsed.error.flatten() });
    }
    const data = parsed.data;
    const normalizedPhone = data.phone.replace(/[^\d+]/g, '');

    let organizationId = req.storefrontTenantId || DEFAULT_TENANT_ID;
    if (data.targetOperatorSlug) {
      const targetOrg = await prisma.organization.findFirst({
        where: { slug: data.targetOperatorSlug.toLowerCase(), status: 'ACTIVE' },
        select: { id: true },
      });
      if (targetOrg) organizationId = targetOrg.id;
    }

    // Two-hour duplicate guard per organization + phone + destination
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const recentDuplicate = await prisma.inquiry.findFirst({
      where: {
        organizationId,
        destination: data.destination,
        createdAt: { gte: twoHoursAgo },
        phone: { contains: normalizedPhone.slice(-8) },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (recentDuplicate) {
      return res.status(200).json({
        deduplicated: true,
        inquiry: recentDuplicate,
        message: 'A matching trip request was already logged recently.',
      });
    }

    const leadId = await LeadScoringService.generateLeadId();
    const score = LeadScoringService.calculateScore({
      destination: data.destination,
      budgetRange: data.budget,
      preferredAccommodation: data.accommodation,
      sourceCta: 'TRIP_REQUEST_WIZARD',
      profileCompleteness: 75,
    });

    const adults = data.adultsCount ?? 2;
    const children = data.childrenCount ?? 0;

    const inquiry = await prisma.inquiry.create({
      data: {
        organizationId,
        userId: req.user?.id || null,
        customerName: data.customerName,
        email: data.email || `${normalizedPhone}@guest.kashmircurators.local`,
        phone: normalizedPhone,
        destination: data.destination,
        duration: data.duration || '5 Nights / 6 Days',
        travelers: `${adults} Adults${children > 0 ? `, ${children} Children` : ''}`,
        adultsCount: adults,
        childrenCount: children,
        budget: data.budget || 'Custom Budget',
        budgetRange: data.budget || 'Standard',
        accommodation: data.accommodation || '4-Star Boutique / Houseboat',
        notes: data.notes || null,
        leadId,
        leadScore: score.totalScore,
        leadCategory: score.category,
        priority: score.priority,
        sentiment: score.sentiment,
        sourceCta: 'TRIP_REQUEST_WIZARD',
        consentAccepted: true,
        utmSource: data.utmSource || null,
        utmMedium: data.utmMedium || null,
        utmCampaign: data.utmCampaign || null,
        status: 'New',
        leadStage: 'NEW_LEAD',
      } as any,
    });

    await CRMService.assignLeadRoundRobin(inquiry.id).catch(() => null);

    realtimeBus.publish('lead-created', {
      room: `tenant-${organizationId}`,
      organizationId,
      payload: {
        id: inquiry.id,
        leadId: inquiry.leadId,
        destination: inquiry.destination,
        customerName: inquiry.customerName,
        sourceCta: 'TRIP_REQUEST_WIZARD',
      },
    });

    return res.status(201).json({
      deduplicated: false,
      inquiry,
    });
  } catch (error: any) {
    console.error('[Marketplace:QuoteRequest] Failed:', error?.message || error);
    return res.status(500).json({ error: 'Failed to submit trip quotation request' });
  }
};

export const getMyTripQuoteRequests = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const orFilters: any[] = [{ userId: req.user.id }];
    if (req.user?.email) {
      orFilters.push({ email: { equals: String(req.user.email), mode: 'insensitive' } });
    }
    const inquiries = await p.inquiry.findMany({
      where: { OR: orFilters },
      include: {
        quotes: {
          include: {
            organization: {
              select: {
                id: true,
                name: true,
                slug: true,
                logo: true,
                isMarketplaceVerified: true,
                settings: true,
              },
            },
          },
          orderBy: { priceInr: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 25,
    });

    const sanitized = inquiries.map((inq: any) => ({
      ...inq,
      quotes: (inq.quotes || []).map((q: any) => ({
        ...q,
        priceInr: Number(q.priceInr || 0),
        organization: toPublicOrganization(q.organization),
      })),
    }));

    return res.json({ requests: sanitized });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to load trip requests' });
  }
};

const submitOperatorQuoteSchema = z.object({
  title: z.string().min(3).max(160),
  summary: z.string().max(1500).optional(),
  priceInr: z.number().positive().max(10_000_000),
  inclusions: z.array(z.string().max(160)).max(20).optional(),
  cancellationPolicy: z.string().max(500).optional(),
  validUntil: z.string().optional(),
});

export const submitOperatorQuote = async (req: any, res: Response) => {
  try {
    const parsed = submitOperatorQuoteSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid quote payload', details: parsed.error.flatten() });
    }

    const inquiryId = String(req.params.inquiryId || '');
    const inquiry = await prisma.inquiry.findUnique({ where: { id: inquiryId } });
    if (!inquiry) return res.status(404).json({ error: 'Trip request not found' });

    const callerOrgId = req.user?.organizationId ? String(req.user.organizationId) : req.tenantId;
    if (!callerOrgId) {
      return res.status(403).json({ error: 'Verified operator organization membership required' });
    }
    if (!isPlatformPrivilegedUser(req.user) && inquiry.organizationId && inquiry.organizationId !== callerOrgId) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant quotation blocked' });
    }

    const targetOrgId = isPlatformPrivilegedUser(req.user)
      ? req.body.organizationId || inquiry.organizationId || callerOrgId
      : callerOrgId;

    const p = prisma as any;
    const quote = await p.inquiryQuote.create({
      data: {
        inquiryId: inquiry.id,
        organizationId: targetOrgId,
        title: parsed.data.title,
        summary: parsed.data.summary || null,
        priceInr: parsed.data.priceInr,
        inclusionsJson: parsed.data.inclusions || [],
        cancellationPolicy: parsed.data.cancellationPolicy || null,
        validUntil: parsed.data.validUntil ? new Date(parsed.data.validUntil) : null,
        status: 'SUBMITTED',
        createdByUserId: req.user.id,
      },
    });

    await prisma.inquiry.update({
      where: { id: inquiry.id },
      data: { leadStage: 'QUOTE_SENT', status: 'Ready for Review' },
    });

    return res.status(201).json({ quote: { ...quote, priceInr: Number(quote.priceInr) } });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to submit quote' });
  }
};

export const acceptInquiryQuote = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const quoteId = String(req.params.quoteId || '');
    const quote = await p.inquiryQuote.findUnique({
      where: { id: quoteId },
      include: { inquiry: true },
    });
    if (!quote || !quote.inquiry) {
      return res.status(404).json({ error: 'Quotation not found' });
    }

    const inq = quote.inquiry;
    const ownsByUser = inq.userId && inq.userId === req.user.id;
    const ownsByEmail =
      inq.email &&
      req.user?.email &&
      String(inq.email).toLowerCase() === String(req.user.email).toLowerCase();

    if (!ownsByUser && !ownsByEmail && !isPlatformPrivilegedUser(req.user)) {
      return res.status(403).json({ error: 'Forbidden: Only the trip owner can accept a quotation' });
    }

    if (quote.status !== 'SUBMITTED' && quote.status !== 'PENDING_OPERATOR') {
      return res.status(400).json({ error: `Quotation cannot be accepted from state ${quote.status}` });
    }

    const updatedQuote = await prisma.$transaction(async (tx: any) => {
      await tx.inquiryQuote.updateMany({
        where: { inquiryId: inq.id, id: { not: quote.id }, status: 'SUBMITTED' },
        data: { status: 'DECLINED' },
      });
      const accepted = await tx.inquiryQuote.update({
        where: { id: quote.id },
        data: { status: 'ACCEPTED', acceptedAt: new Date() },
      });
      await tx.inquiry.update({
        where: { id: inq.id },
        data: {
          organizationId: quote.organizationId,
          netPrice: Number(quote.priceInr || 0),
          leadStage: 'PAYMENT_PENDING',
          status: 'Ready for Review',
        },
      });
      await tx.leadActivity.create({
        data: {
          inquiryId: inq.id,
          organizationId: quote.organizationId,
          type: 'QUOTE_DISPATCHED',
          title: 'Traveler Accepted Operator Quote',
          description: `Accepted "${quote.title}" for ₹${Number(quote.priceInr).toLocaleString('en-IN')}`,
          performedBy: req.user.email || req.user.id,
        },
      });
      return accepted;
    });

    return res.json({ quote: { ...updatedQuote, priceInr: Number(updatedQuote.priceInr) } });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to accept quotation' });
  }
};

// ---------------------------------------------------------------------------
// Consent-Gated Marketplace Analytics (/api/analytics/marketplace-event)
// ---------------------------------------------------------------------------
const analyticsEventSchema = z.object({
  eventType: z.enum(MARKETPLACE_EVENT_TYPES),
  sessionId: z.string().min(4).max(120).optional(),
  organizationId: z.string().max(120).optional().nullable(),
  itemType: z.string().max(40).optional().nullable(),
  itemId: z.string().max(120).optional().nullable(),
  metadata: z.record(z.string(), z.any()).optional(),
  consentGranted: z.boolean(),
});

export const recordMarketplaceEvent = async (req: any, res: Response) => {
  try {
    const parsed = analyticsEventSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid analytics event payload' });
    }
    const data = parsed.data;
    if (!data.consentGranted) {
      return res.status(202).json({ recorded: false, reason: 'Analytics consent not granted' });
    }

    const rawSession = data.sessionId || `${req.ip || 'anon'}:${req.headers['user-agent'] || ''}`;
    const sessionHash = crypto.createHash('sha256').update(rawSession).digest('hex').slice(0, 32);

    // Strip any accidental PII keys from metadata
    const cleanMeta: Record<string, any> = {};
    if (data.metadata) {
      for (const [k, v] of Object.entries(data.metadata)) {
        if (/email|phone|password|token|secret/i.test(k)) continue;
        cleanMeta[k] = typeof v === 'string' ? v.slice(0, 200) : v;
      }
    }

    const p = prisma as any;
    await p.marketplaceEvent.create({
      data: {
        eventType: data.eventType,
        sessionHash,
        userId: req.user?.id || null,
        organizationId: data.organizationId || null,
        itemType: data.itemType || null,
        itemId: data.itemId || null,
        metadataJson: cleanMeta,
        consentGranted: true,
      },
    });

    return res.status(201).json({ recorded: true });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to log analytics event' });
  }
};

// ---------------------------------------------------------------------------
// Admin Homepage Collection Engine (/api/admin/marketplace-collections)
// ---------------------------------------------------------------------------
const collectionSchema = z.object({
  slug: z.string().min(2).max(100).regex(/^[a-z0-9-]+$/i),
  title: z.string().min(2).max(160),
  subtitle: z.string().max(300).optional().nullable(),
  sectionType: z.enum(COLLECTION_SECTION_TYPES),
  organizationId: z.string().max(120).optional().nullable(),
  visibilityRule: z.enum(COLLECTION_VISIBILITY_RULES).optional(),
  configJson: z.record(z.string(), z.any()).default({}),
  sortOrder: z.number().int().min(0).max(999).optional(),
  isActive: z.boolean().optional(),
  startsAt: z.string().datetime().optional().nullable(),
  endsAt: z.string().datetime().optional().nullable(),
});

export const listAdminCollections = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const where: any = {};
    if (!isPlatformPrivilegedUser(req.user) && req.tenantId) {
      where.organizationId = req.tenantId;
    }
    const collections = await p.homepageCollection.findMany({
      where,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
    return res.json({ collections });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to list collections' });
  }
};

export const createAdminCollection = async (req: any, res: Response) => {
  try {
    const parsed = collectionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid collection payload', details: parsed.error.flatten() });
    }
    const p = prisma as any;
    const d = parsed.data;
    const orgId = isPlatformPrivilegedUser(req.user)
      ? d.organizationId || null
      : req.tenantId || null;

    const created = await p.homepageCollection.create({
      data: {
        slug: d.slug.toLowerCase(),
        title: d.title,
        subtitle: d.subtitle || null,
        sectionType: d.sectionType,
        organizationId: orgId,
        visibilityRule: d.visibilityRule || 'ALL',
        configJson: d.configJson || {},
        sortOrder: d.sortOrder ?? 0,
        isActive: d.isActive ?? true,
        startsAt: d.startsAt ? new Date(d.startsAt) : null,
        endsAt: d.endsAt ? new Date(d.endsAt) : null,
      },
    });
    invalidateRouteCache('/marketplace');
    return res.status(201).json({ collection: created });
  } catch (error: any) {
    if (error?.code === 'P2002') {
      return res.status(409).json({ error: 'A homepage collection with this slug already exists' });
    }
    return res.status(500).json({ error: error?.message || 'Failed to create collection' });
  }
};

export const updateAdminCollection = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const id = String(req.params.id || '');
    const existing = await p.homepageCollection.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Collection not found' });
    if (!isPlatformPrivilegedUser(req.user) && !canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    const partial = collectionSchema.partial().safeParse(req.body);
    if (!partial.success) {
      return res.status(400).json({ error: 'Invalid collection update', details: partial.error.flatten() });
    }
    const d = partial.data;
    const updated = await p.homepageCollection.update({
      where: { id },
      data: {
        ...(d.slug !== undefined ? { slug: d.slug.toLowerCase() } : {}),
        ...(d.title !== undefined ? { title: d.title } : {}),
        ...(d.subtitle !== undefined ? { subtitle: d.subtitle } : {}),
        ...(d.sectionType !== undefined ? { sectionType: d.sectionType } : {}),
        ...(d.visibilityRule !== undefined ? { visibilityRule: d.visibilityRule } : {}),
        ...(d.configJson !== undefined ? { configJson: d.configJson } : {}),
        ...(d.sortOrder !== undefined ? { sortOrder: d.sortOrder } : {}),
        ...(d.isActive !== undefined ? { isActive: d.isActive } : {}),
        ...(d.startsAt !== undefined ? { startsAt: d.startsAt ? new Date(d.startsAt) : null } : {}),
        ...(d.endsAt !== undefined ? { endsAt: d.endsAt ? new Date(d.endsAt) : null } : {}),
      },
    });
    invalidateRouteCache('/marketplace');
    return res.json({ collection: updated });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to update collection' });
  }
};

export const deleteAdminCollection = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const id = String(req.params.id || '');
    const existing = await p.homepageCollection.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Collection not found' });
    if (!isPlatformPrivilegedUser(req.user) && !canAccessTenantRecord(req, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden' });
    }
    await p.homepageCollection.delete({ where: { id } });
    invalidateRouteCache('/marketplace');
    return res.json({ deleted: true });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to delete collection' });
  }
};
