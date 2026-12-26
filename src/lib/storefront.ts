import { useSyncExternalStore } from 'react';
import type { MarketplaceProduct, MarketplaceTab } from './marketplaceApi';

export const market = {
  timeZone: 'Asia/Kolkata',
  destinations: ['Srinagar', 'Gulmarg', 'Pahalgam', 'Sonamarg', 'Yusmarg', 'Doodhpathri'],
  languages: { 'en-IN': 'English', 'hi-IN': 'हिन्दी' },
} as const;
export type Locale = keyof typeof market.languages;
const pref = 'kc_storefront_locale';
function getLocale(): Locale {
  try { return localStorage.getItem(pref) === 'hi-IN' ? 'hi-IN' : 'en-IN'; }
  catch { return 'en-IN'; }
}
function subscribeLocale(callback: () => void) {
  window.addEventListener(pref, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(pref, callback);
    window.removeEventListener('storage', callback);
  };
}
export function useLocale() {
  const locale = useSyncExternalStore(subscribeLocale, getLocale, () => 'en-IN' as const);
  return {
    locale,
    t: (english: string, hindi: string) => locale === 'hi-IN' ? hindi : english,
    setLocale: (value: Locale) => {
      localStorage.setItem(pref, value);
      window.dispatchEvent(new Event(pref));
    },
  };
}

// DayPicker represents calendar dates in browser local time. Keep travel days
// as civil dates across URLs and use the destination zone for "today".
export function todayInMarket(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: market.timeZone }).format(now);
}
export function localDay(value?: string | null) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const day = new Date(`${value}T12:00:00`);
  return Number.isFinite(day.getTime()) && dateKey(day) === value ? day : undefined;
}
export function dateKey(day: Date) {
  return [day.getFullYear(), String(day.getMonth()+1).padStart(2,'0'), String(day.getDate()).padStart(2,'0')].join('-');
}
export type SearchMode = Exclude<MarketplaceTab, 'all'> | 'houseboats';
export const modes: Record<SearchMode, [string, string]> = {
  stays: ['Stays', 'होटल'], houseboats: ['Houseboats', 'हाउसबोट'],
  experiences: ['Experiences', 'अनुभव'], adventures: ['Adventures', 'रोमांच'],
  transport: ['Transport', 'परिवहन'], dining: ['Dining', 'खानपान'], packages: ['Packages', 'पैकेज'],
};
export const searchModes = Object.keys(modes) as SearchMode[];
export function searchRoute(mode: SearchMode) {
  return mode === 'houseboats' ? 'tab=stays&category=houseboat' : `tab=${mode}`;
}
export function searchMode(params: URLSearchParams): SearchMode {
  const tab = params.get('tab') as SearchMode;
  if (tab === 'stays' && params.get('category') === 'houseboat') return 'houseboats';
  return searchModes.includes(tab) ? tab : 'stays';
}
export function isStay(p: MarketplaceProduct) {
  return p.itemType === 'HOTEL' || ['HOTEL','HOMESTAY'].includes(p.listingCategory || '');
}
export function destinationHref(name: string) {
  return `/explore?destination=${encodeURIComponent(name)}`;
}
export function withTrip(href: string, params: URLSearchParams) {
  const [path, query] = href.split('?');
  const next = new URLSearchParams(query);
  if (path === '/planner' && params.get('destination')) next.set('destination',params.get('destination')!);
  for (const param of ['checkIn','checkOut','adults','children','rooms','pickup','drop','scheduleTime','diningTime','operatorSlug','utm_source','utm_medium','utm_campaign']) {
    const value = params.get(param);
    if (value) next.set(param, value);
  }
  return path + (next.size ? `?${next}` : '');
}
