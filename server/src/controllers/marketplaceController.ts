import crypto from 'crypto';
import { Request, Response } from 'express';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { blackoutDates, conflictBody, inspectInventory, inventoryConflict, InventoryConflictError, InventoryForbiddenError, SLOT_TIME } from '../lib/inventoryExchange';
import {
  DEFAULT_TENANT_ID,
  canAccessTenantRecord,
  isPlatformPrivilegedUser,
} from '../lib/tenant';
import { CRMService } from '../services/crmService';
import { LeadScoringService } from '../services/leadScoringService';
import { realtimeBus } from '../lib/realtimeBus';
import { invalidateRouteCache } from '../lib/cache';
import { houseboatVendors, isHouseboatName, lookupAvailability, travelDates } from '../services/marketplace/availability';
import { canFulfilRequest, hasAcceptedQuote, hasPaymentReview, paymentReviewIds, type RequestedService } from '../services/marketplace/checkout';

import {
  sanitizeHttpsUrl,
  type BookingEligibility,
  type CustomAffiliatedCard,
  type PartnerContactCard,
  type PublicSupplierOffer,
} from '../services/marketplace/types';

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
  { slug: 'hotels', label: 'Hotels & Resorts', tab: 'stays', queryValue: 'HOTEL' },
  { slug: 'houseboats', label: 'Houseboats', tab: 'stays', queryValue: 'houseboat' },
  { slug: 'experiences', label: 'Experiences', tab: 'experiences', queryValue: 'ACTIVITY' },
  { slug: 'adventure', label: 'Adventures', tab: 'adventures', queryValue: 'Adventure' },
  { slug: 'dining', label: 'Wazwan & Dining', tab: 'dining', queryValue: 'RESTAURANT' },
  { slug: 'transportation', label: 'Transport', tab: 'transport', queryValue: 'CAB' },
  { slug: 'honeymoon', label: 'Honeymoon', tab: 'packages', queryValue: 'Honeymoon' },
  { slug: 'luxury', label: 'Luxury', tab: 'packages', queryValue: 'Luxury' },
  { slug: 'offbeat-kashmir', label: 'Offbeat Valleys', tab: 'packages', queryValue: 'Offbeat Kashmir' },
] as const;

const ADVENTURE_KEYWORDS = /trek|ski|gondola|raft|paraglid|snow|alpine|glacier|camp|hike|adventure|expedition/i;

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
  'PARTNER_CONTACT_VIEW',
  'BOOKING_INITIATED',
  'AFFILIATE_REDIRECT',
  'AUTH_CONVERSION',
] as const;

