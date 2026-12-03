/**
 * Runtime analytics initialization (Microsoft Clarity & Google Analytics).
 * Driven from Vite env vars to avoid %VITE_*% HTML substitution warnings.
 */
export function initAnalytics(): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const clarityId = import.meta.env.VITE_CLARITY_ID;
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
    document.head.appendChild(t);
  }

  const gaId = import.meta.env.VITE_GA_ID;
  if (gaId && !gaId.includes("%")) {
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
    document.head.appendChild(s);

    const w = window as unknown as {
      dataLayer?: unknown[][];
      gtag?: (...args: unknown[]) => void;
    };
    w.dataLayer = w.dataLayer || [];
    const gtag = (...args: unknown[]) => {
      w.dataLayer!.push(args);
    };
    w.gtag = gtag;
    gtag("js", new Date());
    gtag("config", gaId);
  }
}
