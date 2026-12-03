import { useQuery } from '@tanstack/react-query';
import { API_BASE_URL } from '@/lib/api';

export interface AgentPlanDto {
  id: 'starter' | 'professional' | 'enterprise';
  code: 'STARTER' | 'PRO_DMC' | 'ENTERPRISE';
  name: string;
  tagline: string;
  monthlyPriceInr: number;
  annualPriceInr: number;
  annualTotalInr: number;
  periodLabel: string;
  leadLimitPerMonth: number | null;
  teamSeats: number | null;
  highlight: boolean;
  badge: string | null;
  features: string[];
  notIncluded: string[];
}

export const FALLBACK_AGENT_PLANS: AgentPlanDto[] = [
  {
    id: 'starter',
    code: 'STARTER',
    name: 'Starter Partner',
    tagline: 'Ideal for independent travel consultants and emerging Kashmir agents',
    monthlyPriceInr: 0,
    annualPriceInr: 0,
    annualTotalInr: 0,
    periodLabel: 'Free Forever',
    leadLimitPerMonth: 15,
    teamSeats: 1,
    highlight: false,
    badge: null,
    features: [
      'Up to 15 active CRM leads per month',
      'Standard PDF itinerary generator',
      'Retail tariff view & public availability',
      'Community cab booking requests',
      'Standard email & community support',
      'Live corridor travel advisory alerts',
    ],
    notIncluded: [
      'AI Sales Copilot & auto-pricing',
      'Custom white-label logo branding',
      'Direct wholesale B2B net rates',
      'Priority 4x4 snow-chain cab dispatch',
      'Multi-agent team seats',
    ],
  },
  {
    id: 'professional',
    code: 'PRO_DMC',
    name: 'Professional DMC',
    tagline: 'For established agencies scaling high-margin Kashmir holiday packages',
    monthlyPriceInr: 2999,
    annualPriceInr: 2399,
    annualTotalInr: 28790,
    periodLabel: '/ month',
    leadLimitPerMonth: null,
    teamSeats: 3,
    highlight: true,
    badge: 'Most Popular',
    features: [
      'Unlimited CRM leads & 8-stage Kanban board',
      'AI Sales Copilot & 60s auto-pricing generator',
      'Full White-Label PDF quotes with agency logo & colors',
      'Contracted wholesale net rates across partner estates & fleets*',
      'Priority 4x4 commercial winter cab dispatch',
      '3 Team Agent seats with activity tracking',
      'WhatsApp click-to-chat client follow-ups',
      'Live Road Radar corridor alerts (NH44, Sinthan, Gondola)',
    ],
    notIncluded: [
      'Dedicated Key Account Manager',
      'Custom domain client portal',
      'Net 15 credit terms',
    ],
  },
  {
    id: 'enterprise',
    code: 'ENTERPRISE',
    name: 'Enterprise Network',
    tagline: 'For multi-branch travel companies, consolidators, and large DMCs',
    monthlyPriceInr: 7999,
    annualPriceInr: 6399,
    annualTotalInr: 76790,
    periodLabel: '/ month',
    leadLimitPerMonth: null,
    teamSeats: null,
    highlight: false,
    badge: 'Full Scale',
    features: [
      'Unlimited team seats & granular RBAC',
      'Dedicated Srinagar Key Account Manager',
      'Net 15-day supplier credit terms*',
      'Custom domain client portal (quotes.agency.com)',
      'Direct XML / REST inventory & webhook feed',
    ],
    notIncluded: [],
  },
];

export function useAgentPlans() {
  return useQuery<AgentPlanDto[]>({
    queryKey: ['agent-plans'],
    queryFn: async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/agents/plans`);
        if (!res.ok) return FALLBACK_AGENT_PLANS;
        const json = await res.json();
        return Array.isArray(json?.plans) && json.plans.length > 0
          ? (json.plans as AgentPlanDto[])
          : FALLBACK_AGENT_PLANS;
      } catch {
        return FALLBACK_AGENT_PLANS;
      }
    },
    staleTime: 1000 * 60 * 10,
  });
}
