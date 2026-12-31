import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Package,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { agentApi, getErrMsg, type AgentPackageDTO } from '../lib/agentApi';

export interface PackagePrefillDraft {
  name?: string;
  destination?: string;
  duration?: string;
  price?: number;
  highlights?: string[];
  inclusions?: string[];
}

interface AgentPackagesManagerProps {
  token?: string | null;
  prefillDraft?: PackagePrefillDraft | null;
  onPrefillConsumed?: () => void;
}

const EMPTY_FORM = {
  id: '' as string,
  name: '',
  destination: 'Kashmir Valley',
  duration: '5 Nights / 6 Days',
  price: '',
  originalPrice: '',
  category: 'Holiday Packages',
  bestSeason: 'All Season',
  difficulty: 'Easy',
  image: '',
  cancellationPolicy: '',
  visibilityScope: 'MARKETPLACE_SHARED' as 'MARKETPLACE_SHARED' | 'STOREFRONT_ONLY' | 'PRIVATE_TENANT',
  highlightsText: '',
  inclusionsText: '',
  exclusionsText: '',
  itineraryText: '',
};

function splitLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

function parseItineraryLines(raw: string): Array<{ day: number; title: string; description: string }> {
  return splitLines(raw).map((line, idx) => {
    const [titlePart, ...rest] = line.split('|');
    return {
      day: idx + 1,
      title: (titlePart || `Day ${idx + 1}`).trim(),
      description: rest.join('|').trim(),
    };
  });
}

function formatItineraryLines(items?: Array<{ day?: number; title?: string; description?: string }>): string {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items
    .map((d) => (d.description ? `${d.title || ''} | ${d.description}` : String(d.title || '')))
    .filter(Boolean)
    .join('\n');
}

