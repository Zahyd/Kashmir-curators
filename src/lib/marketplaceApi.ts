import { API_BASE_URL } from '@/lib/api';
import { getPrimaryAuthToken, getTeamAuthToken } from '@/lib/authSession';

export type MarketplaceItemType = 'PACKAGE' | 'HOTEL' | 'CAB' | 'LISTING';
export type MarketplaceTab =
  | 'all'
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

export interface PublicSupplierOffer {
  offerId: string;
  providerType: 'HOSPITALITY_CRS' | 'B2B_AGENT' | 'LOCAL_OPERATOR' | 'CHAUFFEUR_FLEET' | 'EXTERNAL_AFFILIATE';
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

export interface DestinationGuideSummary {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  author: string;
  imageUrl: string | null;
  publishedAt: string;
}

export interface MarketplaceSuggestion {
  type: 'destination' | 'stay' | 'package' | 'listing';
  label: string;
  sublabel: string;
  value: string;
  href?: string;
}

export interface MarketplaceOrganization {
  id: string;
  name: string;
  slug: string;
  type: string;
  city?: string | null;
  logo?: string | null;
  isMarketplaceVerified: boolean;
  domain?: string | null;
  domainVerified?: boolean;
  hasDirectContact?: boolean;
  branding?: {
    agencyName?: string | null;
    tagline?: string | null;
    primaryColor?: string | null;
    supportPhone?: string | null;
    supportEmail?: string | null;
    hasDirectContact?: boolean;
    logoUrl?: string | null;
    licenseNumber?: string | null;
    operatingSince?: string | null;
    cancellationSummary?: string | null;
  } | null;
}

export interface MarketplaceProduct {
  id: string;
  canonicalEntityId?: string;
  itemType: MarketplaceItemType;
  listingCategory?: string;
  title: string;
  category: string;
  destination: string;
  durationLabel: string;
  bestSeason?: string;
  difficulty?: string;
  image: string;
  images: string[];
  priceInr: number;
  originalPriceInr: number;
  priceUnitLabel: string;
  taxRatePct: number;
  rating: number | null;
  reviewCount: number;
  isNewListing: boolean;
  highlights: string[];
  inclusions: string[];
  cancellationPolicy: string | null;
  verifiedOperator: boolean;
  bookingEligibility?: BookingEligibility;
  availabilityStatus?: 'AVAILABLE' | 'LIMITED' | 'ON_REQUEST' | 'SOLD_OUT';
  availableUnits?: number | null;
  availabilityUpdatedAt?: string;
  offerCount?: number;
  offers?: PublicSupplierOffer[];
  organization: MarketplaceOrganization | null;
  detailHref: string;
  isFeatured: boolean;
}

export interface MarketplaceCategoryTile {
  slug: string;
  label: string;
  tab: MarketplaceTab;
  queryValue: string;
}

export interface HomepageCollectionItem {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  sectionType:
    | 'FEATURED_PRODUCTS'
    | 'SEASONAL_BANNER'
    | 'DESTINATION_GRID'
    | 'CATEGORY_CONFIG'
    | 'STAYS_SHOWCASE'
    | 'EXPERIENCES_CAROUSEL'
    | 'OPERATORS_SHOWCASE';
  visibilityRule: 'ALL' | 'LOGGED_IN' | 'GUEST';
  configJson: Record<string, unknown>;
  sortOrder: number;
  isActive: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface SeasonalCampaignSummary {
  id: string;
  name: string;
  slug: string;
  season: string;
  description: string;
  bannerImage?: string | null;
  isActive: boolean;
}

export interface MarketplaceDestinationSummary {
  name: string;
  slug: string;
  listingCount: number;
  startingPriceInr: number | null;
}

export interface MarketplaceOperatorSummary extends MarketplaceOrganization {
  startingPackagePriceInr?: number | null;
  counts: {
    packages: number;
    hotels: number;
    experiences: number;
    total: number;
  };
}

export interface MarketplaceHomeResponse {
  reviews?: { id:string; packageId:string; userName:string; text:string; rating:number; date:string }[];
  categories: MarketplaceCategoryTile[];
  collections: HomepageCollectionItem[];
  trendingPackages: MarketplaceProduct[];
  stays: MarketplaceProduct[];
  houseboats?: MarketplaceProduct[];
  experiences: MarketplaceProduct[];
  adventures?: MarketplaceProduct[];
  dining?: MarketplaceProduct[];
  transport: MarketplaceProduct[];
  agents?: MarketplaceOperatorSummary[];
  affiliatedCustomCards?: CustomAffiliatedCard[];
  guides?: DestinationGuideSummary[];
  seasonalCampaigns: SeasonalCampaignSummary[];
  destinations: MarketplaceDestinationSummary[];
  operators: MarketplaceOperatorSummary[];
  advisories: Array<{
    id: string;
    location: string;
    status: string;
    severity: string;
    message: string;
    lastUpdated?: string;
  }>;
  stats: {
    packagesCount: number;
    hotelsCount: number;
    listingsCount: number;
    verifiedOperatorsCount: number;
  };
  syncedAt: string;
}

export interface MarketplaceCatalogParams {
  listingId?: string;
  tab?: MarketplaceTab;
  category?: string;
  destination?: string;
  search?: string;
  minPrice?: number;
  maxPrice?: number;
  duration?: string;
  difficulty?: string;
  pickup?: string;
  drop?: string;
  checkIn?: string;
  checkOut?: string;
  rooms?: number;
  adults?: number;
  children?: number;
  scheduleTime?: string;
  diningTime?: string;
  verifiedOnly?: boolean;
  operatorSlug?: string;
  sort?: 'recommended' | 'price_asc' | 'price_desc' | 'rating';
  page?: number;
  limit?: number;
}

export interface MarketplaceCatalogResponse {
  items: MarketplaceProduct[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  facets: {
    destinations: string[];
    categories: MarketplaceCategoryTile[];
    styles?: string[];
  };
}

export interface OperatorStorefrontResponse {
  operator: MarketplaceOrganization & {
    state?: string;
    createdAt?: string;
    rating: number | null;
    reviewCount: number;
  };
  packages: MarketplaceProduct[];
  hotels: MarketplaceProduct[];
  cabs: MarketplaceProduct[];
  experiences: MarketplaceProduct[];
  reviews: Array<{
    id: string;
    userName: string;
    rating: number;
    text: string;
    date: string;
    tripType?: string | null;
    isVerified: boolean;
  }>;
}

export interface WishlistRecord {
  id?: string;
  itemType: MarketplaceItemType;
  itemId: string;
  organizationId?: string | null;
  titleSnapshot?: string | null;
  priceSnapshot?: number | null;
  imageSnapshot?: string | null;
  createdAt?: string;
}

export interface MarketplaceInquiryQuote {
  id: string;
  inquiryId: string;
  organizationId: string;
  title: string;
  summary?: string | null;
  priceInr: number;
  currency: string;
  inclusionsJson?: string[];
  cancellationPolicy?: string | null;
  validUntil?: string | null;
  status: string;
  organization?: MarketplaceOrganization | null;
}

export interface TravelerTripRequest {
  id: string;
  paymentUnderReview?: boolean;
  sourceCta?: string | null;
  leadId?: string | null;
  customerName: string;
  destination: string;
  duration: string;
  travelers: string;
  budget: string;
  leadStage: string;
  status: string;
  createdAt: string;
  quotes: MarketplaceInquiryQuote[];
}

function buildAuthHeaders(useAdminFallback = false): HeadersInit {
  const token = getPrimaryAuthToken() || (useAdminFallback ? getTeamAuthToken() : null);
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

export async function fetchMarketplaceHome(): Promise<MarketplaceHomeResponse> {
  const res = await fetch(`${API_BASE_URL}/marketplace/home`, {
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Marketplace home request failed (${res.status})`);
  }
  return (await res.json()) as MarketplaceHomeResponse;
}

export async function fetchMarketplaceCatalog(
  params: MarketplaceCatalogParams
): Promise<MarketplaceCatalogResponse> {
  const qs = new URLSearchParams();
  if (params.tab) qs.set('tab', params.tab);
  if (params.listingId) qs.set('listingId',params.listingId);
  if (params.category) qs.set('category', params.category);
  if (params.destination) qs.set('destination', params.destination);
  if (params.search) qs.set('search', params.search);
  if (params.minPrice !== undefined) qs.set('minPrice', String(params.minPrice));
  if (params.maxPrice !== undefined) qs.set('maxPrice', String(params.maxPrice));
  if (params.duration) qs.set('duration', params.duration);
  if (params.difficulty) qs.set('difficulty', params.difficulty);
  if (params.pickup) qs.set('pickup', params.pickup);
  if (params.drop) qs.set('drop', params.drop);
  if (params.checkIn) qs.set('checkIn', params.checkIn);
  if (params.checkOut) qs.set('checkOut', params.checkOut);
  if (params.rooms) qs.set('rooms', String(params.rooms));
  if (params.adults) qs.set('adults', String(params.adults));
  if (params.children) qs.set('children', String(params.children));
  if (params.scheduleTime) qs.set('scheduleTime', params.scheduleTime);
  if (params.diningTime) qs.set('diningTime', params.diningTime);
  if (params.verifiedOnly) qs.set('verifiedOnly', 'true');
  if (params.operatorSlug) qs.set('operatorSlug', params.operatorSlug);
  if (params.sort) qs.set('sort', params.sort);
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));

  const res = await fetch(`${API_BASE_URL}/marketplace/catalog?${qs.toString()}`, {
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Marketplace search failed (${res.status})`);
  }
  return (await res.json()) as MarketplaceCatalogResponse;
}

export async function fetchMarketplaceSuggestions(
  query: string,
  tab: MarketplaceTab | 'houseboats',
  signal?: AbortSignal
): Promise<MarketplaceSuggestion[]> {
  const qs = new URLSearchParams({ q: query, tab });
  const res = await fetch(`${API_BASE_URL}/marketplace/suggest?${qs.toString()}`, {
    headers: buildAuthHeaders(),
    signal,
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { suggestions?: MarketplaceSuggestion[] };
  return data.suggestions || [];
}

/** Authenticated-only: returns direct partner contact details stripped of private bank/commission data */
export async function fetchAuthenticatedPartnerContacts(
  orgIds: string[]
): Promise<Record<string, PartnerContactCard>> {
  if (!orgIds.length) return {};
  const qs = new URLSearchParams({ orgIds: Array.from(new Set(orgIds)).slice(0, 40).join(',') });
  const res = await fetch(`${API_BASE_URL}/marketplace/contacts?${qs.toString()}`, {
    headers: buildAuthHeaders(),
    cache: 'no-store',
  });
  if (!res.ok) return {};
  const data = (await res.json()) as { contacts?: Record<string, PartnerContactCard> };
  return data.contacts || {};
}

export class MarketplaceRevalidateError extends Error {
  status: number;
  code?: string;
  stale?: boolean;

  constructor(message: string, status: number, code?: string, stale?: boolean) {
    super(message);
    this.name = 'MarketplaceRevalidateError';
    this.status = status;
    this.code = code;
    this.stale = stale;
  }
}

export async function revalidateMarketplaceOfferApi(payload: {
  offerId: string;
  sourceItemType: 'HOTEL' | 'LISTING' | 'PACKAGE' | 'CAB';
  sourceItemId: string;
  quantity?: number;
  roomCategory?: string;
  slotStart?: string;
  partySize?: number;
  expectedVersion?: string;
  checkIn?: string;
  checkOut?: string;
}) {
  const res = await fetch(`${API_BASE_URL}/marketplace/offers/revalidate`, {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: JSON.stringify(payload),
    cache: 'no-store',
  });
  const data = await res.json();
  if (!res.ok) {
    throw new MarketplaceRevalidateError(
      data?.error || 'Offer is no longer available',
      res.status,
      typeof data?.code === 'string' ? data.code : undefined,
      Boolean(data?.stale || data?.details?.stale)
    );
  }
  return data as {
    valid: boolean;
    offerId: string;
    priceInr: number;
    taxRatePct: number;
    cancellationPolicy: string | null;
    availableUnits: number | null;
    availabilityStatus?: 'AVAILABLE' | 'LIMITED' | 'BLOCKED' | 'SOLD_OUT' | 'ON_REQUEST';
    canHold?: boolean;
    version?: string;
    stale?: boolean;
    lastVerifiedAt?: string | null;
    bookingEligibility: BookingEligibility;
    checkedAt: string;
  };
}

export async function fetchOperatorStorefront(slug: string): Promise<OperatorStorefrontResponse> {
  const res = await fetch(`${API_BASE_URL}/marketplace/operators/${encodeURIComponent(slug)}`, {
    headers: buildAuthHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Operator storefront not found (${res.status})`);
  }
  return (await res.json()) as OperatorStorefrontResponse;
}

export async function fetchWishlistApi(): Promise<WishlistRecord[]> {
  const res = await fetch(`${API_BASE_URL}/marketplace/wishlist`, {
    headers: buildAuthHeaders(),
  });
  if (!res.ok) throw new Error('Could not load saved trips');
  const data = (await res.json()) as { items?: WishlistRecord[] };
  return data.items || [];
}

export async function addWishlistApi(item: WishlistRecord): Promise<WishlistRecord | null> {
  const res = await fetch(`${API_BASE_URL}/marketplace/wishlist`, {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: JSON.stringify(item),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { item?: WishlistRecord };
  return data.item || null;
}

export async function mergeWishlistApi(items: WishlistRecord[]): Promise<WishlistRecord[]> {
  const res = await fetch(`${API_BASE_URL}/marketplace/wishlist/merge`, {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: JSON.stringify({ items }),
  });
  if (!res.ok) throw new Error('Could not sync saved trips');
  const data = (await res.json()) as { items?: WishlistRecord[] };
  if (!Array.isArray(data.items)) throw new Error('Missing wishlist response');
  return data.items;
}

export async function removeWishlistApi(itemType: MarketplaceItemType, itemId: string): Promise<boolean> {
  const res = await fetch(
    `${API_BASE_URL}/marketplace/wishlist/${encodeURIComponent(itemType)}/${encodeURIComponent(itemId)}`,
    {
      method: 'DELETE',
      headers: buildAuthHeaders(),
    }
  );
  return res.ok;
}

export interface QuoteRequestPayload {
  pickup?:string;
  drop?:string;
  time?:string;
  sourceItemId?: string;
  sourceItemType?: MarketplaceItemType;
  checkIn?: string;
  checkOut?: string;
  rooms?: number;
  roomCategory?: string;
  customerName: string;
  phone: string;
  email?: string;
  destination: string;
  duration?: string;
  adultsCount?: number;
  childrenCount?: number;
  budget?: string;
  accommodation?: string;
  notes?: string;
  targetOperatorSlug?: string;
  consentAccepted: boolean;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
}

export async function submitMarketplaceQuoteRequest(payload: QuoteRequestPayload) {
  const res = await fetch(`${API_BASE_URL}/marketplace/quotes/request`, {
    method: 'POST',
    headers: buildAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body?.error || 'Failed to submit trip request');
  }
  return body as { deduplicated: boolean; inquiry: Record<string, unknown>; message?: string };
}

export async function fetchMyTripQuoteRequests(): Promise<TravelerTripRequest[]> {
  const res = await fetch(`${API_BASE_URL}/marketplace/my-requests`, {
    headers: buildAuthHeaders(),
  });
  if (!res.ok) throw new Error('Could not load your proposals.');
  const body = (await res.json()) as { requests?: TravelerTripRequest[] };
  return body.requests || [];
}

export async function acceptMarketplaceQuoteApi(quoteId: string) {
  const res = await fetch(`${API_BASE_URL}/marketplace/quotes/${encodeURIComponent(quoteId)}/accept`, {
    method: 'POST',
    headers: buildAuthHeaders(),
  });
  const body = await res.json();
  if (!res.ok) {
    throw new Error(body?.error || 'Failed to accept operator quotation');
  }
  return body as { quote: MarketplaceInquiryQuote };
}

export async function postMarketplaceAnalyticsEvent(payload: {
  eventType: string;
  sessionId?: string;
  organizationId?: string | null;
  itemType?: string | null;
  itemId?: string | null;
  metadata?: Record<string, unknown>;
  consentGranted: boolean;
}) {
  if (!payload.consentGranted) return;
  try {
    await fetch(`${API_BASE_URL}/marketplace/analytics/event`, {
      method: 'POST',
      headers: buildAuthHeaders(),
      body: JSON.stringify(payload),
      keepalive: true,
    });
  } catch {
    // Non-blocking telemetry
  }
}

export async function listAdminCollectionsApi(): Promise<HomepageCollectionItem[]> {
  const res = await fetch(`${API_BASE_URL}/marketplace/admin/collections`, {
    headers: buildAuthHeaders(true),
  });
  if (!res.ok) throw new Error('Failed to load homepage collections');
  const data = (await res.json()) as { collections?: HomepageCollectionItem[] };
  return data.collections || [];
}

export async function createAdminCollectionApi(
  payload: Partial<HomepageCollectionItem> & { slug: string; title: string; sectionType: string }
) {
  const res = await fetch(`${API_BASE_URL}/marketplace/admin/collections`, {
    method: 'POST',
    headers: buildAuthHeaders(true),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to create collection');
  return data.collection as HomepageCollectionItem;
}

export async function updateAdminCollectionApi(id: string, payload: Partial<HomepageCollectionItem>) {
  const res = await fetch(`${API_BASE_URL}/marketplace/admin/collections/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: buildAuthHeaders(true),
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || 'Failed to update collection');
  return data.collection as HomepageCollectionItem;
}

export async function deleteAdminCollectionApi(id: string) {
  const res = await fetch(`${API_BASE_URL}/marketplace/admin/collections/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: buildAuthHeaders(true),
  });
  if (!res.ok) throw new Error('Failed to delete collection');
}

export interface SupplierReliabilityResponse {
  verified: boolean;
  completedBookings: number;
  fulfilmentPct: number | null;
  avgResponseMinutes: number | null;
  updatedAt: string | null;
}

export async function fetchOperatorReliability(slug: string): Promise<SupplierReliabilityResponse> {
  const res = await fetch(
    `${API_BASE_URL}/marketplace/operators/${encodeURIComponent(slug)}/reliability`,
    { headers: buildAuthHeaders() }
  );
  if (!res.ok) throw new Error(`Operator reliability unavailable (${res.status})`);
  return (await res.json()) as SupplierReliabilityResponse;
}

export async function fetchVendorReliability(token?: string | null): Promise<SupplierReliabilityResponse> {
  const auth = token || getPrimaryAuthToken();
  const res = await fetch(`${API_BASE_URL}/vendors/reliability`, {
    headers: {
      'Content-Type': 'application/json',
      ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`Supplier reliability unavailable (${res.status})`);
  return (await res.json()) as SupplierReliabilityResponse;
}

export interface CommunityRegionImpact {
  region: string;
  verifiedBusinesses: number;
  activeListings: number;
  completedExperiences: number;
  supplierEarningsInr: number | null;
}

export interface CommunityImpactResponse {
  regions: CommunityRegionImpact[];
  totals: {
    verifiedBusinesses: number;
    activeListings: number;
    completedExperiences: number;
    supplierEarningsInr: number | null;
  };
  computedAt: string;
}

export async function fetchCommunityImpact(regions?: string[]): Promise<CommunityImpactResponse> {
  const qs = new URLSearchParams();
  if (regions && regions.length > 0) {
    qs.set('regions', regions.join(','));
  }
  const query = qs.toString();
  const res = await fetch(`${API_BASE_URL}/marketplace/community/impact${query ? `?${query}` : ''}`);
  if (!res.ok) throw new Error(`Community impact unavailable (${res.status})`);
  return (await res.json()) as CommunityImpactResponse;
}
