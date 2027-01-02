export interface ServerBrandConfig {
  slug: string;
  name: string;
  legalName: string;
  tagline: string;
  shortMark: string;
  domainUrl: string;
  supportEmail: string;
  partnerNetworkName: string;
}

/**
 * Centralized backend brand configuration for Kashvoya.
 * Internal IDs (kc-primary-dmc, KC-* keys, kc_* DB constraints) stay frozen for zero downtime.
 * Live domainUrl and supportEmail keep existing defaults until custom domain DNS/SPF/DKIM cutover.
 */
export const BRAND_CONFIG: ServerBrandConfig = {
  slug: process.env.BRAND_SLUG || 'kashvoya',
  name: process.env.BRAND_NAME || 'Kashvoya',
  legalName: process.env.BRAND_LEGAL_NAME || 'Kashvoya',
  tagline: process.env.BRAND_TAGLINE || 'Rooted in Kashmir. Made for the world.',
  shortMark: process.env.BRAND_SHORT_MARK || 'KV',
  domainUrl: process.env.BRAND_DOMAIN || 'https://kashmir-curators.vercel.app',
  supportEmail: process.env.BRAND_SUPPORT_EMAIL || 'concierge@thekashmircurators.com',
  partnerNetworkName: process.env.BRAND_PARTNER_NETWORK || 'Kashvoya Partner Network',
};
