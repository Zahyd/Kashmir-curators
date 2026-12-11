import prisma from '../lib/prisma';
import { realtimeBus } from '../lib/realtimeBus';
import { DEFAULT_TENANT_ID, withStrictTenantScope } from '../lib/tenant';

export class CRMService {
  /**
   * Automatically routes an inquiry to a sales agent within the SAME tenant organization
   * based on active workload capacity and live availability status (Round-Robin).
   */
  public static async assignLeadRoundRobin(inquiryId: string): Promise<any | null> {
    try {
      console.log(`Starting automated Round-Robin lead routing for inquiry ${inquiryId}...`);

      const inquiry = await prisma.inquiry.findUnique({
        where: { id: inquiryId },
        select: { id: true, organizationId: true },
      });
      if (!inquiry) {
        return null;
      }
      const tenantId = (inquiry as any).organizationId || DEFAULT_TENANT_ID;

      // 1. Find active online sales agents strictly inside the inquiry's organization
      let availableAgents = await prisma.user.findMany({
        where: withStrictTenantScope(
          {
            role: 'sales',
            isOnline: true,
          },
          tenantId
        ) as any,
      });

      // Fallback: Only fall back to offline sales agents inside the SAME organization
      if (availableAgents.length === 0) {
        console.log(`No online sales agents found for tenant ${tenantId}. Falling back to tenant sales roster...`);
        availableAgents = await prisma.user.findMany({
          where: withStrictTenantScope({ role: 'sales' }, tenantId) as any,
        });
      }

      if (availableAgents.length === 0) {
        console.log(`No sales agents registered for tenant ${tenantId}. Leaving lead unassigned.`);
        return null;
      }

      // 2. Fetch tenant-scoped workload stats for each agent
      const agentWorkloads = await Promise.all(
        availableAgents.map(async (agent) => {
          const activeCount = await prisma.inquiry.count({
            where: withStrictTenantScope(
              {
                assignedTo: agent.email,
                status: {
                  notIn: ['Booked', 'Lost'],
                },
              },
              tenantId
            ),
          });
          return {
            agent,
            activeCount,
          };
        })
      );

      // 3. Sort agents by active count (ascending) to pick the one with lightest active workload
      agentWorkloads.sort((a, b) => {
        if (a.activeCount !== b.activeCount) {
          return a.activeCount - b.activeCount;
        }
        // Tie-breaker: choose agent with higher capacity limit
        return (b.agent as any).leadCapacity - (a.agent as any).leadCapacity;
      });

      const chosen = agentWorkloads[0];
      const assignedAgent = chosen.agent;

      console.log(`Routing lead to agent ${assignedAgent.name} (${assignedAgent.email}) with ${chosen.activeCount} active inquiries.`);

      // 4. Update inquiry in the database
      const updatedInquiry = await prisma.inquiry.update({
        where: { id: inquiryId },
        data: {
          assignedTo: assignedAgent.email,
          status: 'Pending Curation'
        }
      });

      // 5. Trigger real-time notifications via tenant-scoped RealtimeBus
      const activeIo = realtimeBus.getIo();
      const publishTenantId = (updatedInquiry as any).organizationId || null;
      realtimeBus.publish(
        'lead-assigned',
        {
          inquiry: updatedInquiry,
          message: `🏔️ New Lead: You have been assigned to ${updatedInquiry.customerName} for ${updatedInquiry.destination}!`
        },
        { io: activeIo, tenantId: publishTenantId, userIds: [assignedAgent.id] }
      );
      realtimeBus.publish(
        'new-system-event',
        {
          type: 'LEAD_ASSIGNED',
          inquiry: updatedInquiry,
          message: `Lead auto-routed: ${updatedInquiry.customerName} assigned to Agent ${assignedAgent.name}`
        },
        { io: activeIo, tenantId: publishTenantId }
      );

      return assignedAgent;

    } catch (error) {
      console.error('CRM Round-Robin Lead Assignment Error:', error);
      return null;
    }
  }
}
export default CRMService;
