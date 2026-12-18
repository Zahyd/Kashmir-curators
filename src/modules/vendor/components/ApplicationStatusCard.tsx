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
  description?: string | null;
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
      ? 'border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:border-emerald-400/30 dark:text-emerald-300'
      : statusMeta.tone === 'rose'
        ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200'
        : 'border-amber-500/40 bg-amber-500/15 text-amber-900 dark:text-amber-300';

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
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0c1218] sm:p-8"
    >
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-5 dark:border-white/10">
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
            className="mt-3 font-display text-2xl font-bold tracking-tight text-[#111439] dark:text-white"
          >
            {statusMeta.headline}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {statusMeta.nextStep}
          </p>
        </div>
      </div>

      {/* Application Summary */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.03] sm:p-5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
          Submitted partner details
        </h2>

        <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Business name</dt>
            <dd className="font-semibold text-[#111439] dark:text-white">{application.companyName}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Category</dt>
            <dd className="font-semibold text-[#111439] dark:text-white">
              {categoryMeta?.label || application.type}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Primary contact</dt>
            <dd className="font-semibold text-[#111439] dark:text-white">{application.contactPerson}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Phone / WhatsApp</dt>
            <dd className="font-semibold text-[#111439] dark:text-white">{application.phone}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Location</dt>
            <dd className="font-semibold text-[#111439] dark:text-white">{application.location || 'Srinagar'}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500 dark:text-slate-400">Current server status</dt>
            <dd className="font-mono text-xs font-bold uppercase text-emerald-700 dark:text-emerald-400">
              {statusMeta.status}
            </dd>
          </div>

          {details.accommodationType && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Accommodation type</dt>
              <dd className="font-semibold text-[#111439] dark:text-white">{details.accommodationType}</dd>
            </div>
          )}
          {details.unitCount && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Rooms / units</dt>
              <dd className="font-semibold text-[#111439] dark:text-white">{details.unitCount}</dd>
            </div>
          )}
          {details.vehicleType && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Vehicle type</dt>
              <dd className="font-semibold text-[#111439] dark:text-white">{details.vehicleType}</dd>
            </div>
          )}
          {details.seatingCapacity && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Seating capacity</dt>
              <dd className="font-semibold text-[#111439] dark:text-white">{details.seatingCapacity} seats</dd>
            </div>
          )}
          {details.serviceOffered && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Service offered</dt>
              <dd className="font-semibold text-[#111439] dark:text-white">{details.serviceOffered}</dd>
            </div>
          )}
          {details.languages && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Languages</dt>
              <dd className="font-semibold text-[#111439] dark:text-white">{details.languages}</dd>
            </div>
          )}
          {details.sessionDuration && (
            <div>
              <dt className="text-xs text-slate-500 dark:text-slate-400">Session duration</dt>
              <dd className="font-semibold text-[#111439] dark:text-white">{details.sessionDuration}</dd>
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
              className="min-h-[44px] rounded-xl bg-amber-500 px-5 text-sm font-bold text-slate-950 hover:bg-amber-400"
            >
              <span>Open Partner Console</span>
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          )}

          {statusMeta.canResubmit && (
            <Button
              type="button"
              onClick={onEditAndResubmit}
              className="min-h-[44px] rounded-xl bg-amber-500 px-5 text-sm font-bold text-slate-950 hover:bg-amber-400"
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
            className="min-h-[44px] rounded-xl border-slate-300 bg-white px-4 text-sm font-semibold text-[#111439] hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:hover:bg-white/[0.08]"
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Check status</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center text-sm font-semibold text-[#111439] underline underline-offset-4 hover:text-amber-700 dark:text-amber-300 dark:hover:text-amber-200"
          >
            Back to traveler site
          </Link>
          <Button
            type="button"
            variant="ghost"
            onClick={onSignOut}
            className="min-h-[44px] rounded-xl px-3 text-sm font-semibold text-slate-600 hover:bg-slate-100 hover:text-[#111439] dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
          >
            <LogOut className="mr-1.5 h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </Button>
        </div>
      </div>
    </section>
  );
}
