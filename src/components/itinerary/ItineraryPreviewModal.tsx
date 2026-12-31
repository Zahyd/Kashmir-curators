import React, { useMemo } from 'react';
import {
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Hotel as HotelIcon,
  MapPin,
  Printer,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ResilientImage } from '@/components/dds/ResilientImage';
import {
  formatDisplayDateIst,
  formatDisplayTime12h,
  formatInr,
  isSafeUrl,
  stripInternalFieldsForPreview,
  type ItineraryEnvelope,
} from './types';
import './ItineraryPrintStyles.css';

interface ItineraryPreviewModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agencyName: string;
  agencyTagline?: string;
  customerName: string;
  destination: string;
  duration: string;
  travelers: string;
  sellingTotalInr: number;
  envelope: ItineraryEnvelope;
}

export const ItineraryPreviewModal: React.FC<ItineraryPreviewModalProps> = ({
  open,
  onOpenChange,
  agencyName,
  agencyTagline,
  customerName,
  destination,
  duration,
  travelers,
  sellingTotalInr,
  envelope,
}) => {
  // Always strip internal commercial details before rendering tourist preview / PDF
  const publicView = useMemo(() => stripInternalFieldsForPreview(envelope), [envelope]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="ws-shell max-w-4xl rounded-2xl border border-[var(--ws-border-strong)] bg-[var(--ws-bg)] p-0 overflow-hidden shadow-2xl">
        <DialogHeader className="kc-no-print px-6 py-4 border-b border-[var(--ws-border)] bg-[var(--ws-surface)] flex-row items-center justify-between gap-4 space-y-0">
          <div>
            <DialogTitle className="text-base font-semibold text-[var(--ws-ink)] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--ws-ok-ink)]" aria-hidden="true" />
              Customer-Facing Proposal Preview
            </DialogTitle>
            <DialogDescription className="text-xs text-[var(--ws-ink-muted)] mt-0.5">
              Exact view shared with {customerName || 'traveler'} — internal net rates, margins &amp; staff notes are removed.
            </DialogDescription>
          </div>
          <Button
            type="button"
            onClick={handlePrint}
            className="h-9 rounded-xl bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] text-xs font-semibold gap-1.5 shrink-0"
          >
            <Printer className="h-3.5 w-3.5" aria-hidden="true" />
            Print / Save A4 PDF
          </Button>
        </DialogHeader>

        <div className="kc-print-surface max-h-[78vh] overflow-y-auto p-5 sm:p-7 space-y-6 bg-[#FAF9F6] text-[#151A17]">
          {/* Proposal Hero */}
          <div className="rounded-2xl bg-[#0B332B] text-[#FAF9F6] p-6 sm:p-8 space-y-3 border border-[#C99A54]/25">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-block rounded-full bg-white/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#E4B169]">
                {agencyName} {agencyTagline ? `· ${agencyTagline}` : ''}
              </span>
              {publicView.validityDays ? (
                <span className="text-[11px] text-[#FAF9F6]/70">
                  Valid for {publicView.validityDays} days
                </span>
              ) : null}
            </div>
            <h2 className="text-2xl sm:text-4xl font-semibold tracking-tight leading-tight" style={{ fontFamily: 'var(--ws-font-display)' }}>
              {publicView.title || `${destination} Curated Experience`}
            </h2>
            <p className="text-sm text-[#FAF9F6]/80 max-w-2xl leading-relaxed">
              {publicView.summary || `Prepared exclusively for ${customerName || 'our guest'}.`}
            </p>
            <div className="flex flex-wrap gap-4 pt-2 text-xs text-[#FAF9F6]/85">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-[#E4B169]" aria-hidden="true" />
                {destination}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[#E4B169]" aria-hidden="true" />
                {duration}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-[#E4B169]" aria-hidden="true" />
                {travelers}
              </span>
              {publicView.travelStartDate && (
                <span className="inline-flex items-center gap-1.5">
                  <Calendar className="h-3.5 w-3.5 text-[#E4B169]" aria-hidden="true" />
                  {formatDisplayDateIst(publicView.travelStartDate)}
                  {publicView.travelEndDate ? ` – ${formatDisplayDateIst(publicView.travelEndDate)}` : ''}
                </span>
              )}
            </div>
            {sellingTotalInr > 0 && (
              <div className="pt-3 border-t border-white/10 flex flex-wrap items-baseline gap-2">
                <span className="text-[11px] uppercase tracking-wider text-[#FAF9F6]/70">Total Quote</span>
                <span className="text-2xl font-mono font-bold text-[#E4B169] tabular-nums">
                  {formatInr(sellingTotalInr)}
                </span>
              </div>
            )}
          </div>

          {/* Day Cards */}
          <div className="space-y-4">
            <h3 className="text-xs font-mono uppercase tracking-[0.16em] text-[#526058] font-semibold">
              Day-by-Day Itinerary
            </h3>
            {publicView.days.length === 0 ? (
              <p className="text-sm text-[#526058]">No days added yet.</p>
            ) : (
              publicView.days.map((day) => {
                const imgOk = Boolean(day.hotelImage && isSafeUrl(day.hotelImage));
                return (
                  <article
                    key={day.day}
                    className="kc-print-avoid-break rounded-2xl border border-[#151A17]/10 bg-white overflow-hidden grid grid-cols-1 md:grid-cols-12"
                  >
                    {imgOk && (
                      <div className="md:col-span-4 aspect-[4/3] md:aspect-auto bg-[#0B332B]">
                        <ResilientImage
                          src={day.hotelImage}
                          alt={day.hotelName || day.title}
                          category={day.hotelName || day.location || 'stay'}
                          optimizeWidth={600}
                        />
                      </div>
                    )}
                    <div className={`${imgOk ? 'md:col-span-8' : 'md:col-span-12'} p-5 space-y-2.5`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center rounded-lg bg-[#0B332B] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#FAF9F6]">
                          DAY {day.day}
                        </span>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#526058]">
                          {day.location && <span>{day.location}</span>}
                          {day.date && (
                            <span>
                              {formatDisplayDateIst(day.date)}
                              {day.time ? ` · ${formatDisplayTime12h(day.time)}` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      <h4 className="text-base font-semibold text-[#151A17]">{day.title}</h4>
                      {day.activities && (
                        <p className="text-xs sm:text-sm text-[#34403A] whitespace-pre-line leading-relaxed">
                          {day.activities}
                        </p>
                      )}
                      {(day.hotelName || day.transport || day.mealPlan) && (
                        <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                          {day.hotelName && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F0E9] px-2.5 py-1 text-[#151A17]">
                              <HotelIcon className="h-3 w-3 text-[#73440A]" aria-hidden="true" />
                              {day.hotelName}
                              {day.roomType ? ` · ${day.roomType}` : ''}
                            </span>
                          )}
                          {day.mealPlan && (
                            <span className="rounded-full bg-[#E5F3EB] px-2.5 py-1 font-medium text-[#14532D]">
                              {day.mealPlan}
                            </span>
                          )}
                          {day.transport && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F3F0E9] px-2.5 py-1 text-[#151A17]">
                              <Car className="h-3 w-3 text-[#0B332B]" aria-hidden="true" />
                              {day.transport}
                            </span>
                          )}
                        </div>
                      )}
                      {day.tips && (
                        <p className="text-[11px] text-[#73440A] bg-[#FBF1DE] rounded-lg px-3 py-1.5">
                          Tip: {day.tips}
                        </p>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </div>

          {/* Inclusions / Exclusions / Policy */}
          {(publicView.inclusions.length > 0 || publicView.exclusions.length > 0) && (
            <div className="kc-print-avoid-break grid grid-cols-1 md:grid-cols-2 gap-4">
              {publicView.inclusions.length > 0 && (
                <div className="rounded-2xl border border-[#14532D]/15 bg-white p-5 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#14532D] flex items-center gap-1.5">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    Inclusions
                  </h4>
                  <ul className="space-y-1.5 text-xs text-[#34403A]">
                    {publicView.inclusions.map((inc, i) => (
                      <li key={`${inc}-${i}`}>• {inc}</li>
                    ))}
                  </ul>
                </div>
              )}
              {publicView.exclusions.length > 0 && (
                <div className="rounded-2xl border border-[#8A1C1C]/15 bg-white p-5 space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#8A1C1C] flex items-center gap-1.5">
                    <XCircle className="h-4 w-4" aria-hidden="true" />
                    Exclusions
                  </h4>
                  <ul className="space-y-1.5 text-xs text-[#34403A]">
                    {publicView.exclusions.map((exc, i) => (
                      <li key={`${exc}-${i}`}>• {exc}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {publicView.cancellationPolicy && (
            <div className="kc-print-avoid-break rounded-2xl border border-[#151A17]/10 bg-white p-5">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#526058] mb-1">
                Cancellation Policy
              </h4>
              <p className="text-xs text-[#34403A] leading-relaxed whitespace-pre-line">
                {publicView.cancellationPolicy}
              </p>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
