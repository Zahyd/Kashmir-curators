import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeAll, describe, expect, it } from 'vitest';
import { domAnimation, LazyMotion } from 'motion/react';
import { CurrencyProvider } from '@/contexts/CurrencyContext';
import { ThemeProvider } from '@/contexts/ThemeContext';
import { readPublication } from '@/modules/hospitality/landing/publication';
import Earnings from '@/modules/hospitality/landing/Earnings';

beforeAll(() => {
  if (!('IntersectionObserver' in globalThis)) {
    globalThis.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() { return []; }
    } as unknown as typeof IntersectionObserver;
  }
});

function renderEarnings(commission = null as ReturnType<typeof readPublication>['commission']) {
  return render(
    <ThemeProvider>
      <CurrencyProvider>
        <LazyMotion features={domAnimation}>
          <Earnings commission={commission} />
        </LazyMotion>
      </CurrencyProvider>
    </ThemeProvider>
  );
}

describe('Hospitality Landing publication schema', () => {
  it('returns safe empty defaults for missing or unapproved editorial content', () => {
    expect(readPublication(null)).toEqual({
      commission: null,
      approvedLogoOrganizationIds: [],
      testimonials: [],
    });

    expect(
      readPublication({
        commission: {
          approvedForPublication: false,
          percent: 15,
          termsUrl: 'https://example.test/terms',
          validUntil: '2099-01-01T00:00:00Z',
        },
        testimonials: [
          {
            approvedForPublication: false,
            verifiedHotelier: true,
            name: 'Unapproved Guest',
            property: 'Sample Houseboat',
            quote: 'Great stay',
          },
        ],
      })
    ).toEqual({
      commission: null,
      approvedLogoOrganizationIds: [],
      testimonials: [],
    });
  });

  it('drops expired commission rates and keeps valid approved entries', () => {
    const expired = readPublication({
      commission: {
        approvedForPublication: true,
        percent: 15,
        termsUrl: 'https://example.test/terms',
        validUntil: '2020-01-01T00:00:00Z',
      },
    });
    expect(expired.commission).toBeNull();

    const active = readPublication({
      commission: {
        approvedForPublication: true,
        percent: 12.5,
        termsUrl: 'https://example.test/terms',
        validUntil: '2099-01-01T00:00:00Z',
      },
      approvedLogoOrganizationIds: ['org-1'],
      testimonials: [
        {
          approvedForPublication: true,
          verifiedHotelier: true,
          name: 'Tariq Ahmad',
          property: 'Nigeen Cedar House',
          quote: 'Clear reception workflow for every seasonal request.',
        },
      ],
    });
    expect(active.commission?.percent).toBe(12.5);
    expect(active.approvedLogoOrganizationIds).toEqual(['org-1']);
    expect(active.testimonials).toHaveLength(1);
  });
});

describe('Hospitality Earnings calculator', () => {
  it('computes monthly, annual, and optional commission figures accurately and resets cleanly', async () => {
    const { container } = renderEarnings(null);
    const grossText = () => container.querySelector('.crs-gross .sr-only')?.textContent;

    // 12 rooms * 30 nights * 68% occupancy * ₹8,500 = ₹20,80,800
    expect(grossText()).toBe('₹20,80,800');
    expect(screen.getByText('Rate required')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Annual' }));
    await waitFor(() => {
      expect(grossText()).toBe('₹2,49,69,600');
    });

    const commissionInput = screen.getByLabelText(/Platform commission/i);
    fireEvent.change(commissionInput, { target: { value: '15' } });
    // 15% of ₹2,49,69,600 = ₹37,45,440; net = ₹2,12,24,160
    expect(screen.getByText('₹37,45,440')).toBeInTheDocument();
    expect(screen.getByText('₹2,12,24,160')).toBeInTheDocument();

    fireEvent.change(commissionInput, { target: { value: '120' } });
    expect(screen.getByText(/Enter 0–100/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reset example/i }));
    await waitFor(() => {
      expect(grossText()).toBe('₹20,80,800');
    });
    expect(screen.getByText('Rate required')).toBeInTheDocument();
  });
});