function moderationTone(status?: string): { label: string; className: string } {
  const s = String(status || 'PENDING').toUpperCase();
  if (s === 'VERIFIED') return { label: 'Live on Marketplace', className: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' };
  if (s === 'REJECTED') return { label: 'Changes Requested', className: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30' };
  if (s === 'SUSPENDED') return { label: 'Suspended', className: 'bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/30' };
  return { label: 'Pending Review', className: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30' };
}

export const AgentPackagesManager: React.FC<AgentPackagesManagerProps> = ({
  token,
  prefillDraft,
  onPrefillConsumed,
}) => {
  const [packages, setPackages] = useState<AgentPackageDTO[]>([]);
  const [orgSlug, setOrgSlug] = useState<string>('');
  const [isMarketplaceVerified, setIsMarketplaceVerified] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  const loadPackages = useCallback(async () => {
    setLoading(true);
    try {
      const res = await agentApi.getPackages(token);
      setPackages(res.packages || []);
      setOrgSlug(res.organizationSlug || '');
      setIsMarketplaceVerified(Boolean(res.isMarketplaceVerified));
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not load your storefront packages.'));
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadPackages();
  }, [loadPackages]);

  useEffect(() => {
    if (!prefillDraft) return;
    setForm({
      ...EMPTY_FORM,
      name: prefillDraft.name || '',
      destination: prefillDraft.destination || 'Kashmir Valley',
      duration: prefillDraft.duration || '5 Nights / 6 Days',
      price: prefillDraft.price && prefillDraft.price > 0 ? String(prefillDraft.price) : '',
      highlightsText: (prefillDraft.highlights || []).join('\n'),
      inclusionsText: (prefillDraft.inclusions || []).join('\n'),
    });
    setDialogOpen(true);
    onPrefillConsumed?.();
  }, [prefillDraft, onPrefillConsumed]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setDialogOpen(true);
  };

  const openEdit = (pkg: AgentPackageDTO) => {
    setForm({
      id: pkg.id,
      name: pkg.name || '',
      destination: pkg.destination || '',
      duration: pkg.duration || '',
      price: String(pkg.price || ''),
      originalPrice: pkg.originalPrice && pkg.originalPrice > pkg.price ? String(pkg.originalPrice) : '',
      category: pkg.category || 'Holiday Packages',
      bestSeason: pkg.bestSeason || 'All Season',
      difficulty: pkg.difficulty || 'Easy',
      image: pkg.image || '',
      cancellationPolicy: pkg.cancellationPolicy || '',
      visibilityScope: (pkg.visibilityScope as typeof EMPTY_FORM.visibilityScope) || 'MARKETPLACE_SHARED',
      highlightsText: (pkg.highlights || []).join('\n'),
      inclusionsText: (pkg.inclusions || []).join('\n'),
      exclusionsText: (pkg.exclusions || []).join('\n'),
      itineraryText: formatItineraryLines(pkg.itinerary),
    });
    setDialogOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(form.price);
    if (!form.name.trim() || !form.duration.trim() || !Number.isFinite(numericPrice) || numericPrice <= 0) {
      toast.error('Enter package title, duration, and a positive retail price.');
      return;
    }
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      destination: form.destination.trim() || 'Kashmir',
      duration: form.duration.trim(),
      price: Math.round(numericPrice),
      originalPrice: form.originalPrice ? Math.round(Number(form.originalPrice)) : undefined,
      category: form.category.trim() || 'Holiday Packages',
      bestSeason: form.bestSeason.trim() || 'All Season',
      difficulty: form.difficulty.trim() || 'Easy',
      image: form.image.trim() || undefined,
      cancellationPolicy: form.cancellationPolicy.trim() || undefined,
      visibilityScope: form.visibilityScope,
      highlights: splitLines(form.highlightsText),
      inclusions: splitLines(form.inclusionsText),
      exclusions: splitLines(form.exclusionsText),
      itinerary: parseItineraryLines(form.itineraryText),
    };
    try {
      if (form.id) {
        await agentApi.updatePackage(form.id, payload, token);
        toast.success('Package updated. Material edits return to Admin review before going live.');
      } else {
        await agentApi.createPackage(payload, token);
        toast.success('Package submitted for marketplace review.');
      }
      setDialogOpen(false);
      await loadPackages();
    } catch (err) {
      toast.error(getErrMsg(err, 'Failed to save package.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (pkg: AgentPackageDTO) => {
    try {
      await agentApi.updatePackage(pkg.id, { isActive: !pkg.isActive }, token);
      toast.success(pkg.isActive ? 'Package paused from storefront.' : 'Package resumed.');
      await loadPackages();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not change package status.'));
    }
  };

  const handleDelete = async (pkg: AgentPackageDTO) => {
    try {
      await agentApi.deletePackage(pkg.id, token);
      toast.success('Package removed.');
      await loadPackages();
    } catch (err) {
      toast.error(getErrMsg(err, 'Could not delete package.'));
    }
  };

  const copyStorefrontLink = async (pkgId: string) => {
    const url = `${window.location.origin}/packages/${encodeURIComponent(pkgId)}${orgSlug ? `?operatorSlug=${encodeURIComponent(orgSlug)}` : ''}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Package link copied.');
    } catch {
      toast.error('Clipboard unavailable.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl font-semibold text-[var(--ws-ink)] flex items-center gap-2">
            <Package className="w-5 h-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            <span>My Storefront Packages</span>
          </h2>
          <p className="text-xs text-[var(--ws-ink-muted)] mt-1">
            Publish curated retail packages directly to the Kashmir Curators marketplace and your agency storefront. Every public listing passes quick Admin verification before appearing on the landing page.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {orgSlug && (
            <Link
              to={`/operators/${encodeURIComponent(orgSlug)}`}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] text-xs font-medium text-[var(--ws-ink)] hover:bg-[var(--ws-surface-soft)]"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              <span>View Storefront</span>
            </Link>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => void loadPackages()} disabled={loading} className="h-9 rounded-lg text-xs">
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={openCreate}
            className="h-9 rounded-lg text-xs font-semibold bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>New Package</span>
          </Button>
        </div>
      </div>

      {!isMarketplaceVerified && !loading && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Your agency storefront is awaiting marketplace verification by Operations. Packages you submit now will appear on the landing page once both your agency and package are approved.
          </span>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-44 rounded-xl bg-[var(--ws-surface-soft)] animate-pulse" />
          <div className="h-44 rounded-xl bg-[var(--ws-surface-soft)] animate-pulse" />
        </div>
      ) : packages.length === 0 ? (
        <Card className="rounded-2xl border border-dashed border-[var(--ws-border)] p-10 text-center space-y-3 bg-[var(--ws-surface)]">
          <Package className="w-9 h-9 mx-auto text-[var(--ws-ink-muted)] opacity-60" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[var(--ws-ink)]">No storefront packages yet</h3>
          <p className="text-xs text-[var(--ws-ink-muted)] max-w-md mx-auto">
            Create your first public Kashmir itinerary — or click <strong>List as Public Package</strong> inside the Quote Builder to publish a reusable, PII-free version.
          </p>
          <Button type="button" onClick={openCreate} className="rounded-lg text-xs font-semibold bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
            <Plus className="w-3.5 h-3.5 mr-1.5" /> Create First Package
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {packages.map((pkg) => {
            const mod = moderationTone(pkg.moderationStatus);
            return (
              <Card key={pkg.id} className="rounded-xl border-[var(--ws-border)] p-5 bg-[var(--ws-surface)] space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className={`text-[10px] ${mod.className}`}>{mod.label}</Badge>
                      <Badge variant="secondary" className="text-[10px]">{pkg.visibilityScope}</Badge>
                      {!pkg.isActive && <Badge variant="outline" className="text-[10px]">Paused</Badge>}
                    </div>
                    <h3 className="text-base font-semibold text-[var(--ws-ink)] truncate">{pkg.name}</h3>
                    <p className="text-xs text-[var(--ws-ink-muted)]">
                      {pkg.destination} · {pkg.duration}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-lg font-bold text-[var(--ws-ink)] ws-num">
                      ₹{Number(pkg.price || 0).toLocaleString('en-IN')}
                    </p>
                    <p className="text-[10px] text-[var(--ws-ink-muted)]">per person retail</p>
                  </div>
                </div>

                {pkg.highlights?.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {pkg.highlights.slice(0, 4).map((h) => (
                      <span key={h} className="text-[11px] px-2 py-0.5 rounded bg-[var(--ws-surface-soft)] text-[var(--ws-ink-soft)]">
                        {h}
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[var(--ws-border)]">
                  <Button type="button" size="sm" variant="outline" onClick={() => openEdit(pkg)} className="h-8 text-xs rounded-lg gap-1">
                    <Pencil className="w-3 h-3" /> Edit
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void handleToggleActive(pkg)} className="h-8 text-xs rounded-lg gap-1">
                    {pkg.isActive ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                    {pkg.isActive ? 'Pause' : 'Resume'}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => void copyStorefrontLink(pkg.id)} className="h-8 text-xs rounded-lg gap-1">
                    <Copy className="w-3 h-3" /> Link
                  </Button>
                  <Link
                    to={`/packages/${encodeURIComponent(pkg.id)}${orgSlug ? `?operatorSlug=${encodeURIComponent(orgSlug)}` : ''}`}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[var(--ws-border)] text-xs hover:bg-[var(--ws-surface-soft)]"
                  >
                    <ExternalLink className="w-3 h-3" /> View
                  </Link>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Delete ${pkg.name}`}
                    onClick={() => void handleDelete(pkg)}
                    className="h-8 px-2 text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-500/10 ml-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-6 bg-[var(--ws-surface)]">
          <DialogHeader>
            <DialogTitle className="ws-display text-lg">
              {form.id ? 'Edit Storefront Package' : 'List a Public Kashmir Package'}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Never include customer names, phone numbers, or confidential wholesale net rates. Material edits return to Admin review before going live.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-3.5 py-2 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <Label htmlFor="ap-name" className="text-xs font-semibold">Package Title</Label>
                <Input
                  id="ap-name"
                  required
                  placeholder="e.g. Royal Dal Lake & Gulmarg Snow Escape"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-dest" className="text-xs font-semibold">Destination Circuit</Label>
                <Input
                  id="ap-dest"
                  required
                  placeholder="Srinagar • Gulmarg • Pahalgam"
                  value={form.destination}
                  onChange={(e) => setForm({ ...form, destination: e.target.value })}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-dur" className="text-xs font-semibold">Duration</Label>
                <Input
                  id="ap-dur"
                  required
                  placeholder="5 Nights / 6 Days"
                  value={form.duration}
                  onChange={(e) => setForm({ ...form, duration: e.target.value })}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-price" className="text-xs font-semibold">Retail Price per Person (INR)</Label>
                <Input
                  id="ap-price"
                  type="number"
                  min={1}
                  required
                  placeholder="e.g. 29500"
                  value={form.price}
                  onChange={(e) => setForm({ ...form, price: e.target.value })}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-orig" className="text-xs font-semibold">Original Price (optional)</Label>
                <Input
                  id="ap-orig"
                  type="number"
                  min={0}
                  placeholder="Only if genuine prior tariff"
                  value={form.originalPrice}
                  onChange={(e) => setForm({ ...form, originalPrice: e.target.value })}
                  className="text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-scope" className="text-xs font-semibold">Visibility</Label>
                <select
                  id="ap-scope"
                  value={form.visibilityScope}
                  onChange={(e) => setForm({ ...form, visibilityScope: e.target.value as typeof EMPTY_FORM.visibilityScope })}
                  className="h-9 w-full rounded-md border border-input bg-background px-2.5 text-xs"
                >
                  <option value="MARKETPLACE_SHARED">Marketplace &amp; Landing Page (Moderated)</option>
                  <option value="STOREFRONT_ONLY">Agency Storefront Only</option>
                  <option value="PRIVATE_TENANT">Private Draft</option>
                </select>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-img" className="text-xs font-semibold">Cover Image URL (HTTPS)</Label>
                <Input
                  id="ap-img"
                  placeholder="https://..."
                  value={form.image}
                  onChange={(e) => setForm({ ...form, image: e.target.value })}
                  className="text-xs"
                />
              </div>
              <div className="sm:col-span-2 space-y-1">
                <Label htmlFor="ap-cancel" className="text-xs font-semibold">Cancellation Policy</Label>
                <Input
                  id="ap-cancel"
                  placeholder="e.g. Free reschedule up to 14 days prior"
                  value={form.cancellationPolicy}
                  onChange={(e) => setForm({ ...form, cancellationPolicy: e.target.value })}
                  className="text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ap-highlights" className="text-xs font-semibold">Highlights (one per line)</Label>
                <Textarea id="ap-highlights" rows={3} value={form.highlightsText} onChange={(e) => setForm({ ...form, highlightsText: e.target.value })} className="text-xs" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-inclusions" className="text-xs font-semibold">Inclusions (one per line)</Label>
                <Textarea id="ap-inclusions" rows={3} value={form.inclusionsText} onChange={(e) => setForm({ ...form, inclusionsText: e.target.value })} className="text-xs" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-exclusions" className="text-xs font-semibold">Exclusions (one per line)</Label>
                <Textarea id="ap-exclusions" rows={3} value={form.exclusionsText} onChange={(e) => setForm({ ...form, exclusionsText: e.target.value })} className="text-xs" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="ap-itin" className="text-xs font-semibold">Day-by-Day (Title | Summary, one per line)</Label>
                <Textarea id="ap-itin" rows={3} placeholder="Srinagar Arrival | Dal Lake Shikara & houseboat check-in" value={form.itineraryText} onChange={(e) => setForm({ ...form, itineraryText: e.target.value })} className="text-xs" />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} className="rounded-lg text-xs">
                Cancel
              </Button>
              <Button type="submit" disabled={saving} className="rounded-lg text-xs font-semibold bg-[var(--ws-pine)] text-[var(--ws-on-pine)] gap-1.5">
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>{form.id ? 'Save & Submit for Review' : 'Submit for Review'}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
