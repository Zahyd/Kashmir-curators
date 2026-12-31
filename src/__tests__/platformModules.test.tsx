import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { SupplierReliabilityBadge } from '@/components/dds/SupplierReliabilityBadge';
import { FinancialBreakdownBar } from '@/modules/finance/FinancialBreakdownBar';
import { TripContinuityCenter } from '@/modules/continuity/TripContinuityCenter';
import { TripCostCalculator } from '@/modules/calculator/TripCostCalculator';
import { ListingSeasonalRatesManager } from '@/modules/vendor/components/ListingSeasonalRatesManager';
import {
  NorthKashmirSpotlightSection,
  StorefrontPlannerAndCalculatorSection,
} from '@/components/marketplace/StorefrontShowcaseSections';
import NorthKashmirCommunity from '@/pages/NorthKashmirCommunity';
import { inventoryApi } from '@/modules/inventory/inventoryApi';

vi.mock('@/components/dds/shells/PublicMarketplaceShell', () => ({
  PublicMarketplaceShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/components/marketplace/MarketplaceMobileBottomBar', () => ({
  MarketplaceMobileBottomBar: () => null,
}));

function withQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('SupplierReliabilityBadge', () => {
  it('shows honest insufficient-history state when backend metrics are absent', () => {
    render(<SupplierReliabilityBadge metrics={{ verified: true, completedBookings: 0, fulfilmentPct: null }} />);
    expect(screen.getByText('Verified supplier')).toBeInTheDocument();
    expect(screen.getByText(/Insufficient booking history/i)).toBeInTheDocument();
  });

  it('displays server-calculated fulfilment and response time when history exists', () => {
    render(
      <SupplierReliabilityBadge
        metrics={{
          verified: true,
          completedBookings: 18,
          fulfilmentPct: 94,
          avgResponseMinutes: 22,
          updatedAt: '2026-12-29T10:00:00.000Z',
        }}
      />
    );
    expect(screen.getByText(/94% fulfilment \(18 completed\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Avg response 22 min/i)).toBeInTheDocument();
  });

  it('keeps completed count and response time visible when fulfilmentPct is suppressed', () => {
    render(
      <SupplierReliabilityBadge
        metrics={{
          verified: true,
          completedBookings: 3,
          fulfilmentPct: null,
          avgResponseMinutes: 19,
        }}
      />
    );
    expect(screen.getByText(/3 completed/i)).toBeInTheDocument();
    expect(screen.getByText(/Avg response 19 min/i)).toBeInTheDocument();
    expect(screen.getByText(/Insufficient booking history/i)).toBeInTheDocument();
  });
});

describe('FinancialBreakdownBar', () => {
  it('separates funds and renders dashes instead of fabricated values when null', () => {
    render(
      <FinancialBreakdownBar
        collectedPaymentsInr={150000}
        pendingSettlementsInr={40000}
        supplierLiabilitiesInr={95000}
        recognizedRevenueInr={null}
      />
    );
    expect(screen.getByText('₹1,50,000')).toBeInTheDocument();
    expect(screen.getByText('₹40,000')).toBeInTheDocument();
    expect(screen.getByText('₹95,000')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});

describe('TripContinuityCenter', () => {
  it('treats unretrievable advisories as unknown instead of claiming routes are open', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network down'));
    withQuery(<TripContinuityCenter mode="traveler" />);

    await waitFor(
      () => {
        expect(screen.getByText(/Could not verify current route advisories/i)).toBeInTheDocument();
        expect(screen.getByText(/Treat route conditions as unknown/i)).toBeInTheDocument();
      },
      { timeout: 3000 }
    );
  });

  it('does not call affected-bookings in traveler mode', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ advisories: [] }), { status: 200 })
    );
    withQuery(<TripContinuityCenter mode="traveler" />);

    await waitFor(() => {
      expect(screen.getByText(/No published disruption advisories/i)).toBeInTheDocument();
    });
    const calledUrls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(calledUrls.some((u) => u.includes('/disruptions/affected-bookings'))).toBe(false);
  });

  it('loads affected-bookings in admin mode and labels APPROVED proposals as temporary holds', async () => {
    const futureIso = new Date(Date.now() + 10 * 60_000).toISOString();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/advisories')) {
        return new Response(JSON.stringify({ advisories: [] }), { status: 200 });
      }
      if (url.includes('/disruptions/affected-bookings')) {
        return new Response(
          JSON.stringify({
            impacts: [
              {
                id: 'imp-1',
                affectedDestination: 'Pahalgam',
                impactLevel: 'High',
                status: 'OPEN',
                bookingId: 'bkg-1234567890',
                proposals: [
                  {
                    id: 'prop-1',
                    impactId: 'imp-1',
                    bookingId: 'bkg-1234567890',
                    entityType: 'HOTEL',
                    itemId: 'hotel-abc123',
                    startDate: '2026-12-30',
                    endDate: '2026-12-31',
                    quantity: 1,
                    partySize: 2,
                    priceSnapshot: { currency: 'INR', days: [], totalPaise: 900000 },
                    status: 'APPROVED',
                    holdExpiresAt: futureIso,
                  },
                ],
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    withQuery(<TripContinuityCenter mode="admin" token="staff-tok" />);

    await waitFor(() => {
      expect(screen.getByText(/Temporary hold acquired/i)).toBeInTheDocument();
      expect(screen.getByText(/Affected bookings & recovery proposals \(1\)/i)).toBeInTheDocument();
    });
    const calledUrls = fetchSpy.mock.calls.map((c) => String(c[0]));
    expect(calledUrls.some((u) => u.includes('/disruptions/affected-bookings'))).toBe(true);
  });

  it('fetches scoped proposal inboxes for traveler, agent, and supplier modes with accurate action buttons', async () => {
    const futureIso = new Date(Date.now() + 20 * 60_000).toISOString();
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/advisories')) {
        return new Response(JSON.stringify({ advisories: [] }), { status: 200 });
      }
      if (url.includes('/disruptions/my-proposals')) {
        return new Response(
          JSON.stringify({
            proposals: [
              {
                id: 'p-trav-1',
                impactId: 'imp-1',
                bookingId: 'bkg-1',
                entityType: 'HOTEL',
                itemId: 'h-1',
                startDate: '2099-03-01',
                endDate: '2099-03-02',
                quantity: 1,
                partySize: 2,
                priceSnapshot: { currency: 'INR', days: [], totalPaise: 1200000 },
                originalPricePaise: 1000000,
                priceDeltaPaise: 200000,
                status: 'PROPOSED',
                expiresAt: futureIso,
                originalItemName: 'Old Lake Hotel',
                replacementTitle: 'New Cedar Stay',
                auditHistory: [{ status: 'PROPOSED', actorRole: 'operations', at: new Date().toISOString() }],
              },
            ],
            pagination: { total: 1, page: 1, limit: 10, totalPages: 1 },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/disruptions/supplier-proposals')) {
        return new Response(
          JSON.stringify({
            proposals: [
              {
                id: 'p-sup-1',
                impactId: 'imp-1',
                bookingId: 'bkg-1',
                entityType: 'HOTEL',
                itemId: 'h-1',
                startDate: '2099-03-01',
                endDate: '2099-03-02',
                quantity: 1,
                partySize: 2,
                priceSnapshot: { currency: 'INR', days: [], totalPaise: 1200000 },
                status: 'APPROVED',
                holdExpiresAt: futureIso,
                replacementTitle: 'New Cedar Stay',
              },
            ],
            pagination: { total: 1, page: 1, limit: 10, totalPages: 1 },
          }),
          { status: 200 }
        );
      }
      return new Response('{}', { status: 404 });
    });

    const { unmount } = withQuery(<TripContinuityCenter mode="traveler" token="trav-tok" />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Approve & hold/i })).toBeInTheDocument();
      expect(screen.getAllByText(/New Cedar Stay/i).length).toBeGreaterThanOrEqual(1);
    });
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('/disruptions/my-proposals'))).toBe(true);
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('/disruptions/affected-bookings'))).toBe(false);
    unmount();

    withQuery(<TripContinuityCenter mode="supplier" token="sup-tok" />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Confirm availability/i })).toBeInTheDocument();
    });
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('/disruptions/supplier-proposals'))).toBe(true);
  });
});

