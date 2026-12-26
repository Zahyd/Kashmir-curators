import React, { useState, useEffect, useCallback } from 'react';
import {
  BedDouble,
  Plus,
  Trash2,
  Edit3,
  Flame,
  Users,
  Sparkles,
  RefreshCw,
  Building2,
  CalendarCheck2,
  AlertCircle,
  Wrench,
  Snowflake,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityOperations, isHospitalityReadOnly } from '@/lib/rbac';
import type { RoomCategoryRecord, HotelRoomRecord, HotelRecord } from '../types/hospitality';
import { HousekeepingBoard } from './HousekeepingBoard';
import { MaintenanceDesk } from './MaintenanceDesk';
import { WinterOpsCockpit } from './WinterOpsCockpit';

interface AccommodationManagerProps {
  selectedHotelId?: string;
  hotels?: HotelRecord[];
  onSelectHotel?: (hotelId: string) => void;
  activeRole?: string | null;
  refreshSignal?: number;
  onSendBooking?: (hotelId: string, categoryName?: string) => void;
}

type InventorySubTab = 'inventory' | 'housekeeping' | 'maintenance' | 'winter-ops';

export const AccommodationManager: React.FC<AccommodationManagerProps> = ({
  selectedHotelId = 'ALL',
  hotels = [],
  onSelectHotel,
  activeRole,
  refreshSignal = 0,
  onSendBooking,
}) => {
  const canEdit = canManageHospitalityOperations(activeRole);
  const readOnly = isHospitalityReadOnly(activeRole);

  const [subTab, setSubTab] = useState<InventorySubTab>('inventory');
  const [currentHotelId, setCurrentHotelId] = useState<string>(selectedHotelId || 'ALL');
  const [categories, setCategories] = useState<RoomCategoryRecord[]>([]);
  const [rooms, setRooms] = useState<HotelRoomRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Category Modal State
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [isEditingCategory, setIsEditingCategory] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [modalHotelId, setModalHotelId] = useState<string>('');
  const [categoryName, setCategoryName] = useState('');
  const [categoryPrice, setCategoryPrice] = useState('14500');
  const [categoryCapacity, setCategoryCapacity] = useState('2');
  const [categoryAmenities, setCategoryAmenities] = useState('King Bed, Bukhari Heating, Dal View Balcony, Heated Bathroom Floor');

  // Room Modal State
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [newRoomNumber, setNewRoomNumber] = useState('');
  const [newRoomFloor, setNewRoomFloor] = useState('1st Floor Heritage Wing');
  const [newRoomCategory, setNewRoomCategory] = useState('');

  // Confirm delete dialogs
  const [deleteCategoryTarget, setDeleteCategoryTarget] = useState<RoomCategoryRecord | null>(null);
  const [deleteRoomTarget, setDeleteRoomTarget] = useState<HotelRoomRecord | null>(null);

  useEffect(() => {
    setCurrentHotelId(selectedHotelId || 'ALL');
  }, [selectedHotelId]);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const scope = currentHotelId || 'ALL';
      const [catList, roomList] = await Promise.all([
        hospitalityApi.getCategories(scope),
        hospitalityApi.getRooms(scope),
      ]);
      const cats = Array.isArray(catList) ? catList : [];
      setCategories(cats);
      setRooms(Array.isArray(roomList) ? roomList : []);
      if (cats.length > 0 && (!newRoomCategory || !cats.some((c) => c.id === newRoomCategory))) {
        setNewRoomCategory(cats[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load accommodations.');
    } finally {
      setIsLoading(false);
    }
  }, [currentHotelId, newRoomCategory]);

  useEffect(() => {
    fetchData();
  }, [fetchData, refreshSignal]);

  const handleHotelSelect = (hotelId: string) => {
    setCurrentHotelId(hotelId);
    onSelectHotel?.(hotelId);
  };

  const resolveWritableHotelId = () => {
    if (modalHotelId && modalHotelId !== 'ALL') return modalHotelId;
    if (currentHotelId && currentHotelId !== 'ALL') return currentHotelId;
    return hotels[0]?.id || '';
  };

  // --- Category CRUD ---
  const handleOpenAddCategory = () => {
    setIsEditingCategory(false);
    setEditingCategoryId(null);
    setModalHotelId(currentHotelId !== 'ALL' ? currentHotelId : hotels[0]?.id || '');
    setCategoryName('');
    setCategoryPrice('14500');
    setCategoryCapacity('2');
    setCategoryAmenities('King Bed, Bukhari Heating, Mountain / Lake View, Heated Bathroom Floor');
    setCategoryModalOpen(true);
  };

  const handleOpenEditCategory = (cat: RoomCategoryRecord) => {
    setIsEditingCategory(true);
    setEditingCategoryId(cat.id);
    setModalHotelId(cat.hotelId);
    setCategoryName(cat.name);
    setCategoryPrice(String(cat.basePrice));
    setCategoryCapacity(String(cat.capacity || 2));
    let ams = '';
    try {
      const parsed = JSON.parse(cat.amenities || '[]');
      ams = Array.isArray(parsed) ? parsed.join(', ') : cat.amenities || '';
    } catch {
      ams = cat.amenities || '';
    }
    setCategoryAmenities(ams);
    setCategoryModalOpen(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetHotelId = resolveWritableHotelId();
    if (!targetHotelId) {
      toast.error('Select a partner property first.');
      return;
    }
    if (!categoryName.trim()) {
      toast.error('Please enter category name');
      return;
    }

    try {
      const amenitiesArray = categoryAmenities.split(',').map((s) => s.trim()).filter(Boolean);
      const payload = {
        hotelId: targetHotelId,
        name: categoryName.trim(),
        basePrice: Number(categoryPrice) || 12000,
        capacity: Number(categoryCapacity) || 2,
        maxOccupancy: (Number(categoryCapacity) || 2) + 1,
        amenities: amenitiesArray,
      };

      if (isEditingCategory && editingCategoryId) {
        await hospitalityApi.updateCategory(editingCategoryId, payload);
        toast.success(`Category ${categoryName} updated!`);
      } else {
        await hospitalityApi.createCategory(payload);
        toast.success(`Category ${categoryName} created!`);
      }

      setCategoryModalOpen(false);
      await fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Error saving category');
    }
  };

  const confirmDeleteCategory = async () => {
    if (!deleteCategoryTarget) return;
    try {
      await hospitalityApi.deleteCategory(deleteCategoryTarget.id);
      toast.success(`Category "${deleteCategoryTarget.name}" deleted`);
      setDeleteCategoryTarget(null);
      await fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Error deleting category');
    }
  };

  // --- Physical Room CRUD ---
  const openCreateRoomModal = () => {
    setModalHotelId(currentHotelId !== 'ALL' ? currentHotelId : hotels[0]?.id || '');
    setNewRoomNumber('');
    setNewRoomFloor('1st Floor Heritage Wing');
    setRoomModalOpen(true);
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetHotelId = resolveWritableHotelId();
    if (!targetHotelId) {
      toast.error('Select a partner property first.');
      return;
    }
    if (!newRoomNumber.trim()) {
      toast.error('Please enter room number');
      return;
    }

    const matchingCat = categories.find((c) => c.id === newRoomCategory) || categories.find((c) => c.hotelId === targetHotelId);

    try {
      await hospitalityApi.createRoom({
        hotelId: matchingCat?.hotelId || targetHotelId,
        categoryId: matchingCat?.id || categories[0]?.id,
        roomNumber: newRoomNumber.trim(),
        floor: newRoomFloor,
        status: 'AVAILABLE',
        operationalStatus: 'AVAILABLE_CLEAN',
        housekeeping: 'CLEAN',
      });

      toast.success(`Suite #${newRoomNumber} registered!`);
      setRoomModalOpen(false);
      setNewRoomNumber('');
      await fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Error creating room');
    }
  };

  const confirmDeleteRoom = async () => {
    if (!deleteRoomTarget) return;
    try {
      await hospitalityApi.deleteRoom(deleteRoomTarget.id);
      toast.success(`Suite #${deleteRoomTarget.roomNumber} removed.`);
      setDeleteRoomTarget(null);
      await fetchData();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete room.');
    }
  };

  const toggleBukhari = async (room: HotelRoomRecord) => {
    const nextVal = !room.bukhariActive;
    setRooms((prev) => prev.map((r) => (r.id === room.id ? { ...r, bukhariActive: nextVal } : r)));
    try {
      await hospitalityApi.updateRoom(room.id, { bukhariActive: nextVal });
      toast.success(`Room ${room.roomNumber} Bukhari heating ${nextVal ? 'Activated' : 'Off'}`);
    } catch {
      toast.error('Failed to toggle heating');
      await fetchData();
    }
  };

  const toggleRoomAvailability = async (room: HotelRoomRecord) => {
    const nextStatus = room.status === 'AVAILABLE' ? 'MAINTENANCE' : 'AVAILABLE';
    setRooms((prev) => prev.map((r) => (r.id === room.id ? { ...r, status: nextStatus } : r)));
    try {
      await hospitalityApi.updateRoom(room.id, {
        status: nextStatus,
        operationalStatus: nextStatus === 'AVAILABLE'
          ? (['CLEAN', 'INSPECTED'].includes(room.housekeeping) ? 'AVAILABLE_CLEAN' : 'AVAILABLE_DIRTY')
          : 'UNDER_MAINTENANCE',
      });
      toast.success(`Room ${room.roomNumber} marked ${nextStatus === 'AVAILABLE' ? 'Available' : 'Blocked / Sold Out'}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Failed to update status');
      await fetchData();
    }
  };

  const selectedHotel = hotels.find((h) => h.id === currentHotelId) || null;
  const hotelNameMap = new Map(hotels.map((h) => [h.id, h.name]));

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex items-center justify-between text-sm text-destructive">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={fetchData}>
            Retry
          </Button>
        </div>
      )}

      {/* Property Selector Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card p-4 sm:p-5 rounded-3xl border border-border/80 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
              {selectedHotel?.name || 'All Partner Properties'}
            </span>
          </div>
          <h2 className="font-bold text-lg sm:text-xl text-foreground mt-0.5 flex items-center gap-2">
            <BedDouble className="w-5 h-5 text-emerald-500" />
            Accommodations &amp; Live Inventory Matrix
          </h2>
          <p className="text-xs text-muted-foreground">
            {selectedHotel?.location || 'All Kashmir Zones'} • {categories.length} Room Categories • {rooms.length} Physical Suites
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hotels.length > 0 && (
            <div className="flex items-center gap-1.5 bg-muted/40 border border-border/80 rounded-2xl px-2.5 py-1">
              <Building2 className="w-4 h-4 text-[var(--dds-accent-saffron-ink)] shrink-0" />
              <Select value={currentHotelId || 'ALL'} onValueChange={handleHotelSelect}>
                <SelectTrigger className="h-8 border-0 bg-transparent text-xs font-bold w-48 sm:w-56 focus:ring-0">
                  <SelectValue placeholder="All Properties" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL" className="text-xs font-semibold">
                    All Properties
                  </SelectItem>
                  {hotels.map((h) => (
                    <SelectItem key={h.id} value={h.id} className="text-xs font-semibold">
                      {h.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={isLoading}
            className="rounded-xl text-xs gap-1.5 h-10"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </Button>

          {onSendBooking && currentHotelId !== 'ALL' && (
            <Button
              size="sm"
              onClick={() => onSendBooking(currentHotelId)}
              className="rounded-xl text-xs font-bold gap-1.5 h-10 bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] shadow-md "
            >
              <CalendarCheck2 className="w-4 h-4" />
              <span>Send Booking Here</span>
            </Button>
          )}
        </div>
      </div>

      {/* Operations Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['inventory', 'Categories & Room Rack', BedDouble],
            ['housekeeping', 'Housekeeping Board', Sparkles],
            ['maintenance', 'Maintenance Tickets', Wrench],
            ['winter-ops', 'Winter Ops & Heating', Snowflake],
          ] as const
        ).map(([id, label, Icon]) => (
          <Button
            key={id}
            size="sm"
            variant={subTab === id ? 'default' : 'outline'}
            onClick={() => setSubTab(id)}
            className="gap-1.5 text-xs h-9 rounded-xl"
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </Button>
        ))}
      </div>

      {subTab === 'housekeeping' && (
        <HousekeepingBoard
          selectedHotelId={currentHotelId}
          hotels={hotels}
          activeRole={activeRole}
          refreshSignal={refreshSignal}
          onDataChange={fetchData}
        />
      )}

      {subTab === 'maintenance' && (
        <MaintenanceDesk
          selectedHotelId={currentHotelId}
          hotels={hotels}
          activeRole={activeRole}
          refreshSignal={refreshSignal}
          onDataChange={fetchData}
        />
      )}

      {subTab === 'winter-ops' && (
        <WinterOpsCockpit
          selectedHotelId={currentHotelId}
          hotels={hotels}
          activeRole={activeRole}
          refreshSignal={refreshSignal}
          onDataChange={fetchData}
        />
      )}

      {subTab === 'inventory' && (
        <>
          {/* SECTION 1: ROOM CATEGORIES (ACCOMMODATIONS CRUD) */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                  <BedDouble className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
                  <span>Room Categories &amp; Wholesale Tariffs</span>
                </h4>
                <p className="text-xs text-muted-foreground">
                  Define the room tiers travel agents book across partner properties.
                </p>
              </div>

              {canEdit && !readOnly && (
                <Button
                  size="sm"
                  onClick={handleOpenAddCategory}
                  className="rounded-xl text-xs font-bold gap-1.5 h-9 bg-primary/10 text-primary hover:bg-primary/20 border border-primary/20"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Room Type</span>
                </Button>
              )}
            </div>

            {isLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => (
                  <Card key={i} className="h-36 rounded-3xl bg-card border border-border/60 animate-pulse" />
                ))}
              </div>
            ) : categories.length === 0 ? (
              <Card className="rounded-3xl border border-dashed border-border p-8 text-center bg-card/50">
                <BedDouble className="w-10 h-10 mx-auto text-muted-foreground/40 mb-2" />
                <h5 className="font-bold text-sm text-foreground">No Room Categories Defined</h5>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto mt-1 mb-4">
                  Create room tiers like Deluxe Suite, Royal Cedar Suite, or Presidential Chalet.
                </p>
                {canEdit && !readOnly && (
                  <Button
                    size="sm"
                    onClick={handleOpenAddCategory}
                    className="rounded-xl text-xs font-bold gap-1.5 bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D]"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Create First Category</span>
                  </Button>
                )}
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {categories.map((cat) => {
                  let ams: string[] = [];
                  try {
                    const parsed = JSON.parse(cat.amenities || '[]');
                    ams = Array.isArray(parsed) ? parsed : [];
                  } catch {
                    ams = cat.amenities ? cat.amenities.split(',').map((s) => s.trim()) : [];
                  }

                  return (
                    <Card key={cat.id} className="rounded-3xl border border-border/80 bg-card p-5 space-y-3 shadow-sm hover:border-[#C68B3C]/60 transition-colors">
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <h5 className="font-bold text-sm text-foreground truncate">{cat.name}</h5>
                          <p className="text-[11px] text-muted-foreground truncate">
                            {hotelNameMap.get(cat.hotelId) || cat.hotel?.name || ''}
                          </p>
                          <span className="text-[11px] text-muted-foreground flex items-center gap-1 mt-0.5">
                            <Users className="w-3 h-3" />
                            <span>Up to {cat.capacity || 2} Adults ({cat.maxOccupancy || 3} Max)</span>
                          </span>
                        </div>

                        {canEdit && !readOnly && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleOpenEditCategory(cat)}
                              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted"
                              title="Edit Category"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteCategoryTarget(cat)}
                              className="p-1.5 rounded-lg text-rose-500 hover:text-rose-400 hover:bg-rose-500/10"
                              title="Delete Category"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="p-3 bg-muted/40 rounded-2xl flex items-center justify-between">
                        <span className="text-xs text-muted-foreground font-semibold">Contract Rate</span>
                        <span className="font-mono text-base font-bold text-foreground">
                          ₹{cat.basePrice.toLocaleString('en-IN')}
                          <span className="text-[10px] text-muted-foreground font-normal"> / night (EP)</span>
                        </span>
                      </div>

                      {ams.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {ams.slice(0, 3).map((a, idx) => (
                            <span key={idx} className="text-[10px] px-2 py-0.5 rounded-md bg-muted text-muted-foreground">
                              {a}
                            </span>
                          ))}
                          {ams.length > 3 && (
                            <span className="text-[10px] text-muted-foreground px-1 self-center">
                              +{ams.length - 3}
                            </span>
                          )}
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION 2: PHYSICAL ROOMS & LIVE AVAILABILITY */}
          <div className="space-y-4 pt-4 border-t border-border/60">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-500" />
                  <span>Physical Suite Numbers &amp; Live Availability Status</span>
                </h4>
                <p className="text-xs text-muted-foreground">
                  Monitor in-house occupancy, toggle Bukhari heating, or block rooms temporarily.
                </p>
              </div>

              {canEdit && !readOnly && (
                <Button
                  size="sm"
                  onClick={openCreateRoomModal}
                  className="rounded-xl text-xs font-bold gap-1.5 h-9 bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] shadow-sm"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Suite Number</span>
                </Button>
              )}
            </div>

            {isLoading ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[1, 2, 3, 4].map((i) => (
                  <Card key={i} className="h-28 rounded-2xl bg-card border border-border/60 animate-pulse" />
                ))}
              </div>
            ) : rooms.length === 0 ? (
              <Card className="rounded-3xl border border-dashed border-border p-8 text-center bg-card/50">
                <p className="text-xs text-muted-foreground">No physical suites registered for this selection yet.</p>
              </Card>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {rooms.map((room) => {
                  const isAvail = room.status === 'AVAILABLE';
                  const isOcc = room.status === 'OCCUPIED';

                  return (
                    <Card
                      key={room.id}
                      className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                        isAvail
                          ? 'border-emerald-500/40 bg-card'
                          : isOcc
                          ? 'border-blue-500/40 bg-blue-500/5'
                          : 'border-rose-500/40 bg-rose-500/5'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-baseline gap-1.5 min-w-0">
                          <span className="font-mono text-lg font-bold text-foreground">
                            #{room.roomNumber}
                          </span>
                          <span className="text-[10px] text-muted-foreground truncate">
                            {room.floor || 'Floor'}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {canEdit && !readOnly ? (
                            <>
                              <button
                                type="button"
                                onClick={() => toggleRoomAvailability(room)}
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border transition-colors ${
                                  isAvail
                                    ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
                                    : isOcc
                                    ? 'bg-blue-600 text-white border-transparent'
                                    : 'bg-rose-500/10 text-rose-600 border-rose-500/30'
                                }`}
                                title="Click to toggle availability"
                              >
                                {isAvail ? 'Available' : isOcc ? 'Occupied' : 'Blocked / Maint'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteRoomTarget(room)}
                                className="p-1 rounded-md text-rose-500 hover:bg-rose-500/10"
                                title="Delete Suite"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <Badge variant="outline" className="text-[10px]">
                              {isAvail ? 'Available' : isOcc ? 'Occupied' : 'Blocked'}
                            </Badge>
                          )}
                        </div>
                      </div>

                      <p className="text-xs font-semibold text-foreground truncate">
                        {room.category?.name || 'Deluxe Suite'}
                      </p>

                      <div className="pt-2 border-t border-border/50 flex items-center justify-between">
                        {canEdit && !readOnly ? (
                          <button
                            type="button"
                            onClick={() => toggleBukhari(room)}
                            className={`flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg transition-colors ${
                              room.bukhariActive
                                ? 'bg-[#C68B3C]/20 text-[var(--dds-accent-saffron-ink)] border border-[#C68B3C]/30'
                                : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            <Flame className="w-3 h-3" />
                            <span>{room.bukhariActive ? 'Bukhari Hot' : 'Heating Off'}</span>
                          </button>
                        ) : (
                          <span className={`text-[11px] font-bold ${room.bukhariActive ? 'text-[var(--dds-accent-saffron-ink)]' : 'text-muted-foreground'}`}>
                            <Flame className="w-3 h-3 inline mr-1" />
                            {room.bukhariActive ? 'Bukhari Hot' : 'Heating Off'}
                          </span>
                        )}

                        <span className={`text-[10px] font-bold ${room.housekeeping === 'CLEAN' || room.housekeeping === 'INSPECTED' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                          {room.housekeeping}
                        </span>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* Add / Edit Category Modal */}
      <Dialog open={categoryModalOpen} onOpenChange={setCategoryModalOpen}>
        <DialogContent className="rounded-3xl max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <BedDouble className="w-5 h-5 text-[var(--dds-accent-saffron-ink)]" />
              <span>{isEditingCategory ? 'Edit Room Category' : 'Add Room Category / Tier'}</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveCategory} className="space-y-4 py-2 text-xs">
            {currentHotelId === 'ALL' && hotels.length > 0 && !isEditingCategory && (
              <div>
                <label className="font-bold text-muted-foreground uppercase tracking-wider block mb-1">
                  Property *
                </label>
                <Select value={resolveWritableHotelId()} onValueChange={setModalHotelId}>
                  <SelectTrigger className="rounded-xl h-10 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {hotels.map((h) => (
                      <SelectItem key={h.id} value={h.id} className="text-xs">
                        {h.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div>
              <label className="font-bold text-muted-foreground uppercase tracking-wider block mb-1">
                Category Name *
              </label>
              <Input
                placeholder="e.g. Maharaja Heritage Suite or Lakeview Chalet"
                value={categoryName}
                onChange={(e) => setCategoryName(e.target.value)}
                className="rounded-xl h-10 font-bold"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-muted-foreground uppercase tracking-wider block mb-1">
                  B2B Base Tariff (₹ / night)
                </label>
                <Input
                  type="number"
                  value={categoryPrice}
                  onChange={(e) => setCategoryPrice(e.target.value)}
                  className="rounded-xl h-10 font-mono font-bold"
                  required
                />
              </div>

              <div>
                <label className="font-bold text-muted-foreground uppercase tracking-wider block mb-1">
                  Standard Capacity (Adults)
                </label>
                <Input
                  type="number"
                  min="1"
                  max="6"
                  value={categoryCapacity}
                  onChange={(e) => setCategoryCapacity(e.target.value)}
                  className="rounded-xl h-10 font-mono font-bold"
                />
              </div>
            </div>

            <div>
              <label className="font-bold text-muted-foreground uppercase tracking-wider block mb-1">
                Inclusions / Amenities (Comma-separated)
              </label>
              <Input
                placeholder="e.g. Bukhari Heating, Dal Lake View, High-Speed Wi-Fi"
                value={categoryAmenities}
                onChange={(e) => setCategoryAmenities(e.target.value)}
                className="rounded-xl h-10"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setCategoryModalOpen(false)}
                className="rounded-xl text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="rounded-xl text-xs font-bold bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] shadow-md"
              >
                Save Category
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Physical Room Modal */}
      <Dialog open={roomModalOpen} onOpenChange={setRoomModalOpen}>
        <DialogContent className="rounded-3xl max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Plus className="w-5 h-5 text-[var(--dds-accent-saffron-ink)]" />
              <span>Register Physical Suite Number</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCreateRoom} className="space-y-4 py-2 text-xs">
            {currentHotelId === 'ALL' && hotels.length > 0 && (
              <div>
                <label className="font-bold text-muted-foreground uppercase tracking-wider block mb-1">
                  Property *
                </label>
                <Select value={resolveWritableHotelId()} onValueChange={setModalHotelId}>
                  <SelectTrigger className="rounded-xl h-10 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {hotels.map((h) => (
                      <SelectItem key={h.id} value={h.id} className="text-xs">
                        {h.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div>
              <label className="font-bold text-muted-foreground uppercase tracking-wider block mb-1">
                Room Number / Identifier *
              </label>
              <Input
                placeholder="e.g. 101, 204, or Suite HB-01"
                value={newRoomNumber}
                onChange={(e) => setNewRoomNumber(e.target.value)}
                className="rounded-xl h-10 font-mono font-bold"
                required
              />
            </div>

            <div>
              <label className="font-bold text-muted-foreground uppercase tracking-wider block mb-1">
                Floor / Wing Location
              </label>
              <Input
                placeholder="e.g. 1st Floor Heritage Wing / Lake Deck"
                value={newRoomFloor}
                onChange={(e) => setNewRoomFloor(e.target.value)}
                className="rounded-xl h-10"
              />
            </div>

            {categories.length > 0 && (
              <div>
                <label className="font-bold text-muted-foreground uppercase tracking-wider block mb-1">
                  Assign Category Tier
                </label>
                <Select value={newRoomCategory} onValueChange={setNewRoomCategory}>
                  <SelectTrigger className="rounded-xl h-10 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.name} — ₹{c.basePrice.toLocaleString('en-IN')}/night
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRoomModalOpen(false)}
                className="rounded-xl text-xs"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                className="rounded-xl text-xs font-bold bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] shadow-md"
              >
                Register Suite
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Category Dialog */}
      <Dialog open={Boolean(deleteCategoryTarget)} onOpenChange={(o) => !o && setDeleteCategoryTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete Room Category?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Remove <span className="font-semibold text-foreground">{deleteCategoryTarget?.name}</span> and associated suites?
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteCategoryTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDeleteCategory}>
              Delete Category
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Room Dialog */}
      <Dialog open={Boolean(deleteRoomTarget)} onOpenChange={(o) => !o && setDeleteRoomTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Remove Suite #{deleteRoomTarget?.roomNumber}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Remove physical suite #{deleteRoomTarget?.roomNumber} from the room rack?
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteRoomTarget(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={confirmDeleteRoom}>
              Delete Suite
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AccommodationManager;
