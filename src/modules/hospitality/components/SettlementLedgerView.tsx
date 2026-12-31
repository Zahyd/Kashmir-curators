import React, { useState, useEffect, useCallback, useRef } from 'react';
import { downloadCsvFile } from '@/lib/csvUtils';
import {
  Receipt,
  Building2,
  CheckCircle2,
  Clock,
  ArrowDownToLine,
  IndianRupee,
  TrendingUp,
  RefreshCw,
  ShieldCheck,
  Award,
  Plus,
  Trash2,
  Pencil,
  Landmark,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityFinance } from '@/lib/rbac';
import {
  ExplicitPropertyNotice,
  MaskedBankValue,
  SectionErrorBanner,
  SectionFreshness,
} from './shared/OperationalPrimitives';
import { PropertySwitcher } from './shared/PropertySwitcher';
import { HospitalityPayoutModal } from './HospitalityPayoutModal';
import { FinancialBreakdownBar } from '@/modules/finance/FinancialBreakdownBar';
import { formatInr } from '../utils/hospitalityFormatters';
import { formatIstDate, getIstTodayIso } from '../utils/istDate';
import type { HotelRecord, SettlementLedgerResponse, SettlementRecord } from '../types/hospitality';

interface SettlementLedgerViewProps {
  selectedHotelId?: string;
  hotels?: HotelRecord[];
  onSelectHotel?: (hotelId: string) => void;
  activeRole?: string | null;
  refreshSignal?: number;
}

const emptySettlementForm = {
  hotelId: '',
  amount: '',
  commissionDues: '',
  netPaid: '',
  status: 'PENDING',
  transactionRef: '',
  bankAccountName: '',
  bankAccountNumber: '',
  ifscCode: '',
  notes: '',
};

