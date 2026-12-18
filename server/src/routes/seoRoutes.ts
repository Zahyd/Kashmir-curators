import { Router, Request, Response } from 'express';
import prisma from '../lib/prisma';
import { DEFAULT_TENANT_ID } from '../lib/tenant';
import { resolvePublicAppBaseUrl } from '../lib/storefrontUrl';

const router = Router();

/**
 * GET /sitemap.xml
 * Dynamically constructs and serves tenant/storefront-scoped search engine index map
 */
router.get('/sitemap.xml', async (req: Request, res: Response) => {
  try {
    const storefrontTenantId = (req as any).storefrontTenantId as string | undefined;
    const isOperatorStorefront = Boolean(storefrontTenantId && storefrontTenantId !== DEFAULT_TENANT_ID);

    const storefrontOrg = isOperatorStorefront
      ? await prisma.organization.findUnique({
          where: { id: storefrontTenantId },
          select: { id: true, slug: true, domain: true, domainVerifiedAt: true },
        }).catch(() => null)
      : null;

    const domain = resolvePublicAppBaseUrl(req, storefrontOrg);

    const staticPages = isOperatorStorefront
      ? ['', '/explore', '/packages', '/hotels', '/cabs', '/experiences']
      : ['', '/explore', '/packages', '/hotels', '/cabs', '/experiences', '/planner', '/vendor', '/agent/landing', '/hospitality/landing', '/driver/landing'];

    const dbPackages = await prisma.package.findMany({
      where: isOperatorStorefront
        ? {
            isActive: true,
            moderationStatus: 'VERIFIED',
            organizationId: storefrontTenantId,
            visibilityScope: { not: 'PRIVATE_TENANT' },
          }
        : {
            isActive: true,
            moderationStatus: 'VERIFIED',
            visibilityScope: 'MARKETPLACE_SHARED',
          },
      select: { id: true, updatedAt: true }
    });

    const verifiedOperators = !isOperatorStorefront
      ? await prisma.organization.findMany({
          where: {
            status: 'ACTIVE',
            isMarketplaceVerified: true,
            slug: { not: 'kashmir-curators' },
          },
          select: { slug: true, updatedAt: true },
          take: 100,
        }).catch(() => [])
      : [];

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n`;
    xml += `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

    staticPages.forEach(route => {
      xml += `  <url>\n`;
      xml += `    <loc>${domain}${route}</loc>\n`;
      xml += `    <changefreq>weekly</changefreq>\n`;
      xml += `    <priority>${route === '' ? '1.0' : '0.8'}</priority>\n`;
      xml += `  </url>\n`;
    });

    dbPackages.forEach(pkg => {
      const dateStr = pkg.updatedAt.toISOString().split('T')[0];
      xml += `  <url>\n`;
      xml += `    <loc>${domain}/packages/${pkg.id}</loc>\n`;
      xml += `    <lastmod>${dateStr}</lastmod>\n`;
      xml += `    <changefreq>daily</changefreq>\n`;
      xml += `    <priority>0.9</priority>\n`;
      xml += `  </url>\n`;
    });

    verifiedOperators.forEach(op => {
      const dateStr = op.updatedAt.toISOString().split('T')[0];
      xml += `  <url>\n`;
      xml += `    <loc>${domain}/operators/${encodeURIComponent(op.slug)}</loc>\n`;
      xml += `    <lastmod>${dateStr}</lastmod>\n`;
      xml += `    <changefreq>weekly</changefreq>\n`;
      xml += `    <priority>0.7</priority>\n`;
      xml += `  </url>\n`;
    });

    xml += `</urlset>`;

    res.header('Content-Type', 'application/xml');
    res.header('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
    res.send(xml);
  } catch (error: any) {
    console.error('[SEO: Sitemap] Dynamic generation failed:', error.message);
    res.status(500).send('Failed to build dynamic sitemap');
  }
});

/**
 * GET /robots.txt
 * Instructs search engine spiders on index guidelines and lists sitemap path
 */
router.get('/robots.txt', (req: Request, res: Response) => {
  const domain = resolvePublicAppBaseUrl(req, null);

  let robots = `User-agent: *\n`;
  robots += `Allow: /\n`;
  robots += `Disallow: /admin\n`;
  robots += `Disallow: /sales/portal\n`;
  robots += `Disallow: /agent$\n`;
  robots += `Disallow: /vendor/portal\n`;
  robots += `Disallow: /hospitality$\n`;
  robots += `Disallow: /driver$\n`;
  robots += `Disallow: /api/\n`;
  robots += `\n`;
  robots += `Sitemap: ${domain}/sitemap.xml\n`;

  res.header('Content-Type', 'text/plain');
  res.send(robots);
});

export default router;
