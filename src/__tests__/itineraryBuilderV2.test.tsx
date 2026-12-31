import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  applyMarkupPctToDays,
  buildLocalWhatsAppPreviewText,
  computeFinancialSummary,
  computeIstDateOffset,
  normalizeEnvelope,
  stripInternalFieldsForPreview,
} from '@/components/itinerary/types';
import ItineraryBuilder from '@/components/sales/ItineraryBuilder';
import PublicItinerary from '@/pages/PublicItinerary';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ token: null, user: null }),
}));

vi.mock('@/hooks/useCMSData', () => ({
  useHotels: () => ({
    data: [
      {
        id: 'hotel-db-1',
        name: 'Nigeen Royal Cedar Houseboat',
        location: 'Nigeen Lake',
        starRating: 5,
        rating: 4.9,
        reviewCount: 12,
        pricePerNight: 14000,
        image: 'https://cdn.example.com/nigeen.jpg',
        description: 'Heritage houseboat',
        amenities: ['Heater'],
        roomTypes: [{ id: 'r1', name: 'Royal Deck Suite', price: 14000, capacity: 2 }],
      },
    ],
  }),
  useCabs: () => ({
    data: [
      {
        id: 'cab-db-1',
        type: 'SUV',
        name: 'Toyota Innova Crysta',
        capacity: 6,
        pricePerKm: 22,
        basePrice: 3500,
        image: '',
        features: ['Heater'],
      },
    ],
  }),
}));

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const baseInquiry = {
  id: 'inq-v2-test',
  customerName: 'Amina Sheikh',
  phone: '+919876543210',
  email: 'amina@example.com',
  destination: 'Gulmarg & Nigeen',
  duration: '2 Days',
  travelers: '2 Adults',
  status: 'Active',
  netPrice: 42000,
  createdAt: '2026-12-01T10:00:00Z',
};

describe('Itinerary Builder v2 helpers & privacy sanitizers', () => {
  it('computes IST calendar day offsets without UTC shifting', () => {
    expect(computeIstDateOffset('2027-01-31', 1)).toBe('2027-02-01');
    expect(computeIstDateOffset('2027-01-10', 3)).toBe('2027-01-13');
  });

  it('calculates net cost, tax, selling total, margin and deposit accurately', () => {
    const env = normalizeEnvelope({
      version: 2,
      taxPct: 5,
      advancePct: 25,
      days: [
        {
          day: 1,
          title: 'Arrival',
          hotelNetCost: 8000,
          transportNetCost: 2000,
          hotelPrice: 12000,
          transportPrice: 3000,
        },
        {
          day: 2,
          title: 'Gulmarg',
          hotelNetCost: 10000,
          hotelPrice: 15000,
        },
      ],
    });
    const summary = computeFinancialSummary(env.days, env);
    expect(summary.totalNetCost).toBe(20000);
    expect(summary.baseSellSubtotal).toBe(30000);
    expect(summary.taxAmount).toBe(1500);
    expect(summary.grandTotalSelling).toBe(31500);
    expect(summary.grossProfit).toBe(10000);
    expect(summary.marginPct).toBe(33.3);
    expect(summary.suggestedAdvanceInr).toBe(7875);

    const marked = applyMarkupPctToDays([{ day: 1, title: 'D1', activities: '', inclusions: [], exclusions: [], hotelNetCost: 10000 }], 20);
    expect(marked[0].hotelPrice).toBe(12000);
  });

  it('strips internal commercial fields in preview and WhatsApp text', () => {
    const env = normalizeEnvelope({
      version: 2,
      title: 'Private Kashmir',
      markupPct: 25,
      internalSummaryNote: 'SECRET_MARGIN',
      inclusions: ['MAP Dinner'],
      days: [
        {
          day: 1,
          title: 'Srinagar',
          hotelName: 'Nigeen Cedar',
          hotelNetCost: 7777,
          transportNetCost: 3333,
          vendorReference: 'CRS-SECRET-99',
          internalNotes: 'Cash settlement only',
        },
      ],
    });
    const stripped = JSON.stringify(stripInternalFieldsForPreview(env));
    expect(stripped).not.toContain('7777');
    expect(stripped).not.toContain('CRS-SECRET-99');
    expect(stripped).not.toContain('SECRET_MARGIN');
    expect(stripped).not.toContain('Cash settlement');

    const wa = buildLocalWhatsAppPreviewText({
      agencyName: 'Kashmir Curators',
      customerName: 'Amina',
      destination: 'Srinagar',
      duration: '1 Day',
      travelers: '2 Adults',
      sellingPriceInr: 25000,
      envelope: env,
      shareUrl: 'https://kashmir-curators.vercel.app/itinerary/inq-v2-test',
      mode: 'FULL_SUMMARY',
    });
    expect(wa).toContain('25,000');
    expect(wa).not.toContain('7777');
    expect(wa).not.toContain('CRS-SECRET-99');
    expect(wa).not.toContain('Cash settlement');
  });
});

