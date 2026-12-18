import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Trash2, Loader2, Eye, EyeOff, RefreshCw, Layers } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  listAdminCollectionsApi,
  createAdminCollectionApi,
  updateAdminCollectionApi,
  deleteAdminCollectionApi,
  type HomepageCollectionItem,
} from '@/lib/marketplaceApi';

const SECTION_TYPES: HomepageCollectionItem['sectionType'][] = [
  'FEATURED_PRODUCTS',
  'SEASONAL_BANNER',
  'DESTINATION_GRID',
  'CATEGORY_CONFIG',
  'STAYS_SHOWCASE',
  'EXPERIENCES_CAROUSEL',
  'OPERATORS_SHOWCASE',
];

export default function CMSMarketplaceCollections() {
  const [collections, setCollections] = useState<HomepageCollectionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [slug, setSlug] = useState('');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [sectionType, setSectionType] =
    useState<HomepageCollectionItem['sectionType']>('SEASONAL_BANNER');
  const [visibilityRule, setVisibilityRule] =
    useState<HomepageCollectionItem['visibilityRule']>('ALL');
  const [sortOrder, setSortOrder] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const items = await listAdminCollectionsApi();
      setCollections(items);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Unable to load collections');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug.trim() || !title.trim()) return;
    setSaving(true);
    try {
      await createAdminCollectionApi({
        slug: slug.trim().toLowerCase(),
        title: title.trim(),
        subtitle: subtitle.trim() || null,
        sectionType,
        visibilityRule,
        sortOrder,
        isActive: true,
        configJson: {},
      });
      toast.success('Homepage collection published');
      setSlug('');
      setTitle('');
      setSubtitle('');
      await load();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to publish collection');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (col: HomepageCollectionItem) => {
    try {
      await updateAdminCollectionApi(col.id, { isActive: !col.isActive });
      toast.success(`Collection ${col.isActive ? 'hidden' : 'activated'}`);
      await load();
    } catch {
      toast.error('Failed to update visibility');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await deleteAdminCollectionApi(id);
      toast.success('Collection removed');
      await load();
    } catch {
      toast.error('Failed to remove collection');
    }
  };

  return (
    <div className="space-y-6 text-white">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Layers className="w-5 h-5 text-[#E4B169]" />
            Homepage Marketplace Collection Engine
          </h2>
          <p className="text-xs text-white/60 mt-1">
            Configure scheduled banners, featured sections, and visibility rules for `/` without frontend deploys.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          onClick={load}
          className="border-white/15 bg-white/5 text-white hover:bg-white/10"
        >
          <RefreshCw className="w-4 h-4 mr-1.5" />
          Refresh
        </Button>
      </div>

      <Card className="bg-[#0d1318] border-white/10 p-5 text-white">
        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-semibold text-white/70 mb-1">Slug *</label>
            <Input
              required
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="winter-powder-2026"
              className="bg-black/40 border-white/15 text-white"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-semibold text-white/70 mb-1">Title *</label>
            <Input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Gulmarg Powder Season Dispatch"
              className="bg-black/40 border-white/15 text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-white/70 mb-1">Type</label>
            <select
              value={sectionType}
              onChange={(e) =>
                setSectionType(e.target.value as HomepageCollectionItem['sectionType'])
              }
              className="w-full h-10 px-3 rounded-md bg-black/40 border border-white/15 text-xs text-white"
            >
              {SECTION_TYPES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-white/70 mb-1">Audience</label>
            <select
              value={visibilityRule}
              onChange={(e) =>
                setVisibilityRule(e.target.value as HomepageCollectionItem['visibilityRule'])
              }
              className="w-full h-10 px-3 rounded-md bg-black/40 border border-white/15 text-xs text-white"
            >
              <option value="ALL">All Visitors</option>
              <option value="GUEST">Guests Only</option>
              <option value="LOGGED_IN">Signed-In Users</option>
            </select>
          </div>
          <div>
            <Button
              type="submit"
              disabled={saving}
              className="w-full bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] font-bold"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4 mr-1" />}
              Add Block
            </Button>
          </div>
          <div className="md:col-span-4">
            <label className="block text-[11px] font-semibold text-white/70 mb-1">Subtitle</label>
            <Input
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Verified ski-in stays & Gondola Fast-Track bundles"
              className="bg-black/40 border-white/15 text-white"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-white/70 mb-1">Sort Order</label>
            <Input
              type="number"
              min={0}
              value={sortOrder}
              onChange={(e) => setSortOrder(Math.max(0, Number(e.target.value) || 0))}
              className="bg-black/40 border-white/15 text-white"
            />
          </div>
        </form>
      </Card>

      {loading ? (
        <div className="p-8 text-center text-white/60 text-sm">Loading collections...</div>
      ) : collections.length === 0 ? (
        <div className="p-8 rounded-2xl bg-[#0d1318] border border-white/10 text-center text-white/60 text-sm">
          No dynamic homepage collections created yet. Add one above to render custom spotlights on `/`.
        </div>
      ) : (
        <div className="space-y-2.5">
          {collections.map((col) => (
            <div
              key={col.id}
              className="p-4 rounded-2xl bg-[#0d1318] border border-white/10 flex flex-wrap items-center justify-between gap-4"
            >
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-white">{col.title}</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/10 text-amber-300">
                    {col.sectionType}
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-white/5 text-white/70">
                    {col.visibilityRule}
                  </span>
                </div>
                {col.subtitle && <p className="text-xs text-white/60 mt-1">{col.subtitle}</p>}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleToggle(col)}
                  className="px-3 py-1.5 rounded-lg border border-white/15 text-xs font-semibold flex items-center gap-1.5 hover:bg-white/10"
                >
                  {col.isActive ? (
                    <>
                      <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      Active
                    </>
                  ) : (
                    <>
                      <EyeOff className="w-3.5 h-3.5 text-white/50" />
                      Hidden
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(col.id)}
                  className="p-2 rounded-lg border border-white/15 text-rose-400 hover:bg-rose-500/10"
                  aria-label={`Delete ${col.title}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
