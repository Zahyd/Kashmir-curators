import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  Wrench,
  Snowflake,
  ArrowDownLeft,
  ArrowUpRight,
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
import { cn } from '@/lib/utils';
import {
  ExplicitPropertyNotice,
  SectionErrorBanner,
  SectionFreshness,
} from './shared/OperationalPrimitives';
import { PropertySwitcher } from './shared/PropertySwitcher';
import { getIstTodayIso, toIstDateKey } from '../utils/istDate';
import { formatInr } from '../utils/hospitalityFormatters';
import type { RoomCategoryRecord, HotelRoomRecord, HotelRecord, ReservationRecord } from '../types/hospitality';
import { HousekeepingBoard } from './HousekeepingBoard';
import { MaintenanceDesk } from './MaintenanceDesk';
import { WinterOpsCockpit } from './WinterOpsCockpit';

interface AccommodationManagerProps {
  selectedHotelId?: string;
  hotels?: HotelRecord[];
  onSelectHotel?: (hotelId: string) => void;
  activeRole?: string | null;
  refreshSignal?: number;
  initialSubTab?: InventorySubTab;
  onSendBooking?: (hotelId: string, categoryName?: string) => void;
}

type InventorySubTab = 'inventory' | 'housekeeping' | 'maintenance' | 'winter-ops';