describe('ListingSeasonalRatesManager', () => {
  it('surfaces a 409 stale-record conflict banner on save collision', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      if (init?.method === 'POST') {
        return new Response(JSON.stringify({ error: 'Overlapping active seasonal rule' }), { status: 409 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    withQuery(
      <ListingSeasonalRatesManager
        token="vendor-tok"
        listings={[{ id: 'lst-1', title: 'Orchard Cottage', category: 'HOMESTAY' }]}
      />
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Season name/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Season name/i), { target: { value: 'Tulip Peak' } });
    fireEvent.click(screen.getByRole('button', { name: /Add rule/i }));

    await waitFor(() => {
      expect(screen.getByText(/Overlapping active seasonal rule/i)).toBeInTheDocument();
    });
  });
});

describe('NorthKashmirCommunity', () => {
  it('renders Withheld instead of ₹0 when community payouts are suppressed', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/marketplace/community/impact')) {
        return new Response(
          JSON.stringify({
            regions: [
              {
                region: 'Sopore',
                verifiedBusinesses: 2,
                activeListings: 4,
                completedExperiences: 6,
                supplierEarningsInr: null,
              },
            ],
            totals: {
              verifiedBusinesses: 2,
              activeListings: 4,
              completedExperiences: 6,
              supplierEarningsInr: null,
            },
            computedAt: '2026-12-30T00:00:00.000Z',
          }),
          { status: 200 }
        );
      }
      if (url.includes('/marketplace/catalog')) {
        return new Response(JSON.stringify({ items: [], total: 0, page: 1, limit: 12 }), { status: 200 });
      }
      if (url.includes('/weather/alerts')) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });

    withQuery(
      <MemoryRouter>
        <NorthKashmirCommunity />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Withheld')).toBeInTheDocument();
      expect(screen.getByText(/payouts withheld/i)).toBeInTheDocument();
    });
  });
});

