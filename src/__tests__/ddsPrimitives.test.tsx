import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CurrencyProvider } from '@/contexts/CurrencyContext';
import { BRAND_CONFIG, formatBrandTitle } from '@/config/brand';
import { PriceBreakdown } from '@/components/dds/PriceBreakdown';
import { ReviewSummary } from '@/components/dds/ReviewSummary';
import { MapExplorer } from '@/components/dds/MapExplorer';
import { SearchDock } from '@/components/dds/SearchDock';

const mockNavigate = vi.fn();
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

vi.mock('@/contexts/MarketplaceContext', () => ({
  useMarketplace: () => ({
    trackEvent: vi.fn(),
    isInWishlist: () => false,
    toggleWishlist: vi.fn(),
    isInCompare: () => false,
    toggleCompare: vi.fn(),
  }),
}));

describe('Destination Design System (DDS) Core Primitives', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
    localStorage.clear();
  });

  it('keeps Kashmir Curators live in BRAND_CONFIG and formats SEO titles safely', () => {
    expect(BRAND_CONFIG.name).toBe('Kashmir Curators');
    expect(formatBrandTitle('Gulmarg Skiing')).toBe('Gulmarg Skiing | Kashmir Curators');
    expect(formatBrandTitle('Kashmir Curators — Marketplace')).toBe('Kashmir Curators — Marketplace');
  });

  it('computes transparent PriceBreakdown totals including extra lines and taxes', () => {
    render(
      <CurrencyProvider>
        <PriceBreakdown
          baseAmountInr={10000}
          quantity={2}
          unitLabel="traveller"
          taxRatePct={5}
          extraLines={[{ label: 'Early bird savings', amountInr: -2000, emphasis: 'discount' }]}
        />
      </CurrencyProvider>
    );

    // Subtotal 20,000 - 2,000 = 18,000; 5% GST = 900; Total = 18,900
    expect(screen.getByText(/Taxes & statutory GST \(5%\)/i)).toBeInTheDocument();
    expect(screen.getByText(/18,900/)).toBeInTheDocument();
  });

  it('never fabricates review scores when reviewCount is 0', () => {
    render(<ReviewSummary rating={null} reviewCount={0} />);
    expect(screen.getByText(/Awaiting first guest reviews/i)).toBeInTheDocument();
  });

  it('serializes SearchDock multimodal query state into /explore URL parameters', () => {
    render(
      <MemoryRouter>
        <SearchDock />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('tab', { name: /^Stays$/i }));
    fireEvent.change(screen.getByLabelText('Destination'), { target: { value: 'Gulmarg' } });
    fireEvent.click(screen.getByRole('button', { name: /^Search$/i }));

    expect(mockNavigate).toHaveBeenCalledWith(expect.stringContaining('/explore?'));
    const targetUrl = mockNavigate.mock.calls[0][0] as string;
    expect(targetUrl).toContain('tab=stays');
    expect(targetUrl).toContain('destination=Gulmarg');
    expect(targetUrl).toContain('adults=2');
    expect(targetUrl).toContain('rooms=1');
  });

  it('synchronizes MapExplorer sector selection callbacks cleanly', () => {
    const onSelect = vi.fn();
    render(<MapExplorer selectedDestination="" onSelectDestination={onSelect} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Pahalgam/i })[0]);
    expect(onSelect).toHaveBeenCalledWith('Pahalgam');
  });
});