export const AccommodationManager: React.FC<AccommodationManagerProps> = ({
  selectedHotelId = 'ALL',
  hotels = [],
  onSelectHotel,
  activeRole,
  refreshSignal = 0,
  initialSubTab = 'inventory',
  onSendBooking,
}) => {
  const canEdit = canManageHospitalityOperations(activeRole);
  const readOnly = isHospitalityReadOnly(activeRole);

  const [subTab, setSubTab] = useState<InventorySubTab>(initialSubTab);
  const [currentHotelId, setCurrentHotelId] = useState<string>(selectedHotelId || 'ALL');
  const [categories, setCategories] = useState<RoomCategoryRecord[]>([]);
  const [rooms, setRooms] = useState<HotelRoomRecord[]>([]);
  const [reservations, setReservations] = useState<ReservationRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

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

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const fetchData = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      const scope = currentHotelId || 'ALL';
      const [catList, roomList, resList] = await Promise.all([
        hospitalityApi.getCategories(scope, controller.signal),
        hospitalityApi.getRooms(scope, controller.signal),
        hospitalityApi.getReservations({ hotelId: scope }, controller.signal).catch(() => []),
      ]);
      if (seq !== reqSeqRef.current) return;
      const cats = Array.isArray(catList) ? catList : [];
      setCategories(cats);
      setRooms(Array.isArray(roomList) ? roomList : []);
      setReservations(Array.isArray(resList) ? resList : []);
      setSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load accommodations.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [currentHotelId]);

  useEffect(() => {
    fetchData();
    return () => abortRef.current?.abort();
  }, [fetchData, refreshSignal]);

  const handleHotelSelect = (hotelId: string) => {
    setCurrentHotelId(hotelId);
    onSelectHotel?.(hotelId);
  };

  // Floor-wise grouping of physical rooms + arrival/departure indicators
  const todayIso = getIstTodayIso();
  const roomMovementMap = useMemo(() => {
    const map = new Map<string, { arriving?: ReservationRecord; departing?: ReservationRecord }>();
    for (const res of reservations) {
      if (['Cancelled', 'Rejected'].includes(res.status) || !res.assignedRoomNumber) continue;
      const key = `${res.hotelId}:${res.assignedRoomNumber}`;
      const existing = map.get(key) || {};
      if (toIstDateKey(res.checkIn) === todayIso) existing.arriving = res;
      if (toIstDateKey(res.checkOut) === todayIso) existing.departing = res;
      map.set(key, existing);
    }
    return map;
  }, [reservations, todayIso]);

  const floorGroups = useMemo(() => {
    const groups = new Map<string, HotelRoomRecord[]>();
    for (const room of rooms) {
      const floorLabel = (room.floor || 'Unassigned Floor').trim();
      const list = groups.get(floorLabel) || [];
      list.push(room);
      groups.set(floorLabel, list);
    }
    return Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [rooms]);

  const modalCategories = useMemo(
    () => (modalHotelId ? categories.filter((c) => c.hotelId === modalHotelId) : []),
    [categories, modalHotelId]
  );

  // --- Category CRUD ---
  const handleOpenAddCategory = () => {
    setIsEditingCategory(false);
    setEditingCategoryId(null);
    // Strictly never preselect hotels[0] when "All Properties" is active!
    setModalHotelId(currentHotelId !== 'ALL' ? currentHotelId : '');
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
    if (!modalHotelId) {
      toast.error('Please explicitly select a partner property first.');
      return;
    }
    if (!categoryName.trim()) {
      toast.error('Please enter category name');
      return;
    }

    try {
      const amenitiesArray = categoryAmenities.split(',').map((s) => s.trim()).filter(Boolean);
      const payload = {
        hotelId: modalHotelId,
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error saving category');
    }
  };

  const confirmDeleteCategory = async () => {
    if (!deleteCategoryTarget) return;
    try {
      await hospitalityApi.deleteCategory(deleteCategoryTarget.id);
      toast.success(`Category "${deleteCategoryTarget.name}" deleted`);
      setDeleteCategoryTarget(null);
      await fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error deleting category');
    }
  };

  // --- Physical Room CRUD ---
  const openCreateRoomModal = () => {
    const initialHotel = currentHotelId !== 'ALL' ? currentHotelId : '';
    setModalHotelId(initialHotel);
    setNewRoomNumber('');
    setNewRoomFloor('1st Floor Heritage Wing');
    const firstCat = initialHotel ? categories.find((c) => c.hotelId === initialHotel) : undefined;
    setNewRoomCategory(firstCat?.id || '');
    setRoomModalOpen(true);
  };

  const handleRoomModalPropertyChange = (nextHotelId: string) => {
    setModalHotelId(nextHotelId);
    // Clear incompatible category when property changes
    const firstMatching = categories.find((c) => c.hotelId === nextHotelId);
    setNewRoomCategory(firstMatching?.id || '');
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalHotelId) {
      toast.error('Please explicitly select a partner property first.');
      return;
    }
    if (!newRoomNumber.trim()) {
      toast.error('Please enter room number');
      return;
    }
    const matchingCat = categories.find((c) => c.id === newRoomCategory && c.hotelId === modalHotelId);
    if (!matchingCat) {
      toast.error('Please create or select a room category belonging to this property first.');
      return;
    }

    try {
      await hospitalityApi.createRoom({
        hotelId: modalHotelId,
        categoryId: matchingCat.id,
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
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Error creating room');
    }
  };

  const confirmDeleteRoom = async () => {
    if (!deleteRoomTarget) return;
    try {
      await hospitalityApi.deleteRoom(deleteRoomTarget.id);
      toast.success(`Suite #${deleteRoomTarget.roomNumber} removed.`);
      setDeleteRoomTarget(null);
      await fetchData();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete room.');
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
        operationalStatus:
          nextStatus === 'AVAILABLE'
            ? ['CLEAN', 'INSPECTED'].includes(room.housekeeping)
              ? 'AVAILABLE_CLEAN'
              : 'AVAILABLE_DIRTY'
            : 'UNDER_MAINTENANCE',
      });
      toast.success(`Room ${room.roomNumber} marked ${nextStatus === 'AVAILABLE' ? 'Available' : 'Blocked / Maintenance'}`);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update status');
      await fetchData();
    }
  };

  const selectedHotel = hotels.find((h) => h.id === currentHotelId) || null;
  const hotelNameMap = new Map(hotels.map((h) => [h.id, h.name]));

  return (
    <div className="space-y-5">
      {error && (
        <SectionErrorBanner message={error} onRetry={fetchData} preservedData={rooms.length > 0 || categories.length > 0} />
      )}

      {/* Property Selector Header */}
      <div className="hosp-panel p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[var(--ws-ok-ink)]" aria-hidden="true" />
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)] truncate">
              {selectedHotel?.name || 'All Partner Properties'}
            </span>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
          <h2 className="ws-display font-semibold text-lg sm:text-xl text-[var(--ws-ink)] mt-0.5 flex items-center gap-2">
            <BedDouble className="w-5 h-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            Accommodations &amp; Live Inventory Matrix
          </h2>
          <p className="text-xs text-[var(--ws-ink-muted)]">
            {selectedHotel?.location || 'All Kashmir Zones'} • {categories.length} Room Categories • {rooms.length} Physical Suites
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hotels.length > 0 && (
            <PropertySwitcher
              hotels={hotels}
              value={currentHotelId || 'ALL'}
              onChange={handleHotelSelect}
              allowAll
              allLabel="All Properties"
              className="w-48 sm:w-56"
            />
          )}

          <Button variant="outline" size="sm" onClick={fetchData} disabled={isLoading} className="rounded-xl text-xs gap-1.5 h-9">
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </Button>

          {onSendBooking && currentHotelId !== 'ALL' && (
            <Button
              size="sm"
              onClick={() => onSendBooking(currentHotelId)}
              className="rounded-xl text-xs font-semibold gap-1.5 h-9 bg-[var(--ws-gold)] hover:opacity-90 text-[#0B4137]"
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
            className={cn(
              'gap-1.5 text-xs h-9 rounded-xl',
              subTab === id && 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)] hover:bg-[var(--ws-pine-hover)]'
            )}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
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
          {/* SECTION 1: ROOM CATEGORIES */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-sm text-[var(--ws-ink)] flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[var(--ws-gold-ink)]" aria-hidden="true" />
                  <span>Room Categories &amp; Wholesale Tariffs</span>
                </h3>
                <p className="text-xs text-[var(--ws-ink-muted)]">
                  Define base contract tiers and occupancy across partner properties.
                </p>
              </div>

              {canEdit && !readOnly && (
                <Button
                  size="sm"
                  onClick={handleOpenAddCategory}
                  className="rounded-xl text-xs font-semibold gap-1.5 h-9 bg-[var(--ws-pine-soft)] text-[var(--ws-accent-ink)] hover:bg-[var(--ws-pine)] hover:text-[var(--ws-on-pine)] border border-[var(--ws-border-strong)]"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Room Type</span>
                </Button>
              )}
            </div>

            {isLoading && categories.length === 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="ws-skeleton h-36 rounded-2xl" />
                ))}
              </div>
            ) : categories.length === 0 ? (
              <Card className="rounded-2xl border border-dashed border-[var(--ws-border-strong)] p-8 text-center bg-[var(--ws-surface)]">
                <BedDouble className="w-9 h-9 mx-auto text-[var(--ws-ink-muted)]/40 mb-2" />
                <h4 className="font-semibold text-sm text-[var(--ws-ink)]">No Room Categories Defined</h4>
                <p className="text-xs text-[var(--ws-ink-muted)] max-w-sm mx-auto mt-1 mb-4">
                  Create room tiers like Deluxe Suite, Royal Cedar Suite, or Presidential Chalet.
                </p>
                {canEdit && !readOnly && (
                  <Button size="sm" onClick={handleOpenAddCategory} className="rounded-xl text-xs font-semibold gap-1.5 bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
                    <Plus className="w-3.5 h-3.5" /> Create First Category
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
                    <div key={cat.id} className="hosp-panel hosp-panel-interactive p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <h4 className="font-semibold text-sm text-[var(--ws-ink)] truncate">{cat.name}</h4>
                          <p className="text-[11px] text-[var(--ws-ink-muted)] truncate">
                            {hotelNameMap.get(cat.hotelId) || cat.hotel?.name || ''}
                          </p>
                          <span className="text-[11px] text-[var(--ws-ink-muted)] flex items-center gap-1 mt-0.5">
                            <Users className="w-3 h-3" />
                            <span>Up to {cat.capacity || 2} Adults ({cat.maxOccupancy || 3} Max)</span>
                          </span>
                        </div>

                        {canEdit && !readOnly && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button type="button" onClick={() => handleOpenEditCategory(cat)} className="p-1.5 rounded-lg text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)] hover:bg-[var(--ws-surface-soft)]" title="Edit Category">
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button type="button" onClick={() => setDeleteCategoryTarget(cat)} className="p-1.5 rounded-lg text-[var(--ws-err-ink)] hover:bg-[var(--ws-err-bg)]" title="Delete Category">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="p-3 bg-[var(--ws-surface-soft)] rounded-xl flex items-center justify-between">
                        <span className="text-xs text-[var(--ws-ink-muted)] font-medium">Contract Rate</span>
                        <span className="font-mono text-base font-bold text-[var(--ws-ink)] ws-num">
                          {formatInr(cat.basePrice)}
                          <span className="text-[10px] text-[var(--ws-ink-muted)] font-normal"> / night (EP)</span>
                        </span>
                      </div>

                      {ams.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {ams.slice(0, 3).map((a, idx) => (
                            <span key={idx} className="text-[10px] px-2 py-0.5 rounded-md bg-[var(--ws-surface-soft)] text-[var(--ws-ink-muted)]">
                              {a}
                            </span>
                          ))}
                          {ams.length > 3 && (
                            <span className="text-[10px] text-[var(--ws-ink-muted)] px-1 self-center">
                              +{ams.length - 3}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* SECTION 2: FLOOR-WISE PHYSICAL ROOM MATRIX */}
          <div className="space-y-4 pt-4 border-t border-[var(--ws-border)]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-semibold text-sm text-[var(--ws-ink)] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
                  <span>Physical Suite Matrix (Grouped by Floor / Wing)</span>
                </h3>
                <p className="text-xs text-[var(--ws-ink-muted)]">
                  Live housekeeping, occupancy, today’s arrivals/departures, Bukhari heating, and maintenance blocks.
                </p>
              </div>

              {canEdit && !readOnly && (
                <Button size="sm" onClick={openCreateRoomModal} className="rounded-xl text-xs font-semibold gap-1.5 h-9 bg-[var(--ws-gold)] hover:opacity-90 text-[#0B4137]">
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Suite Number</span>
                </Button>
              )}
            </div>

            {isLoading && rooms.length === 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="ws-skeleton h-28 rounded-2xl" />
                ))}
              </div>
            ) : floorGroups.length === 0 ? (
              <Card className="rounded-2xl border border-dashed border-[var(--ws-border-strong)] p-8 text-center bg-[var(--ws-surface)]">
                <p className="text-xs text-[var(--ws-ink-muted)]">No physical suites registered for this selection yet.</p>
              </Card>
            ) : (
              <div className="space-y-5">
                {floorGroups.map(([floorLabel, floorRooms]) => (
                  <section key={floorLabel} className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)]">
                        {floorLabel} · {floorRooms.length} {floorRooms.length === 1 ? 'suite' : 'suites'}
                      </h4>
                      <span className="text-[11px] text-[var(--ws-ink-muted)] ws-num">
                        {floorRooms.filter((r) => r.status === 'AVAILABLE' && ['CLEAN', 'INSPECTED'].includes(r.housekeeping)).length} ready ·{' '}
                        {floorRooms.filter((r) => r.housekeeping === 'DIRTY').length} dirty ·{' '}
                        {floorRooms.filter((r) => r.status === 'MAINTENANCE').length} blocked
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {floorRooms.map((room) => {
                        const isAvail = room.status === 'AVAILABLE';
                        const isOcc = room.status === 'OCCUPIED';
                        const move = roomMovementMap.get(`${room.hotelId}:${room.roomNumber}`);

                        return (
                          <div
                            key={room.id}
                            className={cn(
                              'rounded-2xl border p-4 space-y-2.5 transition-colors bg-[var(--ws-surface)]',
                              isAvail
                                ? room.housekeeping === 'DIRTY'
                                  ? 'border-[var(--ws-gold)]/45 bg-[var(--ws-gold-soft)]/30'
                                  : 'border-[var(--ws-ok-ink)]/30'
                                : isOcc
                                  ? 'border-[var(--ws-info-ink)]/35 bg-[var(--ws-info-bg)]/35'
                                  : 'border-[var(--ws-err-ink)]/35 bg-[var(--ws-err-bg)]/35'
                            )}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-lg font-bold text-[var(--ws-ink)]">
                                #{room.roomNumber}
                              </span>

                              <div className="flex items-center gap-1 shrink-0">
                                {canEdit && !readOnly ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => toggleRoomAvailability(room)}
                                      className={cn(
                                        'text-[10px] font-semibold px-2 py-0.5 rounded-full border transition-colors',
                                        isAvail
                                          ? 'bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)] border-[var(--ws-ok-ink)]/25'
                                          : isOcc
                                            ? 'bg-[var(--ws-info-ink)] text-white border-transparent'
                                            : 'bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] border-[var(--ws-err-ink)]/25'
                                      )}
                                      title="Click to toggle maintenance block"
                                    >
                                      {isAvail ? 'Available' : isOcc ? 'Occupied' : 'Blocked'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setDeleteRoomTarget(room)}
                                      className="p-1 rounded-md text-[var(--ws-err-ink)] hover:bg-[var(--ws-err-bg)]"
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

                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[var(--ws-ink)] truncate">
                                {room.category?.name || 'Suite'}
                              </p>
                              {currentHotelId === 'ALL' && (
                                <p className="text-[10px] text-[var(--ws-ink-muted)] truncate">
                                  {hotelNameMap.get(room.hotelId) || room.hotel?.name || ''}
                                </p>
                              )}
                            </div>

                            {(move?.arriving || move?.departing) && (
                              <div className="flex flex-wrap gap-1">
                                {move.arriving && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)]">
                                    <ArrowDownLeft className="h-2.5 w-2.5" aria-hidden="true" /> Arr: {move.arriving.guestName.split(' ')[0]}
                                  </span>
                                )}
                                {move.departing && (
                                  <span className="inline-flex items-center gap-0.5 text-[10px] font-medium px-1.5 py-0.5 rounded bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)]">
                                    <ArrowUpRight className="h-2.5 w-2.5" aria-hidden="true" /> Dep: {move.departing.guestName.split(' ')[0]}
                                  </span>
                                )}
                              </div>
                            )}

                            <div className="pt-2 border-t border-[var(--ws-border)] flex items-center justify-between gap-2">
                              {canEdit && !readOnly ? (
                                <button
                                  type="button"
                                  onClick={() => toggleBukhari(room)}
                                  className={cn(
                                    'flex items-center gap-1 text-[10px] font-semibold px-2 py-1 rounded-lg transition-colors',
                                    room.bukhariActive
                                      ? 'bg-[var(--ws-gold-soft)] text-[var(--ws-gold-ink)] border border-[var(--ws-gold)]/35'
                                      : 'bg-[var(--ws-surface-soft)] text-[var(--ws-ink-muted)]'
                                  )}
                                >
                                  <Flame className="w-3 h-3" aria-hidden="true" />
                                  <span>{room.bukhariActive ? 'Bukhari On' : 'Heating Off'}</span>
                                </button>
                              ) : (
                                <span className={cn('text-[10px] font-semibold inline-flex items-center gap-1', room.bukhariActive ? 'text-[var(--ws-gold-ink)]' : 'text-[var(--ws-ink-muted)]')}>
                                  <Flame className="w-3 h-3" aria-hidden="true" />
                                  {room.bukhariActive ? 'Bukhari On' : 'Heating Off'}
                                </span>
                              )}

                              <span
                                className={cn(
                                  'text-[10px] font-bold uppercase',
                                  room.housekeeping === 'CLEAN' || room.housekeeping === 'INSPECTED'
                                    ? 'text-[var(--ws-ok-ink)]'
                                    : 'text-[var(--ws-err-ink)]'
                                )}
                              >
                                {room.housekeeping}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Add / Edit Category Modal */}
      <Dialog open={categoryModalOpen} onOpenChange={setCategoryModalOpen}>
        <DialogContent className="rounded-2xl max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold flex items-center gap-2">
              <BedDouble className="w-5 h-5 text-[var(--ws-gold-ink)]" />
              <span>{isEditingCategory ? 'Edit Room Category' : 'Add Room Category / Tier'}</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleSaveCategory} className="space-y-4 py-2 text-xs">
            {!isEditingCategory && (
              <div className="space-y-1.5">
                {!modalHotelId && <ExplicitPropertyNotice context="for this room category" />}
                <label className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block">
                  Property *
                </label>
                <PropertySwitcher
                  hotels={hotels}
                  value={modalHotelId}
                  onChange={setModalHotelId}
                  allowAll={false}
                  placeholder="Select property…"
                  className="w-full"
                />
              </div>
            )}

            <div>
              <label className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block mb-1">
                Category Name *
              </label>
              <Input placeholder="e.g. Maharaja Heritage Suite" value={categoryName} onChange={(e) => setCategoryName(e.target.value)} className="rounded-xl h-10" required />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block mb-1">
                  B2B Base Tariff (₹)
                </label>
                <Input type="number" min={0} value={categoryPrice} onChange={(e) => setCategoryPrice(e.target.value)} className="rounded-xl h-10 font-mono" required />
              </div>
              <div>
                <label className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block mb-1">
                  Standard Capacity
                </label>
                <Input type="number" min="1" max="10" value={categoryCapacity} onChange={(e) => setCategoryCapacity(e.target.value)} className="rounded-xl h-10 font-mono" />
              </div>
            </div>

            <div>
              <label className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block mb-1">
                Amenities (comma-separated)
              </label>
              <Input value={categoryAmenities} onChange={(e) => setCategoryAmenities(e.target.value)} className="rounded-xl h-10" />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCategoryModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!modalHotelId} className="bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
                Save Category
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Add Physical Room Modal */}
      <Dialog open={roomModalOpen} onOpenChange={setRoomModalOpen}>
        <DialogContent className="rounded-2xl max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-semibold flex items-center gap-2">
              <Plus className="w-5 h-5 text-[var(--ws-gold-ink)]" />
              <span>Register Physical Suite Number</span>
            </DialogTitle>
          </DialogHeader>

          <form onSubmit={handleCreateRoom} className="space-y-4 py-2 text-xs">
            <div className="space-y-1.5">
              {!modalHotelId && <ExplicitPropertyNotice context="before adding a physical suite" />}
              <label className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block">
                Property *
              </label>
              <PropertySwitcher
                hotels={hotels}
                value={modalHotelId}
                onChange={handleRoomModalPropertyChange}
                allowAll={false}
                placeholder="Select property…"
                className="w-full"
              />
            </div>

            <div>
              <label className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block mb-1">
                Room Number / Identifier *
              </label>
              <Input placeholder="e.g. 101, 204, or HB-01" value={newRoomNumber} onChange={(e) => setNewRoomNumber(e.target.value)} className="rounded-xl h-10 font-mono" required />
            </div>

            <div>
              <label className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block mb-1">
                Floor / Wing Location
              </label>
              <Input placeholder="e.g. 1st Floor Heritage Wing" value={newRoomFloor} onChange={(e) => setNewRoomFloor(e.target.value)} className="rounded-xl h-10" />
            </div>

            <div>
              <label className="font-semibold text-[var(--ws-ink-muted)] uppercase tracking-wider block mb-1">
                Category Tier *
              </label>
              <Select value={newRoomCategory} onValueChange={setNewRoomCategory} disabled={!modalHotelId || modalCategories.length === 0}>
                <SelectTrigger className="rounded-xl h-10 text-xs">
                  <SelectValue placeholder={!modalHotelId ? 'Select a property first' : modalCategories.length === 0 ? 'No categories for this property' : 'Select category'} />
                </SelectTrigger>
                <SelectContent>
                  {modalCategories.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs">
                      {c.name} — {formatInr(c.basePrice)}/night
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRoomModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!modalHotelId || !newRoomCategory} className="bg-[var(--ws-pine)] text-[var(--ws-on-pine)]">
                Register Suite
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Category Dialog */}
      <Dialog open={Boolean(deleteCategoryTarget)} onOpenChange={(o) => !o && setDeleteCategoryTarget(null)}>
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>Delete Room Category?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Remove <span className="font-semibold text-foreground">{deleteCategoryTarget?.name}</span>? Rooms in this category must be moved or removed first.
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteCategoryTarget(null)}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={confirmDeleteCategory}>Delete Category</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Room Dialog */}
      <Dialog open={Boolean(deleteRoomTarget)} onOpenChange={(o) => !o && setDeleteRoomTarget(null)}>
        <DialogContent className="sm:max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>Remove Suite #{deleteRoomTarget?.roomNumber}?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Remove physical suite #{deleteRoomTarget?.roomNumber} from the room rack?
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteRoomTarget(null)}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={confirmDeleteRoom}>Delete Suite</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AccommodationManager;
