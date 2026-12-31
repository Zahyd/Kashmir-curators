import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Download, FileText, Loader2, Search, ShoppingBag, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { commerceApi, type InvoiceRecord } from '@/lib/commerceApi';
import { formatInr, formatIstTimestamp } from '../journeyEngine';
import type { CustomerBooking, TravelerLedgerResponse } from '../types';
import { DashboardSkeletonCards, QueryErrorState } from './QueryStateBanner';

interface PaymentsInvoicesDeskProps {
  bookings: CustomerBooking[];
  ledger?: TravelerLedgerResponse | null;
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  isUnauthorized: boolean;
  onRetry: () => void;
  onViewInvoice: (booking: CustomerBooking) => void;
}

export const PaymentsInvoicesDesk: React.FC<PaymentsInvoicesDeskProps> = ({
  bookings,
  ledger,
  loading,
  error,
  isOffline,
  isUnauthorized,
  onRetry,
  onViewInvoice,
}) => {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [gstInvoices, setGstInvoices] = useState<InvoiceRecord[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(true);
  const [issuingFor, setIssuingFor] = useState<string | null>(null);
  const [viewingInvoiceId, setViewingInvoiceId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    commerceApi
      .listMyInvoices()
      .then((rows) => {
        if (active) setGstInvoices(Array.isArray(rows) ? rows : []);
      })
      .catch(() => {
        if (active) setGstInvoices([]);
      })
      .finally(() => {
        if (active) setLoadingInvoices(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleOpenInvoiceHtml = async (invoice: InvoiceRecord) => {
    setViewingInvoiceId(invoice.id);
    try {
      const html = await commerceApi.fetchInvoiceHtml(invoice.id, false);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${invoice.invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, '_')}.html`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`Downloaded ${invoice.invoiceNumber}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load invoice.');
    } finally {
      setViewingInvoiceId(null);
    }
  };

  const handleRequestGstInvoice = async (bookingId: string) => {
    setIssuingFor(bookingId);
    try {
      const inv = await commerceApi.issueBookingInvoice(bookingId);
      setGstInvoices((prev) => [inv, ...prev.filter((r) => r.id !== inv.id)]);
      toast.success(`GST invoice ${inv.invoiceNumber} ready.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not issue GST invoice.');
    } finally {
      setIssuingFor(null);
    }
  };

  const items = ledger?.items || [];
  const filtered = items.filter((item) => {
    const matchesStatus = !statusFilter || item.status === statusFilter;
    const matchesQuery = `${item.bookingId} ${item.itemName}`.toLowerCase().includes(query.trim().toLowerCase());
    return matchesStatus && matchesQuery;
  });

  const summary = ledger?.summary;

  return (
    <div className="space-y-5 text-left">
      <section className="tos-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
              Payments & Financial Ledger
            </h2>
            <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
              Server-verified booking values, gateway payments, refunds, and outstanding balances.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
            <Link to="/cart" className="tos-btn-primary text-xs min-h-[38px] px-4">
              <ShoppingBag className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Trip Cart</span>
            </Link>
            <Link to="/profile?tab=quotes" className="tos-btn-secondary text-xs">
              Review quotes
            </Link>
          </div>
        </div>

        {summary && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t" style={{ borderColor: 'var(--tos-border)' }}>
            <div className="tos-card-soft p-3.5">
              <span className="text-xs block" style={{ color: 'var(--tos-ink-muted)' }}>Total booked</span>
              <span className="tos-display tos-num text-xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
                {formatInr(summary.totalBookedInr)}
              </span>
            </div>
            <div className="tos-card-soft p-3.5">
              <span className="text-xs block" style={{ color: 'var(--tos-ink-muted)' }}>Verified paid</span>
              <span className="tos-display tos-num text-xl font-semibold" style={{ color: 'var(--tos-ok-ink)' }}>
                {formatInr(summary.totalVerifiedPaidInr)}
              </span>
            </div>
            <div className="tos-card-soft p-3.5">
              <span className="text-xs block" style={{ color: 'var(--tos-ink-muted)' }}>Balance due</span>
              <span className="tos-display tos-num text-xl font-semibold" style={{ color: summary.totalOutstandingInr > 0 ? 'var(--tos-warn-ink)' : 'var(--tos-ink)' }}>
                {formatInr(summary.totalOutstandingInr)}
              </span>
            </div>
            <div className="tos-card-soft p-3.5">
              <span className="text-xs flex items-center gap-1" style={{ color: 'var(--tos-ink-muted)' }}>
                <Wallet className="w-3.5 h-3.5" aria-hidden="true" /> Refunded / Wallet
              </span>
              <span className="tos-display tos-num text-xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
                {formatInr(summary.totalRefundedInr)}
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-3 pt-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search
              className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--tos-ink-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Find a booking"
              placeholder="Search by trip or reference"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="tos-input pl-10"
            />
          </div>
          <select
            aria-label="Booking status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="tos-input w-auto min-w-[160px]"
          >
            <option value="">All statuses</option>
            {[...new Set(items.map((b) => b.status))].map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
      </section>

      {loading ? (
        <DashboardSkeletonCards count={3} />
      ) : error ? (
        <QueryErrorState
          title="Could not load payment ledger"
          message={error}
          isOffline={isOffline}
          isUnauthorized={isUnauthorized}
          onRetry={onRetry}
        />
      ) : filtered.length === 0 ? (
        <div className="tos-card p-10 text-center space-y-2">
          <CreditCard className="w-9 h-9 mx-auto" style={{ color: 'var(--tos-ink-muted)' }} aria-hidden="true" />
          <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
            No matching ledger records
          </p>
          <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
            Verified gateway transactions and booking summaries appear here once created.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filtered.map((item) => {
            const bookingObj = bookings.find((b) => b.id === item.bookingId);
            return (
              <article key={item.bookingId} className="tos-card p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`tos-pill ${
                          item.paymentUnderReview
                            ? 'tos-pill-warn'
                            : item.status === 'confirmed'
                              ? 'tos-pill-ok'
                              : ['cancelled', 'refunded'].includes(item.status)
                                ? 'tos-pill-err'
                                : 'tos-pill-neutral'
                        }`}
                      >
                        {item.paymentUnderReview ? 'Payment under review' : item.status}
                      </span>
                      <span className="text-xs font-mono" style={{ color: 'var(--tos-ink-muted)' }}>
                        {item.bookingId}
                      </span>
                    </div>
                    <h3 className="tos-display text-lg font-semibold" style={{ color: 'var(--tos-ink)' }}>
                      {item.itemName}
                    </h3>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs tos-num" style={{ color: 'var(--tos-ink-soft)' }}>
                      <span>Booking amount: <strong>{formatInr(item.totalAmountInr)}</strong></span>
                      {item.verifiedPaidInr > 0 && <span>Received: <strong>{formatInr(item.verifiedPaidInr)}</strong></span>}
                      {item.refundedInr > 0 && <span>Refunded: <strong>{formatInr(item.refundedInr)}</strong></span>}
                      {item.balanceDueInr > 0 && (
                        <span style={{ color: 'var(--tos-warn-ink)' }}>
                          Due: <strong>{formatInr(item.balanceDueInr)}</strong>
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {item.inquiryId && (
                      <Link
                        reloadDocument
                        to={`/itinerary/${encodeURIComponent(item.inquiryId)}`}
                        className="tos-btn-secondary text-xs min-h-[38px] px-4"
                      >
                        View status
                      </Link>
                    )}
                    {bookingObj && (
                      <button
                        type="button"
                        onClick={() => onViewInvoice(bookingObj)}
                        className="tos-btn-primary text-xs min-h-[38px] px-4"
                      >
                        <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Booking summary</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={issuingFor === item.bookingId}
                      onClick={() => void handleRequestGstInvoice(item.bookingId)}
                      className="tos-btn-secondary text-xs min-h-[38px] px-3.5"
                    >
                      {issuingFor === item.bookingId ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>GST Invoice</span>
                    </button>
                  </div>
                </div>

                {item.transactions.length > 0 && (
                  <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--tos-border)' }}>
                    <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--tos-ink-muted)' }}>
                      Verified transactions
                    </p>
                    <ul className="space-y-1.5">
                      {item.transactions.map((tx) => (
                        <li key={tx.id} className="tos-card-soft px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="font-semibold" style={{ color: 'var(--tos-ink)' }}>
                              {tx.description || tx.type}
                            </span>
                            <span className="block font-mono text-[11px]" style={{ color: 'var(--tos-ink-muted)' }}>
                              {tx.paymentId} · {formatIstTimestamp(tx.createdAt)} IST
                            </span>
                          </div>
                          <span
                            className="font-semibold tos-num"
                            style={{ color: tx.type === 'CREDIT' ? 'var(--tos-ok-ink)' : 'var(--tos-err-ink)' }}
                          >
                            {tx.type === 'CREDIT' ? '+' : '-'}{formatInr(tx.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Issued GST Tax Invoices & Credit Notes */}
      <section className="tos-card p-5 sm:p-6 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="tos-display text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
            <FileText className="w-4 h-4" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
            <span>GST Tax Invoices &amp; Credit Notes</span>
          </h3>
          <span className="text-xs tos-num" style={{ color: 'var(--tos-ink-muted)' }}>
            {gstInvoices.length} issued
          </span>
        </div>
        {loadingInvoices ? (
          <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>Loading issued invoices…</p>
        ) : gstInvoices.length === 0 ? (
          <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
            No GST tax invoices issued yet. Select “GST Invoice” on any booking above to generate an official FY-sequential invoice.
          </p>
        ) : (
          <ul className="space-y-2">
            {gstInvoices.map((inv) => (
              <li
                key={inv.id}
                className="tos-card-soft px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-mono font-semibold" style={{ color: 'var(--tos-ink)' }}>
                    {inv.invoiceNumber} · {inv.kind === 'CREDIT_NOTE' ? 'Credit Note' : 'Tax Invoice'}
                  </p>
                  <p style={{ color: 'var(--tos-ink-muted)' }}>
                    SAC {inv.sacCode} · {formatIstTimestamp(inv.issuedAt)} IST · {inv.status}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-semibold tos-num" style={{ color: 'var(--tos-ink)' }}>
                    {formatInr(Number(inv.grandTotalInr))}
                  </span>
                  <button
                    type="button"
                    disabled={viewingInvoiceId === inv.id}
                    onClick={() => void handleOpenInvoiceHtml(inv)}
                    className="tos-btn-secondary text-xs min-h-[34px] px-3"
                  >
                    {viewingInvoiceId === inv.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    )}
                    <span>Download</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <p className="text-xs px-1" style={{ color: 'var(--tos-ink-muted)' }}>
        Open an accepted proposal to review the amount due and pay via the configured payment gateway.
      </p>
    </div>
  );
};
