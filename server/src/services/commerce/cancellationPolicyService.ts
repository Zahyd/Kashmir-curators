export interface CancellationSlab {
  minHoursBefore: number;
  refundPct: number;
  label: string;
}

export interface CancellationQuote {
  serviceStartAt: string;
  hoursUntilStart: number;
  daysUntilStart: number;
  appliedSlab: CancellationSlab;
  totalAmountInr: number;
  refundPct: number;
  refundAmountInr: number;
  cancellationFeeInr: number;
  slabs: CancellationSlab[];
}

export const DEFAULT_CANCELLATION_SLABS: CancellationSlab[] = [
  { minHoursBefore: 14 * 24, refundPct: 100, label: 'More than 14 days before arrival — full refund' },
  { minHoursBefore: 7 * 24, refundPct: 75, label: '7 to 14 days before arrival — 75% refund' },
  { minHoursBefore: 48, refundPct: 50, label: '48 hours to 7 days before arrival — 50% refund' },
  { minHoursBefore: 0, refundPct: 0, label: 'Within 48 hours of arrival — non-refundable' },
];

/**
 * Pure paise-accurate tiered cancellation calculator.
 */
export function computeCancellationQuote(input: {
  totalAmountInr: number;
  serviceStartDate: Date | string;
  now?: Date;
  customSlabs?: CancellationSlab[];
}): CancellationQuote {
  const start = new Date(input.serviceStartDate);
  const now = input.now || new Date();
  const totalP = Math.max(0, Math.round(Number(input.totalAmountInr || 0) * 100));

  const slabs =
    Array.isArray(input.customSlabs) && input.customSlabs.length > 0
      ? [...input.customSlabs].sort((a, b) => b.minHoursBefore - a.minHoursBefore)
      : DEFAULT_CANCELLATION_SLABS;

  const diffMs = start.getTime() - now.getTime();
  const hoursUntilStart = Math.round((diffMs / (1000 * 60 * 60)) * 10) / 10;
  const daysUntilStart = Math.max(0, Math.floor(hoursUntilStart / 24));

  const appliedSlab =
    slabs.find((s) => hoursUntilStart >= s.minHoursBefore) ||
    slabs[slabs.length - 1];

  const refundPct = Math.max(0, Math.min(100, Number(appliedSlab.refundPct || 0)));
  const refundP = Math.round(totalP * (refundPct / 100));
  const feeP = totalP - refundP;

  return {
    serviceStartAt: start.toISOString(),
    hoursUntilStart: Math.max(0, hoursUntilStart),
    daysUntilStart,
    appliedSlab,
    totalAmountInr: totalP / 100,
    refundPct,
    refundAmountInr: refundP / 100,
    cancellationFeeInr: feeP / 100,
    slabs,
  };
}