const COLLECTION_SECTION_TYPES = [
  'FEATURED_PRODUCTS',
  'SEASONAL_BANNER',
  'DESTINATION_GRID',
  'CATEGORY_CONFIG',
  'STAYS_SHOWCASE',
  'EXPERIENCES_CAROUSEL',
  'OPERATORS_SHOWCASE',
  'CUSTOM_PARTNER_CARD',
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

function safeParseBranding(settingsRaw: unknown, includeContacts = false): Record<string, any> | null {
  if (!settingsRaw || typeof settingsRaw !== 'string') return null;
  try {
    const parsed = JSON.parse(settingsRaw);
    if (!parsed || typeof parsed !== 'object') return null;
    const b = parsed.branding || {};
    return {
      agencyName: b.agencyName || null,
      tagline: b.tagline || null,
      primaryColor: b.primaryColor || null,
      ...(includeContacts
        ? {
            supportPhone: b.phone || null,
            supportEmail: b.supportEmail || null,
            whatsapp: b.whatsapp || b.phone || null,
          }
        : {
            hasDirectContact: Boolean(b.phone || b.supportEmail || b.whatsapp),
          }),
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
  // Public cached payloads NEVER include direct phone/email/whatsapp; served strictly via authenticated /api/marketplace/contacts
  const branding = safeParseBranding(org.settings, false);
  return {
    id: String(org.id),
    name: branding?.agencyName || String(org.name || 'Kashmir Curators Partner'),
    slug: String(org.slug || ''),
    type: String(org.type || 'AGENCY'),
    city: org.city || '',
    logo: branding?.logoUrl || org.logo || null,
    isMarketplaceVerified: Boolean(org.isMarketplaceVerified),
    domain: org.domainVerifiedAt ? org.domain || null : null,
    domainVerified: Boolean(org.domainVerifiedAt),
    hasDirectContact: Boolean(branding?.hasDirectContact),
    branding,
  };
}

function buildPublicOfferFromHotel(hotel: any, org: any, availableUnits: number | null, syncedAtIso: string): PublicSupplierOffer {
  const availabilityStatus: PublicSupplierOffer['availabilityStatus'] =
    availableUnits === null ? 'ON_REQUEST' : availableUnits <= 0 ? 'SOLD_OUT' : availableUnits <= 2 ? 'LIMITED' : 'AVAILABLE';
  const bookingEligibility: BookingEligibility = 'REQUEST_TO_BOOK';
  return {
    offerId: `HOTEL:${hotel.id}`,
    providerType: 'HOSPITALITY_CRS',
    sourceItemType: 'HOTEL',
    sourceItemId: hotel.id,
    supplierName: org?.name || hotel.name,
    supplierSlug: org?.slug || null,
    organizationId: org?.id || hotel.organizationId || null,
    verifiedSupplier: Boolean(org?.isMarketplaceVerified),
    ratePlanLabel: 'Direct Property Rate',
    priceInr: Number(hotel.pricePerNight || 0),
    originalPriceInr: Number(hotel.pricePerNight || 0),
    priceUnitLabel: 'per night',
    taxRatePct: Number(hotel.taxRatePct ?? 0),
    cancellationPolicy: hotel.cancellationPolicy || null,
    availableUnits,
    availabilityStatus,
    availabilityUpdatedAt: hotel.lastVerifiedAt ?? syncedAtIso,
    lastVerifiedAt: hotel.lastVerifiedAt ?? null,
    bookingEligibility,
    externalUrl: null,
    detailHref: `/hotels?highlight=${encodeURIComponent(hotel.id)}`,
  };
}

function buildPublicOfferFromListing(listing: any, org: any, syncedAtIso: string): PublicSupplierOffer {
  const catUpper = String(listing.category || 'ACTIVITY').toUpperCase();
  return {
    offerId: `LISTING:${listing.id}`,
    providerType: org?.type === 'AGENCY' ? 'B2B_AGENT' : 'LOCAL_OPERATOR',
    sourceItemType: 'LISTING',
    sourceItemId: listing.id,
    supplierName: org?.name || listing.title,
    supplierSlug: org?.slug || null,
    organizationId: org?.id || listing.organizationId || null,
    verifiedSupplier: Boolean(org?.isMarketplaceVerified),
    ratePlanLabel: catUpper === 'HOTEL' || catUpper === 'HOMESTAY' ? 'Partner Allotment Rate' : 'Direct Operator Rate',
    priceInr: Number(listing.basePrice || 0),
    originalPriceInr: Number(listing.basePrice || 0),
    priceUnitLabel: catUpper === 'HOTEL' || catUpper === 'HOMESTAY' ? 'per night' : 'per experience',
    taxRatePct: 0,
    cancellationPolicy: null,
    availableUnits: listing.datedUnits ?? null,
    availabilityStatus: listing.datedUnits > 0 ? 'AVAILABLE' : 'ON_REQUEST',
    availabilityUpdatedAt: listing.lastVerifiedAt ?? syncedAtIso,
    lastVerifiedAt: listing.lastVerifiedAt ?? null,
    bookingEligibility: 'REQUEST_TO_BOOK',
    externalUrl: null,
    detailHref:`/experiences?category=${encodeURIComponent(catUpper)}&listing=${encodeURIComponent(listing.id)}`,
  };
}

function toCustomAffiliatedCards(collections: any[], operatorsById: Map<string, any>): CustomAffiliatedCard[] {
  return collections
    .filter((col) => String(col.sectionType || '').toUpperCase() === 'CUSTOM_PARTNER_CARD')
    .map((col) => {
      const cfg = (col.configJson && typeof col.configJson === 'object' ? col.configJson : {}) as Record<string, any>;
      const org = cfg.organizationId ? operatorsById.get(String(cfg.organizationId)) : null;
      const safeExternal = sanitizeHttpsUrl(cfg.externalUrl);
      const rawHref = typeof cfg.ctaHref === 'string' && cfg.ctaHref.startsWith('/') ? cfg.ctaHref : null;
      return {
        id: String(col.id),
        slug: String(col.slug),
        title: String(col.title),
        subtitle: col.subtitle ? String(col.subtitle) : null,
        badge: String(cfg.badge || 'Affiliated Partner'),
        category: String(cfg.category || 'Travel Agency'),
        destination: String(cfg.destination || 'Kashmir'),
        imageUrl: sanitizeHttpsUrl(cfg.imageUrl),
        priceInr: Number.isFinite(Number(cfg.priceInr)) && Number(cfg.priceInr) > 0 ? Number(cfg.priceInr) : null,
        priceUnitLabel: String(cfg.priceUnitLabel || 'starting from'),
        ctaLabel: String(cfg.ctaLabel || (safeExternal ? 'View Partner Offer' : 'View Partner')),
        ctaHref: rawHref || (org?.slug ? `/operators/${org.slug}` : '/explore'),
        externalUrl: safeExternal,
        organizationId: org?.id || (cfg.organizationId ? String(cfg.organizationId) : null),
        operatorSlug: org?.slug || (cfg.operatorSlug ? String(cfg.operatorSlug) : null),
        operatorName: org?.name || (cfg.operatorName ? String(cfg.operatorName) : null),
        verified: Boolean(org?.isMarketplaceVerified),
      };
    });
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
  const rawPrice = Number(pkg.price || 0);
  const rawOriginal = Number(pkg.originalPrice || pkg.price || 0);
  const verifiedDiscount = rawOriginal > rawPrice && rawPrice > 0;
  return {
    id: pkg.id,
    canonicalEntityId: `PACKAGE:${pkg.id}`,
    itemType: 'PACKAGE' as const,
    title: pkg.name,
    category: pkg.category || 'Holiday Packages',
    destination: pkg.destination || 'Kashmir',
    durationLabel: pkg.duration || 'Multi-day',
    bestSeason: pkg.bestSeason || '',
    difficulty: pkg.difficulty || '',
    image: pkg.image || '',
    images: pkg.image ? [pkg.image] : [],
    priceInr: rawPrice,
    originalPriceInr: verifiedDiscount ? rawOriginal : rawPrice,
    priceUnitLabel: 'per person',
    taxRatePct: Number(pkg.taxRatePct ?? 0),
    rating,
    reviewCount,
    isNewListing,
    highlights,
    inclusions,
    cancellationPolicy: pkg.cancellationPolicy || null,
    verifiedOperator: Boolean(org?.isMarketplaceVerified),
    bookingEligibility: 'REQUEST_TO_BOOK' as BookingEligibility,
    ...catalogAvailability(pkg),
    availabilityUpdatedAt: new Date(pkg.updatedAt || pkg.createdAt || Date.now()).toISOString(),
    offerCount: 1,
    offers: [] as PublicSupplierOffer[],
    organization: org,
    detailHref: `/packages/${pkg.id}`,
    isFeatured: Boolean(pkg.isFeatured),
    createdAt: pkg.createdAt,
  };
}

export function formatMarketplaceHotel(
  hotel: any,
  linkedListings: any[] = [],
  availableUnits: number | null = null,
  syncedAtIso: string = new Date().toISOString()
) {
  const org = toPublicOrganization(hotel.organization);
  const { rating, reviewCount, isNewListing } = resolveRatingState(hotel.rating, hotel.reviewCount);
  const amenities = safeParseArray(hotel.amenities);
  const isHouseboat = isHouseboatName(hotel.name,hotel.category) || linkedListings.some(l => l.houseboat || isHouseboatName(l.title));
  const directOffer = buildPublicOfferFromHotel(hotel, org, availableUnits, syncedAtIso);
  const partnerOffers = linkedListings.map((sl) => buildPublicOfferFromListing(sl, toPublicOrganization(sl.organization), syncedAtIso));
  const offers = [directOffer, ...partnerOffers].sort((a,b) => (a.priceInr || Infinity) - (b.priceInr || Infinity));
  const bestOffer = offers[0] || directOffer;
  const bestSupplier = bestOffer === directOffer ? org :
    toPublicOrganization(linkedListings.find(l => l.id === bestOffer.sourceItemId)?.organization);
  const extraImages = linkedListings.flatMap((sl) => safeParseArray(sl.images));
  const images = Array.from(new Set([hotel.image, ...extraImages].filter(Boolean)));
  return {
    id: hotel.id,
    canonicalEntityId: `HOTEL:${hotel.id}`,
    itemType: 'HOTEL' as const,
    title: hotel.name,
    category: isHouseboat ? 'Houseboats' : 'Hotels',
    destination: hotel.location || 'Kashmir',
    durationLabel: hotel.starRating > 0 ? `${hotel.starRating}-Star Stay` : '',
    bestSeason: '',
    image: images[0] || '',
    images,
    priceInr: bestOffer.priceInr,
    originalPriceInr: bestOffer.originalPriceInr,
    priceUnitLabel: 'per night',
    taxRatePct: bestOffer.taxRatePct,
    rating,
    reviewCount,
    isNewListing,
    highlights: amenities.slice(0, 4),
    inclusions: amenities,
    cancellationPolicy: bestOffer.cancellationPolicy,
    verifiedOperator: bestOffer.verifiedSupplier,
    bookingEligibility: bestOffer.bookingEligibility,
    availabilityStatus: bestOffer.availabilityStatus,
    availableUnits: bestOffer.availableUnits,
    availabilityUpdatedAt: bestOffer.availabilityUpdatedAt,
    lastVerifiedAt: bestOffer.lastVerifiedAt,
    offerCount: offers.length,
    offers,
    organization: bestSupplier,
    detailHref: bestOffer.detailHref,
    isFeatured: Number(hotel.starRating || 0) >= 4,
    createdAt: hotel.createdAt,
  };
}

export function formatMarketplaceCab(cab: any) {
  const org = toPublicOrganization(cab.organization);
  const features = safeParseArray(cab.features);
  return {
    id: cab.id,
    canonicalEntityId: `CAB:${cab.id}`,
    itemType: 'CAB' as const,
    title: cab.name,
    category: 'Transportation',
    destination: org?.city || 'Kashmir',
    durationLabel: `${cab.capacity ? `${cab.capacity} seats` : ''}${cab.fourWheelDrive ? ' · 4×4' : ''}`,
    bestSeason: '',
    image: cab.image || '',
    images: cab.image ? [cab.image] : [],
    priceInr: Number(cab.basePrice || 0),
    originalPriceInr: Number(cab.basePrice || 0),
    priceUnitLabel: 'base fare',
    taxRatePct: 0,
    ...resolveRatingState(cab.rating, cab.reviewCount),
    highlights: features.slice(0, 4),
    inclusions: features,
    cancellationPolicy: null,
    // Fixed trust bug: unlinked cabs no longer default to verifiedOperator=true
    verifiedOperator: Boolean(cab.verificationStatus === 'APPROVED' && org?.isMarketplaceVerified),
    bookingEligibility: 'REQUEST_TO_BOOK' as BookingEligibility,
    ...catalogAvailability(cab),
    availabilityUpdatedAt: new Date(cab.updatedAt || cab.createdAt || Date.now()).toISOString(),
    offerCount: 1,
    offers: [] as PublicSupplierOffer[],
    organization: org,
    detailHref: `/cabs?highlight=${encodeURIComponent(cab.id)}`,
    isFeatured: Boolean(cab.fourWheelDrive),
    createdAt: cab.createdAt,
  };
}

function catalogAvailability(item:{datedUnits?:number|null;lastVerifiedAt?:string|null}) {
  const units = item.datedUnits ?? null;
  return {availableUnits:units,lastVerifiedAt:item.lastVerifiedAt ?? null,
    availabilityStatus:units===null ? 'ON_REQUEST' : units===0 ? 'SOLD_OUT' : units<=2 ? 'LIMITED' : 'AVAILABLE'};
}

export function formatMarketplaceListing(listing: any) {
  const org = toPublicOrganization(listing.organization);
  const { rating, reviewCount, isNewListing } = resolveRatingState(listing.rating, listing.reviewCount);
  const images = safeParseArray(listing.images);
  const features = safeParseArray(listing.amenitiesOrFeatures);
  const catUpper = String(listing.category || 'ACTIVITY').toUpperCase();
  const displayCategory =
    ['HOTEL','HOMESTAY'].includes(catUpper) && (listing.houseboat || isHouseboatName(listing.title))
      ? 'Houseboats'
      : catUpper === 'HOMESTAY'
      ? 'Homestays'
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
    canonicalEntityId: `LISTING:${listing.id}`,
    itemType: 'LISTING' as const,
    listingCategory: catUpper,
    slots:listing.slots,
    title: listing.title,
    category: displayCategory,
    destination: listing.location || 'Kashmir',
    durationLabel: displayCategory,
    bestSeason: '',
    image: images[0] || '',
    images,
    priceInr: Number(listing.basePrice || 0),
    originalPriceInr: Number(listing.basePrice || 0),
    priceUnitLabel: catUpper === 'HOTEL' || catUpper === 'HOMESTAY' ? 'per night' : catUpper === 'RESTAURANT' ? 'per guest' : 'per experience',
    taxRatePct: 0,
    rating,
    reviewCount,
    isNewListing,
    highlights: features.slice(0, 4),
    inclusions: features,
    cancellationPolicy: null,
    verifiedOperator: Boolean(org?.isMarketplaceVerified),
    bookingEligibility: 'REQUEST_TO_BOOK' as BookingEligibility,
    ...catalogAvailability(listing),
    availabilityUpdatedAt: new Date(listing.updatedAt || listing.createdAt || Date.now()).toISOString(),
    offerCount: 1,
    offers: [] as PublicSupplierOffer[],
    organization: org,
    detailHref:`/experiences?category=${encodeURIComponent(catUpper)}&listing=${encodeURIComponent(listing.id)}`,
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
      guidesRaw,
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
        take: 16,
      }),
      prisma.vendorListing.findMany({
        where: {
          ...visWhere,
          verificationStatus: 'VERIFIED',
          category: { in: ['HOTEL', 'HOMESTAY'] },
        },
        include: { organization: { select: orgSelect } },
        orderBy: [{ createdAt: 'desc' }],
        take: 16,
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
        take: 12,
      }),
      prisma.travelAdvisory.findMany({
        where: { isVerified: true },
        orderBy: { lastUpdated: 'desc' },
        take: 4,
      }),
      p.blogPost
        ? p.blogPost
            .findMany({
              where: {
                published: true,
                ...(isOperatorStorefront ? { organizationId: storefrontTenantId } : {}),
              },
              select: {
                id: true,
                title: true,
                slug: true,
                excerpt: true,
                author: true,
                imageUrl: true,
                createdAt: true,
              },
              orderBy: { createdAt: 'desc' },
              take: 4,
            })
            .catch(() => [])
        : Promise.resolve([]),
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

    const syncedAtIso = now.toISOString();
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

    const [vendors,reviews] = await Promise.all([
      houseboatVendors(stayListings),
      packages.length ? prisma.packageReview.findMany({
        where:{packageId:{in:packages.map(pkg => pkg.id)},isVerified:true,verifiedBooking:true,moderationStatus:'PUBLISHED'},
        select:{id:true,packageId:true,userName:true,text:true,rating:true,date:true},
        orderBy:{date:'desc'},take:6,
      }) : [],
    ]);
    const stays = stayListings.map(l => ({...l,houseboat:vendors.has(l.vendorId)}));

    const formattedPackagesRaw = packages.map(formatMarketplacePackage);
    // Group competing verified packages on identical destination + night count as offers[] for best-price comparison
    const packageClusterKey = (pkg: ReturnType<typeof formatMarketplacePackage>) => {
      const destKey = String(pkg.destination || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const nightMatch = String(pkg.durationLabel || '').match(/(\d+)\s*(?:n|night|d|day)/i);
      const bucket = nightMatch ? nightMatch[1] : String(pkg.durationLabel || '').toLowerCase().trim();
      return `${destKey}::${bucket}`;
    };
    const pkgClusters = new Map<string, ReturnType<typeof formatMarketplacePackage>[]>();
    for (const pkg of formattedPackagesRaw) {
      const key = packageClusterKey(pkg);
      const list = pkgClusters.get(key) || [];
      list.push(pkg);
      pkgClusters.set(key, list);
    }
    const formattedPackages = formattedPackagesRaw.map((pkg) => {
      const peers = pkgClusters.get(packageClusterKey(pkg)) || [pkg];
      const distinctOrgs = new Set(peers.map((item) => item.organization?.id || item.id));
      if (distinctOrgs.size < 2) return pkg;
      const offers: PublicSupplierOffer[] = [...peers]
        .sort((a, b) => (a.priceInr || Number.MAX_SAFE_INTEGER) - (b.priceInr || Number.MAX_SAFE_INTEGER))
        .map((peer) => ({
          offerId: `pkg-offer:${peer.id}`,
          providerType: 'B2B_AGENT' as const,
          sourceItemType: 'PACKAGE' as const,
          sourceItemId: peer.id,
          supplierName: peer.organization?.name || 'Verified Kashmir Operator',
          supplierSlug: peer.organization?.slug || null,
          organizationId: peer.organization?.id || null,
          verifiedSupplier: Boolean(peer.verifiedOperator),
          ratePlanLabel: `${peer.title} (${peer.durationLabel})`,
          priceInr: peer.priceInr,
          originalPriceInr: peer.originalPriceInr,
          priceUnitLabel: peer.priceUnitLabel,
          taxRatePct: peer.taxRatePct,
          cancellationPolicy: peer.cancellationPolicy,
          availableUnits: peer.availableUnits,
          availabilityStatus: peer.availabilityStatus as PublicSupplierOffer['availabilityStatus'],
          availabilityUpdatedAt: peer.availabilityUpdatedAt,
          lastVerifiedAt: peer.lastVerifiedAt ?? null,
          bookingEligibility: peer.bookingEligibility,
          externalUrl: null,
          detailHref: peer.detailHref,
        }));
      return {
        ...pkg,
        offerCount: offers.length,
        offers,
      };
    });
    // Consolidate VendorListing rows sharing hotelId as competing supplier offers[] under canonical Hotel identity
    const formattedHotels = hotels.map((h) => {
      const linked = stays.filter((sl) => sl.hotelId === h.id);
      return formatMarketplaceHotel(h, linked, null, syncedAtIso);
    });
    const standaloneStayListings = stays
      .filter((sl) => !sl.hotelId || !hotels.some((h) => h.id === sl.hotelId))
      .map(formatMarketplaceListing);
    const allStays = [...formattedHotels, ...standaloneStayListings];
    const formattedStays = allStays.slice(0, 8);
    const formattedExperiences = experienceListings
      .filter((el) => String(el.category || '').toUpperCase() !== 'RESTAURANT')
      .map(formatMarketplaceListing);
    const formattedDining = experienceListings
      .filter((el) => String(el.category || '').toUpperCase() === 'RESTAURANT')
      .map(formatMarketplaceListing);
    const formattedAdventures = [
      ...formattedExperiences.filter((e) => ADVENTURE_KEYWORDS.test(`${e.title} ${e.category} ${e.highlights.join(' ')}`)),
      ...formattedPackages.filter((pkg) => ADVENTURE_KEYWORDS.test(`${pkg.title} ${pkg.category} ${pkg.highlights.join(' ')}`)),
    ].slice(0, 8);
    const formattedTransport = cabs.map(formatMarketplaceCab);

    const allPriced = [...formattedPackages, ...formattedStays, ...formattedExperiences, ...formattedDining];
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

    // Replace 3×N per-operator count() loop with 3 single batched findMany projections (works on PG & E2E mock Prisma)
    const operatorIds = operators.map((o) => o.id);
    const [pkgRefs, hotelRefs, listingRefs] = operatorIds.length
      ? await Promise.all([
          prisma.package.findMany({
            where: { organizationId: { in: operatorIds }, isActive: true, moderationStatus: 'VERIFIED', visibilityScope: 'MARKETPLACE_SHARED' },
            select: { organizationId: true, price: true },
          }),
          prisma.hotel.findMany({
            where: { organizationId: { in: operatorIds }, isActive: true, moderationStatus: 'VERIFIED' },
            select: { organizationId: true },
          }),
          prisma.vendorListing.findMany({
            where: { organizationId: { in: operatorIds }, isActive: true, verificationStatus: 'VERIFIED' },
            select: { organizationId: true },
          }),
        ])
      : [[], [], []];

    const pkgCountMap = new Map<string, number>();
    const pkgMinPriceMap = new Map<string, number>();
    for (const r of pkgRefs) {
      if (!r.organizationId) continue;
      pkgCountMap.set(r.organizationId, (pkgCountMap.get(r.organizationId) || 0) + 1);
      const val = Number((r as any).price || 0);
      if (val > 0) {
        const curMin = pkgMinPriceMap.get(r.organizationId);
        if (curMin === undefined || val < curMin) pkgMinPriceMap.set(r.organizationId, val);
      }
    }
    const hotelCountMap = new Map<string, number>();
    for (const r of hotelRefs) if (r.organizationId) hotelCountMap.set(r.organizationId, (hotelCountMap.get(r.organizationId) || 0) + 1);
    const listingCountMap = new Map<string, number>();
    for (const r of listingRefs) if (r.organizationId) listingCountMap.set(r.organizationId, (listingCountMap.get(r.organizationId) || 0) + 1);

    const operatorPublicMap = new Map<string, any>();
    const operatorStorefronts = operators.map((org) => {
      const pub = toPublicOrganization(org)!;
      operatorPublicMap.set(pub.id, pub);
      const pCount = pkgCountMap.get(org.id) || 0;
      const hCount = hotelCountMap.get(org.id) || 0;
      const lCount = listingCountMap.get(org.id) || 0;
      return {
        ...pub,
        startingPackagePriceInr: pkgMinPriceMap.get(org.id) ?? null,
        counts: {
          packages: pCount,
          hotels: hCount,
          experiences: lCount,
          total: pCount + hCount + lCount,
        },
      };
    });

    const verifiedAgents = operatorStorefronts.filter((op) =>
      ['AGENCY', 'TRAVEL_AGENT', 'DMC', 'TOUR_OPERATOR', 'PLATFORM'].includes(String(op.type || '').toUpperCase())
    );
    const affiliatedCustomCards = toCustomAffiliatedCards(activeCollections, operatorPublicMap);

    return res.json({
      categories: MARKETPLACE_CATEGORIES,
      collections: activeCollections,
      reviews,
      trendingPackages: formattedPackages.slice(0, 8),
      stays: formattedStays,
      houseboats: allStays.filter(stay => stay.category === 'Houseboats').slice(0, 8),
      experiences: formattedExperiences.slice(0, 8),
      adventures: formattedAdventures,
      dining: formattedDining.slice(0, 8),
      transport: formattedTransport.slice(0, 4),
      agents: verifiedAgents,
      affiliatedCustomCards,
      guides: (guidesRaw || []).map((g: any) => ({
        id: g.id,
        title: g.title,
        slug: g.slug,
        excerpt: g.excerpt,
        author: g.author,
        imageUrl: g.imageUrl || null,
        publishedAt: new Date(g.createdAt || Date.now()).toISOString(),
      })),
      seasonalCampaigns: activeCampaigns,
      destinations,
      operators: operatorStorefronts.slice(0, 6),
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
      syncedAt: syncedAtIso,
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
    const dates = travelDates(req.query.checkIn,req.query.checkOut);
    const rooms = Number(req.query.rooms ?? 1);
    const adults = Number(req.query.adults ?? 1);
    const children = Number(req.query.children ?? 0);
    const passengers = adults + children;
    const roomCategory = req.query.roomCategory ? String(req.query.roomCategory).trim() : undefined;
    const slotStart = req.query.slotStart ? String(req.query.slotStart) : undefined;
    if ((slotStart && (!SLOT_TIME.test(slotStart) || dates?.length!==1)) || (roomCategory && roomCategory.length>120)) {
      return res.status(400).json({error:'Invalid room category or service slot.'});
    }
    if (dates?.length) res.setHeader('Cache-Control','no-store');
    const listingId = String(req.query.listingId || '');
    if (!dates || (dates.length && tab === 'stays' && !req.query.checkOut) ||
        ![rooms,adults,children].every(Number.isInteger) || rooms < 1 || rooms > 20 ||
        adults < 1 || adults > 40 || children < 0 || children > 20) {
      return res.status(400).json({error:'Choose valid dates (up to 60 nights), rooms and travellers.'});
    }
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
      if (visWhere.organizationId && visWhere.organizationId !== org.id) return res.status(404).json({error:'Operator unavailable'});
      operatorOrgId = org.id;
    }

    const baseOrgFilter = operatorOrgId ? { organizationId: operatorOrgId } : {};
    const wantPackages = tab === 'all' || tab === 'packages' || tab === 'adventures';
    const wantStays = tab === 'all' || tab === 'stays';
    const wantExperiences = tab === 'all' || tab === 'experiences' || tab === 'adventures';
    const wantDining = tab === 'all' || tab === 'dining';
    const wantTransport = tab === 'all' || tab === 'transport';
    const difficultyFilter = req.query.difficulty ? String(req.query.difficulty).trim().toLowerCase() : '';
    const syncedAtIso = new Date().toISOString();

    const [pkgs, hotels, listings, cabs] = await Promise.all([
      wantPackages && !listingId
        ? prisma.package.findMany({
            where: { ...visWhere, ...baseOrgFilter, moderationStatus: 'VERIFIED' },
            include: { organization: { select: orgSelect } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      wantStays && !listingId
        ? prisma.hotel.findMany({
            where: { ...visWhere, ...baseOrgFilter, moderationStatus: 'VERIFIED' },
            include: { organization: { select: orgSelect } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      wantExperiences || wantStays || wantDining
        ? prisma.vendorListing.findMany({
            where: {
              ...visWhere,
              ...baseOrgFilter,
              ...(listingId ? {id:listingId} : {}),
              verificationStatus: 'VERIFIED',
              category: {
                in: Array.from(
                  new Set([
                    ...(wantExperiences ? ['ACTIVITY', 'GUIDE'] : []),
                    ...(wantDining ? ['RESTAURANT'] : []),
                    ...(wantStays ? ['HOTEL', 'HOMESTAY'] : []),
                  ])
                ),
              },
            },
            include: { organization: { select: orgSelect } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
      wantTransport && !listingId
        ? prisma.cab.findMany({
            where: { ...visWhere, ...baseOrgFilter, verificationStatus: 'APPROVED' },
            include: { organization: { select: orgSelect } },
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve([]),
    ]);

    const [available,vendors] = await Promise.all([
      lookupAvailability(dates,[
        ...hotels.map(h => ['HOTEL',h.id,roomCategory] as [string,string,string?]),
        ...listings.map(l => ['LISTING',l.id] as [string,string]),
        ...pkgs.map(p => ['PACKAGE',p.id] as [string,string]),
        ...cabs.map(c => ['CAB',c.id] as [string,string]),
      ],{partySize:passengers,slotStart,
        listingLimits:new Map(listings.filter(l=>l.inventoryCount>0 && ['HOTEL','HOMESTAY'].includes(l.category))
          .map(l=>[l.id,l.inventoryCount]))}),houseboatVendors(listings),
    ]);
    const eligible = listings.flatMap(l => {
      const stay = ['HOTEL','HOMESTAY'].includes(l.category);
      const qty = stay ? rooms : passengers;
      const datedUnits = available('LISTING',l.id,qty,blackoutDates(l.blackoutDates));
      if ((datedUnits !== null && datedUnits < qty) || (stay && l.inventoryCount > 0 && l.inventoryCount < rooms)) return [];
      return [{...l,stay,datedUnits,lastVerifiedAt:available.verifiedAt('LISTING',l.id),houseboat:vendors.has(l.vendorId),slots:available.slots(l.id,qty),
        basePrice:available.tariff('LISTING',l.id,l.basePrice,qty)}];
    });
    const stayListings = eligible.filter(l => l.stay);
    const nonStayListings = eligible.filter(l => !l.stay);

    const formattedHotels = hotels.flatMap((h) => {
      const units = available('HOTEL',h.id,rooms,[],roomCategory);
      if (units !== null && units < rooms) return [];
      const linked = stayListings.filter((sl) => sl.hotelId === h.id);
      return [formatMarketplaceHotel({...h,lastVerifiedAt:available.verifiedAt('HOTEL',h.id,roomCategory),
        pricePerNight:available.tariff('HOTEL',h.id,h.pricePerNight,rooms,roomCategory)}, linked, units, syncedAtIso)];
    });
    const standaloneStayListings = stayListings
      .filter((l) => !l.hotelId || !formattedHotels.some((h) => h.id === l.hotelId))
      .map(formatMarketplaceListing);

    const normalizedItems = [
      ...pkgs.filter(p => (available('PACKAGE',p.id,passengers) ?? passengers) >= passengers)
        .map(p=>formatMarketplacePackage({...p,datedUnits:available('PACKAGE',p.id,passengers),lastVerifiedAt:available.verifiedAt('PACKAGE',p.id),
          price:available.tariff('PACKAGE',p.id,p.price,passengers)})),
      ...formattedHotels,
      ...standaloneStayListings,
      ...nonStayListings.map(formatMarketplaceListing),
      ...cabs.filter(c => c.capacity >= passengers && (available('CAB',c.id,1) ?? 1) >= 1)
        .map(c=>formatMarketplaceCab({...c,datedUnits:available('CAB',c.id,1),lastVerifiedAt:available.verifiedAt('CAB',c.id),
          basePrice:available.tariff('CAB',c.id,c.basePrice,1)})),
    ];

    // Cab service areas and time slots are confirmed by dispatch. A pickup
    // address is not a keyword in the vehicle's name.
    const destLower = tab === 'transport' ? '' : destination.toLowerCase();
    const searchLower = search.toLowerCase();
    const catLower = category.toLowerCase();
    const durLower = duration.toLowerCase();

    const styles = [...new Set(normalizedItems.map(item => item.category).filter(Boolean))];
    const filtered = normalizedItems.filter((item) => {
      if (tab === 'adventures') {
        const text = `${item.title} ${item.category} ${item.highlights.join(' ')}`;
        if (!ADVENTURE_KEYWORDS.test(text)) return false;
      }
      if (tab === 'dining' && String((item as any).listingCategory || '').toUpperCase() !== 'RESTAURANT') {
        return false;
      }
      if (difficultyFilter && difficultyFilter !== 'any') {
        const itemDiff = String((item as any).difficulty || '').toLowerCase();
        if (!itemDiff.includes(difficultyFilter)) return false;
      }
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
      if (maxPrice !== null && Number.isFinite(maxPrice) && maxPrice > 0 && (!(item.priceInr > 0) || item.priceInr > maxPrice)) return false;
      if (durLower) {
        const dText = String(item.durationLabel || '').toLowerCase();
        const nights = Number(dText.match(/(\d+)\s*n/)?.[1] ?? Number(dText.match(/(\d+)\s*d/)?.[1])-1);
        const [min,max] = durLower.replace('+','').split('-').map(Number);
        if (!Number.isFinite(nights) || nights < min || (max && nights > max)) return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      if (sort === 'price_asc') return (a.priceInr || Infinity) - (b.priceInr || Infinity);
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
        styles,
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
    const hotelIds = hotels.map((h) => h.id);
    const cabIds = cabs.map((c) => c.id);
    const listingIds = listings.map((l) => l.id);
    const [pkgReviews, hotelReviews, cabReviews, listingReviews] = await Promise.all([
      pkgIds.length
        ? prisma.packageReview.findMany({
            where: { packageId: { in: pkgIds }, isVerified: true, verifiedBooking: true, moderationStatus: 'PUBLISHED' },
            select: { id: true, packageId: true, userName: true, text: true, rating: true, date: true, verifiedBooking: true, isVerified: true },
            orderBy: { date: 'desc' },
            take: 20,
          })
        : [],
      hotelIds.length
        ? prisma.hotelReview.findMany({
            where: { hotelId: { in: hotelIds }, verifiedBooking: true, moderationStatus: 'PUBLISHED' },
            select: { id: true, hotelId: true, guestName: true, comment: true, rating: true, createdAt: true, verifiedBooking: true },
            orderBy: { createdAt: 'desc' },
            take: 20,
          })
        : [],
      cabIds.length
        ? prisma.cabReview.findMany({
            where: { cabId: { in: cabIds }, verifiedBooking: true, moderationStatus: 'PUBLISHED' },
            select: { id: true, cabId: true, userName: true, comment: true, rating: true, createdAt: true, verifiedBooking: true },
            orderBy: { createdAt: 'desc' },
            take: 10,
          })
        : [],
      listingIds.length
        ? prisma.vendorListingReview.findMany({
            where: { vendorListingId: { in: listingIds }, verifiedBooking: true, moderationStatus: 'PUBLISHED' },
            select: { id: true, vendorListingId: true, userName: true, comment: true, rating: true, createdAt: true, verifiedBooking: true },
            orderBy: { createdAt: 'desc' },
            take: 10,
          })
        : [],
    ]);

    const reviews = [
      ...pkgReviews.map((r) => ({ ...r, entityType: 'PACKAGE' })),
      ...hotelReviews.map((r) => ({
        id: r.id,
        entityType: 'HOTEL',
        hotelId: r.hotelId,
        userName: r.guestName,
        text: r.comment,
        rating: Number(r.rating),
        date: r.createdAt,
        verifiedBooking: r.verifiedBooking,
        isVerified: true,
      })),
      ...cabReviews.map((r) => ({
        id: r.id,
        entityType: 'CAB',
        cabId: r.cabId,
        userName: r.userName,
        text: r.comment,
        rating: Number(r.rating),
        date: r.createdAt,
        verifiedBooking: r.verifiedBooking,
        isVerified: true,
      })),
      ...listingReviews.map((r) => ({
        id: r.id,
        entityType: 'VENDOR_LISTING',
        vendorListingId: r.vendorListingId,
        userName: r.userName,
        text: r.comment,
        rating: Number(r.rating),
        date: r.createdAt,
        verifiedBooking: r.verifiedBooking,
        isVerified: true,
      })),
    ]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 25);

    const avgRating =
      reviews.length > 0
        ? Number((reviews.reduce((sum, r) => sum + Number(r.rating), 0) / reviews.length).toFixed(2))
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
      hotels: hotels.map((h) => formatMarketplaceHotel(h)),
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
  slotStart:z.string().regex(SLOT_TIME).optional(),
  expectedVersion:z.string().max(128).optional(),
  sourceItemId:z.string().min(1).max(120).optional(),
  sourceItemType:z.enum(['PACKAGE','HOTEL','LISTING','CAB']).optional(),
  roomCategory:z.string().max(120).optional(),
  pickup:z.string().trim().min(1).max(240).optional(),
  drop:z.string().trim().min(1).max(240).optional(),
  time:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  checkIn:z.string().optional(),
  checkOut:z.string().optional(),
  rooms:z.number().int().min(1).max(20).optional(),
  customerName: z.string().min(2).max(120),
  phone: z.string().min(6).max(32).refine(v=>/^\+?\d{6,15}$/.test(v.replace(/[\s().-]/g,''))),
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

    const dates = travelDates(data.checkIn,data.checkOut);
    if (!dates || (!!data.sourceItemId !== !!data.sourceItemType) || (data.checkIn && data.rooms && !data.checkOut)) {
      return res.status(400).json({error:'Check your dates. Stays must be between 1 and 60 nights.'});
    }
    let organizationId = req.storefrontTenantId || DEFAULT_TENANT_ID;
    const { sourceItemType:type,sourceItemId:id } = data;
    let requested: RequestedService | null = null;
    if (type && id) {
      const where = {...buildPublicVisibilityWhere(req),id};
      const source = type === 'HOTEL' ? await prisma.hotel.findFirst({where:{...where,moderationStatus:'VERIFIED'},select:{organizationId:true}})
        : type === 'PACKAGE' ? await prisma.package.findFirst({where:{...where,moderationStatus:'VERIFIED'},select:{organizationId:true}})
        : type === 'CAB' ? await prisma.cab.findFirst({where:{...where,verificationStatus:'APPROVED'},select:{organizationId:true,capacity:true}})
        : await prisma.vendorListing.findFirst({where:{...where,verificationStatus:'VERIFIED'},select:{organizationId:true,blackoutDates:true,category:true,inventoryCount:true}});
      if (!source) return res.status(404).json({error:'This listing is no longer available.'});
      organizationId = source.organizationId || organizationId;
      const party = (data.adultsCount ?? 2) + (data.childrenCount ?? 0);
      const stay = type === 'HOTEL' || ('category' in source && ['HOTEL','HOMESTAY'].includes(String(source.category)));
      const qty = stay ? data.rooms || 1 : type === 'CAB' ? 1 : party;
      requested = {type,id,quantity:qty,roomCategory:stay ? data.roomCategory : undefined,slotStart:data.slotStart,
        ...(type === 'CAB' ? {pickup:data.pickup,drop:data.drop} : {}),time:data.time};
      if (type === 'HOTEL' && (!data.checkIn || !data.checkOut)) {
        return res.status(400).json({ error: 'Choose check-in and check-out dates for this property.' });
      }
      if (stay && data.checkIn && !data.checkOut) return res.status(400).json({error:'Choose a check-out date.'});
      if (data.slotStart && (!dates.length || type!=='LISTING')) return res.status(400).json({error:'Select a dated activity.'});
      const inventory = dates.length ? (await inspectInventory(prisma,{entityType:type,itemId:id,quantityHeld:qty,
        partySize:party,roomCategory:data.roomCategory,slotStart:data.slotStart,storefrontId:organizationId,
        expectedVersion:data.expectedVersion,startDate:data.checkIn,endDate:data.checkOut})).view : null;
      if (inventory?.stale || (inventory && inventory.availableUnits!==null && !inventory.canHold) ||
          ('capacity' in source && Number(source.capacity) < party) ||
          (stay && 'inventoryCount' in source && Number(source.inventoryCount) > 0 && Number(source.inventoryCount) < qty)) {
        return res.status(409).json(conflictBody('Unavailable for this selection. Change your dates or group size.',
          {availableUnits:inventory?.availableUnits ?? null,stale:inventory?.stale ?? false}));
      }
    } else if (data.targetOperatorSlug) {
      const targetOrg = await prisma.organization.findFirst({
        where: { slug: data.targetOperatorSlug.toLowerCase(), status: 'ACTIVE' },
        select: { id: true },
      });
      if (!targetOrg || (req.storefrontTenantId && targetOrg.id !== req.storefrontTenantId)) return res.status(404).json({error:'This operator is no longer available.'});
      organizationId = targetOrg.id;
    }
    const notes = [id && `${type}:${id}`,data.slotStart && `Slot: ${data.slotStart} IST`,data.checkIn && `Travel dates (Asia/Kolkata): ${data.checkIn}${data.checkOut ? ` to ${data.checkOut}` : ''}`,
      data.rooms && `Rooms: ${data.rooms}${data.roomCategory ? ` · ${data.roomCategory}` : ''}`, data.notes].filter(Boolean).join('\n') || null;

    // Two-hour duplicate guard per organization + phone + destination
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const recentDuplicate = await prisma.inquiry.findFirst({
      where: {
        organizationId,
        destination: data.destination,
        createdAt: { gte: twoHoursAgo },
        phone: normalizedPhone,
        userId:req.user?.id || null,
        ...(id || data.checkIn ? {notes,adultsCount:data.adultsCount ?? 2,childrenCount:data.childrenCount ?? 0} : {}),
      },
      orderBy: { createdAt: 'desc' },
    });

    if (recentDuplicate) {
      return res.status(200).json({
        deduplicated: true,
        inquiry: req.user ? {id:recentDuplicate.id,leadId:recentDuplicate.leadId} : {},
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
        email: req.user?.email || data.email || `${normalizedPhone}@guest.kashmircurators.local`,
        phone: normalizedPhone,
        destination: data.destination,
        duration: data.checkOut ? `${dates.length} nights` : data.duration || 'Flexible',
        travelStartDate: dates[0] || null,
        travelEndDate: data.checkOut ? new Date(data.checkOut) : null,
        nightsCount: data.checkOut ? dates.length : null,
        intentQuery: requested ? JSON.stringify(requested) : null,
        arrivalCity: requested?.pickup || null,
        travelers: `${adults} Adults${children > 0 ? `, ${children} Children` : ''}`,
        adultsCount: adults,
        childrenCount: children,
        budget: data.budget || 'Flexible',
        budgetRange: data.budget || null,
        accommodation: data.accommodation || 'Flexible',
        notes,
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
      inquiry: {id:inquiry.id,leadId:inquiry.leadId},
    });
  } catch (error: any) {
    if (error instanceof InventoryForbiddenError) return res.status(404).json({error:'Offer unavailable.'});
    if (error instanceof InventoryConflictError) return res.status(409).json(inventoryConflict(error));
    console.error('[Marketplace:QuoteRequest] Failed:', error?.message || error);
    return res.status(500).json({ error: 'Failed to submit trip quotation request' });
  }
};

export const getMyTripQuoteRequests = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const orFilters: any[] = [{ userId: req.user.id }];
    if (req.user?.email) {
      orFilters.push({ userId:null,email: { equals: String(req.user.email), mode: 'insensitive' } });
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

    const reviewIds = await paymentReviewIds(prisma, inquiries.map((inq: any) => inq.id));
    const sanitized = inquiries.map((inq: any) => ({
      id:inq.id,sourceCta:inq.sourceCta,leadId:inq.leadId,customerName:inq.customerName,destination:inq.destination,
      duration:inq.duration,travelers:inq.travelers,budget:inq.budget,leadStage:inq.leadStage,
      status:inq.status,createdAt:inq.createdAt,
      paymentUnderReview: reviewIds.has(inq.id) && !['LOST', 'CANCELLED'].includes(inq.leadStage),
      quotes: (inq.quotes || []).map((q: any) => ({
        id:q.id,inquiryId:q.inquiryId,organizationId:q.organizationId,title:q.title,summary:q.summary,
        currency:q.currency,inclusionsJson:q.inclusionsJson,cancellationPolicy:q.cancellationPolicy,
        validUntil:q.validUntil,status:q.status,
        priceInr: Number(q.priceInr || 0),
        organization: toPublicOrganization(q.organization),
      })),
    }));

    res.setHeader('Cache-Control', 'private, no-store');
    return res.json({ requests: sanitized });
  } catch (error: any) {
    return res.status(500).json({ error: error?.message || 'Failed to load trip requests' });
  }
};

const submitOperatorQuoteSchema = z.object({
  title: z.string().min(3).max(160),
  summary: z.string().max(1500).optional(),
  priceInr: z.number().positive().max(10_000_000).refine(price => Number(price.toFixed(2)) === price, 'Use whole paise'),
  inclusions: z.array(z.string().max(160)).max(20).optional(),
  cancellationPolicy: z.string().max(500).optional(),
  validUntil: z.string().refine(value => Date.parse(value) > Date.now(), 'Use a future expiration date').optional(),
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

    if (['CONFIRMED','PAYMENT_RECEIVED','PAYMENT_PENDING','LOST','COMPLETED','CANCELLED'].includes(inquiry.leadStage) ||
        (inquiry.sourceCta === 'TRIP_REQUEST_WIZARD' &&
          (await hasAcceptedQuote(prisma, inquiry.id) || await hasPaymentReview(prisma, inquiry.id)))) {
      return res.status(409).json({error:'This trip is no longer accepting quotes.'});
    }
    const quote = await prisma.$transaction(async tx => {
      const claimed = await tx.inquiry.updateMany({
        where:{id:inquiry.id,leadStage:inquiry.leadStage,updatedAt:inquiry.updatedAt},
        data:{leadStage:'QUOTE_SENT',status:'Ready for Review'},
      });
      if (!claimed.count) return null;
      return tx.inquiryQuote.create({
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
    });
    if (!quote) return res.status(409).json({error:'This trip has changed. Refresh before quoting.'});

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
      !inq.userId && inq.email &&
      req.user?.email &&
      String(inq.email).toLowerCase() === String(req.user.email).toLowerCase();

    if (!ownsByUser && !ownsByEmail && !isPlatformPrivilegedUser(req.user)) {
      return res.status(403).json({ error: 'Forbidden: Only the trip owner can accept a quotation' });
    }

    if (quote.validUntil && new Date(quote.validUntil) <= new Date()) return res.status(409).json({error:'This quotation has expired.'});
    if (['CONFIRMED','PAYMENT_RECEIVED','PAYMENT_PENDING','LOST','COMPLETED','CANCELLED'].includes(inq.leadStage)) return res.status(409).json({error:'This trip is no longer accepting quotes.'});
    if (quote.status !== 'SUBMITTED' || !(Number(quote.priceInr)>0) || quote.currency !== 'INR') {
      return res.status(400).json({ error: `Quotation cannot be accepted from state ${quote.status}` });
    }
    if (inq.sourceCta === 'TRIP_REQUEST_WIZARD' &&
        (await hasAcceptedQuote(prisma, inq.id) || await hasPaymentReview(prisma, inq.id))) {
      return res.status(409).json({error:'This trip already has an accepted quote or a payment under review.'});
    }
    if (inq.sourceCta === 'TRIP_REQUEST_WIZARD' && !await canFulfilRequest({...inq,organizationId:quote.organizationId})) {
      return res.status(409).json(conflictBody('Please request new dates or availability from your operator.'));
    }

    const updatedQuote = await prisma.$transaction(async (tx: any) => {
      // Only the first concurrent acceptance can move the inquiry to checkout.
      const claimed = await tx.inquiry.updateMany({
        where:{id:inq.id,leadStage:inq.leadStage,userId:inq.userId,organizationId:inq.organizationId,updatedAt:inq.updatedAt},
        data:{
          ...(ownsByEmail ? {userId:req.user.id} : {}),
          organizationId:quote.organizationId,netPrice:Number(quote.priceInr),
          leadStage:'PAYMENT_PENDING',status:'Ready for Review',
        },
      });
      if (claimed.count !== 1) return null;
      await tx.inquiryQuote.updateMany({
        where: { inquiryId: inq.id, id: { not: quote.id }, status: { in: ['SUBMITTED', 'ACCEPTED'] } },
        data: { status: 'DECLINED' },
      });
      const accepted = await tx.inquiryQuote.update({
        where: { id: quote.id },
        data: { status: 'ACCEPTED', acceptedAt: new Date() },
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

    if (!updatedQuote) return res.status(409).json({error:'This trip has changed. Refresh your proposals.'});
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

/**
 * GET /api/marketplace/suggest?q=&tab=
 * Debounced public autocomplete suggestions (destinations, verified properties, packages, experiences).
 */
export const suggestMarketplaceCatalog = async (req: any, res: Response) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const visWhere = buildPublicVisibilityWhere(req);
    const tab = String(req.query.tab || 'all').toLowerCase();

    const destMatches = CORE_DESTINATIONS.filter((d) => !q || d.toLowerCase().includes(q)).map((d) => ({
      type: 'destination' as const,
      label: d,
      sublabel: 'Kashmir',
      value: d,
    }));

    if (q.length < 2 || tab === 'transport') {
      return res.json({ suggestions: destMatches.slice(0, 6) });
    }

    const [hotels, packages, listings] = await Promise.all([
      prisma.hotel.findMany({
        where: {
          ...visWhere,
          moderationStatus: 'VERIFIED',
          OR: [{ name: { contains: q, mode: 'insensitive' } }, { location: { contains: q, mode: 'insensitive' } }],
        },
        select: { id: true, name: true, location: true },
        take: 4,
      }),
      prisma.package.findMany({
        where: {
          ...visWhere,
          moderationStatus: 'VERIFIED',
          OR: [{ name: { contains: q, mode: 'insensitive' } }, { destination: { contains: q, mode: 'insensitive' } }],
        },
        select: { id: true, name: true, destination: true },
        take: 4,
      }),
      prisma.vendorListing.findMany({
        where: {
          ...visWhere,
          verificationStatus: 'VERIFIED',
          OR: [{ title: { contains: q, mode: 'insensitive' } }, { location: { contains: q, mode: 'insensitive' } }],
        },
        select: { id: true, title: true, location: true, category: true, vendorId:true },
        take: 4,
      }),
    ]);

    const vendors = tab === 'houseboats' ? await houseboatVendors(listings) : new Set<string>();
    const suggestions = [
      ...destMatches,
      ...hotels.filter(h => tab === 'all' || tab === 'stays' || (tab === 'houseboats' && isHouseboatName(h.name))).map((h) => ({ type: 'stay' as const, label: h.name, sublabel: h.location, value: h.name, href: `/hotels?highlight=${encodeURIComponent(h.id)}` })),
      ...packages.filter(p => tab === 'all' || tab === 'packages' || (tab === 'adventures' && ADVENTURE_KEYWORDS.test(p.name))).map((pkg) => ({ type: 'package' as const, label: pkg.name, sublabel: pkg.destination, value: pkg.name, href: `/packages/${encodeURIComponent(pkg.id)}` })),
      ...listings.filter(l => {
        if (tab === 'all') return true;
        if (tab === 'dining') return l.category === 'RESTAURANT';
        if (['HOTEL','HOMESTAY'].includes(l.category)) return tab === 'stays' || (tab === 'houseboats' && (vendors.has(l.vendorId) || isHouseboatName(l.title)));
        return ['ACTIVITY','GUIDE'].includes(l.category) && (tab === 'experiences' || (tab === 'adventures' && ADVENTURE_KEYWORDS.test(l.title)));
      }).map((l) => ({ type: 'listing' as const, label: l.title, sublabel: `${l.category} · ${l.location}`, value: l.title, href: `/experiences?category=${encodeURIComponent(l.category)}&listing=${encodeURIComponent(l.id)}` })),
    ].slice(0, 10);

    return res.json({ suggestions });
  } catch (error: any) {
    console.error('[Marketplace:Suggest] Failed:', error?.message || error);
    return res.json({ suggestions: [] });
  }
};

/**
 * GET /api/marketplace/contacts?orgIds=id1,id2
 * STRICTLY AUTHENTICATED, NEVER CACHED.
 * Reveals direct business contact details of verified partners ONLY to signed-in travelers.
 * Strips all bank, payout, secret, and commission metadata.
 */
export const getAuthenticatedPartnerContacts = async (req: any, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    const rawIds = String(req.query.orgIds || '').trim();
    const orgIds = Array.from(
      new Set(
        rawIds
          .split(',')
          .map((id) => id.trim())
          .filter(Boolean)
      )
    ).slice(0, 40);

    if (orgIds.length === 0) {
      return res.json({ contacts: {} });
    }

    const orgs = await prisma.organization.findMany({
      where: {
        id: { in: orgIds },
        status: 'ACTIVE',
        isMarketplaceVerified: true,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        type: true,
        city: true,
        isMarketplaceVerified: true,
        settings: true,
      },
    });

    const contacts: Record<string, PartnerContactCard> = {};
    for (const org of orgs) {
      const b = safeParseBranding(org.settings, true);
      const phone = b?.supportPhone || null;
      const email = b?.supportEmail || null;
      const whatsapp = b?.whatsapp || phone || null;
      contacts[org.id] = {
        orgId: org.id,
        name: b?.agencyName || org.name,
        slug: org.slug,
        type: org.type,
        city: org.city || 'Srinagar',
        phone,
        email,
        whatsapp,
        licenseNumber: b?.licenseNumber || null,
        operatingSince: b?.operatingSince || null,
        cancellationSummary: b?.cancellationSummary || null,
        isMarketplaceVerified: Boolean(org.isMarketplaceVerified),
        source: phone || email || whatsapp ? 'PARTNER_DIRECT' : 'CONCIERGE_DESK',
      };
    }

    return res.json({ contacts });
  } catch (error: any) {
    console.error('[Marketplace:Contacts] Failed:', error?.message || error);
    return res.status(500).json({ error: 'Failed to retrieve verified partner contacts' });
  }
};

const revalidateOfferSchema = z.object({
  expectedVersion:z.string().regex(/^[a-f0-9]{64}$/).optional(),
  partySize:z.number().int().positive().max(10000).optional(),
  slotStart:z.string().regex(SLOT_TIME).optional(),
  checkIn:z.string().optional(),
  checkOut:z.string().optional(),
  roomCategory:z.string().trim().min(1).max(120).regex(/[a-z0-9]/i).optional(),
  offerId: z.string().min(3).max(160),
  sourceItemType: z.enum(['HOTEL', 'LISTING', 'PACKAGE', 'CAB']),
  sourceItemId: z.string().min(1).max(120),
  quantity: z.number().int().min(1).max(20).optional().default(1),
});

/**
 * POST /api/marketplace/offers/revalidate
 * Authoritative, uncached pre-checkout check against live PostgreSQL inventory & allotments.
 */
export const revalidateMarketplaceOffer = async (_req: any, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'no-store, max-age=0');
    const parsed = revalidateOfferSchema.safeParse(_req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid offer revalidation payload', details: parsed.error.flatten() });
    }
    const { offerId, sourceItemType, sourceItemId, quantity } = parsed.data;
    const dates = travelDates(parsed.data.checkIn,parsed.data.checkOut);
    if (!dates || (sourceItemType === 'HOTEL' && dates.length && !parsed.data.checkOut) || offerId !== `${sourceItemType}:${sourceItemId}`) {
      return res.status(400).json({valid:false,error:'Invalid selection or travel dates.'});
    }
    const visibility = buildPublicVisibilityWhere(_req);
    if (dates.length) {
      const {checkIn,checkOut,roomCategory,slotStart,partySize,expectedVersion} = parsed.data;
      if (slotStart && (sourceItemType!=='LISTING' || dates.length!==1)) {
        return res.status(400).json({valid:false,error:'Choose a single dated activity.'});
      }
      const {view,source} = await prisma.$transaction(tx=>inspectInventory(tx,{
        entityType:sourceItemType,itemId:sourceItemId,quantityHeld:quantity,
        startDate:checkIn,endDate:checkOut,roomCategory,slotStart,partySize,expectedVersion,storefrontId:visibility.organizationId}),
        {isolationLevel:'RepeatableRead'});
      if (visibility.organizationId && source.organizationId!==visibility.organizationId) return res.status(404).json({valid:false});
      if ('vendorId' in source && ['HOTEL','HOMESTAY'].includes(source.category) && !checkOut) {
        return res.status(400).json({valid:false,error:'Choose a check-out date.'});
      }
      if (view.stale) return res.status(409).json({...view,offerId,valid:false,
        ...conflictBody('This selection has changed. Review the new availability and price.',{stale:true})});
      return res.json({...view,offerId,valid:view.canHold,
        priceInr:view.price.days[0].unitPaise/100,taxRatePct:'taxRatePct' in source ? Number(source.taxRatePct ?? 0) : 0,
        cancellationPolicy:'cancellationPolicy' in source ? source.cancellationPolicy : null});
    }
    if (parsed.data.slotStart || parsed.data.expectedVersion) return res.status(400).json({valid:false,error:'Choose service dates.'});
    const undated = {checkedAt:new Date().toISOString(),lastVerifiedAt:null,canHold:false,availabilityStatus:'ON_REQUEST'};

    if (sourceItemType === 'HOTEL') {
      const hotel = await prisma.hotel.findFirst({
        where: { id: sourceItemId, ...visibility, moderationStatus: 'VERIFIED' },
        select: { id: true, name: true, pricePerNight: true, taxRatePct: true, cancellationPolicy: true },
      });
      if (!hotel) return res.status(404).json({ valid: false, error: 'Property offer is no longer active' });

      return res.json({
        valid: true,
        offerId,
        priceInr: Number(hotel.pricePerNight),
        taxRatePct: Number(hotel.taxRatePct ?? 0),
        cancellationPolicy: hotel.cancellationPolicy || null,
        availableUnits: null,
        bookingEligibility: 'REQUEST_TO_BOOK',
        ...undated,
      });
    }

    if (sourceItemType === 'PACKAGE') {
      const pkg = await prisma.package.findFirst({
        where: { id: sourceItemId, ...visibility, moderationStatus: 'VERIFIED' },
        select: { id: true, price: true, taxRatePct: true, cancellationPolicy: true },
      });
      if (!pkg) return res.status(404).json({ valid: false, error: 'Package offer is no longer active' });
      return res.json({
        valid: true,
        offerId,
        priceInr: Number(pkg.price),
        taxRatePct: Number(pkg.taxRatePct ?? 0),
        cancellationPolicy: pkg.cancellationPolicy || null,
        availableUnits: null,
        bookingEligibility: 'REQUEST_TO_BOOK',
        ...undated,
      });
    }

    if (sourceItemType === 'CAB') {
      const cab = await prisma.cab.findFirst({
        where: { id: sourceItemId, ...visibility, verificationStatus: 'APPROVED' },
        select: { id: true, basePrice: true, capacity: true },
      });
      if (!cab) return res.status(404).json({ valid: false, error: 'Vehicle offer is no longer active' });
      return res.json({
        valid: quantity===1 && (parsed.data.partySize ?? 1)<=cab.capacity,
        offerId,
        priceInr: Number(cab.basePrice),
        taxRatePct: 0,
        cancellationPolicy: null,
        availableUnits: null,
        bookingEligibility: 'REQUEST_TO_BOOK',
        ...undated,
      });
    }

    const listing = await prisma.vendorListing.findFirst({
      where: { id: sourceItemId, ...visibility, verificationStatus: 'VERIFIED' },
      select: { id: true, basePrice: true, inventoryCount: true, blackoutDates:true,category:true },
    });
    if (!listing) return res.status(404).json({ valid: false, error: 'Listing offer is no longer active' });
    const inv = Number(listing.inventoryCount ?? 0);
    return res.json({
      valid: !['HOTEL','HOMESTAY'].includes(listing.category) || inv <= 0 || inv >= quantity,
      offerId,
      priceInr: Number(listing.basePrice),
      taxRatePct: 0,
      cancellationPolicy: null,
      availableUnits: null,
      bookingEligibility: 'REQUEST_TO_BOOK',
      ...undated,
    });
  } catch (error: any) {
    if (error instanceof InventoryForbiddenError) return res.status(404).json({valid:false,error:'Offer unavailable.'});
    if (error instanceof InventoryConflictError) return res.status(409).json({
      ...inventoryConflict(error),valid:false,canHold:false,availableUnits:0,lastVerifiedAt:null,checkedAt:new Date().toISOString()});
    console.error('[Marketplace:Revalidate] Failed:', error?.message || error);
    return res.status(500).json({ valid: false, error: 'Unable to revalidate offer right now' });
  }
};
