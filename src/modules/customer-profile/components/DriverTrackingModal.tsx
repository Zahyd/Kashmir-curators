import React, { useEffect, useState } from 'react';
import { Car, Clock, Loader2, MapPin, Phone, RefreshCw, AlertCircle } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { fetchTravelerTripTracking } from '../services/travelerApi';
import { formatIstTimestamp } from '../journeyEngine';
import type { CustomerBooking, TravelerTrackingPayload } from '../types';

interface DriverTrackingModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  booking: CustomerBooking | null;
  token: string | null;
}

export const DriverTrackingModal: React.FC<DriverTrackingModalProps> = ({
  open,
  onOpenChange,
  booking,
  token,
}) => {
  const [data, setData] = useState<TravelerTrackingPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const bookingId = booking?.id;
  const load = async (signal?: AbortSignal) => {
    if (!bookingId || !token) return;
    setLoading(true);
    setError(null);
    try {
      const payload = await fetchTravelerTripTracking(token, bookingId, signal);
      setData(payload);
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : 'Unable to retrieve chauffeur status.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open || !bookingId || !token) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchTravelerTripTracking(token, bookingId, ctrl.signal)
      .then((payload) => setData(payload))
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to retrieve chauffeur status.');
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [open, bookingId, token]);

  const reasonCopy: Record<TravelerTrackingPayload['reason'], string> = {
    LIVE: 'Live position received from assigned chauffeur.',
    LOCATION_STALE: 'Last reported position is older than 5 minutes. Call your driver or operations for confirmation.',
    LOCATION_UNAVAILABLE: 'Live GPS telemetry is not currently being shared for this transfer.',
    DRIVER_UNASSIGNED: 'No chauffeur has been assigned to this reservation yet.',
    AWAITING_DISPATCH: 'Driver details and live location unlock once dispatch begins.',
    NO_CAB_LINKED: 'No cab transfer is linked to this reservation yet.',
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="tos-dialog max-w-lg p-6">
        <DialogHeader className="text-left">
          <DialogTitle className="tos-display text-xl font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
            <Car className="w-5 h-5" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
            <span>Chauffeur & transfer status</span>
          </DialogTitle>
        </DialogHeader>

        {loading ? (
          <div className="py-12 flex flex-col items-center gap-2 text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
            <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--tos-accent-ink)' }} />
            <span>Checking authenticated dispatch feed…</span>
          </div>
        ) : error ? (
          <div role="alert" className="tos-card-soft p-4 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" style={{ color: 'var(--tos-err-ink)' }} />
            <p className="text-sm" style={{ color: 'var(--tos-ink)' }}>{error}</p>
          </div>
        ) : data ? (
          <div className="space-y-4 text-left">
            <div
              className="rounded-2xl p-4 space-y-2 border"
              style={{
                background: data.reason === 'LIVE' ? 'var(--tos-ok-bg)' : 'var(--tos-surface-soft)',
                borderColor: 'var(--tos-border)',
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`tos-pill ${data.reason === 'LIVE' ? 'tos-pill-ok' : data.reason === 'LOCATION_STALE' ? 'tos-pill-warn' : 'tos-pill-neutral'}`}>
                  {data.reason === 'LIVE' ? 'Live ping' : data.reason === 'LOCATION_STALE' ? 'Stale ping' : 'Location unavailable'}
                </span>
                <span className="text-xs font-mono" style={{ color: 'var(--tos-ink-muted)' }}>
                  {data.status}
                </span>
              </div>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--tos-ink)' }}>
                {reasonCopy[data.reason]}
              </p>
              {data.lastUpdatedAt && (
                <p className="text-xs flex items-center gap-1.5" style={{ color: 'var(--tos-ink-muted)' }}>
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Last updated {formatIstTimestamp(data.lastUpdatedAt)} IST</span>
                </p>
              )}
            </div>

            {data.location && (
              <div className="tos-card-soft p-4 space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--tos-ink-muted)' }}>
                  Reported coordinates
                </p>
                <p className="text-sm font-mono font-semibold" style={{ color: 'var(--tos-ink)' }}>
                  {data.location.lat.toFixed(5)}, {data.location.lng.toFixed(5)}
                </p>
                {data.location.sector && (
                  <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                    Area: {data.location.sector}
                  </p>
                )}
                <a
                  href={`https://www.openstreetmap.org/?mlat=${data.location.lat}&mlon=${data.location.lng}#map=14/${data.location.lat}/${data.location.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold underline-offset-4 hover:underline"
                  style={{ color: 'var(--tos-accent-ink)' }}
                >
                  <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Open coordinates on map</span>
                </a>
              </div>
            )}

            {(data.route.pickupLocation || data.route.dropLocation) && (
              <div className="tos-card-soft p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Pickup</span>
                  <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>
                    {data.route.pickupLocation || 'Pending confirmation'}
                  </span>
                </div>
                <div>
                  <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Drop-off</span>
                  <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>
                    {data.route.dropLocation || 'Pending confirmation'}
                  </span>
                </div>
              </div>
            )}

            {data.driver && (
              <div className="tos-card-soft p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 text-sm">
                  <p className="font-semibold" style={{ color: 'var(--tos-ink)' }}>
                    {data.driver.name || 'Assigned chauffeur'}
                  </p>
                  <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                    {[data.driver.vehicleName, data.driver.vehicleRegNo].filter(Boolean).join(' · ') || 'Vehicle details pending'}
                  </p>
                </div>
                {data.driver.phone && (
                  <a href={`tel:${data.driver.phone}`} className="tos-btn-primary text-xs px-4">
                    <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Call driver</span>
                  </a>
                )}
              </div>
            )}
          </div>
        ) : null}

        <DialogFooter className="gap-2 pt-2">
          <button type="button" onClick={() => void load()} className="tos-btn-secondary text-xs">
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Refresh status</span>
          </button>
          <button type="button" onClick={() => onOpenChange(false)} className="tos-btn-primary text-xs">
            Close
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
