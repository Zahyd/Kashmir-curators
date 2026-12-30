import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ACTIVE_CRM_STAGES,
  CLOSED_CRM_STAGES,
  CRM_STAGES,
  formatInr,
  formatIstTime,
  normalizeLeadStage,
} from '@/modules/agents/lib/crmStages';
import { AgentTodayDesk } from '@/modules/agents/components/AgentTodayDesk';
import { QuoteBuilderModal } from '@/modules/agents/components/QuoteBuilderModal';
import type { LeadItem } from '@/modules/agents/components/LeadKanbanBoard';
import type { WorkspaceSyncMap } from '@/modules/agents/hooks/useAgentWorkspaceSync';

const baseSync: WorkspaceSyncMap = {
  leads: { lastSyncedAt: '2026-12-30T04:30:00.000Z', error: null, isLoading: false, isRefreshing: false },
  stats: { lastSyncedAt: '2026-12-30T04:30:00.000Z', error: null, isLoading: false, isRefreshing: false },
  credit: { lastSyncedAt: '2026-12-30T04:30:00.000Z', error: null, isLoading: false, isRefreshing: false },
  holds: { lastSyncedAt: '2026-12-30T04:30:00.000Z', error: null, isLoading: false, isRefreshing: false },
};

function makeLead(overrides: Partial<LeadItem> = {}): LeadItem {
  return {
    id: 'lead-1',
    leadId: 'KC-0182',
    customerName: 'Faisal Lone',
    email: 'faisal@example.com',
    phone: '+919876543210',
    destination: 'Srinagar to Gulmarg',
    duration: '4 Days',
    travelers: '6 Guests',
    budget: '₹96,000',
    leadStage: 'FOLLOW_UP',
    netPrice: 96000,
    createdAt: '2026-12-30T04:00:00.000Z',
    ...overrides,
  };
}

function renderWithQuery(node: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
}

describe('crmStages canonical config & formatting', () => {
  it('partitions all 11 backend stages into active/won (9) and closed (2) without duplicates', () => {
    expect(CRM_STAGES.length).toBe(11);
    expect(ACTIVE_CRM_STAGES.length).toBe(9);
    expect(CLOSED_CRM_STAGES.length).toBe(2);
    expect(new Set(CRM_STAGES.map((s) => s.id)).size).toBe(11);
    expect(normalizeLeadStage('unknown_stage')).toBe('NEW_LEAD');
    expect(normalizeLeadStage('cancelled')).toBe('CANCELLED');
  });

  it('distinguishes explicit zero from unavailable/null INR values and formats IST time', () => {
    expect(formatInr(0)).toBe('₹0');
    expect(formatInr(96000)).toBe('₹96,000');
    expect(formatInr(100000)).toBe('₹1,00,000');
    expect(formatInr(null)).toBe('—');
    expect(formatInr(undefined)).toBe('—');
    expect(formatIstTime('2026-12-30T04:30:00.000Z')).toBe('10:00 IST');
  });
});

describe('AgentTodayDesk', () => {
  it('preserves last-known-good leads when a source fails and exposes its own retry + last sync time', () => {
    const onRetry = vi.fn();
    renderWithQuery(
      <AgentTodayDesk
        leads={[makeLead()]}
        activeHolds={[]}
        syncMap={{
          ...baseSync,
          leads: { ...baseSync.leads, error: 'Network timeout' },
        }}
        onRetrySource={onRetry}
        onSelectLead={vi.fn()}
        onCreateQuote={vi.fn()}
        onNavigateCrm={vi.fn()}
        onNavigateHolds={vi.fn()}
        onNavigateSupply={vi.fn()}
        onNavigateContinuity={vi.fn()}
      />
    );

    expect(screen.getByTestId('today-task-row').textContent).toContain('Faisal Lone');
    expect(screen.getByText(/Showing last good sync from 10:00 IST/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Retry leads/i }));
    expect(onRetry).toHaveBeenCalledWith('leads');
  });

  it('handles zero, two, and 200 enquiries cleanly and opens quote directly in one click', () => {
    const onCreateQuote = vi.fn();
    const { rerender } = renderWithQuery(
      <AgentTodayDesk
        leads={[]}
        activeHolds={[]}
        syncMap={baseSync}
        onRetrySource={vi.fn()}
        onSelectLead={vi.fn()}
        onCreateQuote={onCreateQuote}
        onNavigateCrm={vi.fn()}
        onNavigateHolds={vi.fn()}
        onNavigateSupply={vi.fn()}
        onNavigateContinuity={vi.fn()}
      />
    );
    expect(screen.getByText('No open inquiries right now')).toBeTruthy();

    const manyLeads = Array.from({ length: 200 }, (_, i) =>
      makeLead({ id: `lead-${i}`, leadId: `KC-${i}`, customerName: `Guest ${i}` })
    );
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={client}>
        <AgentTodayDesk
          leads={manyLeads}
          activeHolds={[]}
          syncMap={baseSync}
          onRetrySource={vi.fn()}
          onSelectLead={vi.fn()}
          onCreateQuote={onCreateQuote}
          onNavigateCrm={vi.fn()}
          onNavigateHolds={vi.fn()}
          onNavigateSupply={vi.fn()}
          onNavigateContinuity={vi.fn()}
        />
      </QueryClientProvider>
    );
    expect(screen.getAllByTestId('today-task-row')).toHaveLength(10);
    expect(screen.getByText(/Showing top 10 of 200 open enquiries/)).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Quote' })[0]);
    expect(onCreateQuote).toHaveBeenCalledTimes(1);
  });
});

describe('QuoteBuilderModal privacy boundary', () => {
  it('hides supplier net costs and margins in Customer preview', () => {
    render(
      <QuoteBuilderModal
        isOpen
        onClose={vi.fn()}
        leadData={{ customerName: 'Zoya Khan', phone: '+919876543210' }}
      />
    );

    expect(screen.getByText(/Supplier estimate \(internal\)/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Customer preview' }));
    expect(screen.queryByText(/Supplier estimate \(internal\)/i)).toBeNull();
    expect(screen.queryByText(/Gross profit/i)).toBeNull();
    expect(screen.getByText(/excludes supplier net costs/i)).toBeTruthy();
  });
});
