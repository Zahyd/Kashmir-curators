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

  const badgeClass =
    statusMeta.tone === 'pine'
      ? 'pt-badge pt-badge-ok'
      : statusMeta.tone === 'rose'
        ? 'pt-badge pt-badge-danger'
        : 'pt-badge pt-badge-warn';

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
      className="pt-vendor-card p-6 sm:p-8 lg:p-9"
    >
      <div className="mb-6 border-b border-[var(--pt-border)] pb-5">
        <span data-testid="partner-application-status-badge" className={badgeClass}>
          <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{statusMeta.label}</span>
        </span>
        <h1
          id="application-status-heading"
          className="mt-3 font-display text-2xl font-medium tracking-tight text-[var(--pt-ink)] sm:text-3xl"
        >
          {statusMeta.headline}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--pt-ink-muted)]">
          {statusMeta.nextStep}
        </p>
      </div>

      <div className="pt-subpanel">
        <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--pt-accent)]">
          Submitted partner details
        </h2>

        <dl className="mt-4 grid grid-cols-1 gap-x-6 gap-y-3.5 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-[var(--pt-ink-muted)]">Business name</dt>
            <dd className="font-semibold text-[var(--pt-ink)]">{application.companyName}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--pt-ink-muted)]">Category</dt>
            <dd className="font-semibold text-[var(--pt-ink)]">
              {categoryMeta?.label || application.type}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--pt-ink-muted)]">Primary contact</dt>
            <dd className="font-semibold text-[var(--pt-ink)]">{application.contactPerson}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--pt-ink-muted)]">Phone / WhatsApp</dt>
            <dd className="font-semibold text-[var(--pt-ink)]">{application.phone}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--pt-ink-muted)]">Location</dt>
            <dd className="font-semibold text-[var(--pt-ink)]">{application.location || 'Srinagar'}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--pt-ink-muted)]">Current server status</dt>
            <dd className="font-semibold uppercase text-[var(--pt-ok-ink)]">{statusMeta.status}</dd>
          </div>

          {details.accommodationType && (
            <div>
              <dt className="text-xs text-[var(--pt-ink-muted)]">Accommodation type</dt>
              <dd className="font-semibold text-[var(--pt-ink)]">{details.accommodationType}</dd>
            </div>
          )}
          {details.unitCount && (
            <div>
              <dt className="text-xs text-[var(--pt-ink-muted)]">Rooms / units</dt>
              <dd className="font-semibold text-[var(--pt-ink)]">{details.unitCount}</dd>
            </div>
          )}
          {details.vehicleType && (
            <div>
              <dt className="text-xs text-[var(--pt-ink-muted)]">Vehicle type</dt>
              <dd className="font-semibold text-[var(--pt-ink)]">{details.vehicleType}</dd>
            </div>
          )}
          {details.seatingCapacity && (
            <div>
              <dt className="text-xs text-[var(--pt-ink-muted)]">Seating capacity</dt>
              <dd className="font-semibold text-[var(--pt-ink)]">{details.seatingCapacity} seats</dd>
            </div>
          )}
          {details.serviceOffered && (
            <div>
              <dt className="text-xs text-[var(--pt-ink-muted)]">Service offered</dt>
              <dd className="font-semibold text-[var(--pt-ink)]">{details.serviceOffered}</dd>
            </div>
          )}
          {details.languages && (
            <div>
              <dt className="text-xs text-[var(--pt-ink-muted)]">Languages</dt>
              <dd className="font-semibold text-[var(--pt-ink)]">{details.languages}</dd>
            </div>
          )}
          {details.sessionDuration && (
            <div>
              <dt className="text-xs text-[var(--pt-ink-muted)]">Session duration</dt>
              <dd className="font-semibold text-[var(--pt-ink)]">{details.sessionDuration}</dd>
            </div>
          )}
        </dl>
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2.5">
          {statusMeta.canOpenPortal && (
            <Button type="button" onClick={onOpenConsole} className="pt-btn-primary rounded-full">
              <span>Open Partner Console</span>
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          )}

          {statusMeta.canResubmit && (
            <Button type="button" onClick={onEditAndResubmit} className="pt-btn-primary rounded-full">
              <span>Edit &amp; resubmit application</span>
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            disabled={isRefreshing}
            onClick={onRefreshStatus}
            className="pt-btn-secondary rounded-full"
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Check status</span>
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link to="/" className="pt-link">
            Back to traveler site
          </Link>
          <Button
            type="button"
            variant="ghost"
            onClick={onSignOut}
            className="min-h-[44px] rounded-full px-3 text-sm font-semibold text-[var(--pt-ink-muted)] hover:bg-[var(--pt-surface-soft)] hover:text-[var(--pt-ink)]"
          >
            <LogOut className="mr-1.5 h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </Button>
        </div>
      </div>
    </section>
  );
}
