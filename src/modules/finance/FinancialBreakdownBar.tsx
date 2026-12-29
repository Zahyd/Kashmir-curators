import React from 'react';
import { Wallet, Clock, ShieldCheck, Landmark } from 'lucide-react';
import { MetricCard } from '@/components/dds/MetricCard';
import { cn } from '@/lib/utils';

export interface FinancialBreakdownProps {
  collectedPaymentsInr?: number | null;
  pendingSettlementsInr?: number | null;
  supplierLiabilitiesInr?: number | null;
  recognizedRevenueInr?: number | null;
  loading?: boolean;
  className?: string;
}

function fmtInr(val?: number | null): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '—';
  return `₹${Math.round(val).toLocaleString('en-IN')}`;
}

/**
 * Clearly separates collected customer funds, pending settlements, supplier
 * liabilities, and recognized revenue. Renders "—" when any server figure
 * is absent — never approximates or fabricates financial metrics.
 */
export const FinancialBreakdownBar: React.FC<FinancialBreakdownProps> = ({
  collectedPaymentsInr = null,
  pendingSettlementsInr = null,
  supplierLiabilitiesInr = null,
  recognizedRevenueInr = null,
  loading = false,
  className,
}) => {
  return (
    <div className={cn('grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4', className)}>
      <MetricCard
        label="Collected customer payments"
        value={fmtInr(collectedPaymentsInr)}
        subtitle="Captured ledger receipts"
        icon={Wallet}
        tone="success"
        loading={loading}
      />
      <MetricCard
        label="Pending settlements"
        value={fmtInr(pendingSettlementsInr)}
        subtitle="Awaiting payout clearance"
        icon={Clock}
        tone="warning"
        loading={loading}
      />
      <MetricCard
        label="Supplier liabilities"
        value={fmtInr(supplierLiabilitiesInr)}
        subtitle="Due to hotels, cabs & hosts"
        icon={Landmark}
        tone="default"
        loading={loading}
      />
      <MetricCard
        label="Recognized revenue"
        value={fmtInr(recognizedRevenueInr)}
        subtitle="Earned after fulfilment"
        icon={ShieldCheck}
        tone="brand"
        loading={loading}
      />
    </div>
  );
};
