import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SearchDock } from '@/components/dds/SearchDock';

vi.mock('@/contexts/MarketplaceContext', () => ({
  useMarketplace: () => ({
    trackEvent: vi.fn(),
  }),
}));

vi.mock('@/hooks/use-mobile', () => ({
  useIsMobile: () => false,
}));

describe('SearchDock themed dropdowns', () => {
  it('replaces native Difficulty select with an accessible listbox and updates selection', () => {
    render(
      <MemoryRouter>
        <SearchDock />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('tab', { name: /Adventures/i }));
    expect(document.querySelector('select')).toBeNull();

    const trigger = screen.getByRole('button', { name: /Difficulty/i });
    expect(trigger).toHaveTextContent('Any level');
    expect(trigger).toHaveAttribute('aria-haspopup', 'listbox');

    fireEvent.click(trigger);
    expect(screen.getByRole('listbox', { name: /Difficulty/i })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Easy' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Moderate' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Strenuous' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('option', { name: 'Moderate' }));
    expect(trigger).toHaveTextContent('Moderate');
  });

  it('replaces native Duration select on Packages tab with an accessible listbox', () => {
    render(
      <MemoryRouter>
        <SearchDock />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('tab', { name: /Packages/i }));
    expect(document.querySelector('select')).toBeNull();

    const trigger = screen.getByRole('button', { name: /Duration/i });
    expect(trigger).toHaveTextContent('Any length');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('option', { name: '4-5 nights' }));
    expect(trigger).toHaveTextContent('4-5 nights');
  });
});
