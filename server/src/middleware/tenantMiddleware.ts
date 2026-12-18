import { Request, Response, NextFunction } from 'express';
import { extractTenantId, DEFAULT_TENANT_ID, resolveVerifiedStorefrontHost } from '../lib/tenant';
import { isPlatformCanonicalHost, normalizeHostname } from '../lib/storefrontUrl';

export interface TenantRequest extends Request {
  tenantId?: string | null;
  organizationId?: string | null;
  storefrontTenantId?: string | null;
  storefrontSlug?: string | null;
  user?: any;
}

/**
 * Tenant resolution middleware: resolves verified custom storefront hosts on public traffic
 * while enforcing strict JWT/membership tenant binding on authenticated requests.
 */
export const tenantMiddleware = async (req: TenantRequest, _res: Response, next: NextFunction) => {
  try {
    const candidateHost = normalizeHostname(
      (req.headers['x-storefront-host'] as string) ||
        (req.headers['x-forwarded-host'] as string) ||
        req.get?.('host') ||
        req.hostname
    );

    if (candidateHost && !isPlatformCanonicalHost(candidateHost)) {
      const resolvedStorefront = await resolveVerifiedStorefrontHost(candidateHost);
      if (resolvedStorefront) {
        req.storefrontTenantId = resolvedStorefront.orgId;
        req.storefrontSlug = resolvedStorefront.slug;
      }
    }

    const extracted = extractTenantId(req);
    const effectiveTenantId =
      !req.user && req.storefrontTenantId
        ? req.storefrontTenantId
        : extracted;

    req.tenantId = effectiveTenantId;
    req.organizationId = effectiveTenantId || DEFAULT_TENANT_ID;
  } catch {
    const tenantId = extractTenantId(req);
    req.tenantId = tenantId;
    req.organizationId = tenantId || DEFAULT_TENANT_ID;
  }
  next();
};
