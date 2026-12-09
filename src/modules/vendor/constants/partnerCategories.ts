export type VendorCategoryId = 'HOTEL' | 'HOMESTAY' | 'CAB' | 'GUIDE' | 'ACTIVITY' | 'RESTAURANT';

export interface PartnerCategoryMeta {
  id: VendorCategoryId;
  label: string;
  summary: string;
  detailKind: 'stays' | 'transport' | 'service' | 'dining';
  priceHint: string;
}

export const PARTNER_CATEGORIES: readonly PartnerCategoryMeta[] = [
  {
    id: 'HOTEL',
    label: 'Hotels & resorts',
    summary: 'Hotels, boutique resorts, and mountain lodges',
    detailKind: 'stays',
    priceHint: 'Starting nightly room rate (₹)',
  },
  {
    id: 'HOMESTAY',
    label: 'Homestays & houseboats',
    summary: 'Cedar houseboats, cottages, and heritage stays',
    detailKind: 'stays',
    priceHint: 'Starting nightly stay rate (₹)',
  },
  {
    id: 'CAB',
    label: 'Chauffeurs & taxis',
    summary: 'SUVs, snow-chain 4x4s, and private transfers',
    detailKind: 'transport',
    priceHint: 'Starting daily hire rate (₹)',
  },
  {
    id: 'GUIDE',
    label: 'Guides & tour operators',
    summary: 'Certified local guides and day tour hosts',
    detailKind: 'service',
    priceHint: 'Starting daily guiding fee (₹)',
  },
  {
    id: 'ACTIVITY',
    label: 'Activities & shikara rides',
    summary: 'Shikara rides, ski sessions, treks, and rafting',
    detailKind: 'service',
    priceHint: 'Starting session or ride rate (₹)',
  },
  {
    id: 'RESTAURANT',
    label: 'Wazwan & dining',
    summary: 'Traditional Kashmiri kitchens and mountain cafes',
    detailKind: 'dining',
    priceHint: 'Average guest meal tariff (₹)',
  },
] as const;

export const KASHMIR_LOCATIONS = [
  'Srinagar',
  'Gulmarg',
  'Pahalgam',
  'Sonamarg',
  'Doodhpathri',
  'Yusmarg',
  'Gurez Valley',
  'Sinthan Top',
  'Aru Valley',
  'Lolab Valley',
] as const;

export const ACCOMMODATION_TYPE_OPTIONS: Record<'HOTEL' | 'HOMESTAY', readonly string[]> = {
  HOTEL: ['Luxury Resort', 'Boutique Hotel', 'Heritage Palace', 'Alpine Chalet', 'Business Hotel'],
  HOMESTAY: ['Heritage Houseboat', 'Village Homestay', 'Timber Cottage', 'Lake Villa', 'Orchard Retreat'],
};

export const VEHICLE_TYPE_OPTIONS = [
  'Toyota Innova Crysta',
  'Mahindra Scorpio-N 4x4',
  'Force Urbania / Tempo Traveller',
  'Sedan (Dzire / Etios)',
  'Mountain Utility 4x4',
] as const;

export const SERVICE_OFFERED_OPTIONS: Record<'GUIDE' | 'ACTIVITY' | 'RESTAURANT', readonly string[]> = {
  GUIDE: [
    'Certified Mountain & Trek Guide',
    'Heritage & Old City Walk Curator',
    'Multi-day Valley Tour Operator',
    'Wildlife & Photography Guide',
  ],
  ACTIVITY: [
    'Dal / Nigeen Lake Shikara Ride',
    'Gulmarg Ski & Gondola Experience',
    'Alpine Trekking & Day Hike',
    'White-Water River Rafting',
  ],
  RESTAURANT: [
    'Traditional Kashmiri Wazwan',
    'Heritage Lakefront Dining',
    'Artisanal Cafe & Bakery',
    'Private Group Feast & Catering',
  ],
};

export interface PartnerApplicationDraft {
  category: VendorCategoryId | '';
  companyName: string;
  contactPerson: string;
  phone: string;
  email: string;
  password: string;
  location: string;
  // Category-specific conditional fields
  accommodationType: string;
  unitCount: string;
  vehicleType: string;
  seatingCapacity: string;
  serviceOffered: string;
  languages: string;
  sessionDuration: string;
  // Optional commercial fields
  basePrice: string;
  gstin: string;
  payoutUpi: string;
  description: string;
}

