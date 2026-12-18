import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SeoMeta from '@/components/SeoMeta';
import { Card, CardContent } from '@/components/ui/card';
import { API_BASE_URL } from '@/lib/api';
import { PublicMarketplaceShell, SkeletonPreset, EmptyState } from '@/components/dds';
import { BRAND_CONFIG } from '@/config/brand';

export default function BlogList() {
  const [posts, setPosts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API_BASE_URL}/content/posts`)
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        setPosts(Array.isArray(data) ? data : []);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  return (
    <PublicMarketplaceShell>
      <SeoMeta
        title={`Kashmir Travel Journal | ${BRAND_CONFIG.name}`}
        description="Read expert travel guides, seasonal valley notes, and inspiration for your Kashmir journey."
      />

      <div className="container mx-auto px-4 pt-28 pb-24 max-w-5xl space-y-10">
        <div className="space-y-3 border-b dds-hairline pb-8">
          <p className="text-[11px] font-mono uppercase tracking-[0.2em] text-[var(--dds-accent-saffron-ink)] font-semibold">
            Destination Editorial
          </p>
          <h1 className="dds-editorial-title text-4xl sm:text-5xl text-[var(--dds-ink-primary)]">
            Curated Travel Stories
          </h1>
          <p className="text-base text-[var(--dds-ink-muted)] max-w-2xl leading-relaxed">
            Valley dispatch reports, cultural essays, and heritage architecture guides across Jammu & Kashmir.
          </p>
        </div>

        {loading ? (
          <SkeletonPreset variant="card" count={4} />
        ) : posts.length === 0 ? (
          <EmptyState
            title="Journal dispatches are being prepared"
            description="Check back soon for seasonal travel advisories and insider valley guides, or explore verified itineraries right away."
            actionLabel="Explore Marketplace"
            actionHref="/explore"
          />
        ) : (
          <div className="grid md:grid-cols-2 gap-6">
            {posts.map((post) => (
              <Link key={post.id} to={`/blog/${post.slug}`} className="block group">
                <Card className="h-full overflow-hidden border dds-hairline bg-[var(--dds-bg-surface)] rounded-2xl shadow-xs hover:shadow-[var(--dds-shadow-raised)] dds-transition">
                  <div className="aspect-video bg-[var(--dds-bg-subtle)] overflow-hidden">
                    {post.imageUrl && (
                      <img
                        src={post.imageUrl}
                        alt={post.title}
                        loading="lazy"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                      />
                    )}
                  </div>
                  <CardContent className="p-6 space-y-2.5">
                    <p className="text-xs font-mono text-[var(--dds-accent-saffron-ink)] font-medium">
                      {new Date(post.createdAt).toLocaleDateString('en-US', {
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </p>
                    <h2 className="dds-editorial-title text-2xl text-[var(--dds-ink-primary)] group-hover:text-[var(--dds-brand-primary)] dds-transition">
                      {post.title}
                    </h2>
                    <p className="text-[var(--dds-ink-muted)] line-clamp-3 text-sm leading-relaxed">
                      {post.excerpt}
                    </p>
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </PublicMarketplaceShell>
  );
}
