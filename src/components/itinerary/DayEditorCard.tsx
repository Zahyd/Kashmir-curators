import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Car,
  ChevronDown,
  ChevronUp,
  Clock,
  Compass,
  Copy,
  Eye,
  Hotel as HotelIcon,
  Image as ImageIcon,
  Lock,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ResilientImage } from '@/components/dds/ResilientImage';
import type { CMSCab, CMSHotel } from '@/hooks/useCMSData';
import { getRouteIntelligence } from '@/lib/kashmirRouteIntelligence';
import { cn } from '@/lib/utils';
import {
  ACTIVITY_SUGGESTIONS,
  BED_CONFIG_OPTIONS,
  KASHMIR_LOCATIONS,
  MEAL_PLAN_OPTIONS,
  VENDOR_STATUS_META,
  formatDisplayDateIst,
  formatDisplayTime12h,
  formatInr,
  isSafeUrl,
  toNonNegNumber,
  type ItineraryCapabilities,
  type ItineraryDay,
  type VendorStatus,
} from './types';

interface DayEditorCardProps {
  day: ItineraryDay;
  index: number;
  totalDays: number;
  expanded: boolean;
  onToggleExpand: () => void;
  onChange: (patch: Partial<ItineraryDay>) => void;
  onMove: (direction: -1 | 1) => void;
  onDuplicate: () => void;
  onRemove: () => void;
  hotels: CMSHotel[];
  cabs: CMSCab[];
  capabilities: ItineraryCapabilities;
}

