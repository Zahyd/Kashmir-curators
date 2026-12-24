/**
 * Runtime analytics initialization (Microsoft Clarity & Google Analytics).
 * Driven from Vite env vars to avoid %VITE_*% HTML substitution warnings.
 */
let initialized = false;
let enabled = false;

// Private links can carry a bearer token or identify the traveller's booking.
export function isPrivateBookingPage(): boolean {
  if (typeof window === 'undefined') return false;
  const { pathname, search } = window.location;
  return /^\/(?:(?:hotel|reception)\/confirm|itinerary|payment-request)\//i.test(pathname) ||
    (/^\/hospitality(?:\/|$)/i.test(pathname) && new URLSearchParams(search).has('token'));
}

export function setAnalyticsEnabled(granted: boolean): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  if (isPrivateBookingPage()) granted = false;
  if (enabled === granted) return;
  enabled = granted;

  const clarityId = import.meta.env.VITE_CLARITY_ID;
  const gaId = import.meta.env.VITE_GA_ID;
  const analytics = window as unknown as {
    [key: string]: unknown;
    clarity?: (...args: unknown[]) => void;
    gtag?: (...args: unknown[]) => void;
  };
  if (gaId) analytics[`ga-disable-${gaId}`] = !granted;
  if (initialized) {
    const storage = granted ? 'granted' : 'denied';
    analytics.gtag?.('consent', 'update', { analytics_storage: storage });
    analytics.clarity?.('consentv2', { analytics_Storage: storage, ad_Storage: 'denied' });
    analytics.clarity?.(granted ? 'start' : 'stop');
    return;
  }
  if (!granted) return;
  initialized = true;
  if (clarityId && !clarityId.includes("%")) {
    const w = window as unknown as Record<string, unknown>;
    w.clarity =
      w.clarity ||
      function (...args: unknown[]) {
        const fn = w.clarity as { q?: unknown[] };
        fn.q = fn.q || [];
        fn.q.push(args);
      };
    const t = document.createElement("script");
    t.async = true;
    t.src = `https://www.clarity.ms/tag/${encodeURIComponent(clarityId)}`;
    analytics.clarity?.('consentv2', { analytics_Storage: 'granted', ad_Storage: 'denied' });
    document.head.appendChild(t);
  }

  if (gaId && !gaId.includes("%")) {
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
    document.head.appendChild(s);

    const w = window as unknown as {
      dataLayer?: IArguments[];
      gtag?: (...args: unknown[]) => void;
    };
    w.dataLayer = w.dataLayer || [];
    // gtag reads the command's Arguments object from the data layer.
    function gtag(..._args: unknown[]) {
      w.dataLayer!.push(arguments);
    };
    w.gtag = gtag;
    gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    gtag("js", new Date());
    gtag("config", gaId);
  }
}
