import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchVendorReliability } from '@/lib/marketplaceApi';
import { SupplierReliabilityBadge } from '@/components/dds/SupplierReliabilityBadge';
import { LoadingSkeleton } from '@/components/dds/LoadingSkeleton';
import { ErrorState } from '@/components/dds/ErrorState';

interface VendorReliabilityPanelProps {
  token?: string | null;
}

export const VendorReliabilityPanel: React.FC<VendorReliabilityPanelProps> = ({ token }) => {
  const query = useQuery({
    queryKey: ['vendor', 'reliability'],
    queryFn: () => fetchVendorReliability(token),
    enabled: Boolean(token),
    staleTime: 60_000,
    retry: 1,
  });

  if (query.isLoading) {
    return <LoadingSkeleton variant="detail" label="Loading reliability summary…" />;
  }
  if (query.isError || !query.data) {
    return (
      <ErrorState
        kind="unavailable"
        compact
        title="Reliability summary unavailable"
        message="Backend reliability metrics could not be loaded right now."
        onRetry={() => void query.refetch()}
      />
    );
  }

  return (
    <div className="space-y-2">
      <SupplierReliabilityBadge metrics={query.data} />
      <p className="text-[11px] text-[var(--dds-ink-muted)]">
        Percentages require at least 5 eligible completed/declined outcomes; response averages require 5 paired email confirmations.
      </p>
    </div>
  );
};
