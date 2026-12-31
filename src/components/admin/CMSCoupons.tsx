import { useCallback, useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Copy, Edit, Loader2, Percent, Plus, Tag, Trash2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { commerceApi, type CouponRecord } from '@/lib/commerceApi';

interface CouponDraft {
  id?: string;
  code: string;
  title: string;
  description: string;
  discountType: 'PERCENTAGE' | 'FLAT';
  discountValue: string;
  maxDiscountInr: string;
  minOrderInr: string;
  usageLimit: string;
  perUserLimit: string;
  validUntil: string;
  firstBookingOnly: boolean;
  isActive: boolean;
  applicableCategories: string[];
}

const ALL_CATEGORIES = ['HOTEL', 'CAB', 'PACKAGE', 'ACTIVITY'];

const emptyDraft = (): CouponDraft => ({
  code: '',
  title: '',
  description: '',
  discountType: 'PERCENTAGE',
  discountValue: '10',
  maxDiscountInr: '5000',
  minOrderInr: '0',
  usageLimit: '',
  perUserLimit: '1',
  validUntil: '',
  firstBookingOnly: false,
  isActive: true,
  applicableCategories: [],
});

export default function CMSCoupons() {
  const [items, setItems] = useState<CouponRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState<CouponDraft>(emptyDraft);

  const loadCoupons = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await commerceApi.listCoupons();
      setItems(rows);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load coupons.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCoupons();
  }, [loadCoupons]);

  const openCreate = () => {
    setDraft(emptyDraft());
    setDialogOpen(true);
  };

  const openEdit = (c: CouponRecord) => {
    setDraft({
      id: c.id,
      code: c.code,
      title: c.title,
      description: c.description || '',
      discountType: c.discountType,
      discountValue: String(c.discountValue),
      maxDiscountInr: c.maxDiscountInr !== null && c.maxDiscountInr !== undefined ? String(c.maxDiscountInr) : '',
      minOrderInr: String(c.minOrderInr || 0),
      usageLimit: c.usageLimit !== null && c.usageLimit !== undefined ? String(c.usageLimit) : '',
      perUserLimit: String(c.perUserLimit || 1),
      validUntil: c.validUntil ? c.validUntil.slice(0, 10) : '',
      firstBookingOnly: Boolean(c.firstBookingOnly),
      isActive: Boolean(c.isActive),
      applicableCategories: Array.isArray(c.applicableCategoriesJson) ? c.applicableCategoriesJson : [],
    });
    setDialogOpen(true);
  };

  const toggleCategory = (cat: string) => {
    setDraft((prev) => ({
      ...prev,
      applicableCategories: prev.applicableCategories.includes(cat)
        ? prev.applicableCategories.filter((c) => c !== cat)
        : [...prev.applicableCategories, cat],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        code: draft.code.trim().toUpperCase(),
        title: draft.title.trim(),
        description: draft.description.trim() || null,
        discountType: draft.discountType,
        discountValue: Number(draft.discountValue),
        maxDiscountInr: draft.maxDiscountInr ? Number(draft.maxDiscountInr) : null,
        minOrderInr: draft.minOrderInr ? Number(draft.minOrderInr) : 0,
        usageLimit: draft.usageLimit ? Number(draft.usageLimit) : null,
        perUserLimit: draft.perUserLimit ? Number(draft.perUserLimit) : 1,
        validUntil: draft.validUntil ? `${draft.validUntil}T23:59:59+05:30` : null,
        firstBookingOnly: draft.firstBookingOnly,
        isActive: draft.isActive,
        applicableCategories: draft.applicableCategories.length > 0 ? draft.applicableCategories : null,
      };
      if (draft.id) {
        await commerceApi.updateCoupon(draft.id, payload);
        toast.success(`Updated coupon ${payload.code}.`);
      } else {
        await commerceApi.createCoupon(payload);
        toast.success(`Created coupon ${payload.code}.`);
      }
      setDialogOpen(false);
      await loadCoupons();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to save coupon.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (c: CouponRecord) => {
    try {
      await commerceApi.updateCoupon(c.id, { isActive: !c.isActive });
      await loadCoupons();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update coupon.');
    }
  };

  const handleDelete = async (c: CouponRecord) => {
    try {
      await commerceApi.deleteCoupon(c.id);
      toast.success(`Deleted ${c.code}.`);
      await loadCoupons();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not delete coupon.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <Tag className="w-6 h-6 text-[#E4B169]" />
            Coupons &amp; Promo Engine
          </h2>
          <p className="text-xs text-white/65 mt-1">
            PostgreSQL-backed coupons enforced atomically during unified cart checkout.
          </p>
        </div>
        <Button onClick={openCreate} className="bg-[#C68B3C] hover:bg-[#D59A49] text-[#101714] font-semibold text-xs rounded-xl gap-1.5">
          <Plus className="w-4 h-4" />
          New Coupon
        </Button>
      </div>

      {loading ? (
        <div className="py-12 text-center text-white/60 text-sm flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading coupons…
        </div>
      ) : items.length === 0 ? (
        <Card className="bg-white/[0.03] border-white/10 text-center py-12">
          <p className="text-sm text-white/70">No active promo codes in PostgreSQL yet.</p>
          <p className="text-xs text-white/45 mt-1">Create a coupon to enable checkout discounts.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((c) => (
            <Card key={c.id} className="bg-white/[0.03] border-white/10 text-white rounded-2xl">
              <CardHeader className="pb-3 flex flex-row items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="font-mono text-base text-[#E4B169]">{c.code}</CardTitle>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(c.code);
                        toast.success(`Copied ${c.code}`);
                      }}
                      aria-label={`Copy ${c.code}`}
                      className="text-white/50 hover:text-white"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-xs text-white/75 mt-0.5">{c.title}</p>
                </div>
                <Switch checked={c.isActive} onCheckedChange={() => void handleToggleActive(c)} />
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-1.5">
                  <Badge className="bg-emerald-500/15 text-emerald-300 border-emerald-500/30 font-mono">
                    {c.discountType === 'PERCENTAGE' ? (
                      <><Percent className="w-3 h-3 mr-1" />{Number(c.discountValue)}% OFF</>
                    ) : (
                      <>₹{Number(c.discountValue).toLocaleString('en-IN')} OFF</>
                    )}
                  </Badge>
                  {c.firstBookingOnly && (
                    <Badge className="bg-sky-500/15 text-sky-300 border-sky-500/30">First Booking</Badge>
                  )}
                  <Badge className="bg-white/10 text-white/80">
                    Used {c.usedCount}{c.usageLimit ? ` / ${c.usageLimit}` : ''}
                  </Badge>
                </div>

                <div className="text-white/60 space-y-1">
                  <p>Min order: ₹{Number(c.minOrderInr || 0).toLocaleString('en-IN')} · Per user: {c.perUserLimit}</p>
                  {c.maxDiscountInr ? <p>Max discount cap: ₹{Number(c.maxDiscountInr).toLocaleString('en-IN')}</p> : null}
                  {c.validUntil && (
                    <p className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" /> Expires {c.validUntil.slice(0, 10)}
                    </p>
                  )}
                  {Array.isArray(c.applicableCategoriesJson) && c.applicableCategoriesJson.length > 0 && (
                    <p className="inline-flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" /> {c.applicableCategoriesJson.join(', ')}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-2 border-t border-white/10">
                  <Button variant="outline" size="sm" onClick={() => openEdit(c)} className="h-8 text-xs border-white/15 bg-transparent text-white hover:bg-white/10 gap-1">
                    <Edit className="w-3 h-3" /> Edit
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => void handleDelete(c)} className="h-8 text-xs text-rose-300 hover:bg-rose-500/15 gap-1">
                    <Trash2 className="w-3 h-3" /> Delete
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="bg-[#101714] border-white/15 text-white max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>{draft.id ? `Edit ${draft.code}` : 'Create Promo Coupon'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-white/70 block mb-1">Code</label>
                <Input required disabled={Boolean(draft.id)} value={draft.code} onChange={(e) => setDraft({ ...draft, code: e.target.value.toUpperCase() })} placeholder="WINTER10" className="bg-white/5 border-white/15 font-mono uppercase" />
              </div>
              <div>
                <label className="text-white/70 block mb-1">Title</label>
                <Input required value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} placeholder="Winter Escape Offer" className="bg-white/5 border-white/15" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-white/70 block mb-1">Type</label>
                <select value={draft.discountType} onChange={(e) => setDraft({ ...draft, discountType: e.target.value as 'PERCENTAGE' | 'FLAT' })} className="h-10 w-full rounded-md border border-white/15 bg-[#16201C] px-2 text-xs">
                  <option value="PERCENTAGE">Percentage %</option>
                  <option value="FLAT">Flat INR</option>
                </select>
              </div>
              <div>
                <label className="text-white/70 block mb-1">Value</label>
                <Input required type="number" min="1" step="0.01" value={draft.discountValue} onChange={(e) => setDraft({ ...draft, discountValue: e.target.value })} className="bg-white/5 border-white/15 font-mono" />
              </div>
              <div>
                <label className="text-white/70 block mb-1">Max Cap (₹)</label>
                <Input type="number" min="0" value={draft.maxDiscountInr} onChange={(e) => setDraft({ ...draft, maxDiscountInr: e.target.value })} className="bg-white/5 border-white/15 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-white/70 block mb-1">Min Order (₹)</label>
                <Input type="number" min="0" value={draft.minOrderInr} onChange={(e) => setDraft({ ...draft, minOrderInr: e.target.value })} className="bg-white/5 border-white/15 font-mono" />
              </div>
              <div>
                <label className="text-white/70 block mb-1">Total Limit</label>
                <Input type="number" min="1" value={draft.usageLimit} onChange={(e) => setDraft({ ...draft, usageLimit: e.target.value })} placeholder="Unlimited" className="bg-white/5 border-white/15 font-mono" />
              </div>
              <div>
                <label className="text-white/70 block mb-1">Per User</label>
                <Input type="number" min="1" value={draft.perUserLimit} onChange={(e) => setDraft({ ...draft, perUserLimit: e.target.value })} className="bg-white/5 border-white/15 font-mono" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 items-center">
              <div>
                <label className="text-white/70 block mb-1">Valid Until</label>
                <Input type="date" value={draft.validUntil} onChange={(e) => setDraft({ ...draft, validUntil: e.target.value })} className="bg-white/5 border-white/15" />
              </div>
              <label className="flex items-center gap-2 pt-5 cursor-pointer">
                <Switch checked={draft.firstBookingOnly} onCheckedChange={(v) => setDraft({ ...draft, firstBookingOnly: v })} />
                <span>First booking only</span>
              </label>
            </div>
            <div>
              <span className="text-white/70 block mb-1.5">Restrict Categories (empty = all)</span>
              <div className="flex flex-wrap gap-2">
                {ALL_CATEGORIES.map((cat) => {
                  const active = draft.applicableCategories.includes(cat);
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => toggleCategory(cat)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold ${active ? 'border-[#E4B169] bg-[#C68B3C]/20 text-[#E4B169]' : 'border-white/15 text-white/60'}`}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)} className="border-white/15 bg-transparent text-white">Cancel</Button>
              <Button type="submit" disabled={saving} className="bg-[#C68B3C] text-[#101714] font-semibold">
                {saving ? 'Saving…' : 'Save Coupon'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
