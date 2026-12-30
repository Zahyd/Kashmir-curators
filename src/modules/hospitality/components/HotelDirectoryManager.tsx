import React, { useState, useEffect, useCallback } from 'react';
import {
  Building2,
  Plus,
  Search,
  Pencil,
  Trash2,
  Phone,
  Mail,
  MapPin,
  Star,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHotelDirectory } from '@/lib/rbac';
import type { HotelRecord } from '../types/hospitality';

interface HotelDirectoryManagerProps {
  selectedHotelId?: string;
  onSelectHotel?: (hotelId: string) => void;
  activeRole?: string | null;
  refreshSignal?: number;
  onHotelsUpdated?: () => void;
}

const parseList = (val: unknown): string[] => {
  if (Array.isArray(val)) return val.map(String);
  if (typeof val === 'string') {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return val
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return [];
};

const emptyHotelForm = {
  name: '',
  location: '',
  starRating: '5',
  pricePerNight: '',
  description: '',
  image: '/images/hotels/hotel_1.png',
  amenitiesText: '',
  roomTypesText: '',
  managerName: '',
  contactName: '',
  contactEmail: '',
  receptionEmail: '',
  reservationsEmail: '',
  contactPhone: '',
  whatsappNumber: '',
  address: '',
  paymentTerms: '',
  commissionStructure: '',
  taxRatePct: '12',
  isActive: true,
};

export const HotelDirectoryManager: React.FC<HotelDirectoryManagerProps> = ({
  selectedHotelId,
  onSelectHotel,
  activeRole,
  refreshSignal = 0,
  onHotelsUpdated,
}) => {
  const canEditDirectory = canManageHotelDirectory(activeRole);
  const canEditTerms = activeRole === 'admin';
  const [hotels, setHotels] = useState<HotelRecord[]>([]);
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingHotel, setEditingHotel] = useState<HotelRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HotelRecord | null>(null);
  const [form, setForm] = useState(emptyHotelForm);
  const [submitting, setSubmitting] = useState(false);

  const loadHotels = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const list = await hospitalityApi.getHotels(true);
      setHotels(Array.isArray(list) ? list : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load partner hotel directory.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHotels();
  }, [loadHotels, refreshSignal]);

  const openCreateModal = () => {
    setEditingHotel(null);
    setForm(emptyHotelForm);
    setModalOpen(true);
  };

  const openEditModal = (hotel: HotelRecord) => {
    setEditingHotel(hotel);
    setForm({
      name: hotel.name || '',
      location: hotel.location || '',
      starRating: String(hotel.starRating ?? 4),
      pricePerNight: String(hotel.pricePerNight ?? 0),
      description: hotel.description || '',
      image: hotel.image || '/images/hotels/hotel_1.png',
      amenitiesText: parseList(hotel.amenities).join(', '),
      roomTypesText: parseList(hotel.roomTypes).join(', '),
      managerName: hotel.managerName || '',
      contactName: hotel.contactName || '',
      contactEmail: hotel.contactEmail || '',
      receptionEmail: hotel.receptionEmail || '',
      reservationsEmail: hotel.reservationsEmail || '',
      contactPhone: hotel.contactPhone || '',
      whatsappNumber: hotel.whatsappNumber || '',
      address: hotel.address || '',
      paymentTerms: hotel.paymentTerms || '',
      commissionStructure: hotel.commissionStructure || '',
      taxRatePct: String(hotel.taxRatePct ?? 12),
      isActive: hotel.isActive !== false,
    });
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.location.trim()) {
      toast.error('Property name and location are required.');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        name: form.name.trim(),
        location: form.location.trim(),
        starRating: Number(form.starRating) || 4,
        pricePerNight: Number(form.pricePerNight) || 0,
        description: form.description.trim(),
        image: form.image.trim() || '/images/hotels/hotel_1.png',
        amenities: form.amenitiesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        roomTypes: form.roomTypesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        managerName: form.managerName.trim() || null,
        contactName: form.contactName.trim() || null,
        contactEmail: form.contactEmail.trim() || null,
        receptionEmail: form.receptionEmail.trim() || null,
        reservationsEmail: form.reservationsEmail.trim() || null,
        contactPhone: form.contactPhone.trim() || null,
        whatsappNumber: form.whatsappNumber.trim() || null,
        address: form.address.trim() || null,
        ...(canEditTerms ? {
          paymentTerms: form.paymentTerms.trim() || null,
          commissionStructure: form.commissionStructure.trim() || null,
        } : {}),
        taxRatePct: Number(form.taxRatePct) || 12,
        isActive: form.isActive,
      };

      if (editingHotel) {
        await hospitalityApi.updateHotel(editingHotel.id, payload);
        toast.success(`Updated ${payload.name}.`);
      } else {
        await hospitalityApi.createHotel(payload);
        toast.success(`Added ${payload.name} to directory.`);
      }

      setModalOpen(false);
      await loadHotels();
      onHotelsUpdated?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save hotel.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    try {
      await hospitalityApi.deleteHotel(deleteTarget.id);
      toast.success(`Removed ${deleteTarget.name} from directory.`);
      setDeleteTarget(null);
      await loadHotels();
      onHotelsUpdated?.();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete hotel.');
    } finally {
      setSubmitting(false);
    }
  };

  const filteredHotels = hotels.filter((h) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      h.name.toLowerCase().includes(q) ||
      h.location.toLowerCase().includes(q) ||
      (h.receptionEmail || '').toLowerCase().includes(q) ||
      (h.managerName || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex items-center justify-between text-sm text-destructive">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={loadHotels}>
            Retry
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="ws-display text-xl font-semibold tracking-tight flex items-center gap-2 text-[var(--ws-ink)]">
            <Building2 className="h-5 w-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            Partner Hotels &amp; Houseboats Directory
          </h2>
          <p className="text-xs sm:text-sm text-[var(--ws-ink-muted)]">
            Manage verified Kashmir properties, reception emails, WhatsApp lines, and contract terms.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={loadHotels} className="gap-1.5 h-9 rounded-xl text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} /> Refresh
          </Button>
          {canEditDirectory && (
            <Button size="sm" onClick={openCreateModal} className="gap-1.5 h-9 rounded-xl text-xs bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]">
              <Plus className="h-4 w-4" /> Add Hotel / New Property
            </Button>
          )}
        </div>
      </div>

      <div className="relative max-w-md">
        <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search property, location, manager, reception email..."
          className="pl-9"
        />
      </div>

      {isLoading ? (
        <div className="py-12 text-center text-sm text-muted-foreground">Loading property directory...</div>
      ) : filteredHotels.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
          No hotels or houseboats match your search.
        </div>
      ) : (
        <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredHotels.map((hotel) => {
            const amenities = parseList(hotel.amenities);
            const isSelected = selectedHotelId === hotel.id;
            return (
              <div
                key={hotel.id}
                className={`hosp-panel hosp-panel-interactive p-5 space-y-4 ${
                  isSelected ? 'border-[var(--ws-pine)] ring-1 ring-[var(--ws-gold)]/50' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-bold text-base truncate">{hotel.name}</h3>
                      <Badge variant={hotel.isActive ? 'default' : 'secondary'} className="text-[10px]">
                        {hotel.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                      <MapPin className="h-3.5 w-3.5 text-emerald-500" /> {hotel.location} •{' '}
                      <Star className="h-3 w-3 text-[var(--dds-accent-saffron-ink)] fill-amber-500 ml-1" /> {hotel.starRating}-Star
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-bold text-sm">₹{Number(hotel.pricePerNight || 0).toLocaleString('en-IN')}</p>
                    <p className="text-[10px] text-muted-foreground">Base / Night</p>
                  </div>
                </div>

                <div className="rounded-xl bg-muted/40 p-3 text-xs space-y-1">
                  <p className="flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span className="truncate">{hotel.receptionEmail || hotel.contactEmail || 'No reception email'}</span>
                  </p>
                  <p className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    <span>{hotel.whatsappNumber || hotel.contactPhone || 'No contact phone'}</span>
                  </p>
                  {hotel.managerName && (
                    <p className="text-muted-foreground">Manager: {hotel.managerName}</p>
                  )}
                </div>

                {amenities.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {amenities.slice(0, 5).map((am, idx) => (
                      <Badge key={idx} variant="outline" className="text-[10px]">
                        {am}
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
                  {onSelectHotel && (
                    <Button
                      size="sm"
                      variant={isSelected ? 'default' : 'outline'}
                      onClick={() => onSelectHotel(isSelected ? 'ALL' : hotel.id)}
                      className="h-8 text-xs gap-1"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {isSelected ? 'Scoped' : 'Focus Property'}
                    </Button>
                  )}

                  {canEditDirectory && (
                    <div className="flex items-center gap-1.5 ml-auto">
                      <Button size="sm" variant="outline" onClick={() => openEditModal(hotel)} className="h-8 px-2.5 text-xs gap-1">
                        <Pencil className="h-3.5 w-3.5" /> Edit
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setDeleteTarget(hotel)}
                        className="h-8 px-2 text-destructive hover:bg-destructive/10"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Property Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingHotel ? `Edit ${editingHotel.name}` : 'Add Hotel or Houseboat Partner'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Property Name *</label>
                <Input
                  required
                  value={form.name}
                  onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  placeholder="Property Name (e.g. Pine Palace Heritage)"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Location *</label>
                <Input
                  required
                  value={form.location}
                  onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
                  placeholder="Location (e.g. Gulmarg Alpine)"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-4 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Star Rating</label>
                <Input
                  type="number"
                  min={1}
                  max={7}
                  value={form.starRating}
                  onChange={(e) => setForm((f) => ({ ...f, starRating: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Base Nightly Rate (₹)</label>
                <Input
                  type="number"
                  min={0}
                  value={form.pricePerNight}
                  onChange={(e) => setForm((f) => ({ ...f, pricePerNight: e.target.value }))}
                  placeholder="14500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Tax Rate (%)</label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={form.taxRatePct}
                  onChange={(e) => setForm((f) => ({ ...f, taxRatePct: e.target.value }))}
                />
              </div>
              <div className="space-y-1 flex flex-col justify-end pb-2">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isActive}
                    onChange={(e) => setForm((f) => ({ ...f, isActive: e.target.checked }))}
                  />
                  Active Partner
                </label>
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Reception Email</label>
                <Input
                  type="email"
                  value={form.receptionEmail}
                  onChange={(e) => setForm((f) => ({ ...f, receptionEmail: e.target.value }))}
                  placeholder="frontdesk@hotel.com"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Reservations Email</label>
                <Input
                  type="email"
                  value={form.reservationsEmail}
                  onChange={(e) => setForm((f) => ({ ...f, reservationsEmail: e.target.value }))}
                  placeholder="bookings@hotel.com"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">WhatsApp / Front Desk Phone</label>
                <Input
                  value={form.whatsappNumber}
                  onChange={(e) => setForm((f) => ({ ...f, whatsappNumber: e.target.value }))}
                  placeholder="+91..."
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Property Manager Name</label>
                <Input
                  value={form.managerName}
                  onChange={(e) => setForm((f) => ({ ...f, managerName: e.target.value }))}
                />
              </div>
              {canEditTerms && <div className="space-y-1">
                <label className="text-xs font-medium">Payment / Commission Terms</label>
                <Input
                  value={form.paymentTerms}
                  onChange={(e) => setForm((f) => ({ ...f, paymentTerms: e.target.value }))}
                  placeholder="e.g. Weekly NEFT Settlement"
                />
              </div>}
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Amenities (comma-separated)</label>
                <Input
                  value={form.amenitiesText}
                  onChange={(e) => setForm((f) => ({ ...f, amenitiesText: e.target.value }))}
                  placeholder="Bukhari Heating, Lake View, WiFi"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Room Types (comma-separated)</label>
                <Input
                  value={form.roomTypesText}
                  onChange={(e) => setForm((f) => ({ ...f, roomTypesText: e.target.value }))}
                  placeholder="Deluxe Room, Maharaja Suite"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Description</label>
              <Input
                value={form.description}
                onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="Brief overview of property and positioning"
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {editingHotel ? 'Save Property Changes' : 'Register Property'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm Dialog */}
      <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete Property?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Remove <span className="font-semibold text-foreground">{deleteTarget?.name}</span> and associated inventory from the directory?
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={handleDeleteConfirm} disabled={submitting}>
              Delete Property
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default HotelDirectoryManager;
