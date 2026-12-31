import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { MarketplaceProductCard } from '@/components/marketplace/MarketplaceProductCard';
import { TripRequestWizard } from '@/components/marketplace/TripRequestWizard';
import { UniversalSearchEngine } from '@/components/marketplace/UniversalSearchEngine';
import { MarketplaceProvider } from '@/contexts/MarketplaceContext';
import * as marketplaceApi from '@/lib/marketplaceApi';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';

const mockUseAuth = vi.fn();

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => mockUseAuth(),
}));

vi.mock('@/contexts/CurrencyContext', () => ({
  useCurrency: () => ({
    currency: 'INR',
    config: { code: 'INR', symbol: '₹', flag: '🇮🇳' },
    formatPrice: (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`,
    setCurrency: vi.fn(),
  }),
}));

vi.mock('@/contexts/CartContext', () => ({
  useCart: () => ({
    cart: null,
    guestItems: [],
    itemCount: 0,
    isLoading: false,
    isSyncing: false,
    addItem: vi.fn().mockResolvedValue(true),
    removeGuestItem: vi.fn(),
    updateGuestQty: vi.fn(),
    setCartSummary: vi.fn(),
    refreshCart: vi.fn(),
  }),
}));

function LocationEcho() {
  const loc = useLocation();
  return <div data-testid="location-echo">{`${loc.pathname}${loc.search}`}</div>;
}

function buildProduct(overrides: Partial<MarketplaceProduct> = {}): MarketplaceProduct {
  return {
    id: 'pkg-test-1',
    itemType: 'PACKAGE',
    title: 'Gulmarg Alpine Powder Escape',
    category: 'Holiday Packages',
    destination: 'Gulmarg',
    durationLabel: '4N / 5D',
    image: '',
    images: [],
    priceInr: 32500,
    originalPriceInr: 36000,
    priceUnitLabel: 'per person',
    taxRatePct: 5,
    rating: null,
    reviewCount: 0,
    isNewListing: true,
    highlights: ['Gondola Fast-Track', 'Snow 4x4 Transfer'],
    inclusions: ['Breakfast', 'Chauffeur'],
    cancellationPolicy: 'Free reschedule 14 days prior',
    verifiedOperator: true,
    organization: {
      id: 'org-1',
      name: 'Alpine Kashmir Travels',
      slug: 'alpine-kashmir-travels',
      type: 'AGENCY',
      isMarketplaceVerified: true,
    },
    detailHref: '/packages/pkg-test-1',
    isFeatured: true,
    ...overrides,
  };
}

describe('Phase 4 Consumer Marketplace Components', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mockUseAuth.mockReturnValue({
      user: null,
      isAuthenticated: false,
      isLoading: false,
    });
  });

  it('renders honest New Listing badge when reviewCount is 0 and displays verified rating only when reviews exist', { timeout: 15_000 }, () => {
    const newPkg = buildProduct({ rating: null, reviewCount: 0, isNewListing: true });
    const { rerender } = render(
      <MemoryRouter>
        <MarketplaceProvider>
          <MarketplaceProductCard product={newPkg} />
        </MarketplaceProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('New Listing')).toBeInTheDocument();
    expect(screen.getByText('Alpine Kashmir Travels')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Alpine Kashmir Travels/i })).toHaveAttribute(
      'href',
      '/operators/alpine-kashmir-travels'
    );

    const reviewedPkg = buildProduct({ rating: 4.9, reviewCount: 24, isNewListing: false });
    rerender(
      <MemoryRouter>
        <MarketplaceProvider>
          <MarketplaceProductCard product={reviewedPkg} />
        </MarketplaceProvider>
      </MemoryRouter>
    );

    expect(screen.getByText('4.9')).toBeInTheDocument();
    expect(screen.getByText('(24)')).toBeInTheDocument();
  });

  it('toggles guest wishlist and comparison queue cleanly', () => {
    const pkg = buildProduct();
    render(
      <MemoryRouter>
        <MarketplaceProvider>
          <MarketplaceProductCard product={pkg} />
        </MarketplaceProvider>
      </MemoryRouter>
    );

    const wishBtn = screen.getByRole('button', { name: /Save Gulmarg Alpine Powder Escape to wishlist/i });
    fireEvent.click(wishBtn);
    expect(wishBtn).toHaveAttribute('aria-pressed', 'true');

    const cmpBtn = screen.getByRole('button', { name: /Compare Gulmarg Alpine Powder Escape/i });
    fireEvent.click(cmpBtn);
    expect(cmpBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps dates, rooms and party size when requesting a houseboat quote without a listing', async () => {
    const submit = vi.spyOn(marketplaceApi, 'submitMarketplaceQuoteRequest')
      .mockResolvedValue({ deduplicated: false, inquiry: { leadId: 'TRIP-1' } });
    try {
      render(
        <MemoryRouter initialEntries={['/explore?tab=stays&category=houseboat&destination=Srinagar&checkIn=2099-04-02&checkOut=2099-04-05&rooms=2&adults=3&children=1']}>
          <MarketplaceProvider>
            <TripRequestWizard open onOpenChange={vi.fn()} />
          </MarketplaceProvider>
        </MemoryRouter>
      );
      expect(screen.getByLabelText('Check-out')).toHaveValue('2099-04-05');
      expect(screen.getByLabelText('Rooms')).toHaveValue(2);
      fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Guest Traveller' } });
      fireEvent.change(screen.getByLabelText('Phone'), { target: { value: '+919876501234' } });
      fireEvent.click(screen.getByRole('checkbox', { name: /I consent/ }));
      fireEvent.click(screen.getByRole('button', { name: 'Send request' }));
      expect(await screen.findByText('Quote request sent')).toBeInTheDocument();
      expect(submit).toHaveBeenCalledWith(expect.objectContaining({
        destination: 'Srinagar', accommodation: 'Houseboat', checkIn: '2099-04-02', checkOut: '2099-04-05',
        rooms: 2, adultsCount: 3, childrenCount: 1, duration: '3 nights',
      }));
    } finally {
      submit.mockRestore();
    }
  });

  it('serializes UniversalSearchEngine tabs, destination, travellers & budget into /explore URL params', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <MarketplaceProvider>
          <Routes>
            <Route path="/" element={<UniversalSearchEngine />} />
            <Route path="/explore" element={<LocationEcho />} />
          </Routes>
        </MarketplaceProvider>
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('tab', { name: /^Experiences$/i }));
    fireEvent.change(screen.getByLabelText(/Destination/i), { target: { value: 'Gulmarg' } });
    fireEvent.change(screen.getByLabelText(/Budget/i), { target: { value: '50000' } });
    fireEvent.click(screen.getByRole('button', { name: /^Search$/i }));

    const url = screen.getByTestId('location-echo').textContent || '';
    expect(url).toContain('/explore?');
    expect(url).toContain('tab=experiences');
    expect(url).toContain('destination=Gulmarg');
    expect(url).toContain('maxPrice=50000');
  });
});
