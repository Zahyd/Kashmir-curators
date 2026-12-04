import { describe, expect, it } from 'vitest';
import DOMPurify from 'dompurify';
import {
  getAllowedTracePropagationTargets,
  scrubClientRecord,
  scrubClientString,
  scrubClientUrl,
} from '@/lib/sentry';
import { optimizeImageUrl } from '@/lib/imageOptimizer';

describe('Frontend Sentry Scrubbing, Security Sanitization & Image Optimization', () => {
  it('masks JWTs, Bearer tokens, portal keys, emails, and sensitive query parameters', () => {
    const rawJwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VyIjoiMTIzIn0.dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
    const input = `Auth failed for Bearer ${rawJwt} using key KC-HOSP-ALPHA1 and email zahid@example.com`;
    const scrubbed = scrubClientString(input);

    expect(scrubbed).not.toContain(rawJwt);
    expect(scrubbed).not.toContain('KC-HOSP-ALPHA1');
    expect(scrubbed).not.toContain('zahid@example.com');
    expect(scrubbed).toContain('[Filtered-Email]');

    const scrubbedUrl = scrubClientUrl(
      'https://kashmir-curators-api.onrender.com/api/bookings?token=secret123&portalKey=KC-DRV-99&page=2'
    );
    expect(scrubbedUrl).toContain('token=%5BFiltered%5D');
    expect(scrubbedUrl).toContain('portalKey=%5BFiltered%5D');
    expect(scrubbedUrl).toContain('page=2');
  });

  it('recursively filters PII & credential keys from telemetry metadata objects', () => {
    const record = scrubClientRecord({
      authorization: 'Bearer abcdef123456',
      password: 'MySecretPassword',
      phone: '+919906112233',
      nested: {
        razorpaySignature: 'sig_999',
        correlationId: 'corr-42',
      },
    });

    expect(record.authorization).toBe('[Filtered]');
    expect(record.password).toBe('[Filtered]');
    expect(record.phone).toBe('[Filtered]');
    expect((record.nested as Record<string, unknown>).razorpaySignature).toBe('[Filtered]');
    expect((record.nested as Record<string, unknown>).correlationId).toBe('corr-42');
  });

  it('restricts Sentry distributed trace propagation targets to first-party origins', () => {
    const targets = getAllowedTracePropagationTargets();
    expect(targets.some((t) => t instanceof RegExp && t.test('/api/bookings'))).toBe(true);
    expect(
      targets.some((t) => t instanceof RegExp && t.test('https://kashmir-curators-api.onrender.com/api/auth/me'))
    ).toBe(true);
    expect(
      targets.some((t) => t instanceof RegExp && t.test('https://res.cloudinary.com/demo/image/upload/x.jpg'))
    ).toBe(false);
  });

  it('optimizes Cloudinary and Unsplash image URLs while preserving local assets cleanly', () => {
    expect(
      optimizeImageUrl('https://res.cloudinary.com/demo/image/upload/v123/valley.jpg', 640)
    ).toBe('https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:good,w_640,c_limit/v123/valley.jpg');

    const unsplash = optimizeImageUrl('https://images.unsplash.com/photo-1597074866923-dc0589150358', 800, 75);
    expect(unsplash).toContain('auto=format');
    expect(unsplash).toContain('q=75');
    expect(unsplash).toContain('w=800');

    expect(optimizeImageUrl('/images/tourist_innova.png', 500)).toBe('/images/tourist_innova.png');
  });

  it('strips dangerous HTML payloads with DOMPurify for blog rendering safety', () => {
    const dirty =
      '<p>Safe Kashmir Story</p><img src="x" onerror="alert(document.cookie)"><script>fetch("https://evil.test")</script><a href="javascript:alert(1)">Click</a>';
    const clean = DOMPurify.sanitize(dirty, {
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'style', 'form'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
    });

    expect(clean).toContain('<p>Safe Kashmir Story</p>');
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('onerror');
    expect(clean).not.toContain('javascript:');
  });
});
