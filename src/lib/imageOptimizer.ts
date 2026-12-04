/**
 * Optimizes remote image URLs (Cloudinary and Unsplash) for responsive viewports
 * and modern image formats (WebP/AVIF via f_auto/q_auto or Unsplash format params).
 */
export function optimizeImageUrl(rawUrl: string | undefined | null, width = 800, quality = 78): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('/')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();

    if (host === 'res.cloudinary.com' && parsed.pathname.includes('/upload/')) {
      const [prefix, rest] = parsed.pathname.split('/upload/');
      // Skip if transformation already applied
      if (/^(f_auto|q_auto|w_\d+|c_)/i.test(rest)) {
        return trimmed;
      }
      const safeW = Math.max(120, Math.min(2000, Math.round(width)));
      return `${parsed.origin}${prefix}/upload/f_auto,q_auto:good,w_${safeW},c_limit/${rest}${parsed.search}`;
    }

    if (host === 'images.unsplash.com') {
      parsed.searchParams.set('auto', 'format');
      parsed.searchParams.set('fit', 'crop');
      parsed.searchParams.set('q', String(Math.max(40, Math.min(95, quality))));
      parsed.searchParams.set('w', String(Math.max(120, Math.min(1800, Math.round(width)))));
      return parsed.toString();
    }

    return trimmed;
  } catch {
    return trimmed;
  }
}