describe('StorefrontShowcaseSections', () => {
  it('renders North Kashmir spotlight with all 9 corridors and Withheld payouts when suppressed', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          regions: [],
          totals: { verifiedBusinesses: 2, activeListings: 3, completedExperiences: 5, supplierEarningsInr: null },
          computedAt: '2026-12-30T00:00:00.000Z',
        }),
        { status: 200 }
      )
    );

    withQuery(
      <MemoryRouter>
        <NorthKashmirSpotlightSection />
      </MemoryRouter>
    );

    for (const town of ['Rafiabad', 'Watergam', 'Sopore', 'Wular Lake', 'Baramulla', 'Kupwara', 'Lolab', 'Bangus', 'Gurez']) {
      expect(screen.getByRole('button', { name: town })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole('button', { name: 'Gurez' }));
    expect(screen.getByText(/Kishanganga valley/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Withheld')).toBeInTheDocument();
    });
  });

  it('does not call /inventory/availability when unauthenticated on the public landing page', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([]), { status: 200 })
    );
    withQuery(
      <MemoryRouter>
        <StorefrontPlannerAndCalculatorSection products={[]} advisories={[]} isAuthenticated={false} />
      </MemoryRouter>
    );
    expect(screen.getByRole('link', { name: /Sign in for live rates/i })).toBeInTheDocument();
    expect(fetchSpy.mock.calls.some((c) => String(c[0]).includes('/inventory/availability'))).toBe(false);
  });
});

describe('TripCostCalculator', () => {
  it('fetches authoritative server totals from inventoryApi.checkAvailability', async () => {
    const spy = vi.spyOn(inventoryApi, 'checkAvailability').mockResolvedValue({
      state: 'AVAILABLE',
      availabilityStatus: 'AVAILABLE',
      availableUnits: 3,
      price: {
        currency: 'INR',
        days: [{ date: '2026-12-30', unitPaise: 1200000 }],
        totalPaise: 1200000,
      },
      version: 'a'.repeat(64),
      lastVerifiedAt: '2026-12-29T10:00:00.000Z',
      stale: false,
      checkedAt: '2026-12-29T10:01:00.000Z',
      validUntil: '2026-12-29T10:01:30.000Z',
      canHold: true,
      bookingEligibility: 'REQUEST_TO_BOOK',
    });

    render(
      <TripCostCalculator
        options={[{ entityType: 'HOTEL', itemId: 'h1', title: 'Cedar Lodge' }]}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Calculate/i }));

    await waitFor(() => {
      expect(spy).toHaveBeenCalledTimes(1);
      expect(screen.getByText(/Server-calculated rate \(INR\)/i)).toBeInTheDocument();
      expect(screen.getAllByText('₹12,000').length).toBeGreaterThan(0);
    });
  });
});
