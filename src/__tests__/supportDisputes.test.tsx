import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import SupportDisputesPanel from '@/modules/support/SupportDisputesPanel';
import { SupportInboxDesk } from '@/modules/customer-profile/components/SupportInboxDesk';

describe('Phase 4 Pillar 3: Support & Reliability Appeals UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('distinguishes desk replies from traveler messages and renders bookingRef in SupportInboxDesk', () => {
    render(
      <MemoryRouter>
        <SupportInboxDesk
          userName="Amina"
          bookings={[]}
          messages={[
            {
              id: 'KC-SUP-AAA1',
              sender: 'traveler',
              category: 'BOOKING',
              bookingRef: 'bkg-1',
              message: 'Please confirm pickup time.',
              status: 'IN_PROGRESS',
              createdAt: '2026-12-20T10:00:00.000Z',
            },
            {
              id: 'KC-SUP-AAA1',
              sender: 'desk',
              category: 'BOOKING',
              bookingRef: 'bkg-1',
              message: 'Chauffeur arrives at 09:00 IST.',
              status: 'WAITING_CUSTOMER',
              createdAt: '2026-12-20T10:15:00.000Z',
            },
          ]}
          loading={false}
          error={null}
          isOffline={false}
          onRetry={() => {}}
          onSendMessage={async () => true}
          onOpenAi={() => {}}
        />
      </MemoryRouter>
    );

    expect(screen.getByText('Operations Desk')).toBeInTheDocument();
    expect(screen.getByText('You')).toBeInTheDocument();
    expect(screen.getByText('Chauffeur arrives at 09:00 IST.')).toBeInTheDocument();
    expect(screen.getAllByText(/Ref: bkg-1/i)).toHaveLength(2);
  });

  it('requires a booking or reservation reference for supplier reliability appeals', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ tickets: [] }), { status: 200 })
    );

    render(<SupportDisputesPanel mode="supplier" token="sup-tok" />);
    await waitFor(() => {
      expect(screen.getByText(/No tickets or appeals filed yet/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /New Ticket \/ Appeal/i }));
    fireEvent.change(screen.getByLabelText(/Subject/i), { target: { value: 'Unfair decline penalty' } });
    fireEvent.change(screen.getByLabelText(/Evidence/i), { target: { value: 'Road closed by traffic police.' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Ticket/i }));

    // Should not call POST without bookingId or hotelReservationId
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });
});
