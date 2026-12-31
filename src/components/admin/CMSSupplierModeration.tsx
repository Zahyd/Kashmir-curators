import { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, XCircle, RefreshCw, ShieldCheck, AlertTriangle, Loader2 } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { getAdminAuthHeaders } from '@/lib/adminAuth';

interface ModerationListing {
  id: string;
  title: string;
  category: string;
  location: string;
  basePrice: number;
  verificationStatus: string;
  visibilityScope?: string;
  moderationNotes?: string | null;
  vendorId: string;
  createdAt: string;
  hotel?: { id: string; name: string; location: string } | null;
  cab?: { id: string; name: string; type: string } | null;
  package?: { id: string; name: string; destination: string } | null;
}

interface ModerationPackage {
  id: string;
  name: string;
  destination: string;
  duration: string;
  price: number;
  moderationStatus: string;
  visibilityScope?: string;
  organizationId?: string | null;
  isActive: boolean;
}

export default function CMSSupplierModeration() {
  const [queueMode, setQueueMode] = useState<'LISTINGS' | 'PACKAGES'>('LISTINGS');
  const [listings, setListings] = useState<ModerationListing[]>([]);
  const [modPackages, setModPackages] = useState<ModerationPackage[]>([]);
  const [statusFilter, setStatusFilter] = useState<'PENDING' | 'VERIFIED' | 'REJECTED' | 'ALL'>('PENDING');
  const [notesById, setNotesById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actingId, setActingId] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (queueMode === 'PACKAGES') {
        const qs = statusFilter === 'ALL' ? '' : `&moderationStatus=${statusFilter}`;
        const res = await fetch(`${API_BASE_URL}/packages?all=true${qs}`, {
          headers: getAdminAuthHeaders(),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body?.error || `HTTP ${res.status}`);
        }
        const data = await res.json();
        setModPackages(Array.isArray(data) ? data : []);
      } else {
        const res = await fetch(`${API_BASE_URL}/vendors/listings/moderation-queue?status=${statusFilter}`, {
          headers: getAdminAuthHeaders(),
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body?.error || `HTTP ${res.status}`);
        }
        const data = await res.json();
        setListings(Array.isArray(data) ? data : []);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load moderation queue.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, queueMode]);

  const handleModeratePackage = async (pkg: ModerationPackage, nextStatus: 'VERIFIED' | 'REJECTED') => {
    setActingId(pkg.id);
    try {
      const res = await fetch(`${API_BASE_URL}/packages/${encodeURIComponent(pkg.id)}`, {
        method: 'PATCH',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ moderationStatus: nextStatus }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Package moderation failed');
      }
      toast.success(`Package "${pkg.name}" marked ${nextStatus}.`);
      await loadQueue();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to moderate package');
    } finally {
      setActingId(null);
    }
  };

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const handleModerate = async (listing: ModerationListing, nextStatus: 'VERIFIED' | 'REJECTED') => {
    setActingId(listing.id);
    try {
      const res = await fetch(`${API_BASE_URL}/vendors/listings/${listing.id}/moderate`, {
        method: 'PATCH',
        headers: getAdminAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          verificationStatus: nextStatus,
          moderationNotes: notesById[listing.id]?.trim() || undefined,
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error || 'Moderation action failed');
      }
      toast.success(`"${listing.title}" marked ${nextStatus}.`);
      await loadQueue();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to moderate listing');
    } finally {
      setActingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-display font-bold flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[var(--ws-gold-ink,#E4B169)]" />
            Supplier &amp; Listing Moderation
          </h2>
          <p className="text-xs text-muted-foreground mt-1">
            Review supplier-submitted listings before publishing to the live marketplace.
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button type="button" size="sm" variant={queueMode === 'LISTINGS' ? 'default' : 'outline'} onClick={() => setQueueMode('LISTINGS')}>
            Supplier Listings
          </Button>
          <Button type="button" size="sm" variant={queueMode === 'PACKAGES' ? 'default' : 'outline'} onClick={() => setQueueMode('PACKAGES')}>
            Agent Packages
          </Button>
          {(['PENDING', 'VERIFIED', 'REJECTED', 'ALL'] as const).map((status) => (
            <Button
              key={status}
              type="button"
              size="sm"
              variant={statusFilter === status ? 'default' : 'outline'}
              onClick={() => setStatusFilter(status)}
            >
              {status}
            </Button>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={loadQueue} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 p-4 flex items-center justify-between gap-3 text-sm text-destructive">
          <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" /> {error}</span>
          <Button type="button" size="sm" variant="outline" onClick={loadQueue}>Retry</Button>
        </div>
      )}

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-8">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading moderation queue...
        </div>
      ) : queueMode === 'PACKAGES' ? (
        modPackages.length === 0 ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">
            No agent packages in the <strong>{statusFilter}</strong> queue.
          </Card>
        ) : (
          <div className="grid gap-4">
            {modPackages.map((pkg) => (
              <Card key={pkg.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-base">{pkg.name}</h3>
                    <Badge variant="outline">{pkg.moderationStatus}</Badge>
                    {pkg.visibilityScope && <Badge variant="secondary">{pkg.visibilityScope}</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {pkg.destination} • {pkg.duration} • ₹{Number(pkg.price || 0).toLocaleString('en-IN')} / person
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    type="button"
                    size="sm"
                    disabled={actingId === pkg.id || pkg.moderationStatus === 'VERIFIED'}
                    onClick={() => void handleModeratePackage(pkg, 'VERIFIED')}
                    className="bg-emerald-700 hover:bg-emerald-800 text-white"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Publish Live
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={actingId === pkg.id || pkg.moderationStatus === 'REJECTED'}
                    onClick={() => void handleModeratePackage(pkg, 'REJECTED')}
                  >
                    <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )
      ) : listings.length === 0 ? (
        <Card className="p-10 text-center text-sm text-muted-foreground">
          No supplier listings in the <strong>{statusFilter}</strong> queue.
        </Card>
      ) : (
        <div className="grid gap-4">
          {listings.map((item) => (
            <Card key={item.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="font-semibold text-base">{item.title}</h3>
                  <Badge variant="outline">{item.category}</Badge>
                  <Badge variant="outline">{item.verificationStatus}</Badge>
                  {item.visibilityScope && <Badge variant="secondary">{item.visibilityScope}</Badge>}
                </div>
                <p className="text-xs text-muted-foreground">
                  {item.location} • Base Price: ₹{Number(item.basePrice || 0).toLocaleString('en-IN')} • Vendor: {item.vendorId.slice(0, 8)}
                </p>
                {item.moderationNotes && (
                  <p className="text-xs text-muted-foreground">Last note: {item.moderationNotes}</p>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                <Input
                  aria-label={`Moderation note for ${item.title}`}
                  placeholder="Optional review note..."
                  value={notesById[item.id] ?? ''}
                  onChange={(e) => setNotesById((prev) => ({ ...prev, [item.id]: e.target.value }))}
                  className="sm:w-52 h-9 text-xs"
                />
                <Button
                  type="button"
                  size="sm"
                  disabled={actingId === item.id || item.verificationStatus === 'VERIFIED'}
                  onClick={() => handleModerate(item, 'VERIFIED')}
                  className="bg-emerald-700 hover:bg-emerald-800 text-white"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 mr-1" /> Approve
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={actingId === item.id || item.verificationStatus === 'REJECTED'}
                  onClick={() => handleModerate(item, 'REJECTED')}
                >
                  <XCircle className="w-3.5 h-3.5 mr-1" /> Reject
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
