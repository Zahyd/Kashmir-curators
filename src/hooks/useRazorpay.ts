import { useCallback, useEffect, useState } from 'react';

declare global {
  interface Window {
    Razorpay: any;
  }
}

let razorpayLoadPromise: Promise<boolean> | null = null;

export function loadRazorpaySdk(): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  if (razorpayLoadPromise) return razorpayLoadPromise;

  razorpayLoadPromise = new Promise<boolean>((resolve) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://checkout.razorpay.com/v1/checkout.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(true), { once: true });
      existing.addEventListener('error', () => resolve(false), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(true);
    script.onerror = () => {
      console.error('Failed to load Razorpay SDK');
      razorpayLoadPromise = null;
      resolve(false);
    };
    document.body.appendChild(script);
  });

  return razorpayLoadPromise;
}

export const useRazorpay = (autoLoad = true) => {
  const [isLoaded, setIsLoaded] = useState(
    () => typeof window !== 'undefined' && Boolean(window.Razorpay)
  );

  const ensureLoaded = useCallback(async () => {
    const ok = await loadRazorpaySdk();
    setIsLoaded(ok);
    return ok;
  }, []);

  useEffect(() => {
    if (!autoLoad) return;
    void ensureLoaded();
  }, [autoLoad, ensureLoaded]);

  return isLoaded;
};
