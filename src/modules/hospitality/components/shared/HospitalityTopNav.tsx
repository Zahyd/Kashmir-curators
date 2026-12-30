import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Command as CommandIcon,
  Clock,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Wifi,
  WifiOff,
  Zap,
  UserCircle2,
  LogOut,
  Menu,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Input } from '@/components/ui/input';
import { NotificationCenter, type NotificationEntry } from '@/components/dds/NotificationCenter';
import { PropertySwitcher } from './PropertySwitcher';
import { formatIstDate, formatIstTime } from '../../utils/istDate';
import type { HospitalitySession, HotelRecord, ReservationRecord } from '../../types/hospitality';

export interface HospitalityTopNavProps {
  hotels: HotelRecord[];
  hotelsLoaded: boolean;
  selectedHotelId: string;
  onSelectHotel: (hotelId: string) => void;
  operationalDate: string;
  onOperationalDateChange: (isoDate: string) => void;
  connectionStatus: 'connected' | 'reconnecting' | 'disconnected';
  transport: 'websocket' | 'sse' | 'none';
  latencyMs: number | null;
  lastSyncedAt: string | null;
  isSyncing: boolean;
  onRefresh: () => void;
  onOpenCommand: () => void;
  onOpenMobileDrawer?: () => void;
  onNavigateTab: (tab: string) => void;
  onOpenNewBooking?: () => void;
  onInspectReservation?: (reservationId: string) => void;
  quickSearchReservations?: ReservationRecord[];
  notifications: NotificationEntry[];
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  activeRole: string;
  readOnlyMode: boolean;
  canMutate: boolean;
  session: HospitalitySession | null;
  onLogout: () => void;
}

