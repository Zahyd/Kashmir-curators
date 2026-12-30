import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { buildResponsiveSrcSet, optimizeImageUrl } from '@/lib/imageOptimizer';
import { ResilientImage } from '@/components/dds/ResilientImage';

describe('imageOptimizer', () => {
  it('upgrades http Cloudinary URLs and collapses duplicate slashes', () => {
    const out = optimizeImageUrl(
      'http://res.cloudinary.com/demo/image/upload//folder/hotel.jpg',
      720
    );
    expect(out).toBe(
      'https://res.cloudinary.com/demo/image/upload/f_auto,q_auto:good,w_720,c_limit/folder/hotel.jpg'
    );
  });

  it('preserves explicit Cloudinary transforms authored by CMS', () => {
    const out = optimizeImageUrl(
      'https://res.cloudinary.com/demo/image/upload/w_900,q_auto/hotel.jpg',
      600
    );
    expect(out).toBe('https://res.cloudinary.com/demo/image/upload/w_900,q_auto/hotel.jpg');
  });

  it('rejects javascript and vbscript URLs', () => {
    expect(optimizeImageUrl('javascript:alert(1)')).toBe('');
    expect(optimizeImageUrl('vbscript:msgbox(1)')).toBe('');
  });

  it('builds responsive srcSet for Unsplash URLs and skips duplicates for local assets', () => {
    const remote = buildResponsiveSrcSet('http://images.unsplash.com/photo-123?foo=1', [480, 960]);
    expect(remote).toContain('w=480');
    expect(remote).toContain('w=960');
    expect(buildResponsiveSrcSet('/images/kashmir/houseboats-1280.webp', [480, 960])).toBeUndefined();
  });
});

describe('ResilientImage', () => {
  it('walks fallback sources on load error and renders editorial placeholder when all fail', () => {
    render(
      <ResilientImage
        src="https://broken.example.com/hilltop.jpg"
        fallbackSources={['https://broken.example.com/hilltop-alt.jpg']}
        alt="Hotel Hilltop"
        category="Alpine Ski Chalet"
      />
    );

    const firstImg = screen.getByRole('img', { name: 'Hotel Hilltop' });
    fireEvent.error(firstImg);

    const secondImg = screen.getByRole('img', { name: 'Hotel Hilltop' });
    expect(secondImg.getAttribute('src')).toBe('https://broken.example.com/hilltop-alt.jpg');
    fireEvent.error(secondImg);

    // Falls back to accessible category placeholder with no broken <img> element
    expect(screen.queryByText('Property photo unavailable')).toBeTruthy();
    expect(screen.queryByText('Alpine retreat')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  it('renders category placeholder directly when src is empty', () => {
    render(
      <ResilientImage
        src=""
        alt="Nigeen Houseboat"
        category="Cedar Houseboat"
      />
    );
    expect(screen.getByText('Houseboat & lake stay')).toBeTruthy();
    expect(screen.getByText('Property photo unavailable')).toBeTruthy();
  });

  it('uses transport-appropriate unavailable copy for vehicle categories', () => {
    render(
      <ResilientImage
        src=""
        alt="Toyota Innova Crysta"
        category="cab suv_snow_chains"
      />
    );
    expect(screen.getByText('Kashmir transport')).toBeTruthy();
    expect(screen.getByText('Vehicle photo unavailable')).toBeTruthy();
  });
});
