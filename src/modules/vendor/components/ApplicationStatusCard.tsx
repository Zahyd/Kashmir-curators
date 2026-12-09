import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  getApplicationStatusMeta,
  getCategoryMeta,
} from '../constants/partnerCategories';

export interface PartnerApplicationRecord {
  id: string;
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  type: string;
  location?: string | null;
  gstin?: string | null;
  payoutUpiOrBank?: string | null;
  verificationStatus: string;
  remarks?: string | null;
  categoryDetails?: Record<string, string | number | boolean | null | undefined> | null;
  basePrice?: number | null;
}

interface ApplicationStatusCardProps {
  application: PartnerApplicationRecord;
  isRefreshing?: boolean;
  onRefreshStatus: () => void;
  onEditAndResubmit: () => void;
  onOpenConsole: () => void;
  onSignOut: () => void;
}

export function ApplicationStatusCard({
  application,
  isRefreshing = false,
  onRefreshStatus,
  onEditAndResubmit,
  onOpenConsole,
  onSignOut,
}: ApplicationStatusCardProps) {
  const statusMeta = getApplicationStatusMeta(application.verificationStatus, application.remarks);
  const categoryMeta = getCategoryMeta(application.type);
  const details = application.categoryDetails || {};

  const badgeColors =
    statusMeta.tone === 'pine'
      ? 'border-[#14362B]/30 bg-[#E6F1EC] text-[#14362B]'
      : statusMeta.tone === 'rose'
        ? 'border-rose-300 bg-rose-50 text-rose-900'
        : 'border-[#D97706]/40 bg-[#FEF7EC] text-[#78350F]';

  const StatusIcon =
    statusMeta.tone === 'pine'
      ? CheckCircle2
      : statusMeta.tone === 'rose'
        ? AlertTriangle
        : Clock;

  return (
    <section
      aria-labelledby="application-status-heading"
      data-testid="partner-application-status-card"
      className="rounded-2xl border border-[#E4DDD0] bg-white p-5 shadow-sm sm:p-8"
    >
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-[#EFEAE0] pb-5">
        <div>
          <span
            data-testid="partner-application-status-badge"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${badgeColors}`}
          >
            <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{statusMeta.label}</span>
          </span>
          <h1
            id="application-status-heading"
            className="mt-3 font-display text-2xl font-bold tracking-tight text-[#1A2420]"
          >
            {statusMeta.headline}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-[#4B5952]">
            {statusMeta.nextStep}
          </p>
        </div>
      </div>

      {/* Application Summary */}
      <div className="rounded-xl border border-[#E4DDD0] bg-[#FAF7F2] p-4 sm:p-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#9A5B0B]">
          Submitted partner details
        </h2>

        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[#4B5952]">Business name</dt>
            <dd className="font-semibold text-[#1A2420]">{application.companyName}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#4B5952]">Category</dt>
            <dd className="font-semibold text-[#1A2420]">
              {categoryMeta?.label || application.type}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[#4B5952]">Primary contact</dt>
            <dd className="font-semibold text-[#1A2420]">{application.contactPerson}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#4B5952]">Phone / WhatsApp</dt>
            <dd className="font-semibold text-[#1A2420]">{application.phone}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#4B5952]">Location</dt>
            <dd className="font-semibold text-[#1A2420]">{application.location || 'Srinagar'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[#4B5952]">Current server status</dt>
            <dd className="font-mono text-xs font-bold uppercase text-[#14362B]">
              {statusMeta.status}
            </dd>
          </div>

          {details.accommodationType && (
            <div>
              <dt className="text-xs text-[#4B5952]">Accommodation type</dt>
              <dd className="font-semibold text-[#1A2420]">{details.accommodationType}</dd>
            </div>
          )}
          {details.unitCount && (
            <div>
              <dt className="text-xs text-[#4B5952]">Rooms / units</dt>
              <dd className="font-semibold text-[#1A2420]">{details.unitCount}</dd>
            </div>
          )}
          {details.vehicleType && (
            <div>
              <dt className="text-xs text-[#4B5952]">Vehicle type</dt>
              <dd className="font-semibold text-[#1A2420]">{details.vehicleType}</dd>
            </div>
          )}
          {details.seatingCapacity && (
            <div>
              <dt className="text-xs text-[#4B5952]">Seating capacity</dt>
              <dd className="font-semibold text-[#1A2420]">{details.seatingCapacity} seats</dd>
            </div>
          )}
          {details.serviceOffered && (
            <div>
              <dt className="text-xs text-[#4B5952]">Service offered</dt>
              <dd className="font-semibold text-[#1A2420]">{details.serviceOffered}</dd>
            </div>
          )}
          {details.languages && (
            <div>
              <dt className="text-xs text-[#4B5952]">Languages</dt>
              <dd className="font-semibold text-[#1A2420]">{details.languages}</dd>
            </div>
          )}
          {details.sessionDuration && (
            <div>
              <dt className="text-xs text-[#4B5952]">Session duration</dt>
              <dd className="font-semibold text-[#1A2420]">{details.sessionDuration}</dd>
            </div>
          )}
        </dl>
      </div>

      {/* Actions */}
      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2.5">
          {statusMeta.canOpenPortal && (
            <Button
              type="button"
              onClick={onOpenConsole}
              className="min-h-[44px] rounded-xl bg-[#14362B] px-5 text-sm font-semibold text-white hover:bg-[#0F2920]"
            >
              <span>Open Partner Console</span>
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          )}

          {statusMeta.canResubmit && (
            <Button
              type="button"
              onClick={onEditAndResubmit}
              className="min-h-[44px] rounded-xl bg-[#14362B] px-5 text-sm font-semibold text-white hover:bg-[#0F2920]"
            >
              <span>Edit &amp; resubmit application</span>
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            disabled={isRefreshing}
            onClick={onRefreshStatus}
            className="min-h-[44px] rounded-xl border-[#C7BEB0] bg-white px-4 text-sm font-semibold text-[#1A2420] hover:bg-[#FAF7F2]"
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Check status</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#14362B] underline underline-offset-4 hover:text-[#9A5B0B]"
          >
            Back to traveler site
          </Link>
          <Button
            type="button"
            variant="ghost"
            onClick={onSignOut}
            className="min-h-[44px] rounded-xl px-3 text-sm font-semibold text-[#4B5952] hover:bg-[#F3EDE2] hover:text-[#1A2420]"
          >
            <LogOut className="mr-1.5 h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </Button>
        </div>
      </div>
    </section>
  );
}
