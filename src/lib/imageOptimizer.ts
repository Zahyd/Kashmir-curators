/**
 * Optimizes remote image URLs (Cloudinary and Unsplash) for responsive viewports
 * and modern formats (WebP/AVIF via f_auto/q_auto or Unsplash format params).
 * Also guards against malformed URLs, mixed-content Cloudinary links, and
 * duplicate /upload// segments.
 */
export function optimizeImageUrl(rawUrl: string | undefined | null, width = 800, quality = 78): string {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^(javascript|vbscript):/i.test(trimmed)) return '';
  if (trimmed.startsWith('data:image/') || trimmed.startsWith('/')) {
    return trimmed;
  }

  try {
    const parsed = new URL(trimmed);
    if (!['https:', 'http:'].includes(parsed.protocol)) return '';
    const host = parsed.hostname.toLowerCase();

    if (host === 'res.cloudinary.com' && parsed.pathname.includes('/upload/')) {
      const normalizedOrigin = parsed.protocol === 'http:' ? `https://${parsed.host}` : parsed.origin;
      const cleanPath = parsed.pathname.replace(/\/{2,}/g, '/');
      const [prefix, rest] = cleanPath.split('/upload/');
      if (!rest) return '';
      // Preserve explicit transformations already authored by CMS
      if (/^(f_auto|q_auto|w_\d+|h_\d+|c_)/i.test(rest)) {
        return `${normalizedOrigin}${prefix}/upload/${rest}${parsed.search}`;
      }
      const safeW = Math.max(120, Math.min(2000, Math.round(width)));
      return `${normalizedOrigin}${prefix}/upload/f_auto,q_auto:good,w_${safeW},c_limit/${rest}${parsed.search}`;
    }

    if (host === 'images.unsplash.com') {
      parsed.protocol = 'https:';
      parsed.searchParams.set('auto', 'format');
      parsed.searchParams.set('fit', 'crop');
      parsed.searchParams.set('q', String(Math.max(40, Math.min(95, quality))));
      parsed.searchParams.set('w', String(Math.max(120, Math.min(1800, Math.round(width)))));
      return parsed.toString();
    }

    return parsed.toString();
  } catch {
    return '';
  }
}

export function buildResponsiveSrcSet(
  rawUrl: string | undefined | null,
  widths: readonly number[] = [480, 768, 1200],
  quality = 80
): string | undefined {
  if (!rawUrl) return undefined;
  const entries = widths
    .map((w) => {
      const u = optimizeImageUrl(rawUrl, w, quality);
      return u ? `${u} ${w}w` : '';
    })
    .filter(Boolean);
  // Deduplicate identical URLs (e.g., local static assets or pre-transformed Cloudinary paths)
  const uniqueUrls = new Set(entries.map((e) => e.split(' ')[0]));
  if (uniqueUrls.size <= 1) return undefined;
  return entries.join(', ');
}
