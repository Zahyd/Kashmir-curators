export type CrmStageId =
  | 'NEW_LEAD'
  | 'CLAIMED'
  | 'FOLLOW_UP'
  | 'QUOTE_SENT'
  | 'NEGOTIATION'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_RECEIVED'
  | 'CONFIRMED'
  | 'COMPLETED'
  | 'LOST'
  | 'CANCELLED';

export type CrmStageGroup = 'active' | 'won' | 'closed';

export interface CrmStageConfig {
  id: CrmStageId;
  label: string;
  shortLabel: string;
  group: CrmStageGroup;
  color: string;
  barColor: string;
  badge: string;
}

/**
 * Single canonical source of truth for Kashmir Curators CRM pipeline stages.
 * Preserves all 11 backend stage identifiers verbatim while distinguishing
 * active pipeline, won/fulfilled outcomes, and closed-lost/cancelled outcomes.
 */
export const CRM_STAGES: readonly CrmStageConfig[] = [
  {
    id: 'NEW_LEAD',
    label: 'Fresh Inquiries',
    shortLabel: 'New',
    group: 'active',
    color: 'border-l-sky-600 bg-sky-500/[0.04]',
    barColor: 'bg-sky-600',
    badge: 'bg-sky-500/10 text-sky-800 dark:text-sky-200 border-sky-500/25',
  },
  {
    id: 'CLAIMED',
    label: 'Claimed & Active',
    shortLabel: 'Claimed',
    group: 'active',
    color: 'border-l-cyan-600 bg-cyan-500/[0.04]',
    barColor: 'bg-cyan-600',
    badge: 'bg-cyan-500/10 text-cyan-900 dark:text-cyan-200 border-cyan-500/25',
  },
  {
    id: 'FOLLOW_UP',
    label: 'Follow Up',
    shortLabel: 'Follow-up',
    group: 'active',
    color: 'border-l-indigo-500 bg-indigo-500/[0.04]',
    barColor: 'bg-indigo-500',
    badge: 'bg-indigo-500/10 text-indigo-800 dark:text-indigo-200 border-indigo-500/25',
  },
  {
    id: 'QUOTE_SENT',
    label: 'Quote Dispatched',
    shortLabel: 'Quoted',
    group: 'active',
    color: 'border-l-violet-500 bg-violet-500/[0.04]',
    barColor: 'bg-violet-500',
    badge: 'bg-violet-500/10 text-violet-800 dark:text-violet-200 border-violet-500/25',
  },
  {
    id: 'NEGOTIATION',
    label: 'Negotiation',
    shortLabel: 'Negotiating',
    group: 'active',
    color: 'border-l-fuchsia-600 bg-fuchsia-500/[0.04]',
    barColor: 'bg-fuchsia-600',
    badge: 'bg-fuchsia-500/10 text-fuchsia-800 dark:text-fuchsia-200 border-fuchsia-500/25',
  },
  {
    id: 'PAYMENT_PENDING',
    label: 'Payment Pending',
    shortLabel: 'Payment due',
    group: 'active',
    color: 'border-l-[#C99A54] bg-[#C99A54]/[0.07]',
    barColor: 'bg-[#C99A54]',
    badge: 'bg-[#FBF1DE] text-[#73440A] dark:bg-[#C99A54]/20 dark:text-[#F5DFAF] border-[#C99A54]/40',
  },
  {
    id: 'PAYMENT_RECEIVED',
    label: 'Payment Received',
    shortLabel: 'Paid',
    group: 'won',
    color: 'border-l-lime-600 bg-lime-500/[0.05]',
    barColor: 'bg-lime-600',
    badge: 'bg-lime-500/12 text-lime-900 dark:text-lime-200 border-lime-600/25',
  },
  {
    id: 'CONFIRMED',
    label: 'Booked & Confirmed',
    shortLabel: 'Confirmed',
    group: 'won',
    color: 'border-l-emerald-700 bg-emerald-600/[0.05]',
    barColor: 'bg-emerald-700',
    badge: 'bg-[#E5F3EB] text-[#14532D] dark:bg-emerald-500/20 dark:text-[#96F2B5] border-emerald-700/25',
  },
  {
    id: 'COMPLETED',
    label: 'Trip Executed',
    shortLabel: 'Completed',
    group: 'won',
    color: 'border-l-teal-700 bg-teal-600/[0.05]',
    barColor: 'bg-teal-700',
    badge: 'bg-teal-500/12 text-teal-900 dark:text-teal-200 border-teal-700/25',
  },
  {
    id: 'LOST',
    label: 'Lost',
    shortLabel: 'Lost',
    group: 'closed',
    color: 'border-l-slate-500 bg-slate-500/[0.05]',
    barColor: 'bg-slate-500',
    badge: 'bg-slate-500/12 text-slate-700 dark:text-slate-200 border-slate-500/25',
  },
  {
    id: 'CANCELLED',
    label: 'Cancelled',
    shortLabel: 'Cancelled',
    group: 'closed',
    color: 'border-l-rose-600 bg-rose-500/[0.05]',
    barColor: 'bg-rose-600',
    badge: 'bg-[#FAE8E8] text-[#8A1C1C] dark:bg-rose-500/20 dark:text-[#FDB4B4] border-rose-600/25',
  },
] as const;

export const ACTIVE_CRM_STAGES = CRM_STAGES.filter((s) => s.group !== 'closed');
export const CLOSED_CRM_STAGES = CRM_STAGES.filter((s) => s.group === 'closed');

export const STAGE_CONFIG_BY_ID: Record<string, CrmStageConfig> = CRM_STAGES.reduce(
  (acc, stage) => {
    acc[stage.id] = stage;
    return acc;
  },
  {} as Record<string, CrmStageConfig>
);

export function normalizeLeadStage(stage?: string | null): CrmStageId {
  const key = String(stage || '').trim().toUpperCase();
  if (key in STAGE_CONFIG_BY_ID) {
    return key as CrmStageId;
  }
  return 'NEW_LEAD';
}

export function getStageConfig(stage?: string | null): CrmStageConfig {
  return STAGE_CONFIG_BY_ID[normalizeLeadStage(stage)] || CRM_STAGES[0];
}

export function isClosedOutcomeStage(stage?: string | null): boolean {
  const cfg = getStageConfig(stage);
  return cfg.group === 'closed';
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

/**
 * Formats INR values using Intl.NumberFormat('en-IN').
 * Distinguishes ₹0 (explicit zero) from unavailable / unpriced (null/undefined -> '—').
 */
export function formatInr(amount: number | null | undefined, options?: { unpricedLabel?: string }): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) {
    return options?.unpricedLabel ?? '—';
  }
  return inrFormatter.format(Math.round(amount));
}

export function formatIstTime(iso?: string | null): string {
  if (!iso) return 'Never synced';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return `${d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })} IST`;
}

export function formatIstDateTime(iso?: string | null): string {
  if (!iso) return 'Unknown';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return `${d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })} · ${formatIstTime(iso)}`;
}

export function formatIstDateShort(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  });
}
