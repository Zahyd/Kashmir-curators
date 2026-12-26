import React, { useEffect, useState } from 'react';
import {
  Building,
  Car,
  Calendar,
  MapPin,
  ShieldCheck,
  FileText,
  Phone,
  Navigation,
  Users,
  Loader2,
  Plus,
  Trash2,
  CreditCard,
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import {
  extractBookingDestination,
  formatInr,
  formatIstTimestamp,
  formatShortIstDate,
} from '../journeyEngine';
import { fetchTravelerTripDetails, saveTravelerCompanions } from '../services/travelerApi';
import type { CustomerBooking, TravelerTripDetails, TripCompanion } from '../types';

interface TripWorkspaceModalProps {
  booking: CustomerBooking | null;
  token: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onShowSlip: (slip: { type: 'hotel' | 'flight' | 'cab'; booking: CustomerBooking }) => void;
  onShowSafetyCard: (bookingId: string) => void;
  onOpenDriverTracking: (booking: CustomerBooking) => void;
}

type ModalSubTab = 'overview' | 'stays' | 'transport' | 'itinerary' | 'companions' | 'documents';

export const TripWorkspaceModal: React.FC<TripWorkspaceModalProps> = ({
  booking,
  token,
  open,
  onOpenChange,
  onShowSlip,
  onShowSafetyCard,
  onOpenDriverTracking,
}) => {
  const [activeTab, setActiveTab] = useState<ModalSubTab>('overview');
  const [details, setDetails] = useState<TravelerTripDetails | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [companions, setCompanions] = useState<TripCompanion[]>([]);
  const [newName, setNewName] = useState('');
  const [newRelation, setNewRelation] = useState('');
  const [newAgeGroup, setNewAgeGroup] = useState<TripCompanion['ageGroup']>('ADULT');
  const [savingCompanions, setSavingCompanions] = useState(false);

  const bookingId = booking?.id;
  const bookingType = booking?.type;
  useEffect(() => {
    if (!open || !bookingId || !token) return;
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    setActiveTab(bookingType === 'cab' ? 'transport' : bookingType === 'hotel' ? 'stays' : 'overview');
    fetchTravelerTripDetails(token, bookingId, ctrl.signal)
      .then((res) => {
        setDetails(res);
        setCompanions(res.companions || []);
      })
      .catch((err) => {
        if ((err as Error)?.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to load trip records.');
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [open, bookingId, bookingType, token]);

  if (!booking) return null;

  const isStandaloneCab = booking.type === 'cab';
  const isStandaloneHotel = booking.type === 'hotel';
  const tabs: Array<{ id: ModalSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Summary', icon: FileText },
    ...(!isStandaloneCab ? [{ id: 'stays' as const, label: 'Stays', icon: Building }] : []),
    ...(!isStandaloneHotel ? [{ id: 'transport' as const, label: 'Transport', icon: Car }] : []),
    ...(!isStandaloneCab && !isStandaloneHotel ? [{ id: 'itinerary' as const, label: 'Itinerary', icon: Calendar }] : []),
    { id: 'companions', label: 'Companions', icon: Users },
    { id: 'documents', label: 'Vouchers', icon: ShieldCheck },
  ];

  const handleAddCompanion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !token) return;
    const updated = [...companions, { name: newName.trim(), relation: newRelation.trim() || undefined, ageGroup: newAgeGroup }];
    setSavingCompanions(true);
    try {
      const saved = await saveTravelerCompanions(token, booking.id, updated);
      setCompanions(saved.companions);
      setNewName('');
      setNewRelation('');
      toast.success('Companion saved to this trip.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save companion.');
    } finally {
      setSavingCompanions(false);
    }
  };

  const handleRemoveCompanion = async (idx: number) => {
    if (!token) return;
    const updated = companions.filter((_, i) => i !== idx);
    setSavingCompanions(true);
    try {
      const saved = await saveTravelerCompanions(token, booking.id, updated);
      setCompanions(saved.companions);
      toast.success('Companion removed.');
    } catch {
      toast.error('Could not update companions.');
    } finally {
      setSavingCompanions(false);
    }
  };

  const itineraryDays = details?.itineraryDays || [];
  const hotelReservations = details?.hotelReservations || [];
  const cabReservations = details?.cabReservations || [];
  const payments = details?.payments || [];
  const destination = extractBookingDestination(booking);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="tos-dialog max-w-4xl max-h-[90vh] overflow-y-auto p-0">
        <div
          className="p-6 sm:p-7 border-b space-y-4"
          style={{ background: 'var(--tos-surface-soft)', borderColor: 'var(--tos-border)' }}
        >
          <DialogHeader className="text-left space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="tos-pill tos-pill-neutral font-mono">
                #{booking.id.slice(0, 8).toUpperCase()}
              </span>
              <span
                className={`tos-pill ${
                  booking.paymentUnderReview
                    ? 'tos-pill-warn'
                    : booking.status === 'confirmed'
                      ? 'tos-pill-ok'
                      : ['cancelled', 'refunded'].includes(booking.status)
                        ? 'tos-pill-err'
                        : 'tos-pill-warn'
                }`}
              >
                {booking.paymentUnderReview ? 'Payment under review' : booking.status.replace(/_/g, ' ')}
              </span>
            </div>
            <DialogTitle className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
              {booking.itemName}
            </DialogTitle>
            <p className="text-xs sm:text-sm flex flex-wrap items-center gap-3" style={{ color: 'var(--tos-ink-muted)' }}>
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5" aria-hidden="true" />
                {destination}
              </span>
              <span className="inline-flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                {formatShortIstDate(booking.details?.checkIn || booking.bookingDate)}
              </span>
              <span className="tos-num font-semibold" style={{ color: 'var(--tos-ink)' }}>
                {formatInr(booking.totalAmount)}
              </span>
            </p>
          </DialogHeader>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  data-active={activeTab === tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className="tos-tab-chip"
                >
                  <Icon className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-6 sm:p-7 text-left space-y-5">
          {loading ? (
            <div className="py-12 flex flex-col items-center gap-2 text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
              <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--tos-accent-ink)' }} />
              <span>Loading verified booking records…</span>
            </div>
          ) : error ? (
            <div role="alert" className="tos-card-soft p-4 text-sm" style={{ color: 'var(--tos-err-ink)' }}>
              {error}
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <div className="space-y-4">
                  {details?.acceptedQuote && (
                    <div className="tos-card-soft p-4 space-y-2">
                      <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--tos-gold-ink)' }}>
                        Accepted quotation
                      </p>
                      <h3 className="text-base font-semibold" style={{ color: 'var(--tos-ink)' }}>
                        {details.acceptedQuote.title}
                      </h3>
                      {details.acceptedQuote.summary && (
                        <p className="text-sm" style={{ color: 'var(--tos-ink-muted)' }}>
                          {details.acceptedQuote.summary}
                        </p>
                      )}
                      {details.acceptedQuote.organization && (
                        <p className="text-xs" style={{ color: 'var(--tos-ink-soft)' }}>
                          Operator: {details.acceptedQuote.organization.name}
                          {details.acceptedQuote.organization.city ? ` · ${details.acceptedQuote.organization.city}` : ''}
                        </p>
                      )}
                      {Array.isArray(details.acceptedQuote.inclusionsJson) &&
                        details.acceptedQuote.inclusionsJson.length > 0 && (
                          <p className="text-xs" style={{ color: 'var(--tos-ink-soft)' }}>
                            Includes: {details.acceptedQuote.inclusionsJson.join(' · ')}
                          </p>
                        )}
                      {details.acceptedQuote.cancellationPolicy && (
                        <p className="text-xs pt-2 border-t" style={{ borderColor: 'var(--tos-border)', color: 'var(--tos-ink-muted)' }}>
                          Cancellation policy: {details.acceptedQuote.cancellationPolicy}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="tos-card-soft p-4 space-y-2">
                    <h3 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
                      <CreditCard className="w-4 h-4" aria-hidden="true" />
                      <span>Payment records</span>
                    </h3>
                    {payments.length === 0 ? (
                      <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                        No gateway ledger entries linked directly to this booking yet.
                      </p>
                    ) : (
                      <ul className="divide-y" style={{ borderColor: 'var(--tos-border)' }}>
                        {payments.map((tx) => (
                          <li key={tx.id} className="py-2 flex items-center justify-between gap-3 text-xs">
                            <div>
                              <p className="font-semibold" style={{ color: 'var(--tos-ink)' }}>
                                {tx.description || tx.type}
                              </p>
                              <p className="font-mono" style={{ color: 'var(--tos-ink-muted)' }}>
                                {tx.paymentId} · {formatIstTimestamp(tx.createdAt)}
                              </p>
                            </div>
                            <span className="font-semibold tos-num" style={{ color: tx.type === 'CREDIT' ? 'var(--tos-ok-ink)' : 'var(--tos-err-ink)' }}>
                              {tx.type === 'CREDIT' ? '+' : '-'}{formatInr(tx.amount)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}

              {activeTab === 'stays' && (
                <div className="space-y-4">
                  {hotelReservations.length === 0 ? (
                    <div className="tos-card-soft p-6 text-center space-y-2">
                      <Building className="w-8 h-8 mx-auto" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
                      <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
                        Hotel confirmation pending
                      </p>
                      <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--tos-ink-muted)' }}>
                        Once the property reception desk confirms room inventory and tariff, your confirmation number and room details appear here automatically.
                      </p>
                    </div>
                  ) : (
                    hotelReservations.map((hr) => (
                      <div key={hr.id} className="tos-card-soft p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-base font-semibold" style={{ color: 'var(--tos-ink)' }}>
                              {hr.hotelName || 'Partner property'}
                            </h3>
                            <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                              {[hr.location, hr.address].filter(Boolean).join(' · ') || 'Kashmir'}
                            </p>
                          </div>
                          <span className={`tos-pill ${hr.status === 'Confirmed' ? 'tos-pill-ok' : 'tos-pill-warn'}`}>
                            {hr.status}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs pt-2 border-t" style={{ borderColor: 'var(--tos-border)' }}>
                          <div>
                            <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Check-in</span>
                            <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{formatShortIstDate(hr.checkIn)}</span>
                          </div>
                          <div>
                            <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Check-out</span>
                            <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{formatShortIstDate(hr.checkOut)}</span>
                          </div>
                          <div>
                            <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Room</span>
                            <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>
                              {hr.roomType} ({hr.roomsCount})
                            </span>
                          </div>
                          <div>
                            <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Meal plan</span>
                            <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{hr.mealPlan}</span>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t" style={{ borderColor: 'var(--tos-border)' }}>
                          <span className="font-mono" style={{ color: 'var(--tos-ink-muted)' }}>
                            {hr.hotelConfirmationNumber
                              ? `CRS #${hr.hotelConfirmationNumber}`
                              : 'Awaiting property CRS code'}
                            {hr.assignedRoomNumber ? ` · Room ${hr.assignedRoomNumber}` : ''}
                          </span>
                          {hr.receptionPhone && (
                            <a href={`tel:${hr.receptionPhone}`} className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--tos-accent-ink)' }}>
                              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Call reception</span>
                            </a>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'transport' && (
                <div className="space-y-4">
                  {cabReservations.length === 0 ? (
                    <div className="tos-card-soft p-6 text-center space-y-3">
                      <Car className="w-8 h-8 mx-auto" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
                      <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
                        No cab dispatch record linked yet
                      </p>
                      <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--tos-ink-muted)' }}>
                        Assigned chauffeur name, vehicle plate, and live location status appear here once dispatch assigns a driver.
                      </p>
                      <button type="button" onClick={() => onOpenDriverTracking(booking)} className="tos-btn-secondary text-xs">
                        <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Check transfer status</span>
                      </button>
                    </div>
                  ) : (
                    cabReservations.map((cab) => (
                      <div key={cab.id} className="tos-card-soft p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-base font-semibold" style={{ color: 'var(--tos-ink)' }}>
                              {cab.driverName || 'Driver assignment pending'}
                            </h3>
                            <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                              {[cab.vehicleName, cab.vehicleRegNo].filter(Boolean).join(' · ') || 'Vehicle pending'}
                            </p>
                          </div>
                          <span className="tos-pill tos-pill-neutral">{cab.status}</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-2 border-t" style={{ borderColor: 'var(--tos-border)' }}>
                          <div>
                            <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Pickup</span>
                            <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{cab.pickupLocation}</span>
                          </div>
                          <div>
                            <span style={{ color: 'var(--tos-ink-muted)' }} className="block">Drop-off</span>
                            <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{cab.dropLocation}</span>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          {cab.driverPhone && (
                            <a href={`tel:${cab.driverPhone}`} className="tos-btn-primary text-xs min-h-[38px] px-4">
                              <Phone className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Call driver</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenDriverTracking(booking)}
                            className="tos-btn-secondary text-xs min-h-[38px] px-4"
                          >
                            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>View GPS status</span>
                          </button>
                          {cab.securityPin && (
                            <span className="tos-pill tos-pill-gold font-mono ml-auto">
                              PIN {cab.securityPin}
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'itinerary' && (
                <div className="space-y-3">
                  {itineraryDays.length === 0 ? (
                    <div className="tos-card-soft p-6 text-center space-y-2">
                      <Calendar className="w-8 h-8 mx-auto" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
                      <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
                        No day-by-day itinerary attached yet
                      </p>
                      <p className="text-xs max-w-md mx-auto" style={{ color: 'var(--tos-ink-muted)' }}>
                        This trip shows only schedule records supplied by your booking or accepted quotation — never a generic template.
                      </p>
                    </div>
                  ) : (
                    itineraryDays.map((step) => (
                      <div key={step.day} className="tos-card-soft p-4 space-y-1.5">
                        <span className="tos-pill tos-pill-gold">Day {step.day}</span>
                        <h3 className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
                          {step.title}
                        </h3>
                        {(step.activities || step.description) && (
                          <p className="text-xs leading-relaxed whitespace-pre-wrap" style={{ color: 'var(--tos-ink-muted)' }}>
                            {step.activities || step.description}
                          </p>
                        )}
                        {(step.hotelName || step.transport) && (
                          <p className="text-xs pt-1" style={{ color: 'var(--tos-ink-soft)' }}>
                            {[step.hotelName, step.roomType, step.mealPlan, step.transport].filter(Boolean).join(' · ')}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === 'companions' && (
                <div className="space-y-4">
                  <form onSubmit={handleAddCompanion} className="tos-card-soft p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
                    <div className="sm:col-span-2">
                      <label htmlFor="comp-name" className="text-xs font-medium block mb-1" style={{ color: 'var(--tos-ink-soft)' }}>
                        Traveller name
                      </label>
                      <input
                        id="comp-name"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="Full name"
                        className="tos-input"
                        required
                      />
                    </div>
                    <div>
                      <label htmlFor="comp-group" className="text-xs font-medium block mb-1" style={{ color: 'var(--tos-ink-soft)' }}>
                        Age group
                      </label>
                      <select
                        id="comp-group"
                        value={newAgeGroup}
                        onChange={(e) => setNewAgeGroup(e.target.value as TripCompanion['ageGroup'])}
                        className="tos-input"
                      >
                        <option value="ADULT">Adult</option>
                        <option value="CHILD">Child</option>
                        <option value="INFANT">Infant</option>
                        <option value="SENIOR">Senior</option>
                      </select>
                    </div>
                    <button type="submit" disabled={savingCompanions || !newName.trim()} className="tos-btn-primary text-xs">
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Add</span>
                    </button>
                    <div className="sm:col-span-4">
                      <label htmlFor="comp-rel" className="text-xs font-medium block mb-1" style={{ color: 'var(--tos-ink-soft)' }}>
                        Relation (optional)
                      </label>
                      <input
                        id="comp-rel"
                        value={newRelation}
                        onChange={(e) => setNewRelation(e.target.value)}
                        placeholder="e.g. Spouse, Parent, Child"
                        className="tos-input"
                      />
                    </div>
                  </form>

                  {companions.length === 0 ? (
                    <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                      No companions added yet.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {companions.map((c, idx) => (
                        <li key={c.id || idx} className="tos-card-soft p-3.5 flex items-center justify-between gap-2 text-xs">
                          <div>
                            <p className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{c.name}</p>
                            <p style={{ color: 'var(--tos-ink-muted)' }}>
                              {[c.ageGroup, c.relation].filter(Boolean).join(' · ')}
                            </p>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${c.name}`}
                            disabled={savingCompanions}
                            onClick={() => void handleRemoveCompanion(idx)}
                            className="p-2 rounded-lg hover:bg-[var(--tos-err-bg)]"
                            style={{ color: 'var(--tos-err-ink)' }}
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {activeTab === 'documents' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {!isStandaloneCab && (
                    <div className="tos-card-soft p-4 flex flex-col justify-between gap-3">
                      <div>
                        <Building className="w-5 h-5 mb-2" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
                        <h3 className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>Stay voucher</h3>
                        <p className="text-xs mt-1" style={{ color: 'var(--tos-ink-muted)' }}>
                          Reservation reference and check-in summary.
                        </p>
                      </div>
                      <button type="button" onClick={() => onShowSlip({ type: 'hotel', booking })} className="tos-btn-secondary text-xs min-h-[38px]">
                        Open voucher
                      </button>
                    </div>
                  )}
                  {!isStandaloneHotel && (
                    <div className="tos-card-soft p-4 flex flex-col justify-between gap-3">
                      <div>
                        <Car className="w-5 h-5 mb-2" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
                        <h3 className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>Chauffeur slip</h3>
                        <p className="text-xs mt-1" style={{ color: 'var(--tos-ink-muted)' }}>
                          Assigned vehicle and contact details once dispatched.
                        </p>
                      </div>
                      <button type="button" onClick={() => onShowSlip({ type: 'cab', booking })} className="tos-btn-secondary text-xs min-h-[38px]">
                        Open slip
                      </button>
                    </div>
                  )}
                  <div className="tos-card-soft p-4 flex flex-col justify-between gap-3">
                    <div>
                      <ShieldCheck className="w-5 h-5 mb-2" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
                      <h3 className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>Safety card</h3>
                      <p className="text-xs mt-1" style={{ color: 'var(--tos-ink-muted)' }}>
                        Emergency contacts and J&K helplines.
                      </p>
                    </div>
                    <button type="button" onClick={() => onShowSafetyCard(booking.id)} className="tos-btn-primary text-xs min-h-[38px]">
                      Open safety card
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