export const DayEditorCard: React.FC<DayEditorCardProps> = ({
  day,
  index,
  totalDays,
  expanded,
  onToggleExpand,
  onChange,
  onMove,
  onDuplicate,
  onRemove,
  hotels,
  cabs,
  capabilities,
}) => {
  const [inclusionDraft, setInclusionDraft] = useState('');
  const [exclusionDraft, setExclusionDraft] = useState('');
  const [hotelSearch, setHotelSearch] = useState('');
  const [showHotelPicker, setShowHotelPicker] = useState(false);

  const canEdit = capabilities.canEditItinerary;
  const canViewCosts = capabilities.canViewInternalCosts;
  const canEditCosts = capabilities.canEditInternalCosts;

  const selectedHotel = useMemo(
    () => hotels.find((h) => h.id === day.hotelId) || null,
    [hotels, day.hotelId]
  );

  const filteredHotels = useMemo(() => {
    const q = hotelSearch.trim().toLowerCase();
    if (!q) return hotels;
    return hotels.filter(
      (h) =>
        h.name.toLowerCase().includes(q) ||
        String(h.location || '').toLowerCase().includes(q)
    );
  }, [hotels, hotelSearch]);

  const routeInfo = useMemo(
    () => getRouteIntelligence(`${day.title || ''} ${day.location || ''}`, day.activities || '', day.day),
    [day.title, day.location, day.activities, day.day]
  );

  // Day-level margin calculation (only rendered when canViewCosts is true)
  const dayNet =
    (Number(day.hotelNetCost) || 0) +
    (Number(day.transportNetCost) || 0) +
    (Number(day.extraNetCost) || 0);
  const daySell =
    (Number(day.hotelPrice) || 0) +
    (Number(day.transportPrice) || 0) +
    (Number(day.extraBedPrice) || 0) +
    (Number(day.activityPrice) || 0);
  const dayMargin = daySell - dayNet;
  const dayMarginPct = daySell > 0 ? Math.round((dayMargin / daySell) * 1000) / 10 : 0;

  const vendorMeta = VENDOR_STATUS_META[day.vendorStatus || 'pending'];

  const appendActivity = (text: string) => {
    if (!canEdit) return;
    const current = (day.activities || '').trim();
    if (current.toLowerCase().includes(text.toLowerCase())) return;
    onChange({
      activities: current ? `${current}\n• ${text}` : `• ${text}`,
    });
  };

  const addChip = (field: 'inclusions' | 'exclusions', raw: string, reset: () => void) => {
    const clean = raw.trim();
    if (!clean || !canEdit) return;
    const list = day[field] || [];
    if (list.some((item) => item.toLowerCase() === clean.toLowerCase())) {
      reset();
      return;
    }
    onChange({ [field]: [...list, clean] });
    reset();
  };

  const removeChip = (field: 'inclusions' | 'exclusions', itemIndex: number) => {
    if (!canEdit) return;
    const list = day[field] || [];
    onChange({ [field]: list.filter((_, i) => i !== itemIndex) });
  };

  const selectDbHotel = (hotel: CMSHotel) => {
    const firstRoom = hotel.roomTypes?.[0];
    const patch: Partial<ItineraryDay> = {
      hotelId: hotel.id,
      hotelName: hotel.name,
      hotelImage: isSafeUrl(hotel.image) ? hotel.image : '',
      roomType: firstRoom?.name || day.roomType || '',
    };
    if (canEditCosts && !day.hotelPrice) {
      const dbRate = Number(firstRoom?.price || hotel.pricePerNight || 0);
      if (dbRate > 0) patch.hotelPrice = dbRate;
    }
    onChange(patch);
    setShowHotelPicker(false);
    setHotelSearch('');
  };

  const selectDbCab = (cabId: string) => {
    if (!cabId) return;
    const found = cabs.find((c) => c.id === cabId);
    if (!found) return;
    onChange({
      transport: `${found.name}${found.type ? ` (${found.type})` : ''}`,
    });
  };

  const imageValid = Boolean(day.hotelImage && isSafeUrl(day.hotelImage));
  const formattedDate = formatDisplayDateIst(day.date);
  const formattedTime = formatDisplayTime12h(day.time);

  return (
    <article
      data-testid={`itinerary-day-card-${day.day}`}
      className="rounded-2xl border border-[var(--ws-border)] bg-[var(--ws-surface)] shadow-[var(--ws-shadow-card)] transition-[border-color,box-shadow] duration-200 overflow-hidden"
    >
      {/* Card Header */}
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5 bg-[var(--ws-surface-soft)]/60 border-b border-[var(--ws-border)]">
        <button
          type="button"
          onClick={onToggleExpand}
          aria-expanded={expanded}
          aria-label={`${expanded ? 'Collapse' : 'Expand'} Day ${day.day}`}
          className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-pine)] rounded-lg py-0.5"
        >
          <span className="inline-flex h-9 w-16 shrink-0 items-center justify-center rounded-xl bg-[var(--ws-pine)] text-[var(--ws-on-pine)] font-mono text-[11px] font-semibold tracking-wider">
            DAY {day.day}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-[var(--ws-ink)]">
              {day.title || `Untitled Day ${day.day}`}
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--ws-ink-muted)]">
              {day.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3 w-3 text-[var(--ws-gold-ink)]" aria-hidden="true" />
                  {day.location}
                </span>
              )}
              {formattedDate && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  {formattedDate}
                  {formattedTime ? ` · ${formattedTime}` : ''}
                </span>
              )}
              {day.hotelName && (
                <span className="inline-flex items-center gap-1 truncate max-w-[200px]">
                  <HotelIcon className="h-3 w-3" aria-hidden="true" />
                  {day.hotelName}
                </span>
              )}
            </div>
          </div>
        </button>

        {/* Right summary & controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          {canViewCosts && (daySell > 0 || dayNet > 0) && (
            <span className="hidden sm:inline-flex items-center gap-1 rounded-lg bg-[var(--ws-gold-soft)] px-2 py-1 text-[11px] font-mono font-semibold text-[var(--ws-gold-ink)] tabular-nums">
              {formatInr(daySell)}
            </span>
          )}
          {canViewCosts && day.vendorStatus && (
            <span className={cn('hidden md:inline-flex items-center rounded-lg px-2 py-1 text-[10px] font-semibold', vendorMeta.badgeClass)}>
              {vendorMeta.label}
            </span>
          )}
          {canEdit && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]"
                disabled={index === 0}
                onClick={() => onMove(-1)}
                aria-label={`Move Day ${day.day} up`}
              >
                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]"
                disabled={index === totalDays - 1}
                onClick={() => onMove(1)}
                aria-label={`Move Day ${day.day} down`}
              >
                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]"
                onClick={onDuplicate}
                aria-label={`Duplicate Day ${day.day}`}
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 rounded-lg text-[var(--ws-ink-muted)] hover:text-[var(--ws-err-ink)] hover:bg-[var(--ws-err-bg)]"
                disabled={totalDays <= 1}
                onClick={onRemove}
                aria-label={`Remove Day ${day.day}`}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            </>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 rounded-lg text-[var(--ws-ink-muted)]"
            onClick={onToggleExpand}
            aria-label={expanded ? `Collapse Day ${day.day}` : `Expand Day ${day.day}`}
          >
            {expanded ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
          </Button>
        </div>
      </div>

      {/* Expandable Body */}
      {expanded && (
        <div className="p-4 sm:p-5 space-y-5">
          {/* ZONE 1: CUSTOMER-VISIBLE ITINERARY CONTENT */}
          <section aria-label={`Day ${day.day} tourist-visible schedule`} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ws-ok-bg)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ws-ok-ink)]">
                <Eye className="h-3 w-3" aria-hidden="true" />
                Visible to Tourist
              </span>
              {routeInfo && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--ws-ink-muted)]">
                  <Compass className="h-3.5 w-3.5 text-[var(--ws-gold-ink)]" aria-hidden="true" />
                  {routeInfo.distanceKm} km · {routeInfo.driveTime}
                </span>
              )}
            </div>

            {/* Title, Location, Date, Time */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
              <div className="sm:col-span-2 lg:col-span-6 space-y-1.5">
                <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-title`}>
                  Day Headline
                </label>
                <Input
                  id={`day-${day.day}-title`}
                  value={day.title}
                  disabled={!canEdit}
                  onChange={(e) => onChange({ title: e.target.value })}
                  placeholder="e.g. Srinagar to Gulmarg Pine Ascent & Gondola"
                  className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-sm"
                />
              </div>

              <div className="lg:col-span-3 space-y-1.5">
                <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-loc`}>
                  Destination / Corridor
                </label>
                <Input
                  id={`day-${day.day}-loc`}
                  list={`kc-locs-${day.day}`}
                  value={day.location || ''}
                  disabled={!canEdit}
                  onChange={(e) => onChange({ location: e.target.value })}
                  placeholder="Gulmarg, Srinagar…"
                  className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-sm"
                />
                <datalist id={`kc-locs-${day.day}`}>
                  {KASHMIR_LOCATIONS.map((loc) => (
                    <option key={loc} value={loc} />
                  ))}
                </datalist>
              </div>

              <div className="lg:col-span-3 grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-date`}>
                    Date (IST)
                  </label>
                  <Input
                    id={`day-${day.day}-date`}
                    type="date"
                    value={day.date || ''}
                    disabled={!canEdit}
                    onChange={(e) => onChange({ date: e.target.value || undefined, showDateTime: Boolean(e.target.value) })}
                    className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-time`}>
                    Pickup
                  </label>
                  <Input
                    id={`day-${day.day}-time`}
                    type="time"
                    value={day.time || ''}
                    disabled={!canEdit}
                    onChange={(e) => onChange({ time: e.target.value })}
                    className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Activities Narrative + Text-Only Quick Add Chips */}
            <div className="space-y-2">
              <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-acts`}>
                Day Schedule &amp; Experiences
              </label>
              <Textarea
                id={`day-${day.day}-acts`}
                value={day.activities}
                disabled={!canEdit}
                onChange={(e) => onChange({ activities: e.target.value })}
                rows={4}
                placeholder="Write the exact day plan the traveler will see on WhatsApp and their web proposal…"
                className="rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-sm leading-relaxed"
              />
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  {ACTIVITY_SUGGESTIONS.slice(0, 7).map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => appendActivity(item)}
                      className="inline-flex items-center gap-1 rounded-full border border-[var(--ws-border-strong)] bg-[var(--ws-surface-soft)] px-2.5 py-1 text-[11px] text-[var(--ws-ink-soft)] hover:border-[var(--ws-pine)] hover:text-[var(--ws-pine)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-pine)]"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      {item}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Route Advisory Strip */}
            {routeInfo?.mountainAdvisory && (
              <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-soft)] px-3.5 py-2.5 text-xs text-[var(--ws-ink-soft)] flex flex-wrap items-start gap-2">
                <span className="font-semibold text-[var(--ws-ink)]">{routeInfo.route}:</span>
                <span className="text-[var(--ws-ink-muted)]">{routeInfo.mountainAdvisory}</span>
              </div>
            )}

            {/* Stay & Transport Section */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/50 p-3.5">
              {/* Thumbnail */}
              <div className="lg:col-span-3 space-y-2">
                <div className="aspect-[4/3] w-full overflow-hidden rounded-xl border border-[var(--ws-border)] bg-[var(--ws-pine)]">
                  <ResilientImage
                    src={imageValid ? day.hotelImage : undefined}
                    alt={day.hotelName || `Day ${day.day} stay`}
                    category={day.hotelName || day.location || 'stay'}
                    placeholderLabel={day.hotelName || day.location || 'Kashmir stay'}
                    optimizeWidth={480}
                  />
                </div>
                {canEdit && (
                  <div className="flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5 shrink-0 text-[var(--ws-ink-muted)]" aria-hidden="true" />
                    <Input
                      value={day.hotelImage || ''}
                      onChange={(e) => onChange({ hotelImage: e.target.value })}
                      placeholder="https://… photo URL"
                      aria-label={`Day ${day.day} stay photo URL`}
                      className={cn(
                        'h-8 rounded-lg text-[11px] bg-[var(--ws-surface)]',
                        day.hotelImage && !imageValid ? 'border-[var(--ws-err-ink)]' : 'border-[var(--ws-border-strong)]'
                      )}
                    />
                  </div>
                )}
              </div>

              {/* Stay / Room / Meal / Cab Fields */}
              <div className="lg:col-span-9 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div className="sm:col-span-2 lg:col-span-2 space-y-1.5 relative">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-hotel`}>
                      Overnight Stay / Houseboat
                    </label>
                    {canEdit && hotels.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowHotelPicker((v) => !v)}
                        className="text-[11px] font-semibold text-[var(--ws-accent-ink)] hover:underline"
                      >
                        {showHotelPicker ? 'Close list' : `Pick from catalog (${hotels.length})`}
                      </button>
                    )}
                  </div>
                  <Input
                    id={`day-${day.day}-hotel`}
                    value={day.hotelName || ''}
                    disabled={!canEdit}
                    onChange={(e) => onChange({ hotelName: e.target.value, hotelId: '' })}
                    placeholder="Select from verified catalog or type property name"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                  />
                  {showHotelPicker && canEdit && (
                    <div className="absolute z-20 mt-1 w-full rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] shadow-xl p-2 space-y-2">
                      <Input
                        autoFocus
                        value={hotelSearch}
                        onChange={(e) => setHotelSearch(e.target.value)}
                        placeholder="Search hotel or location…"
                        className="h-8 rounded-lg text-xs"
                      />
                      <div className="max-h-48 overflow-y-auto space-y-1">
                        {filteredHotels.length === 0 ? (
                          <p className="px-2 py-3 text-xs text-[var(--ws-ink-muted)] text-center">
                            No matching properties in database.
                          </p>
                        ) : (
                          filteredHotels.map((h) => (
                            <button
                              key={h.id}
                              type="button"
                              onClick={() => selectDbHotel(h)}
                              className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-[var(--ws-surface-soft)] transition-colors"
                            >
                              <div className="min-w-0">
                                <p className="truncate text-xs font-semibold text-[var(--ws-ink)]">{h.name}</p>
                                <p className="truncate text-[11px] text-[var(--ws-ink-muted)]">{h.location}</p>
                              </div>
                              {canViewCosts && Number(h.pricePerNight) > 0 && (
                                <span className="shrink-0 text-[11px] font-mono text-[var(--ws-gold-ink)]">
                                  {formatInr(h.pricePerNight)}
                                </span>
                              )}
                            </button>
                          ))
                        )}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-meal`}>
                    Meal Plan
                  </label>
                  <select
                    id={`day-${day.day}-meal`}
                    value={day.mealPlan || ''}
                    disabled={!canEdit}
                    onChange={(e) => onChange({ mealPlan: e.target.value })}
                    className="h-9 w-full rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 text-xs text-[var(--ws-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-pine)]"
                  >
                    <option value="">Not specified</option>
                    {MEAL_PLAN_OPTIONS.map((mp) => (
                      <option key={mp.value} value={mp.value}>
                        {mp.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-room`}>
                    Room Category
                  </label>
                  <Input
                    id={`day-${day.day}-room`}
                    list={`kc-rooms-${day.day}`}
                    value={day.roomType || ''}
                    disabled={!canEdit}
                    onChange={(e) => onChange({ roomType: e.target.value })}
                    placeholder="Deluxe Room / Suite"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                  />
                  {selectedHotel?.roomTypes?.length ? (
                    <datalist id={`kc-rooms-${day.day}`}>
                      {selectedHotel.roomTypes.map((r) => (
                        <option key={r.id} value={r.name} />
                      ))}
                    </datalist>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-bed`}>
                    Bed / Room Config
                  </label>
                  <Input
                    id={`day-${day.day}-bed`}
                    list={`kc-beds-${day.day}`}
                    value={day.bedCount || ''}
                    disabled={!canEdit}
                    onChange={(e) => onChange({ bedCount: e.target.value })}
                    placeholder="King Bed / Extra Bed"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                  />
                  <datalist id={`kc-beds-${day.day}`}>
                    {BED_CONFIG_OPTIONS.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)] inline-flex items-center gap-1" htmlFor={`day-${day.day}-cab`}>
                    <Car className="h-3 w-3" aria-hidden="true" />
                    Private Vehicle
                  </label>
                  <Input
                    id={`day-${day.day}-cab`}
                    value={day.transport || ''}
                    disabled={!canEdit}
                    onChange={(e) => onChange({ transport: e.target.value })}
                    placeholder="e.g. Innova Crysta 4x4"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                  />
                  {canEdit && cabs.length > 0 && (
                    <select
                      aria-label={`Select catalog vehicle for Day ${day.day}`}
                      defaultValue=""
                      onChange={(e) => {
                        selectDbCab(e.target.value);
                        e.currentTarget.value = '';
                      }}
                      className="h-7 w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-2 text-[11px] text-[var(--ws-ink-muted)]"
                    >
                      <option value="">Choose from verified fleet…</option>
                      {cabs.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} · {c.capacity} pax
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </div>

            {/* Per-day inclusions / exclusions & tourist tips */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-inc`}>
                  Day Inclusions
                </label>
                {canEdit && (
                  <div className="flex gap-1.5">
                    <Input
                      id={`day-${day.day}-inc`}
                      value={inclusionDraft}
                      onChange={(e) => setInclusionDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addChip('inclusions', inclusionDraft, () => setInclusionDraft(''));
                        }
                      }}
                      placeholder="Add inclusion & press Enter"
                      className="h-8 rounded-lg text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2.5"
                      onClick={() => addChip('inclusions', inclusionDraft, () => setInclusionDraft(''))}
                    >
                      Add
                    </Button>
                  </div>
                )}
                {day.inclusions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {day.inclusions.map((item, i) => (
                      <span
                        key={`${item}-${i}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--ws-ok-bg)] px-2.5 py-0.5 text-[11px] text-[var(--ws-ok-ink)]"
                      >
                        {item}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => removeChip('inclusions', i)}
                            aria-label={`Remove inclusion ${item}`}
                            className="hover:opacity-70"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-exc`}>
                  Day Exclusions
                </label>
                {canEdit && (
                  <div className="flex gap-1.5">
                    <Input
                      id={`day-${day.day}-exc`}
                      value={exclusionDraft}
                      onChange={(e) => setExclusionDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addChip('exclusions', exclusionDraft, () => setExclusionDraft(''));
                        }
                      }}
                      placeholder="Add exclusion & press Enter"
                      className="h-8 rounded-lg text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-xs px-2.5"
                      onClick={() => addChip('exclusions', exclusionDraft, () => setExclusionDraft(''))}
                    >
                      Add
                    </Button>
                  </div>
                )}
                {day.exclusions.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {day.exclusions.map((item, i) => (
                      <span
                        key={`${item}-${i}`}
                        className="inline-flex items-center gap-1 rounded-full bg-[var(--ws-err-bg)] px-2.5 py-0.5 text-[11px] text-[var(--ws-err-ink)]"
                      >
                        {item}
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => removeChip('exclusions', i)}
                            aria-label={`Remove exclusion ${item}`}
                            className="hover:opacity-70"
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-tip`}>
                Traveler Tip (optional)
              </label>
              <Input
                id={`day-${day.day}-tip`}
                value={day.tips || ''}
                disabled={!canEdit}
                onChange={(e) => onChange({ tips: e.target.value })}
                placeholder="e.g. Carry warm layers for Phase 2 Gondola winds; pre-book before 11 AM."
                className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
              />
            </div>
          </section>

          {/* ZONE 2: RBAC-PROTECTED INTERNAL COMMERCIAL & SUPPLIER PANEL */}
          {canViewCosts && (
            <section
              aria-label={`Day ${day.day} internal commercial details`}
              data-testid={`day-${day.day}-internal-panel`}
              className="rounded-xl border border-dashed border-[var(--ws-gold)] bg-[var(--ws-gold-soft)]/50 p-4 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--ws-gold-soft)] border border-[var(--ws-gold)]/40 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--ws-gold-ink)]">
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Internal Only — Hidden from Tourist
                  </span>
                  <span className="text-[11px] text-[var(--ws-ink-muted)]">
                    Stripped automatically on public links &amp; WhatsApp
                  </span>
                </div>
                {(dayNet > 0 || daySell > 0) && (
                  <div className="text-xs font-mono tabular-nums flex items-center gap-2">
                    <span className="text-[var(--ws-ink-muted)]">Net {formatInr(dayNet)}</span>
                    <span className="text-[var(--ws-ink)] font-semibold">Sell {formatInr(daySell)}</span>
                    <span
                      className={cn(
                        'rounded-md px-1.5 py-0.5 font-semibold',
                        dayMargin >= 0
                          ? 'bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)]'
                          : 'bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)]'
                      )}
                    >
                      {dayMargin >= 0 ? '+' : ''}
                      {formatInr(dayMargin)} ({dayMarginPct}%)
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-vstatus`}>
                    Supplier Status
                  </label>
                  <select
                    id={`day-${day.day}-vstatus`}
                    value={day.vendorStatus || 'pending'}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ vendorStatus: e.target.value as VendorStatus })}
                    className="h-9 w-full rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 text-xs text-[var(--ws-ink)]"
                  >
                    <option value="pending">Pending</option>
                    <option value="requested">Requested</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="waitlist">Waitlist</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-vref`}>
                    CRS / Supplier Ref
                  </label>
                  <Input
                    id={`day-${day.day}-vref`}
                    value={day.vendorReference || ''}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ vendorReference: e.target.value })}
                    placeholder="Private booking ref"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-pax`}>
                    Room / Pax Note
                  </label>
                  <Input
                    id={`day-${day.day}-pax`}
                    value={day.paxCount || ''}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ paxCount: e.target.value })}
                    placeholder="e.g. 2A + 1C"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                  />
                </div>

                <div className="hidden lg:block" />

                {/* Supplier Net Costs */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-hnet`}>
                    Hotel Net Cost (₹)
                  </label>
                  <Input
                    id={`day-${day.day}-hnet`}
                    type="number"
                    min={0}
                    value={day.hotelNetCost ?? ''}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ hotelNetCost: toNonNegNumber(e.target.value) })}
                    placeholder="0"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-tnet`}>
                    Transport Net Cost (₹)
                  </label>
                  <Input
                    id={`day-${day.day}-tnet`}
                    type="number"
                    min={0}
                    value={day.transportNetCost ?? ''}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ transportNetCost: toNonNegNumber(e.target.value) })}
                    placeholder="0"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-enet`}>
                    Permits / Extra Net (₹)
                  </label>
                  <Input
                    id={`day-${day.day}-enet`}
                    type="number"
                    min={0}
                    value={day.extraNetCost ?? ''}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ extraNetCost: toNonNegNumber(e.target.value) })}
                    placeholder="0"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono tabular-nums"
                  />
                </div>
                <div className="hidden lg:block" />

                {/* Customer Selling Line Items */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-hsell`}>
                    Hotel Selling (₹)
                  </label>
                  <Input
                    id={`day-${day.day}-hsell`}
                    type="number"
                    min={0}
                    value={day.hotelPrice ?? ''}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ hotelPrice: toNonNegNumber(e.target.value) })}
                    placeholder="0"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-tsell`}>
                    Transport Selling (₹)
                  </label>
                  <Input
                    id={`day-${day.day}-tsell`}
                    type="number"
                    min={0}
                    value={day.transportPrice ?? ''}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ transportPrice: toNonNegNumber(e.target.value) })}
                    placeholder="0"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-ebsell`}>
                    Extra Bed Selling (₹)
                  </label>
                  <Input
                    id={`day-${day.day}-ebsell`}
                    type="number"
                    min={0}
                    value={day.extraBedPrice ?? ''}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ extraBedPrice: toNonNegNumber(e.target.value) })}
                    placeholder="0"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-asell`}>
                    Activities Selling (₹)
                  </label>
                  <Input
                    id={`day-${day.day}-asell`}
                    type="number"
                    min={0}
                    value={day.activityPrice ?? ''}
                    disabled={!canEditCosts}
                    onChange={(e) => onChange({ activityPrice: toNonNegNumber(e.target.value) })}
                    placeholder="0"
                    className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-[var(--ws-ink-soft)]" htmlFor={`day-${day.day}-inote`}>
                  Private Internal Staff Note
                </label>
                <Input
                  id={`day-${day.day}-inote`}
                  value={day.internalNotes || ''}
                  disabled={!canEditCosts}
                  onChange={(e) => onChange({ internalNotes: e.target.value })}
                  placeholder="Supplier negotiation terms, cash balance, VIP request — never shown to customer."
                  className="h-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs"
                />
              </div>
            </section>
          )}
        </div>
      )}
    </article>
  );
};
