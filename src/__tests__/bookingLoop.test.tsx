import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QuoteViewBadge } from '@/components/booking/QuoteViewBadge';
import SupplierConfirm from '@/pages/SupplierConfirm';

describe('Phase 5 Booking Loop UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders honest QuoteViewBadge states without fabricating opens', () => {
    const { rerender } = render(<QuoteViewBadge quoteViewCount={0} stage="QUOTE_SENT" />);
    expect(screen.getByText('Not opened yet')).toBeTruthy();

    rerender(
      <QuoteViewBadge
        quoteViewCount={3}
        quoteFirstViewedAt={new Date(Date.now() - 60_000).toISOString()}
        quoteLastViewedAt={new Date(Date.now() - 60_000).toISOString()}
        stage="QUOTE_SENT"
      />
    );
    expect(screen.getByText(/Opened 3×/)).toBeTruthy();

    const { container } = render(<QuoteViewBadge quoteViewCount={0} stage="NEW_LEAD" />);
    expect(container.textContent).toBe('');
  });

  it('renders 1-tap WhatsApp SupplierConfirm desk and handles confirm submission', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            isExpired: false,
            entityType: 'BOOKING',
            supplierName: 'Captain Tariq',
            itemTitle: 'Nigeen Heritage Boat',
            summary: { guestLabel: 'Aamir K.', scheduleLabel: '12 Jan 2027' },
            status: 'PENDING',
            expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            success: true,
            status: 'CONFIRMED',
            confirmationRef: 'HB-104',
            respondedAt: new Date().toISOString(),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    render(
      <MemoryRouter initialEntries={['/confirm/' + 'a'.repeat(64)]}>
        <Routes>
          <Route path="/confirm/:token" element={<SupplierConfirm />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Nigeen Heritage Boat')).toBeTruthy());
    expect(screen.getByText('Aamir K.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Confirm Availability/i }));
    fireEvent.change(screen.getByLabelText(/Reference/i), { target: { value: 'HB-104' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Confirm/i }));

    await waitFor(() => expect(screen.getByText('HB-104')).toBeTruthy());
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
