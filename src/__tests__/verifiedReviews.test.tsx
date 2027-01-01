import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import ReviewSection from '@/components/reviews/ReviewSection';
import RateExperienceDrawer from '@/modules/customer-profile/components/RateExperienceDrawer';

describe('Phase 4 Pillar 2: Verified Reviews UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('renders honest zero-review state with no fake 4.8 or 80% bars', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          averageRating: null,
          reviewCount: 0,
          distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
          reviews: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(
      <MemoryRouter>
        <ReviewSection entityType="HOTEL" itemId="h-1" itemName="Cedar Sanctuary" variant="light" />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/No verified reviews yet/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/4\.8/)).not.toBeInTheDocument();
    expect(screen.queryByText(/80%/)).not.toBeInTheDocument();
  });

  it('renders published verified reviews and real rating distribution', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          averageRating: 4,
          reviewCount: 2,
          distribution: { 1: 0, 2: 0, 3: 1, 4: 0, 5: 1 },
          reviews: [
            {
              id: 'r-1',
              userName: 'Tariq Guest',
              rating: 5,
              comment: 'Exceptional hospitality.',
              verifiedBooking: true,
              date: '2026-12-20T00:00:00.000Z',
            },
            {
              id: 'r-2',
              userName: 'Meera Guest',
              rating: 3,
              comment: 'Good location, slow check-in.',
              verifiedBooking: true,
              date: '2026-12-19T00:00:00.000Z',
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(
      <MemoryRouter>
        <ReviewSection entityType="PACKAGE" itemId="pkg-1" itemName="Gulmarg Retreat" variant="light" />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('4.0')).toBeInTheDocument();
    });
    expect(screen.getByText('Exceptional hospitality.')).toBeInTheDocument();
    expect(screen.getByText('Good location, slow check-in.')).toBeInTheDocument();
    expect(screen.getAllByText(/Verified Booking/i)).toHaveLength(2);
  });

  it('submits a verified review via keyboard-accessible star selector and shows moderation notice', async () => {
    localStorage.setItem('token', 'fake-jwt');
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            eligible: [
              {
                entityType: 'DRIVER',
                itemId: 'drv-1',
                title: 'Yusuf Chauffeur',
                subtitle: 'Chauffeur · SXR → Gulmarg',
                completedAt: '2026-12-20T00:00:00.000Z',
                cabReservationId: 'cr-1',
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ reviews: [] }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ message: 'Submitted for moderation.' }),
          { status: 201 }
        )
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ eligible: [] }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            reviews: [
              {
                id: 'r-new',
                entityType: 'DRIVER',
                itemId: 'drv-1',
                rating: 4,
                comment: 'Smooth winter drive',
                moderationStatus: 'PENDING',
                rejectionReason: null,
                createdAt: '2026-12-30T00:00:00.000Z',
              },
            ],
          }),
          { status: 200 }
        )
      );

    render(<RateExperienceDrawer open onOpenChange={() => {}} />);

    await waitFor(() => {
      expect(screen.getByText('Yusuf Chauffeur')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: /Write Review/i }));
    const star3 = screen.getByRole('radio', { name: /3 stars/i });
    fireEvent.click(star3);
    fireEvent.keyDown(star3, { key: 'ArrowRight' });
    fireEvent.change(screen.getByLabelText(/Share your experience/i), {
      target: { value: 'Smooth winter drive' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Submit for Moderation/i }));

    await waitFor(() => {
      expect(screen.getByText(/Under Review/i)).toBeInTheDocument();
    });
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/reviews'),
      expect.objectContaining({
        method: 'POST',
        body: expect.stringContaining('"rating":4'),
      })
    );
  });
});