export function createInitialApplicationDraft(
  overrides: Partial<PartnerApplicationDraft> = {}
): PartnerApplicationDraft {
  return {
    category: '',
    companyName: '',
    contactPerson: '',
    phone: '',
    email: '',
    password: '',
    location: 'Srinagar',
    accommodationType: '',
    unitCount: '',
    vehicleType: '',
    seatingCapacity: '',
    serviceOffered: '',
    languages: '',
    sessionDuration: '',
    basePrice: '',
    gstin: '',
    payoutUpi: '',
    description: '',
    ...overrides,
  };
}

export function getCategoryMeta(id?: string | null): PartnerCategoryMeta | null {
  if (!id) return null;
  const upper = String(id).trim().toUpperCase();
  return PARTNER_CATEGORIES.find((cat) => cat.id === upper) || null;
}

export function validateApplicationStep1(draft: PartnerApplicationDraft): string | null {
  if (!draft.category || !getCategoryMeta(draft.category)) {
    return 'Select one business category to continue.';
  }
  return null;
}

export function validateApplicationStep2(
  draft: PartnerApplicationDraft,
  options: { isAuthenticated: boolean; isResubmit?: boolean }
): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!draft.companyName.trim() || draft.companyName.trim().length < 2) {
    errors.companyName = 'Enter your business or property name.';
  }
  if (!draft.contactPerson.trim() || draft.contactPerson.trim().length < 2) {
    errors.contactPerson = 'Enter the primary contact name.';
  }
  const digits = draft.phone.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    errors.phone = 'Enter a valid phone or WhatsApp number.';
  }
  if (!options.isAuthenticated) {
    const emailTrimmed = draft.email.trim();
    if (!emailTrimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrimmed)) {
      errors.email = 'Enter a valid business email address.';
    }
    if (!draft.password || draft.password.length < 6) {
      errors.password = 'Create a password with at least 6 characters.';
    }
  }
  if (!draft.location.trim()) {
    errors.location = 'Select your primary valley or town.';
  }

  if (draft.category === 'HOTEL' || draft.category === 'HOMESTAY') {
    if (!draft.accommodationType.trim()) {
      errors.accommodationType = 'Select your accommodation type.';
    }
    if (draft.unitCount.trim()) {
      const units = Number(draft.unitCount);
      if (!Number.isInteger(units) || units < 1 || units > 2000) {
        errors.unitCount = 'Enter a valid whole number of rooms or units.';
      }
    }
  } else if (draft.category === 'CAB') {
    if (!draft.vehicleType.trim()) {
      errors.vehicleType = 'Select or enter your primary vehicle type.';
    }
    const seats = Number(draft.seatingCapacity);
    if (!draft.seatingCapacity.trim() || !Number.isInteger(seats) || seats < 1 || seats > 500) {
      errors.seatingCapacity = 'Enter seating capacity (number of passenger seats).';
    }
  } else if (draft.category === 'GUIDE' || draft.category === 'ACTIVITY' || draft.category === 'RESTAURANT') {
    if (!draft.serviceOffered.trim()) {
      errors.serviceOffered = 'Specify the primary service you offer.';
    }
    if (draft.category === 'RESTAURANT' && draft.seatingCapacity.trim()) {
      const seats = Number(draft.seatingCapacity);
      if (!Number.isInteger(seats) || seats < 1 || seats > 500) {
        errors.seatingCapacity = 'Enter a valid seating capacity.';
      }
    }
  }

  if (draft.basePrice.trim()) {
    const price = Number(draft.basePrice);
    if (!Number.isFinite(price) || price < 0) {
      errors.basePrice = 'Starting rate must be zero or a positive number.';
    }
  }

  return errors;
}

