export interface BrandThemeOverrides {
  obsidianHex: string;
  forestHex: string;
  porcelainHex: string;
  warmIvoryHex: string;
  saffronHex: string;
  mutedStoneHex: string;
}

export interface BrandConfig {
  slug: string;
  name: string;
  legalName: string;
  tagline: string;
  marketplaceSubtitle: string;
  shortMark: string;
  domainUrl: string;
  supportEmail: string;
  supportPhoneDisplay: string;
  supportPhoneE164: string;
  headquartersAddress: string;
  partnerNetworkName: string;
  defaultSeoKeywords: string;
  defaultOgImageUrl: string;
  foundedYear: number;
  tokens: BrandThemeOverrides;
}

/**
 * Centralized Destination Operating System Brand Configuration.
 * Brand locked to "Kashvoya" ("Kashvoya. Rooted in Kashmir. Made for the world.")
 * while keeping existing live domain/email defaults
 * (override via VITE_BRAND_DOMAIN / VITE_SUPPORT_EMAIL during DNS cutover).
 */
export const BRAND_CONFIG: BrandConfig = {
  slug: 'kashvoya',
  name: 'Kashvoya',
  legalName: 'Kashvoya',
  tagline: 'Rooted in Kashmir. Made for the world.',
  marketplaceSubtitle: 'Stays, journeys and experiences in Kashmir',
  shortMark: 'KV',
  domainUrl: import.meta.env.VITE_BRAND_DOMAIN || 'https://kashmir-curators.vercel.app',
  supportEmail: import.meta.env.VITE_SUPPORT_EMAIL || 'concierge@thekashmircurators.com',
  supportPhoneDisplay: '+91 194 245 0000',
  supportPhoneE164: '+911942450000',
  headquartersAddress: 'Residency Road, Lal Chowk, Srinagar, Jammu & Kashmir 190001',
  partnerNetworkName: 'Kashvoya Partner Network',
  defaultSeoKeywords:
    'kashvoya, kashvoya kashmir, kashmir tourism marketplace, srinagar houseboats, gulmarg ski packages, pahalgam stays, verified kashmir tour operators',
  defaultOgImageUrl:
    'https://res.cloudinary.com/dqc0a76q0/image/upload/f_auto,q_auto,w_1200/v1740000000/kashmir-hero-og.jpg',
  foundedYear: 2012,
  tokens: {
    obsidianHex: '#121513',
    forestHex: '#0B3028',
    porcelainHex: '#F8F7F4',
    warmIvoryHex: '#F3F0E9',
    saffronHex: '#C6A66B',
    mutedStoneHex: '#737B76',
  },
};

export function formatBrandTitle(pageTitle: string): string {
  const clean = String(pageTitle || '').trim();
  if (!clean) return `${BRAND_CONFIG.name} — ${BRAND_CONFIG.tagline}`;
  if (clean.toLowerCase().includes(BRAND_CONFIG.name.toLowerCase())) {
    return clean;
  }
  return `${clean} | ${BRAND_CONFIG.name}`;
}
