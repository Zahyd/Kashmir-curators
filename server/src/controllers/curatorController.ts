import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { DEFAULT_TENANT_ID } from '../lib/tenant';

export const getCurators = async (req: Request, res: Response) => {
  try {
    const storefrontTenantId = (req as any).storefrontTenantId as string | undefined;
    const where: any = storefrontTenantId && storefrontTenantId !== DEFAULT_TENANT_ID
      ? { organizationId: storefrontTenantId }
      : {};

    const curators = await prisma.curator.findMany({
      where,
      orderBy: { rating: 'desc' }
    });
    res.json(curators);
  } catch (error: any) {
    console.error('Curator fetch error:', error.message);
    res.status(500).json({ error: 'Failed to fetch curators' });
  }
};

export const getCuratorById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const storefrontTenantId = (req as any).storefrontTenantId as string | undefined;
    const curator = await prisma.curator.findUnique({
      where: { id: String(id) }
    });
    if (!curator || (storefrontTenantId && storefrontTenantId !== DEFAULT_TENANT_ID && (curator as any).organizationId && (curator as any).organizationId !== storefrontTenantId)) {
      return res.status(404).json({ error: 'Curator not found' });
    }
    res.json(curator);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch curator detail' });
  }
};
