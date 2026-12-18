import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { DEFAULT_TENANT_ID } from '../lib/tenant';

export const blogController = {
  /**
   * Get all published blog posts (scoped cleanly when browsing an operator custom domain)
   */
  async getPosts(req: Request, res: Response) {
    try {
      const storefrontTenantId = (req as any).storefrontTenantId as string | undefined;
      const where: any = storefrontTenantId && storefrontTenantId !== DEFAULT_TENANT_ID
        ? { published: true, organizationId: storefrontTenantId }
        : { published: true };

      const posts = await (prisma as any).blogPost.findMany({
        where,
        include: {
          organization: {
            select: { id: true, name: true, slug: true, isMarketplaceVerified: true },
          },
        },
        orderBy: { createdAt: 'desc' }
      });
      res.json(posts);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch blog posts' });
    }
  },

  /**
   * Get a single blog post by slug
   */
  async getPostBySlug(req: Request, res: Response) {
    try {
      const { slug } = req.params;
      const storefrontTenantId = (req as any).storefrontTenantId as string | undefined;
      const post = await (prisma as any).blogPost.findUnique({
        where: { slug },
        include: {
          organization: {
            select: { id: true, name: true, slug: true, isMarketplaceVerified: true },
          },
        },
      });
      if (!post || (storefrontTenantId && storefrontTenantId !== DEFAULT_TENANT_ID && post.organizationId && post.organizationId !== storefrontTenantId)) {
        res.status(404).json({ error: 'Post not found' });
        return;
      }
      res.json(post);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch blog post' });
    }
  },

  /**
   * Get active seasonal campaigns
   */
  async getCampaigns(req: Request, res: Response) {
    try {
      const storefrontTenantId = (req as any).storefrontTenantId as string | undefined;
      const where: any = storefrontTenantId && storefrontTenantId !== DEFAULT_TENANT_ID
        ? { isActive: true, organizationId: storefrontTenantId }
        : { isActive: true };

      const campaigns = await (prisma as any).seasonalCampaign.findMany({
        where,
        include: {
          organization: {
            select: { id: true, name: true, slug: true, isMarketplaceVerified: true },
          },
        },
        orderBy: { createdAt: 'desc' }
      });
      res.json(campaigns);
    } catch (error) {
      res.status(500).json({ error: 'Failed to fetch campaigns' });
    }
  }
};