export const SettlementLedgerView: React.FC<SettlementLedgerViewProps> = ({
  selectedHotelId = 'ALL',
  hotels = [],
  onSelectHotel,
  activeRole,
  refreshSignal = 0,
}) => {
  const canManageFinance = canManageHospitalityFinance(activeRole);
  const [data, setData] = useState<SettlementLedgerResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const [payoutModalOpen, setPayoutModalOpen] = useState(false);
  const [settlementModalOpen, setSettlementModalOpen] = useState(false);
  const [editingSettlement, setEditingSettlement] = useState<SettlementRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SettlementRecord | null>(null);
  const [form, setForm] = useState(emptySettlementForm);

  const hotelNameMap = new Map(hotels.map((h) => [h.id, h.name]));

  const fetchLedger = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++reqSeqRef.current;

    setIsLoading(true);
    setError(null);
    try {
      const json = await hospitalityApi.getSettlementLedger(selectedHotelId || 'ALL', controller.signal);
      if (seq !== reqSeqRef.current) return;
      setData(json);
      setSyncedAt(new Date().toISOString());
    } catch (err: unknown) {
      if ((err as { name?: string })?.name === 'AbortError' || seq !== reqSeqRef.current) return;
      setError(err instanceof Error ? err.message : 'Failed to load settlement ledger.');
    } finally {
      if (seq === reqSeqRef.current) setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    fetchLedger();
    return () => abortRef.current?.abort();
  }, [fetchLedger, refreshSignal]);

  const handleDownloadCSV = () => {
    if (!data || data.reservations.length === 0) {
      toast.error('No reservation records to export');
      return;
    }
    const headers = ['Booking Ref', 'Guest Name', 'Check In', 'Check Out', 'Room Type', 'Gross Amount', 'Net Payable', 'Status', 'Payment Status'];
    const rows = data.reservations.map((r) => [
      r.bookingRef,
      r.guestName,
      String(r.checkIn).split('T')[0],
      String(r.checkOut).split('T')[0],
      r.roomType,
      r.grossAmount,
      r.netPayable,
      r.status,
      r.paymentStatus,
    ]);
    downloadCsvFile(`Kashmir_Curators_Settlement_Ledger_${getIstTodayIso()}.csv`, headers, rows);
    toast.success('Settlement ledger exported to CSV.');
  };

  const openCreateSettlement = () => {
    // Strictly never preselect hotels[0] when "All Properties" is active!
    const scopedHotelId = selectedHotelId && selectedHotelId !== 'ALL' ? selectedHotelId : '';
    const hotel = scopedHotelId ? hotels.find((h) => h.id === scopedHotelId) : undefined;
    setEditingSettlement(null);
    setForm({
      ...emptySettlementForm,
      hotelId: scopedHotelId,
      commissionDues: '0',
      bankAccountName: hotel?.bankAccountName || '',
      bankAccountNumber: hotel?.bankAccountNumber || '',
      ifscCode: hotel?.bankIfsc || '',
    });
    setSettlementModalOpen(true);
  };

  const openEditSettlement = (rec: SettlementRecord) => {
    setEditingSettlement(rec);
    setForm({
      hotelId: rec.hotelId,
      amount: String(rec.amount ?? ''),
      commissionDues: String(rec.commissionDues ?? '0'),
      netPaid: String(rec.netPaid ?? ''),
      status: rec.status || 'PENDING',
      transactionRef: rec.transactionRef || '',
      bankAccountName: rec.bankAccountName || '',
      bankAccountNumber: rec.bankAccountNumber || '',
      ifscCode: rec.ifscCode || '',
      notes: rec.notes || '',
    });
    setSettlementModalOpen(true);
  };

  const handleSaveSettlement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageFinance) return;
    if (!form.hotelId || !form.amount) {
      toast.error('Please explicitly select a property and enter gross settlement amount.');
      return;
    }

    const gross = Number(form.amount) || 0;
    const comm = Number(form.commissionDues) || 0;
    const net = form.netPaid.trim() !== '' ? Number(form.netPaid) : Math.max(0, gross - comm);

    setSubmitting(true);
    try {
      const payload = {
        hotelId: form.hotelId,
        amount: gross,
        commissionDues: comm,
        netPaid: net,
        status: form.status,
        transactionRef: form.transactionRef.trim() || undefined,
        bankAccountName: form.bankAccountName.trim() || undefined,
        bankAccountNumber: form.bankAccountNumber.trim() || undefined,
        ifscCode: form.ifscCode.trim().toUpperCase() || undefined,
        notes: form.notes.trim() || undefined,
      };
      if (editingSettlement) {
        await hospitalityApi.updateSettlement(editingSettlement.id, payload);
        toast.success('Settlement voucher updated.');
      } else {
        await hospitalityApi.createSettlement(payload);
        toast.success('Settlement voucher created.');
      }
      setSettlementModalOpen(false);
      await fetchLedger();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to save settlement voucher.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkCompleted = async (rec: SettlementRecord) => {
    if (!canManageFinance) return;
    setSubmitting(true);
    try {
      await hospitalityApi.updateSettlement(rec.id, { status: 'COMPLETED' });
      toast.success(`Marked ${rec.transactionRef || rec.id.slice(0, 8)} as COMPLETED.`);
      await fetchLedger();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to update settlement status.');
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDeleteSettlement = async () => {
    if (!deleteTarget || !canManageFinance) return;
    setSubmitting(true);
    try {
      await hospitalityApi.deleteSettlement(deleteTarget.id);
      toast.success('Settlement record deleted.');
      setDeleteTarget(null);
      await fetchLedger();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Failed to delete settlement record.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeHotel =
    (selectedHotelId && selectedHotelId !== 'ALL' ? hotels.find((h) => h.id === selectedHotelId) : null) || null;
  const bankDetails =
    data?.hotelBankDetails ||
    (activeHotel
      ? {
          hotelId: activeHotel.id,
          hotelName: activeHotel.name,
          bankName: activeHotel.bankName,
          bankAccountName: activeHotel.bankAccountName,
          bankAccountNumber: activeHotel.bankAccountNumber,
          bankIfsc: activeHotel.bankIfsc,
          paymentTerms: activeHotel.paymentTerms,
          commissionStructure: activeHotel.commissionStructure,
        }
      : null);

  return (
    <div className="space-y-5">
      {error && (
        <SectionErrorBanner message={error} onRetry={fetchLedger} preservedData={Boolean(data)} />
      )}

      {/* Header */}
      <div className="hosp-panel p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="ws-display font-semibold text-lg sm:text-xl text-[var(--ws-ink)] flex items-center gap-2">
            <Receipt className="w-5 h-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            <span>Settlement Ledger &amp; Supplier Bank Dues</span>
          </h2>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <p className="text-xs text-[var(--ws-ink-muted)]">
              Finance-only reconciliation — banking credentials masked by default.
            </p>
            <SectionFreshness syncedAt={syncedAt} isSyncing={isLoading} />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hotels.length > 0 && onSelectHotel && (
            <PropertySwitcher
              hotels={hotels}
              value={selectedHotelId || 'ALL'}
              onChange={onSelectHotel}
              allowAll
              allLabel="All Properties"
              className="w-48"
            />
          )}

          <Button variant="outline" size="sm" onClick={fetchLedger} disabled={isLoading} className="rounded-xl gap-1.5 text-xs h-9">
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>

          {canManageFinance && hotels.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => setPayoutModalOpen(true)} className="rounded-xl gap-1.5 text-xs h-9">
              <Building2 className="w-3.5 h-3.5 text-[var(--ws-gold-ink)]" />
              <span>Configure Bank Account</span>
            </Button>
          )}

          {canManageFinance && hotels.length > 0 && (
            <Button size="sm" onClick={openCreateSettlement} className="rounded-xl gap-1.5 text-xs h-9 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] font-semibold">
              <Plus className="w-3.5 h-3.5" />
              <span>Record Payout</span>
            </Button>
          )}

          <Button size="sm" onClick={handleDownloadCSV} className="rounded-xl gap-1.5 text-xs h-9 font-semibold bg-[var(--ws-gold)] hover:opacity-90 text-[#0B4137]">
            <ArrowDownToLine className="w-3.5 h-3.5" />
            <span>Export Ledger CSV</span>
          </Button>
        </div>
      </div>

      {/* Financial Separation Summary (collected funds vs recognized revenue kept distinct!) */}
      <FinancialBreakdownBar
        collectedPaymentsInr={null}
        pendingSettlementsInr={data?.summary?.outstandingDues ?? null}
        supplierLiabilitiesInr={data?.summary?.totalHotelDues ?? null}
        recognizedRevenueInr={null}
        loading={isLoading}
      />

      {/* Reconciliation KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="hosp-kpi p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)] flex items-center justify-between">
            <span>Gross Booking Value</span>
            <TrendingUp className="w-4 h-4 text-[var(--ws-ok-ink)]" />
          </span>
          <p className="ws-display text-2xl font-semibold text-[var(--ws-ink)] ws-num">
            {formatInr(data?.summary?.totalGrossRevenue)}
          </p>
          <p className="text-[11px] text-[var(--ws-ink-muted)]">Total confirmed/completed booking volume</p>
        </div>

        <div className="hosp-kpi p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)] flex items-center justify-between">
            <span>Commission / Margins</span>
            <Award className="w-4 h-4 text-[var(--ws-gold-ink)]" />
          </span>
          <p className="ws-display text-2xl font-semibold text-[var(--ws-gold-ink)] ws-num">
            {formatInr(data?.summary?.totalCommissions)}
          </p>
          <p className="text-[11px] text-[var(--ws-ink-muted)]">Gross minus hotel dues (not audited revenue)</p>
        </div>

        <div className="hosp-kpi p-4 space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)] flex items-center justify-between">
            <span>Settled Bank Transfers</span>
            <CheckCircle2 className="w-4 h-4 text-[var(--ws-ok-ink)]" />
          </span>
          <p className="ws-display text-2xl font-semibold text-[var(--ws-ok-ink)] ws-num">
            {formatInr(data?.summary?.totalSettled)}
          </p>
          <p className="text-[11px] text-[var(--ws-ink-muted)]">Cleared NEFT / RTGS tranches</p>
        </div>

        <div className="hosp-kpi p-4 space-y-1 border-[var(--ws-gold)]/40 bg-[var(--ws-gold-soft)]/50">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ws-gold-ink)] flex items-center justify-between">
            <span>Outstanding Hotel Dues</span>
            <Clock className="w-4 h-4 text-[var(--ws-gold-ink)]" />
          </span>
          <p className="ws-display text-2xl font-semibold text-[var(--ws-gold-ink)] ws-num">
            {formatInr(data?.summary?.outstandingDues)}
          </p>
          <p className="text-[11px] text-[var(--ws-gold-ink)] font-medium">
            Next cycle: {data?.summary?.nextSettlementDate || 'Weekly Cycle'}
          </p>
        </div>
      </div>

      {/* Masked Confidential Bank Coordinates */}
      {bankDetails && (
        <div className="hosp-panel p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h3 className="font-semibold text-sm text-[var(--ws-ink)] flex items-center gap-2">
              <Landmark className="w-4 h-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
              <span>Beneficiary Bank Coordinates — {bankDetails.hotelName || activeHotel?.name || 'Property'}</span>
            </h3>
            {bankDetails.paymentTerms && (
              <Badge variant="outline" className="text-[11px]">{bankDetails.paymentTerms}</Badge>
            )}
          </div>
          <div className="grid sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-[var(--ws-surface-soft)] p-3">
              <p className="text-[var(--ws-ink-muted)]">Account Holder</p>
              <p className="font-semibold mt-0.5">{bankDetails.bankAccountName || 'Not Configured'}</p>
            </div>
            <div className="rounded-xl bg-[var(--ws-surface-soft)] p-3">
              <p className="text-[var(--ws-ink-muted)]">Bank Name</p>
              <p className="font-semibold mt-0.5">{bankDetails.bankName || 'Not Configured'}</p>
            </div>
            <div className="rounded-xl bg-[var(--ws-surface-soft)] p-3">
              <p className="text-[var(--ws-ink-muted)]">Account Number (Masked)</p>
              <div className="mt-0.5">
                <MaskedBankValue value={bankDetails.bankAccountNumber} label="bank account number" className="font-semibold" />
              </div>
            </div>
            <div className="rounded-xl bg-[var(--ws-surface-soft)] p-3">
              <p className="text-[var(--ws-ink-muted)]">IFSC Code (Masked)</p>
              <div className="mt-0.5">
                <MaskedBankValue value={bankDetails.bankIfsc} label="IFSC code" className="font-semibold" />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Settlement Disbursements Table */}
      <Card className="hosp-panel overflow-hidden">
        <div className="p-4 border-b border-[var(--ws-border)] flex items-center justify-between">
          <h3 className="font-semibold text-sm text-[var(--ws-ink)] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            <span>Partner Settlement Vouchers &amp; NEFT Transfers ({data?.settlements?.length ?? 0})</span>
          </h3>
        </div>

        <div className="overflow-x-auto hosp-scroll-thin">
          <table className="w-full text-xs text-left hosp-table">
            <thead>
              <tr>
                <th className="p-3.5">Payout Date</th>
                <th className="p-3.5">Property</th>
                <th className="p-3.5">Transaction Ref (UTR)</th>
                <th className="p-3.5">Gross / Comm</th>
                <th className="p-3.5">Net Disbursed</th>
                <th className="p-3.5">Status</th>
                {canManageFinance && <th className="p-3.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ws-border)]">
              {isLoading && !data ? (
                <tr>
                  <td colSpan={canManageFinance ? 7 : 6} className="p-8 text-center text-[var(--ws-ink-muted)]">
                    Syncing settlement ledger…
                  </td>
                </tr>
              ) : !data || data.settlements.length === 0 ? (
                <tr>
                  <td colSpan={canManageFinance ? 7 : 6} className="p-8 text-center text-[var(--ws-ink-muted)]">
                    No settlement vouchers recorded for this scope yet.
                  </td>
                </tr>
              ) : (
                data.settlements.map((s) => (
                  <tr key={s.id}>
                    <td className="p-3.5 text-[var(--ws-ink)] font-medium ws-num">{formatIstDate(s.payoutDate)}</td>
                    <td className="p-3.5 text-[var(--ws-ink-muted)]">{s.hotel?.name || hotelNameMap.get(s.hotelId) || 'Partner Property'}</td>
                    <td className="p-3.5 font-mono font-semibold text-[var(--ws-ink)]">{s.transactionRef || 'Pending UTR'}</td>
                    <td className="p-3.5 font-mono text-[var(--ws-ink-muted)] ws-num">
                      {formatInr(s.amount)} (-{formatInr(s.commissionDues)})
                    </td>
                    <td className="p-3.5 font-mono font-bold text-[var(--ws-ok-ink)] ws-num">{formatInr(s.netPaid)}</td>
                    <td className="p-3.5">
                      <Badge className={`text-[10px] font-semibold ${s.status === 'COMPLETED' ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]' : 'bg-[var(--ws-gold)] text-[#0B4137]'}`}>
                        {s.status}
                      </Badge>
                    </td>
                    {canManageFinance && (
                      <td className="p-3.5 text-right space-x-1 whitespace-nowrap">
                        {s.status !== 'COMPLETED' && (
                          <Button size="sm" variant="outline" disabled={submitting} onClick={() => handleMarkCompleted(s)} className="h-7 px-2 text-[11px] rounded-lg">
                            Mark Completed
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" onClick={() => openEditSettlement(s)} className="h-7 w-7 p-0" title="Edit Settlement">
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(s)} className="h-7 w-7 p-0 text-destructive hover:bg-destructive/10" title="Delete Settlement">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Reservation Financial Audit Table */}
      <Card className="hosp-panel overflow-hidden">
        <div className="p-4 border-b border-[var(--ws-border)] flex items-center justify-between">
          <h3 className="font-semibold text-sm text-[var(--ws-ink)] flex items-center gap-2">
            <IndianRupee className="w-4 h-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
            <span>Reservation Financial &amp; Wholesale Margin Breakdown</span>
          </h3>
        </div>
        <div className="overflow-x-auto hosp-scroll-thin">
          <table className="w-full text-xs text-left hosp-table">
            <thead>
              <tr>
                <th className="p-3.5">Voucher Ref</th>
                <th className="p-3.5">Guest Name</th>
                <th className="p-3.5">Dates (IST)</th>
                <th className="p-3.5">Category</th>
                <th className="p-3.5">Gross Billed</th>
                <th className="p-3.5">Net Hotel Payable</th>
                <th className="p-3.5">Booking Status</th>
                <th className="p-3.5">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--ws-border)]">
              {isLoading && !data ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-[var(--ws-ink-muted)]">Computing ledger…</td>
                </tr>
              ) : !data || data.reservations.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-[var(--ws-ink-muted)]">No financial reservation records found.</td>
                </tr>
              ) : (
                data.reservations.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3.5 font-mono font-semibold text-[var(--ws-ink)]">{r.bookingRef}</td>
                    <td className="p-3.5 font-medium text-[var(--ws-ink)]">{r.guestName}</td>
                    <td className="p-3.5 text-[var(--ws-ink-muted)] text-[11px] ws-num">
                      {formatIstDate(r.checkIn, { day: '2-digit', month: 'short' })} — {formatIstDate(r.checkOut, { day: '2-digit', month: 'short' })}
                    </td>
                    <td className="p-3.5 max-w-[140px] truncate">{r.roomType}</td>
                    <td className="p-3.5 font-mono font-semibold ws-num">{formatInr(r.grossAmount)}</td>
                    <td className="p-3.5 font-mono font-bold text-[var(--ws-ok-ink)] ws-num">{formatInr(r.netPayable)}</td>
                    <td className="p-3.5"><Badge variant="outline" className="text-[10px]">{r.status}</Badge></td>
                    <td className="p-3.5">
                      <Badge className={`text-[10px] font-semibold ${r.paymentStatus === 'Paid' ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]' : 'bg-[var(--ws-gold)] text-[#0B4137]'}`}>
                        {r.paymentStatus}
                      </Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Bank Settings Modal */}
      <HospitalityPayoutModal
        isOpen={payoutModalOpen}
        onClose={() => setPayoutModalOpen(false)}
        selectedHotelId={selectedHotelId}
        hotels={hotels}
        initialBank={bankDetails}
        onSaved={fetchLedger}
      />

      {/* Create / Edit Settlement Modal */}
      {canManageFinance && (
        <Dialog open={settlementModalOpen} onOpenChange={setSettlementModalOpen}>
          <DialogContent className="sm:max-w-lg rounded-2xl">
            <DialogHeader>
              <DialogTitle>{editingSettlement ? 'Edit Settlement Voucher' : 'Record Supplier Bank Payout'}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSaveSettlement} className="space-y-3 text-xs">
              {!form.hotelId && !editingSettlement && (
                <ExplicitPropertyNotice context="before recording a supplier payout" />
              )}
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Partner Property *</Label>
                <PropertySwitcher
                  hotels={hotels}
                  value={form.hotelId}
                  onChange={(val) => {
                    const matched = hotels.find((h) => h.id === val);
                    setForm((f) => ({
                      ...f,
                      hotelId: val,
                      bankAccountName: matched?.bankAccountName || '',
                      bankAccountNumber: matched?.bankAccountNumber || '',
                      ifscCode: matched?.bankIfsc || '',
                    }));
                  }}
                  allowAll={false}
                  placeholder="Select hotel…"
                  className="w-full"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Gross Amount *</Label>
                  <Input required type="number" min={0} value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="h-9 rounded-xl font-mono" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Commission Dues</Label>
                  <Input type="number" min={0} value={form.commissionDues} onChange={(e) => setForm((f) => ({ ...f, commissionDues: e.target.value }))} className="h-9 rounded-xl font-mono" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Net Disbursed</Label>
                  <Input type="number" min={0} value={form.netPaid} onChange={(e) => setForm((f) => ({ ...f, netPaid: e.target.value }))} placeholder="Auto" className="h-9 rounded-xl font-mono" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Status</Label>
                  <select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))} className="w-full h-9 rounded-xl border border-input bg-background px-2 text-xs">
                    <option value="PENDING">PENDING</option>
                    <option value="COMPLETED">COMPLETED</option>
                    <option value="REJECTED">REJECTED</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">UTR / Transaction Ref</Label>
                  <Input value={form.transactionRef} onChange={(e) => setForm((f) => ({ ...f, transactionRef: e.target.value }))} placeholder="e.g. NEFT-UTR-..." className="h-9 rounded-xl font-mono" />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Account Holder</Label>
                  <Input value={form.bankAccountName} onChange={(e) => setForm((f) => ({ ...f, bankAccountName: e.target.value }))} className="h-9 rounded-xl" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Account Number</Label>
                  <Input value={form.bankAccountNumber} onChange={(e) => setForm((f) => ({ ...f, bankAccountNumber: e.target.value }))} className="h-9 rounded-xl font-mono" />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">IFSC Code</Label>
                  <Input value={form.ifscCode} onChange={(e) => setForm((f) => ({ ...f, ifscCode: e.target.value.toUpperCase() }))} className="h-9 rounded-xl font-mono uppercase" />
                </div>
              </div>

              <DialogFooter className="pt-2">
                <Button type="button" variant="outline" onClick={() => setSettlementModalOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={submitting || !form.hotelId} className="bg-[var(--ws-pine)] text-[var(--ws-on-pine)] font-semibold">
                  {editingSettlement ? 'Save Changes' : 'Create Settlement'}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      )}

      {/* Delete Confirm Dialog */}
      {canManageFinance && (
        <Dialog open={Boolean(deleteTarget)} onOpenChange={(o) => !o && setDeleteTarget(null)}>
          <DialogContent className="sm:max-w-sm rounded-2xl">
            <DialogHeader>
              <DialogTitle>Delete Settlement Record?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Remove voucher <span className="font-mono font-semibold text-foreground">{deleteTarget?.transactionRef || deleteTarget?.id}</span>?
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>Cancel</Button>
              <Button type="button" variant="destructive" onClick={confirmDeleteSettlement} disabled={submitting}>Delete Voucher</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};

export default SettlementLedgerView;
