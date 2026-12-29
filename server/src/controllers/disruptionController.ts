import { Request, Response } from 'express';
import prisma from '../lib/prisma';
import { disruptionService } from '../services/disruptionService';
import { MarketplaceBookingConflict } from '../services/marketplace/checkout';
import { proposalView } from '../services/recoveryProposals';
import { inventoryHandler } from '../lib/inventoryHttp';
import { inventoryScope } from '../lib/inventoryAccess';
import { InventoryForbiddenError } from '../lib/inventoryPolicy';
import { withStrictTenantScope } from '../lib/tenant';

export const getDisruptionStatus = async (req: Request, res: Response) => {
  try {
    const status = await disruptionService.getCorridorStatusOverview();
    res.json(status);
  } catch (error: any) {
    console.error('getDisruptionStatus error:', error.message);
    res.status(500).json({ error: 'Failed to fetch disruption status' });
  }
};

export const getAffectedBookings = inventoryHandler(async (req,res)=>{
  const result = await prisma.$transaction(async tx=>{
    const {organizationId,hotels} = await inventoryScope(tx,req);
    if (hotels) throw new InventoryForbiddenError('Trip-wide operations access required.');
    const status = typeof req.query.status==='string' ? req.query.status || undefined : undefined;
    // Older impacts were saved without an organization. In that case only
    // the original booking can establish a tenant, never the ID alone.
    const impacts = await tx.disruptionImpact.findMany({
      where:{status,OR:[{organizationId},{organizationId:null,bookingId:{not:null}}]},
      include:{advisory:true},
      orderBy:{createdAt:'desc'},
    });
    const bookings = await tx.booking.findMany({
      where:withStrictTenantScope({id:{in:impacts.flatMap(i=>i.bookingId ? [i.bookingId] : [])}},organizationId),
      include:{user:{select:{id:true,name:true,email:true,phone:true}}},
    });
    const byId = new Map(bookings.map(b=>[b.id,b]));
    const visible = impacts.filter(i=>i.bookingId ? byId.has(i.bookingId) : i.organizationId===organizationId);
    const proposals = await tx.recoveryProposal.findMany({
      where:{organizationId,impactId:{in:visible.map(i=>i.id)}},
      include:{hold:{select:{status:true,expiresAt:true}}},orderBy:{createdAt:'desc'},
    });
    const byImpact = new Map<string,ReturnType<typeof proposalView>['proposal'][]>();
    for (const proposal of proposals) {
      const items = byImpact.get(proposal.impactId) ?? [];
      items.push(proposalView(proposal,proposal.hold).proposal);
      byImpact.set(proposal.impactId,items);
    }
    return visible.map(impact=>{
      const booking = impact.bookingId ? byId.get(impact.bookingId) ?? null : null;
      return {...impact,booking,customer:booking?.user ?? null,
        alternatives:impact.suggestedAlternative ? JSON.parse(impact.suggestedAlternative) : [],
        proposals:(byImpact.get(impact.id) ?? []).filter(p=>p.bookingId===impact.bookingId)};
    });
  },{isolationLevel:'RepeatableRead'});
  res.json(result);
});

export const triggerDisruptionEvaluation = async (req: Request, res: Response) => {
  try {
    const { advisoryId } = req.body;
    if (!advisoryId) {
      return res.status(400).json({ error: 'advisoryId is required' });
    }

    const result = await disruptionService.evaluateAdvisoryDisruption(advisoryId);
    res.json(result);
  } catch (error: any) {
    console.error('triggerDisruptionEvaluation error:', error.message);
    res.status(500).json({ error: 'Failed to trigger disruption evaluation: ' + error.message });
  }
};

export const resolveDisruption = async (req: any, res: Response) => {
  try {
    const { impactId, resolutionType, selectedAlternative, actionNotes } = req.body;
    if (!impactId || !resolutionType) {
      return res.status(400).json({ error: 'impactId and resolutionType are required' });
    }

    const resolved = await disruptionService.resolveDisruptionImpact({
      impactId,
      resolutionType,
      selectedAlternative,
      actionNotes,
      performedByUserId: req.user?.id || 'admin'
    });

    res.json({ success: true, impact: resolved });
  } catch (error: any) {
    if (error instanceof MarketplaceBookingConflict) return res.status(409).json({ error: error.message });
    console.error('resolveDisruption error:', error.message);
    res.status(500).json({ error: 'Failed to resolve disruption: ' + error.message });
  }
};

export const getKashmirFlexPolicies = async (req: Request, res: Response) => {
  try {
    let policies = await prisma.bookingProtectionPolicy.findMany({
      where: { isActive: true }
    });

    if (policies.length === 0) {
      // Seed default policy if none exist
      const defaultPolicy = await prisma.bookingProtectionPolicy.create({
        data: {
          name: 'Kashmir Flex Booking Protection',
          code: 'KASHMIR_FLEX_STANDARD',
          description: '100% platform credit or free rerouting in case of verified destination, highway or weather closures.',
          feePercentage: 5.0,
          freeRescheduleDays: 45,
          cancellationRefundPct: 100.0,
          disruptionAutoCredit: true,
          isActive: true
        }
      });
      policies = [defaultPolicy];
    }

    res.json(policies);
  } catch (error: any) {
    console.error('getKashmirFlexPolicies error:', error.message);
    res.status(500).json({ error: 'Failed to fetch booking protection policies' });
  }
};