export function buildVendorSubmissionPayload(
  draft: PartnerApplicationDraft,
  options: { isAuthenticated: boolean; resubmit?: boolean }
) {
  const category = draft.category as VendorCategoryId;
  const categoryDetails: Record<string, string | number> = {};

  if (category === 'HOTEL' || category === 'HOMESTAY') {
    categoryDetails.accommodationType = draft.accommodationType.trim();
    if (draft.unitCount.trim()) {
      categoryDetails.unitCount = Number(draft.unitCount.trim());
    }
  } else if (category === 'CAB') {
    categoryDetails.vehicleType = draft.vehicleType.trim();
    categoryDetails.seatingCapacity = Number(draft.seatingCapacity.trim());
  } else if (category === 'GUIDE' || category === 'ACTIVITY' || category === 'RESTAURANT') {
    categoryDetails.serviceOffered = draft.serviceOffered.trim();
    if (category === 'GUIDE' && draft.languages.trim()) {
      categoryDetails.languages = draft.languages.trim();
    }
    if (category === 'ACTIVITY' && draft.sessionDuration.trim()) {
      categoryDetails.sessionDuration = draft.sessionDuration.trim();
    }
    if (category === 'RESTAURANT' && draft.seatingCapacity.trim()) {
      categoryDetails.seatingCapacity = Number(draft.seatingCapacity.trim());
    }
  }

  return {
    companyName: draft.companyName.trim(),
    type: category,
    contactPerson: draft.contactPerson.trim(),
    phone: draft.phone.trim(),
    ...(options.isAuthenticated ? {} : { email: draft.email.trim().toLowerCase(), password: draft.password }),
    location: draft.location.trim(),
    ...(draft.basePrice.trim() ? { basePrice: Number(draft.basePrice.trim()) } : {}),
    ...(draft.gstin.trim() ? { gstin: draft.gstin.trim() } : {}),
    ...(draft.payoutUpi.trim() ? { payoutUpi: draft.payoutUpi.trim() } : {}),
    ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
    ...(options.resubmit ? { resubmit: true } : {}),
    categoryDetails,
  };
}

export interface ApplicationStatusMeta {
  status: string;
  label: string;
  headline: string;
  nextStep: string;
  tone: 'saffron' | 'pine' | 'rose' | 'neutral';
  canResubmit: boolean;
  canOpenPortal: boolean;
}

export function getApplicationStatusMeta(rawStatus?: string | null, remarks?: string | null): ApplicationStatusMeta {
  const status = String(rawStatus || 'NONE').trim().toUpperCase();

  if (status === 'VERIFIED' || status === 'APPROVED' || status === 'AUTHORIZED') {
    return {
      status,
      label: 'Verified partner',
      headline: 'Your business account is verified.',
      nextStep: 'Open Partner Console to manage your listings, assigned bookings, and payout requests.',
      tone: 'pine',
      canResubmit: false,
      canOpenPortal: true,
    };
  }

  if (status === 'UNDER_REVIEW') {
    return {
      status,
      label: 'Under review',
      headline: 'Our Srinagar Partner Desk is reviewing your details.',
      nextStep: 'We verify your contact details and category credentials before unlocking Partner Console access. No action is needed right now.',
      tone: 'saffron',
      canResubmit: false,
      canOpenPortal: false,
    };
  }

  if (status === 'REJECTED' || status === 'SUSPENDED' || status === 'REVOKED') {
    const label =
      status === 'REJECTED'
        ? 'Changes requested'
        : status === 'SUSPENDED'
          ? 'Account suspended'
          : 'Access revoked';
    return {
      status,
      label,
      headline:
        status === 'REJECTED'
          ? 'Your application needs an update before approval.'
          : 'Partner console access is currently paused.',
      nextStep: remarks
        ? `${remarks} You can edit your details and resubmit below.`
        : 'Review your submitted business details and resubmit your application for another review.',
      tone: 'rose',
      canResubmit: true,
      canOpenPortal: false,
    };
  }

  if (status === 'PENDING' || status === 'SUBMITTED') {
    return {
      status,
      label: 'Pending review',
      headline: 'Your application is queued for verification.',
      nextStep:
        'Our Srinagar operations team reviews new partner applications in 1 to 2 business days. You will keep traveler account access until your Partner Console is activated.',
      tone: 'saffron',
      canResubmit: false,
      canOpenPortal: false,
    };
  }

  return {
    status: 'NONE',
    label: 'No application submitted',
    headline: 'Ready to apply as a Kashmir Curators partner.',
    nextStep: 'Select your business category and complete the three-step partner form.',
    tone: 'neutral',
    canResubmit: false,
    canOpenPortal: false,
  };
}
