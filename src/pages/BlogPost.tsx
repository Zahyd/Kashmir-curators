import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import DOMPurify from 'dompurify';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import SeoMeta from '@/components/SeoMeta';
import { Button } from '@/components/ui/button';
import { Loader2, ArrowLeft } from 'lucide-react';
import { API_BASE_URL } from '@/lib/api';

interface BlogPostData {
  title: string;
  excerpt: string;
  seoKeywords?: string;
  imageUrl?: string;
  author: string;
  createdAt: string;
  updatedAt?: string;
  content: string;
}

export default function BlogPost() {
  const { slug } = useParams();
  const [post, setPost] = useState<BlogPostData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${API_BASE_URL}/content/posts/${slug}`)
      .then(res => res.json())
      .then(data => {
        if (!data.error) setPost(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [slug]);

  const sanitizedContent = useMemo(
    () =>
      DOMPurify.sanitize(String(post?.content || ''), {
        FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'style', 'form'],
        FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover'],
      }),
    [post?.content]
  );

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-[#b5852a]" />
      </div>
    );
  }

  if (!post) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center text-center px-4">
        <h1 className="text-3xl font-medium mb-4">Post Not Found</h1>
        <p className="text-muted-foreground mb-8">The travel story you're looking for doesn't exist or was removed.</p>
        <Link to="/blog">
          <Button variant="outline">Back to Blog</Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] dds-transition">
      <SeoMeta 
        title={`${post.title} | The Kashmir Curators`}
        description={post.excerpt}
        keywords={post.seoKeywords || 'kashmir travel, kashmir tourism'}
        image={post.imageUrl}
        schema={{
          "@context": "https://schema.org",
          "@type": "BlogPosting",
          "headline": post.title,
          "image": post.imageUrl,
          "author": {
            "@type": "Person",
            "name": post.author
          },
          "datePublished": post.createdAt,
          "dateModified": post.updatedAt,
          "description": post.excerpt
        }}
      />
      <Navbar />
      
      <main className="flex-1 w-full max-w-3xl mx-auto px-4 pt-28 pb-24">
        <Link to="/blog" className="inline-flex items-center text-xs font-semibold text-[var(--dds-brand-primary)] hover:underline mb-8">
          <ArrowLeft className="w-4 h-4 mr-2" /> Back to all stories
        </Link>
        
        <article className="prose prose-slate dark:prose-invert max-w-none prose-img:rounded-2xl">
          <h1 className="dds-editorial-title text-4xl md:text-5xl text-[var(--dds-ink-primary)] mb-5 font-normal">
            {post.title}
          </h1>
          
          <div className="flex items-center gap-3 text-xs font-mono text-[var(--dds-ink-muted)] mb-10 pb-6 border-b dds-hairline">
            <span>By {post.author}</span>
            <span>·</span>
            <span>{new Date(post.createdAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</span>
          </div>

          {post.imageUrl && (
            <div className="w-full aspect-video rounded-2xl overflow-hidden mb-10 border dds-hairline shadow-[var(--dds-shadow-raised)]">
              <img src={post.imageUrl} alt={post.title} className="w-full h-full object-cover" />
            </div>
          )}

          {/* Render markdown/HTML content securely via DOMPurify */}
          <div dangerouslySetInnerHTML={{ __html: sanitizedContent }} className="leading-relaxed text-base sm:text-lg text-[var(--dds-ink-secondary)]" />
        </article>
      </main>

      <Footer />
    </div>
  );
}