describe('ItineraryBuilder RBAC & WhatsApp share workflow', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('shows internal commercial desk for sales and logs honest WhatsApp fallback when Meta API is unconfigured', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/inquiries/inq-v2-test/itinerary')) {
        return new Response(
          JSON.stringify({
            inquiryId: 'inq-v2-test',
            customerName: 'Amina Sheikh',
            phone: '+919876543210',
            destination: 'Gulmarg & Nigeen',
            duration: '1 Day',
            travelers: '2 Adults',
            netPrice: 22000,
            status: 'Active',
            itinerary: {
              version: 2,
              title: 'Amina Private Escape',
              inclusions: ['Airport pickup'],
              exclusions: ['Airfare'],
              days: [
                {
                  day: 1,
                  title: 'Dal Lake Arrival',
                  activities: 'Sunset Shikara cruise',
                  hotelName: 'Nigeen Royal Cedar Houseboat',
                  hotelNetCost: 9100,
                  hotelPrice: 14000,
                  vendorReference: 'CRS-INTERNAL-12',
                },
              ],
            },
            capabilities: {
              canViewInternalCosts: true,
              canEditItinerary: true,
              canEditInternalCosts: true,
              canShareWhatsApp: true,
              canSendProposal: true,
              canDelete: false,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.endsWith('/inquiries/inq-v2-test') && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ id: 'inq-v2-test' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/inquiries/inq-v2-test/share-whatsapp') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            success: true,
            delivered: false,
            status: 'PENDING',
            shareUrl: 'https://kashmir-curators.vercel.app/itinerary/inq-v2-test',
            manualFallbackUrl: 'https://wa.me/919876543210?text=SafeProposal',
            messageText: 'Safe proposal without internal costs',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('{}', { status: 200 });
    });

    renderWithQuery(<ItineraryBuilder inquiry={baseInquiry} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('internal-financial-summary')).toBeInTheDocument();
      expect(screen.getByTestId('day-1-internal-panel')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Share on WhatsApp/i }));
    const preview = await screen.findByLabelText(/WhatsApp message preview/i);
    expect((preview as HTMLTextAreaElement).value).not.toContain('9100');
    expect((preview as HTMLTextAreaElement).value).not.toContain('CRS-INTERNAL-12');

    fireEvent.click(screen.getByRole('button', { name: /Send via WhatsApp & Log to CRM/i }));

    await waitFor(() => {
      expect(screen.getByTestId('whatsapp-share-result')).toHaveTextContent(
        /Logged to CRM — Open WhatsApp to send/i
      );
      expect(screen.getByRole('link', { name: /Open WhatsApp to send/i })).toHaveAttribute(
        'href',
        'https://wa.me/919876543210?text=SafeProposal'
      );
    });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/inquiries/inq-v2-test/share-whatsapp'),
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('hides internal commercial panels and WhatsApp dispatch when role lacks permission (marketing)', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          inquiryId: 'inq-v2-test',
          customerName: 'Amina Sheikh',
          phone: '+919876543210',
          destination: 'Srinagar',
          duration: '1 Day',
          travelers: '2 Adults',
          netPrice: 0,
          status: 'Active',
          itinerary: {
            version: 2,
            title: 'Marketing View Plan',
            days: [{ day: 1, title: 'Dal Lake Walk', activities: 'Evening tour' }],
          },
          capabilities: {
            canViewInternalCosts: false,
            canEditItinerary: false,
            canEditInternalCosts: false,
            canShareWhatsApp: false,
            canSendProposal: false,
            canDelete: false,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    renderWithQuery(<ItineraryBuilder inquiry={baseInquiry} onBack={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText(/Read-only copy view/i)).toBeInTheDocument();
    });
    expect(screen.queryByTestId('internal-financial-summary')).not.toBeInTheDocument();
    expect(screen.queryByTestId('day-1-internal-panel')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Share on WhatsApp/i })).not.toBeInTheDocument();
  });
});

describe('PublicItinerary v2 rendering', () => {
  it('renders rich v2 itinerary cards and keeps payment controls without leaking internal costs', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'pub-v2',
          customerName: 'Zara Khan',
          destination: 'Gulmarg',
          duration: '2 Days / 1 Night',
          travelers: '2 Adults',
          status: 'Quote Sent',
          leadStage: 'PAYMENT_PENDING',
          netPrice: 36000,
          depositInr: 9000,
          canPay: true,
          createdAt: '2026-12-10T08:00:00Z',
          publicItinerary: {
            version: 2,
            title: 'Zara Alpine Retreat',
            summary: 'Heated chalet stay with private chauffeur.',
            inclusions: ['Daily Breakfast & Dinner'],
            exclusions: ['Airfare'],
            cancellationPolicy: 'Free reschedule 14 days prior.',
            days: [
              {
                day: 1,
                date: '2027-01-15',
                time: '10:30',
                title: 'Arrive Srinagar & Transfer to Gulmarg',
                location: 'Gulmarg',
                activities: 'Scenic pine drive with tea stop.',
                hotelName: 'Alpine Lodge',
                roomType: 'Heated Suite',
                mealPlan: 'MAP',
                transport: 'Toyota Innova Crysta',
                tips: 'Carry warm gloves.',
              },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    render(
      <MemoryRouter initialEntries={['/itinerary/pub-v2']}>
        <Routes>
          <Route path="/itinerary/:inquiryId" element={<PublicItinerary />} />
        </Routes>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Zara Alpine Retreat')).toBeInTheDocument();
      expect(screen.getByText('Arrive Srinagar & Transfer to Gulmarg')).toBeInTheDocument();
      expect(screen.getByText(/Alpine Lodge/)).toBeInTheDocument();
      expect(screen.getByText(/Carry warm gloves/)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Pay deposit' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Check status' })).toBeInTheDocument();
    });
  });
});
