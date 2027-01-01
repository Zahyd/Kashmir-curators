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
 * Centralized backend brand configuration for Odygo.
 * Internal IDs (kc-primary-dmc, KC-* keys, kc_* DB constraints) stay frozen for zero downtime.
 * Live domainUrl and supportEmail keep existing defaults until custom domain DNS/SPF/DKIM cutover.
 */
export const BRAND_CONFIG: ServerBrandConfig = {
  slug: process.env.BRAND_SLUG || 'odygo',
  name: process.env.BRAND_NAME || 'Odygo',
  legalName: process.env.BRAND_LEGAL_NAME || 'Odygo',
  tagline: process.env.BRAND_TAGLINE || 'Explore Kashmir with local hosts',
  shortMark: process.env.BRAND_SHORT_MARK || 'OD',
  domainUrl: process.env.BRAND_DOMAIN || 'https://kashmir-curators.vercel.app',
  supportEmail: process.env.BRAND_SUPPORT_EMAIL || 'concierge@thekashmircurators.com',
  partnerNetworkName: process.env.BRAND_PARTNER_NETWORK || 'Odygo Partner Network',
};
