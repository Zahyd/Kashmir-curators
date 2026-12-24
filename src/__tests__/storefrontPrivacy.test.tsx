import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MarketplaceProvider, useMarketplace } from '@/contexts/MarketplaceContext';
import { fetchWishlistApi, type WishlistRecord } from '@/lib/marketplaceApi';
import { setAnalyticsEnabled } from '@/lib/analytics';
import { scrubClientString, scrubClientUrl } from '@/lib/sentry';

const auth = vi.hoisted(() => ({ id: '' }));
vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({user: auth.id ? {id: auth.id} : null, isAuthenticated: !!auth.id}),
}));
vi.mock('@/lib/marketplaceApi', () => ({fetchWishlistApi:vi.fn()}));

function Saved() {
  const {wishlist} = useMarketplace();
  return <output>{wishlist.map(item => item.itemId).join(',') || 'Empty'}</output>;
}

afterEach(() => {
  setAnalyticsEnabled(false);
  auth.id = '';
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  localStorage.clear();
});

describe('Storefront privacy', () => {
  it('keeps private reception links out of analytics and exception reports', () => {
    vi.stubEnv('VITE_GA_ID','G-TEST');
    vi.stubEnv('VITE_CLARITY_ID','test');
    const original = window.location.href;
    try {
      for (const url of ['/hospitality?tab=reception&token=private-link', '/hotel/confirm/private-link', '/reception/confirm/private-link']) {
        window.history.replaceState(null, '', url);
        setAnalyticsEnabled(true);
        expect(document.querySelector('script[src*="googletagmanager"],script[src*="clarity.ms"]')).toBeNull();
        expect(scrubClientUrl(url)).not.toContain('private-link');
        expect(scrubClientString(`GET ${url}`)).not.toContain('private-link');
      }
      expect(scrubClientUrl('/api/hospitality/public/private-link/confirm-booking')).not.toContain('private-link');
    } finally {
      window.history.replaceState(null, '', original);
    }
  });

  it('ignores a delayed wishlist response after account switching and clears saved trips on logout', async () => {
    const view = () => <MarketplaceProvider><Saved/></MarketplaceProvider>;
    let finish!: (items:WishlistRecord[]) => void;
    vi.mocked(fetchWishlistApi)
      .mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce([{itemType:'PACKAGE',itemId:'second'}]);
    auth.id = 'A';
    const {rerender} = render(view());
    auth.id = 'B';
    rerender(view());
    await screen.findByText('second');
    await act(async () => finish([{itemType:'PACKAGE',itemId:'first'}]));
    expect(screen.getByText('second')).toBeInTheDocument();
    auth.id = '';
    rerender(view());
    expect(screen.getByText('Empty')).toBeInTheDocument();
    expect(localStorage.getItem('kc_guest_wishlist_v1')).toBeNull();
  });

  it('loads analytics only on opt-in, handles repeated consent and turns tracking off across tabs', () => {
    vi.stubEnv('VITE_GA_ID','G-TEST');
    vi.stubEnv('VITE_CLARITY_ID','test');
    const scripts = () => document.querySelectorAll('script[src*="googletagmanager"],script[src*="clarity.ms"]');
    const sync = (value:string) => act(() => {
      window.dispatchEvent(new StorageEvent('storage',{key:'kc_analytics_consent_v1',newValue:value}));
    });
    render(<MarketplaceProvider><Saved/></MarketplaceProvider>);
    expect(scripts()).toHaveLength(0);
    sync('false');
    expect(scripts()).toHaveLength(0);
    sync('true');
    sync('true');
    expect(scripts()).toHaveLength(2);
    sync('false');
    expect(Reflect.get(window,'ga-disable-G-TEST')).toBe(true);
    scripts().forEach(script => script.remove());
  });
});
