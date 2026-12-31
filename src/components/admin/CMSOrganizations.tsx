import { useState, useEffect, useCallback } from 'react';
import { Building2, RefreshCw, AlertTriangle, Loader2, Save, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { getAdminAuthHeaders } from '@/lib/adminAuth';

interface OrganizationRow {
  id: string;
  name: string;
  slug: string;
  type: string;
  tier: string;
  status: string;
  domain?: string | null;
  defaultMarkupPct?: number | null;
  isMarketplaceVerified?: boolean;
}

export default function CMSOrganizations() {
  const [orgs, setOrgs] = useState<OrganizationRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [markupDraft, setMarkupDraft] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);

  const loadOrganizations = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/organizations`, { headers: getAdminAuthHeaders() });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || `HTTP ${res.status}`);
      }
      const data = await res.json();
      const rows = Array.isArray(data) ? data : Array.isArray(data?.organizations) ? data.organizations : [];
      setOrgs(rows);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to fetch organizations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOrganizations();
  }, [loadOrganizations]);

  const handleSaveMarkup = async (org: OrganizationRow) => {
    const raw = markupDraft[org.id];
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
      toast.error('Default markup must be between 0% and 50%.');
      return;
    }
    setSavingId(org.id);
    try {
      const res = await fetch(`${API_BASE_URL}/organizations/${org.id}`, {
        method: 'PATCH',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ defaultMarkupPct: parsed }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Update failed');
      }
      toast.success(`Updated default markup for ${org.name} to ${parsed}%.`);
      await loadOrganizations();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update organization');
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleMarketplaceVerified = async (org: OrganizationRow) => {
    setSavingId(org.id);
    const next = !org.isMarketplaceVerified;
    try {
      const res = await fetch(`${API_BASE_URL}/organizations/${org.id}`, {
        method: 'PATCH',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ isMarketplaceVerified: next }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Update failed');
      }
      toast.success(
        next
          ? `${org.name} is now verified and visible on the public marketplace.`
          : `${org.name} removed from public marketplace showcase.`
      );
      await loadOrganizations();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update marketplace status');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold flex items-center gap-2">
            <Building2 className="w-5 h-5 text-[var(--ws-gold-ink,#E4B169)]" />
            Organizations &amp; Tenants
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Inspect tenant workspaces, custom domains, subscription tiers, and default markup policy.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={loadOrganizations} disabled={loading}>
          <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 flex items-center justify-between gap-3 text-sm text-destructive">
          <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {error}</span>
          <Button type="button" size="sm" variant="outline" onClick={loadOrganizations}>Retry</Button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-8">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading organizations...
        </div>
      ) : orgs.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">No organizations found.</Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {orgs.map((org) => (
            <Card key={org.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold text-base">{org.name}</h3>
                  <p className="text-xs text-muted-foreground font-mono">
                    /{org.slug}{org.domain ? ` • ${org.domain}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Badge variant="outline">{org.type}</Badge>
                  <Badge variant="secondary">{org.tier}</Badge>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-2 border-t border-border/60">
                <label htmlFor={`markup-${org.id}`} className="text-xs text-muted-foreground whitespace-nowrap">
                  Default Markup %
                </label>
                <Input
                  id={`markup-${org.id}`}
                  type="number"
                  min={0}
                  max={50}
                  step="0.5"
                  value={markupDraft[org.id] ?? String(org.defaultMarkupPct ?? 15)}
                  onChange={(e) => setMarkupDraft((prev) => ({ ...prev, [org.id]: e.target.value }))}
                  className="h-8 w-24 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={savingId === org.id}
                  onClick={() => handleSaveMarkup(org)}
                >
                  <Save className="w-3.5 h-3.5 mr-1" /> Save
                </Button>
                <Badge className="ml-auto" variant={org.status === 'ACTIVE' ? 'default' : 'outline'}>
                  {org.status}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-border/60">
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{org.isMarketplaceVerified ? 'Listed on Landing Marketplace' : 'Hidden from Landing Showcase'}</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant={org.isMarketplaceVerified ? 'secondary' : 'default'}
                  disabled={savingId === org.id}
                  onClick={() => void handleToggleMarketplaceVerified(org)}
                >
                  {org.isMarketplaceVerified ? 'Unlist' : 'Verify on Marketplace'}
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