export const HospitalityTopNav: React.FC<HospitalityTopNavProps> = ({
  hotels,
  hotelsLoaded,
  selectedHotelId,
  onSelectHotel,
  operationalDate,
  onOperationalDateChange,
  connectionStatus,
  transport,
  latencyMs,
  lastSyncedAt,
  isSyncing,
  onRefresh,
  onOpenCommand,
  onOpenMobileDrawer,
  onNavigateTab,
  onOpenNewBooking,
  onInspectReservation,
  quickSearchReservations = [],
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  theme,
  onToggleTheme,
  activeRole,
  readOnlyMode,
  canMutate,
  session,
  onLogout,
}) => {
  const [searchOpen, setSearchOpen] = useState(false);
  const [guestQuery, setGuestQuery] = useState('');

  const selectedHotel = hotels.find((h) => h.id === selectedHotelId) || null;

  const matchedReservations = useMemo(() => {
    const q = guestQuery.trim().toLowerCase();
    if (!q) return quickSearchReservations.slice(0, 6);
    return quickSearchReservations
      .filter((r) => {
        const hay = [
          r.guestName,
          r.guestPhone,
          r.guestEmail,
          r.bookingReference,
          r.hotelConfirmationNumber,
          r.roomType,
          r.assignedRoomNumber,
          r.hotel?.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [quickSearchReservations, guestQuery]);

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--ws-border)] bg-[var(--ws-surface)]/95 backdrop-blur-md px-3 sm:px-5 lg:px-6 py-2.5">
      <div className="flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
        {/* Left: Identity + Mobile Menu Trigger + Status */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {onOpenMobileDrawer && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={onOpenMobileDrawer}
              aria-label="Open navigation menu"
              className="lg:hidden h-9 w-9 shrink-0 rounded-xl border-[var(--ws-border-strong)]"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-nowrap overflow-hidden">
              <h1 className="ws-display text-base sm:text-lg font-semibold tracking-tight truncate text-[var(--ws-ink)]">
                Unified Hotel Operations &amp; Reservation Dashboard
              </h1>
              <Badge
                variant="outline"
                title={
                  connectionStatus === 'connected'
                    ? `Live via ${transport === 'sse' ? 'SSE fallback' : 'Socket.IO'}${latencyMs ? ` · ${latencyMs}ms` : ''}`
                    : connectionStatus === 'reconnecting'
                      ? 'Reconnecting to realtime stream…'
                      : 'Realtime stream disconnected'
                }
                className={
                  connectionStatus === 'connected'
                    ? 'hidden sm:inline-flex bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)] border-[var(--ws-ok-ink)]/20 text-[11px] gap-1.5 shrink-0 whitespace-nowrap rounded-full ws-num px-2.5 h-6'
                    : connectionStatus === 'reconnecting'
                      ? 'hidden sm:inline-flex bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)] border-[var(--ws-warn-ink)]/20 text-[11px] gap-1.5 shrink-0 whitespace-nowrap rounded-full px-2.5 h-6'
                      : 'hidden sm:inline-flex bg-[var(--ws-surface-soft)] text-[var(--ws-ink-muted)] border-[var(--ws-border)] text-[11px] gap-1.5 shrink-0 whitespace-nowrap rounded-full px-2.5 h-6'
                }
              >
                {connectionStatus === 'connected' ? (
                  <>
                    <span className="hosp-live-dot" aria-hidden="true" />
                    <Wifi className="h-3 w-3" aria-hidden="true" />
                    <span>
                      Live WS{transport === 'sse' ? ' (SSE)' : ''}
                      {latencyMs ? ` · ${latencyMs}ms` : ''}
                    </span>
                  </>
                ) : connectionStatus === 'reconnecting' ? (
                  <>
                    <Clock className="h-3 w-3" aria-hidden="true" />
                    <span>Reconnecting</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="h-3 w-3" aria-hidden="true" />
                    <span>Offline</span>
                  </>
                )}
              </Badge>
              {readOnlyMode && (
                <Badge variant="secondary" className="hidden md:inline-flex text-[10px] rounded-full shrink-0">
                  Read-Only View
                </Badge>
              )}
            </div>
            <p className="text-[11px] mt-0.5 truncate ws-num text-[var(--ws-ink-muted)] flex items-center gap-1.5">
              <span>
                {selectedHotel
                  ? `${selectedHotel.name} (${selectedHotel.location})`
                  : hotelsLoaded
                    ? `Portfolio · ${hotels.length} ${hotels.length === 1 ? 'property' : 'properties'}`
                    : 'Syncing properties…'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="hidden sm:inline">{formatIstDate(operationalDate)} IST</span>
              {lastSyncedAt && (
                <>
                  <span className="hidden md:inline" aria-hidden="true">·</span>
                  <span className="hidden md:inline">Updated {formatIstTime(lastSyncedAt)}</span>
                </>
              )}
            </p>
          </div>
        </div>

        {/* Right: Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap xl:flex-nowrap shrink-0">
          <PropertySwitcher
            hotels={hotels}
            value={selectedHotelId}
            onChange={onSelectHotel}
            allowAll
            allLabel="All Properties"
            ariaLabel="Switch active hotel property"
            className="max-w-[190px] sm:max-w-[215px]"
          />

          {/* Global Reservation & Guest Search */}
          <Popover open={searchOpen} onOpenChange={setSearchOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Search guests and reservations"
                className="h-9 rounded-xl px-2.5 text-xs gap-1.5 bg-[var(--ws-surface)] border-[var(--ws-border-strong)] text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]"
              >
                <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden 2xl:inline">Search guest…</span>
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-[min(360px,calc(100vw-2rem))] p-0 rounded-2xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] shadow-xl overflow-hidden">
              <div className="p-2.5 border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ws-ink-muted)]" aria-hidden="true" />
                  <Input
                    value={guestQuery}
                    onChange={(e) => setGuestQuery(e.target.value)}
                    placeholder="Guest, phone, CRS #, room #…"
                    className="h-8 pl-8 text-xs rounded-lg bg-[var(--ws-surface)]"
                    autoFocus
                  />
                </div>
              </div>
              <div className="max-h-72 overflow-y-auto hosp-scroll-thin divide-y divide-[var(--ws-border)]">
                {matchedReservations.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[var(--ws-ink-muted)]">
                    No matching reservations in current scope.
                  </p>
                ) : (
                  matchedReservations.map((res) => (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        setGuestQuery('');
                        if (onInspectReservation) {
                          onInspectReservation(res.id);
                        } else {
                          onNavigateTab('overview');
                        }
                      }}
                      className="w-full text-left px-3.5 py-2.5 hover:bg-[var(--ws-surface-soft)] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[var(--ws-ink)] truncate">
                          {res.guestName}
                        </span>
                        <Badge variant="outline" className="text-[10px] shrink-0">
                          {res.status}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-[var(--ws-ink-muted)] truncate mt-0.5 ws-num">
                        {res.hotel?.name || 'Property'} · {res.roomType} · {res.bookingReference || res.id.slice(0, 8)}
                      </p>
                    </button>
                  ))
                )}
              </div>
            </PopoverContent>
          </Popover>

          {/* Operational IST Date Selector */}
          <label className="hidden md:inline-flex items-center gap-1.5 h-9 px-2.5 rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-xs text-[var(--ws-ink)] cursor-pointer">
            <Calendar className="h-3.5 w-3.5 text-[var(--ws-ink-muted)] shrink-0" aria-hidden="true" />
            <input
              type="date"
              aria-label="Operational date (Asia/Kolkata)"
              value={operationalDate}
              onChange={(e) => e.target.value && onOperationalDateChange(e.target.value)}
              className="bg-transparent text-xs font-mono focus:outline-none w-[114px] text-[var(--ws-ink)]"
            />
          </label>

          {/* Quick Actions */}
          {canMutate && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  className="hidden sm:inline-flex h-9 rounded-xl px-3 text-xs font-semibold gap-1.5 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden 2xl:inline">Quick Action</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuLabel className="text-[11px] text-muted-foreground">Operations Shortcuts</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {onOpenNewBooking && (
                  <DropdownMenuItem onClick={onOpenNewBooking} className="gap-2 text-xs">
                    <Plus className="h-3.5 w-3.5" /> New Reservation Wizard
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onClick={() => onNavigateTab('reception')} className="gap-2 text-xs">
                  <Zap className="h-3.5 w-3.5" /> Open Front Desk Queue
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onNavigateTab('inventory')} className="gap-2 text-xs">
                  <Calendar className="h-3.5 w-3.5" /> Inventory Calendar
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => onNavigateTab('housekeeping')} className="gap-2 text-xs">
                  <ShieldCheck className="h-3.5 w-3.5" /> Housekeeping Board
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}

          {/* Command Palette */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onOpenCommand}
            className="hidden sm:inline-flex gap-1.5 h-9 px-2.5 text-xs rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)]"
            title="Quick Jump (Ctrl+K)"
          >
            <CommandIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">Quick Jump</span>
          </Button>

          {/* Actionable Notification Center */}
          <NotificationCenter
            items={notifications}
            onMarkRead={onMarkNotificationRead}
            onMarkAllRead={onMarkAllNotificationsRead}
            emptyText="All front-office queues are clear."
            label="Operational alerts"
            className="h-9 w-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)]"
          />

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="h-9 w-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)]"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onRefresh}
            aria-label="Refresh Hospitality Data"
            className="h-9 w-9 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)]"
          >
            <RefreshCw className={`h-4 w-4 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
          </Button>

          {/* Role-Aware User Menu */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                aria-label="Account menu"
                className="hidden md:inline-flex h-9 px-2.5 rounded-xl gap-1.5 text-xs border-[var(--ws-border-strong)] bg-[var(--ws-pine-soft)] text-[var(--ws-accent-ink)]"
              >
                <UserCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="uppercase font-semibold">{activeRole}</span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuLabel className="space-y-0.5">
                <p className="text-xs font-semibold truncate">{session?.assignedName || 'Operations Officer'}</p>
                <p className="text-[11px] font-normal text-muted-foreground truncate">
                  {session?.accessKey || activeRole.toUpperCase()} · {session?.propertyScope || 'ALL'}
                </p>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => onNavigateTab('attendance')} className="text-xs gap-2">
                <Clock className="h-3.5 w-3.5" /> Attendance &amp; Shift
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onLogout} className="text-xs gap-2 text-destructive focus:text-destructive">
                <LogOut className="h-3.5 w-3.5" /> Sign Out Portal
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Dedicated Lock Button (preserved for quick lock & E2E contract) */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onLogout}
            aria-label="Lock"
            title="Sign out and lock Hospitality Desk"
            className="h-9 px-2.5 text-xs gap-1.5 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)]"
          >
            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Lock</span>
          </Button>
        </div>
      </div>
    </header>
  );
};
