export type CommerceCategory =
  | 'packages'
  | 'stays'
  | 'experiences'
  | 'adventures'
  | 'transport'
  | 'dining';

export type BookingEligibility =
  | 'INSTANT_BOOK'
  | 'REQUEST_TO_BOOK'
  | 'PARTNER_OFFER'
  | 'ASSISTED';

export type OfferProviderType =
  | 'HOSPITALITY_CRS'
  | 'B2B_AGENT'
  | 'LOCAL_OPERATOR'
  | 'CHAUFFEUR_FLEET'
  | 'EXTERNAL_AFFILIATE';

export interface PublicSupplierOffer {
  offerId: string;
  providerType: OfferProviderType;
  sourceItemType: 'HOTEL' | 'LISTING' | 'PACKAGE' | 'CAB';
  sourceItemId: string;
  supplierName: string;
  supplierSlug: string | null;
  organizationId: string | null;
  verifiedSupplier: boolean;
  ratePlanLabel: string;
  priceInr: number;
  originalPriceInr: number;
  priceUnitLabel: string;
  taxRatePct: number;
  cancellationPolicy: string | null;
  availableUnits: number | null;
  availabilityStatus: 'AVAILABLE' | 'LIMITED' | 'ON_REQUEST' | 'SOLD_OUT';
  availabilityUpdatedAt: string;
  lastVerifiedAt: string | null;
  bookingEligibility: BookingEligibility;
  externalUrl: string | null;
  detailHref: string;
}

export interface PartnerContactCard {
  orgId: string;
  name: string;
  slug: string;
  type: string;
  city: string;
  phone: string | null;
  email: string | null;
  whatsapp: string | null;
  licenseNumber: string | null;
  operatingSince: string | null;
  cancellationSummary: string | null;
  isMarketplaceVerified: boolean;
  source: 'PARTNER_DIRECT' | 'CONCIERGE_DESK';
}

export interface CustomAffiliatedCard {
  id: string;
  slug: string;
  title: string;
  subtitle: string | null;
  badge: string;
  category: string;
  destination: string;
  imageUrl: string | null;
  priceInr: number | null;
  priceUnitLabel: string;
  ctaLabel: string;
  ctaHref: string;
  externalUrl: string | null;
  organizationId: string | null;
  operatorSlug: string | null;
  operatorName: string | null;
  verified: boolean;
}

export interface ExternalAffiliateSearchQuery {
  tab: string;
  destination?: string;
  search?: string;
  checkIn?: string;
  checkOut?: string;
  adults?: number;
  children?: number;
  rooms?: number;
}

export interface InventoryProviderAdapter {
  readonly id: string;
  readonly providerType: OfferProviderType;
  isConfigured(): boolean;
  supports(category: CommerceCategory): boolean;
  searchExternalOffers(query: ExternalAffiliateSearchQuery): Promise<PublicSupplierOffer[]>;
}

/**
 * Disabled-by-default affiliate adapter boundary.
 * Zero fabricated offers are returned unless an authorized provider integration
 * and its credentials are explicitly configured in server environment variables.
 */
export const unconfiguredAffiliateAdapter: InventoryProviderAdapter = {
  id: 'external-affiliate-boundary',
  providerType: 'EXTERNAL_AFFILIATE',
  isConfigured: () => Boolean(process.env.AFFILIATE_PROVIDER_ENABLED === 'true' && process.env.AFFILIATE_API_KEY),
  supports: (category) => category === 'stays' || category === 'experiences' || category === 'adventures',
  async searchExternalOffers() {
    if (!this.isConfigured()) return [];
    return [];
  },
};

export function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
}
