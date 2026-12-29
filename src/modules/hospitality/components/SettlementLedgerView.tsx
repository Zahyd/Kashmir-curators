import React, { useState, useEffect, useCallback } from 'react';
import { downloadCsvFile } from '@/lib/csvUtils';
import {
  Receipt,
  Building2,
  CheckCircle2,
  Clock,
  ArrowDownToLine,
  DollarSign,
  TrendingUp,
  RefreshCw,
  ShieldCheck,
  Award,
  Plus,
  Trash2,
  Pencil,
  AlertCircle,
  Landmark,
} from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

import { hospitalityApi } from '@/lib/hospitalityApi';
import { canManageHospitalityFinance } from '@/lib/rbac';
import type { HotelRecord, SettlementLedgerResponse, SettlementRecord } from '../types/hospitality';
import { HospitalityPayoutModal } from './HospitalityPayoutModal';
import { FinancialBreakdownBar } from '@/modules/finance/FinancialBreakdownBar';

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
  const [submitting, setSubmitting] = useState(false);

  const [payoutModalOpen, setPayoutModalOpen] = useState(false);
  const [settlementModalOpen, setSettlementModalOpen] = useState(false);
  const [editingSettlement, setEditingSettlement] = useState<SettlementRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SettlementRecord | null>(null);
  const [form, setForm] = useState(emptySettlementForm);

  const hotelNameMap = new Map(hotels.map((h) => [h.id, h.name]));

  const fetchLedger = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const json = await hospitalityApi.getSettlementLedger(selectedHotelId || 'ALL');
      setData(json);
    } catch (err: any) {
      setError(err?.message || 'Failed to load settlement ledger.');
    } finally {
      setIsLoading(false);
    }
  }, [selectedHotelId]);

  useEffect(() => {
    fetchLedger();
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

    downloadCsvFile(
      `Kashmir_Curators_Settlement_Ledger_${new Date().toISOString().split('T')[0]}.csv`,
      headers,
      rows
    );
    toast.success('Settlement ledger exported to CSV.');
  };

  const openCreateSettlement = () => {
    const defaultHotelId = selectedHotelId !== 'ALL' ? selectedHotelId : hotels[0]?.id || '';
    const hotel = hotels.find((h) => h.id === defaultHotelId);
    setEditingSettlement(null);
    setForm({
      hotelId: defaultHotelId,
      amount: '',
      commissionDues: '0',
      netPaid: '',
      status: 'PENDING',
      transactionRef: '',
      bankAccountName: hotel?.bankAccountName || '',
      bankAccountNumber: hotel?.bankAccountNumber || '',
      ifscCode: hotel?.bankIfsc || '',
      notes: '',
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
      toast.error('Property and gross settlement amount are required.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to save settlement voucher.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to update settlement status.');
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
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete settlement record.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeHotel =
    (selectedHotelId && selectedHotelId !== 'ALL' ? hotels.find((h) => h.id === selectedHotelId) : null) || null;
  const bankDetails = data?.hotelBankDetails || (activeHotel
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
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 p-4 flex items-center justify-between text-sm text-destructive">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4" /> {error}
          </span>
          <Button size="sm" variant="outline" onClick={fetchLedger}>
            Retry
          </Button>
        </div>
      )}

      {/* Header with Bank Settings & CSV Export */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-card p-5 rounded-3xl border border-border/80 shadow-sm">
        <div>
          <h2 className="font-bold text-lg sm:text-xl text-foreground flex items-center gap-2">
            <Receipt className="w-5 h-5 text-emerald-500" />
            <span>Settlement Ledger &amp; Supplier Bank Dues</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            B2B payout reconciliation, agency commission deductions, and partner hotel bank transfers.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hotels.length > 0 && onSelectHotel && (
            <Select value={selectedHotelId || 'ALL'} onValueChange={onSelectHotel}>
              <SelectTrigger className="h-9 rounded-xl text-xs w-44">
                <SelectValue placeholder="All Properties" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL" className="text-xs">All Properties</SelectItem>
                {hotels.map((h) => (
                  <SelectItem key={h.id} value={h.id} className="text-xs">
                    {h.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={fetchLedger}
            disabled={isLoading}
            className="rounded-xl gap-1.5 text-xs h-9"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </Button>

          {canManageFinance && hotels.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPayoutModalOpen(true)}
              className="rounded-xl gap-1.5 text-xs h-9"
            >
              <Building2 className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" />
              <span>Configure Bank Account</span>
            </Button>
          )}

          {canManageFinance && hotels.length > 0 && (
            <Button
              size="sm"
              onClick={openCreateSettlement}
              className="rounded-xl gap-1.5 text-xs h-9 bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Payout</span>
            </Button>
          )}

          <Button
            size="sm"
            onClick={handleDownloadCSV}
            className="rounded-xl gap-1.5 text-xs h-9 font-bold bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] shadow-sm"
          >
            <ArrowDownToLine className="w-3.5 h-3.5" />
            <span>Export Ledger CSV</span>
          </Button>
        </div>
      </div>

      {/* Financial Separation Summary (server values only; dashes when unavailable) */}
      <FinancialBreakdownBar
        collectedPaymentsInr={data?.summary?.totalGrossRevenue ?? null}
        pendingSettlementsInr={data?.summary?.outstandingDues ?? null}
        supplierLiabilitiesInr={null}
        recognizedRevenueInr={data?.summary?.totalCommissions ?? null}
        loading={isLoading}
      />

      {/* KPI Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="rounded-3xl border border-border/80 bg-card p-5 space-y-1 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
            <span>Gross Booking Value</span>
            <TrendingUp className="w-4 h-4 text-emerald-500" />
          </span>
          <p className="text-2xl font-bold text-foreground">
            ₹{(data?.summary?.totalGrossRevenue || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-muted-foreground">Total guest volume billed</p>
        </Card>

        <Card className="rounded-3xl border border-border/80 bg-card p-5 space-y-1 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
            <span>Commission / Margins</span>
            <Award className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
          </span>
          <p className="text-2xl font-bold text-[var(--dds-accent-saffron-ink)]">
            ₹{(data?.summary?.totalCommissions || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-muted-foreground">Agency retained revenue</p>
        </Card>

        <Card className="rounded-3xl border border-border/80 bg-card p-5 space-y-1 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
            <span>Settled Bank Transfers</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </span>
          <p className="text-2xl font-bold text-[var(--dds-status-success)]">
            ₹{(data?.summary?.totalSettled || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-muted-foreground">Cleared NEFT / RTGS tranches</p>
        </Card>

        <Card className="rounded-3xl border border-[#C68B3C]/40 bg-[var(--dds-accent-saffron-soft)] p-5 space-y-1 shadow-sm">
          <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center justify-between">
            <span>Outstanding Hotel Dues</span>
            <Clock className="w-4 h-4 text-[var(--dds-accent-saffron-ink)]" />
          </span>
          <p className="text-2xl font-bold text-amber-800 dark:text-amber-200">
            ₹{(data?.summary?.outstandingDues || 0).toLocaleString('en-IN')}
          </p>
          <p className="text-[11px] text-amber-800 dark:text-amber-300 font-medium">
            Next cycle:{' '}
            {(() => {
              const raw = data?.summary?.nextSettlementDate;
              if (!raw) return 'Weekly Cycle';
              const parsed = new Date(raw);
              return Number.isNaN(parsed.getTime())
                ? raw
                : parsed.toLocaleDateString('en-IN', { month: 'short', day: 'numeric' });
            })()}
          </p>
        </Card>
      </div>

      {/* Live Verified Hotel Bank Coordinates */}
      {bankDetails && (
        <Card className="rounded-3xl border border-border/80 bg-card p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
              <Landmark className="w-4 h-4 text-emerald-500" />
              <span>Beneficiary Bank Coordinates — {bankDetails.hotelName || activeHotel?.name || 'Property'}</span>
            </h4>
            {bankDetails.paymentTerms && (
              <Badge variant="outline" className="text-[11px]">
                {bankDetails.paymentTerms}
              </Badge>
            )}
          </div>
          <div className="grid sm:grid-cols-4 gap-3 text-xs">
            <div className="rounded-xl bg-muted/40 p-3">
              <p className="text-muted-foreground">Account Holder</p>
              <p className="font-semibold mt-0.5">{bankDetails.bankAccountName || 'Not Configured'}</p>
            </div>
            <div className="rounded-xl bg-muted/40 p-3">
              <p className="text-muted-foreground">Bank Name</p>
              <p className="font-semibold mt-0.5">{bankDetails.bankName || 'Not Configured'}</p>
            </div>
            <div className="rounded-xl bg-muted/40 p-3">
              <p className="text-muted-foreground">Account Number</p>
              <p className="font-mono font-semibold mt-0.5">{bankDetails.bankAccountNumber || '—'}</p>
            </div>
            <div className="rounded-xl bg-muted/40 p-3">
              <p className="text-muted-foreground">IFSC Code</p>
              <p className="font-mono font-semibold mt-0.5">{bankDetails.bankIfsc || '—'}</p>
            </div>
          </div>
        </Card>
      )}

      {/* Settlement Disbursements Table */}
      <Card className="rounded-3xl border border-border bg-card shadow-lg overflow-hidden">
        <div className="p-4 border-b border-border/70 flex items-center justify-between">
          <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span>Partner Settlement Vouchers &amp; NEFT Transfers ({data?.settlements?.length ?? 0})</span>
          </h4>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-border bg-muted/40 font-bold uppercase tracking-wider text-muted-foreground">
                <th className="p-3.5">Payout Date</th>
                <th className="p-3.5">Property</th>
                <th className="p-3.5">Transaction Ref (UTR)</th>
                <th className="p-3.5">Gross / Comm</th>
                <th className="p-3.5">Net Disbursed</th>
                <th className="p-3.5">Status</th>
                {canManageFinance && <th className="p-3.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading ? (
                <tr>
                  <td colSpan={canManageFinance ? 7 : 6} className="p-8 text-center text-muted-foreground">
                    Syncing settlement ledger...
                  </td>
                </tr>
              ) : !data || data.settlements.length === 0 ? (
                <tr>
                  <td colSpan={canManageFinance ? 7 : 6} className="p-8 text-center text-muted-foreground">
                    No settlement vouchers recorded for this scope yet.
                  </td>
                </tr>
              ) : (
                data.settlements.map((s) => (
                  <tr key={s.id} className="hover:bg-muted/20">
                    <td className="p-3.5 text-foreground font-medium">
                      {new Date(s.payoutDate).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </td>
                    <td className="p-3.5 text-muted-foreground">
                      {s.hotel?.name || hotelNameMap.get(s.hotelId) || 'Partner Property'}
                    </td>
                    <td className="p-3.5 font-mono font-bold text-foreground">
                      {s.transactionRef || 'Pending UTR'}
                    </td>
                    <td className="p-3.5 font-mono text-muted-foreground">
                      ₹{Number(s.amount || 0).toLocaleString('en-IN')} (-₹{Number(s.commissionDues || 0).toLocaleString('en-IN')})
                    </td>
                    <td className="p-3.5 font-mono font-bold text-[var(--dds-status-success)]">
                      ₹{Number(s.netPaid || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="p-3.5">
                      <Badge
                        className={`text-[10px] font-bold ${
                          s.status === 'COMPLETED' ? 'bg-emerald-700 text-white' : 'bg-[#C68B3C] text-[#090F0D]'
                        }`}
                      >
                        {s.status}
                      </Badge>
                    </td>
                    {canManageFinance && (
                      <td className="p-3.5 text-right space-x-1">
                        {s.status !== 'COMPLETED' && (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={submitting}
                            onClick={() => handleMarkCompleted(s)}
                            className="h-7 px-2 text-[11px]"
                          >
                            Mark Completed
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => openEditSettlement(s)}
                          className="h-7 w-7 p-0"
                          title="Edit Settlement"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setDeleteTarget(s)}
                          className="h-7 w-7 p-0 text-destructive hover:bg-destructive/10"
                          title="Delete Settlement"
                        >
                          <Trash2 className="h-3.5 h-3.5" />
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
      <Card className="rounded-3xl border border-border bg-card shadow-lg overflow-hidden">
        <div className="p-4 border-b border-border/70 flex items-center justify-between">
          <h4 className="font-bold text-sm text-foreground flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-primary" />
            <span>Reservation Financial &amp; Wholesale Margin Breakdown</span>
          </h4>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead>
              <tr className="border-b border-border bg-muted/40 font-bold uppercase tracking-wider text-muted-foreground">
                <th className="p-3.5">Voucher Ref</th>
                <th className="p-3.5">Guest Name</th>
                <th className="p-3.5">Dates</th>
                <th className="p-3.5">Category</th>
                <th className="p-3.5">Gross Billed</th>
                <th className="p-3.5">Net Hotel Payable</th>
                <th className="p-3.5">Booking Status</th>
                <th className="p-3.5">Settlement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted-foreground">
                    Computing ledger &amp; wholesale margins...
                  </td>
                </tr>
              ) : !data || data.reservations.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-muted-foreground">
                    No financial reservation records found.
                  </td>
                </tr>
              ) : (
                data.reservations.map((r) => (
                  <tr key={r.id} className="hover:bg-muted/20 transition-colors">
                    <td className="p-3.5 font-mono font-bold text-foreground">{r.bookingRef}</td>
                    <td className="p-3.5 font-semibold text-foreground">{r.guestName}</td>
                    <td className="p-3.5 text-muted-foreground text-[11px]">
                      {new Date(r.checkIn).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })}
                      {' — '}
                      {new Date(r.checkOut).toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })}
                    </td>
                    <td className="p-3.5 text-foreground max-w-[140px] truncate">{r.roomType}</td>
                    <td className="p-3.5 font-mono font-bold text-foreground">
                      ₹{Number(r.grossAmount || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="p-3.5 font-mono font-bold text-[var(--dds-status-success)]">
                      ₹{Number(r.netPayable || 0).toLocaleString('en-IN')}
                    </td>
                    <td className="p-3.5">
                      <Badge variant="outline" className="text-[10px] font-bold">
                        {r.status}
                      </Badge>
                    </td>
                    <td className="p-3.5">
                      <Badge
                        className={`text-[10px] font-bold ${
                          r.paymentStatus === 'Paid' ? 'bg-emerald-700 text-white' : 'bg-[#C68B3C] text-[#090F0D]'
                        }`}
                      >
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
          <DialogContent className="sm:max-w-lg rounded-3xl">
            <DialogHeader>
              <DialogTitle>{editingSettlement ? 'Edit Settlement Voucher' : 'Record Supplier Bank Payout'}</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSaveSettlement} className="space-y-3 text-xs">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Partner Property *</Label>
                <Select
                  value={form.hotelId}
                  onValueChange={(val) => {
                    const matched = hotels.find((h) => h.id === val);
                    setForm((f) => ({
                      ...f,
                      hotelId: val,
                      bankAccountName: matched?.bankAccountName || f.bankAccountName,
                      bankAccountNumber: matched?.bankAccountNumber || f.bankAccountNumber,
                      ifscCode: matched?.bankIfsc || f.ifscCode,
                    }));
                  }}
                >
                  <SelectTrigger className="h-9 rounded-xl text-xs">
                    <SelectValue placeholder="Select hotel..." />
                  </SelectTrigger>
                  <SelectContent>
                    {hotels.map((h) => (
                      <SelectItem key={h.id} value={h.id} className="text-xs">
                        {h.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Gross Amount *</Label>
                  <Input
                    required
                    type="number"
                    min={0}
                    value={form.amount}
                    onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
                    className="h-9 rounded-xl font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Commission Dues</Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.commissionDues}
                    onChange={(e) => setForm((f) => ({ ...f, commissionDues: e.target.value }))}
                    className="h-9 rounded-xl font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Net Disbursed</Label>
                  <Input
                    type="number"
                    min={0}
                    value={form.netPaid}
                    onChange={(e) => setForm((f) => ({ ...f, netPaid: e.target.value }))}
                    placeholder="Auto"
                    className="h-9 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Status</Label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                    className="w-full h-9 rounded-xl border border-input bg-background px-2 text-xs"
                  >
                    <option value="PENDING">PENDING</option>
                    <option value="COMPLETED">COMPLETED</option>
                    <option value="REJECTED">REJECTED</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">UTR / Transaction Ref</Label>
                  <Input
                    value={form.transactionRef}
                    onChange={(e) => setForm((f) => ({ ...f, transactionRef: e.target.value }))}
                    placeholder="e.g. NEFT-UTR-202612"
                    className="h-9 rounded-xl font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Account Holder</Label>
                  <Input
                    value={form.bankAccountName}
                    onChange={(e) => setForm((f) => ({ ...f, bankAccountName: e.target.value }))}
                    className="h-9 rounded-xl"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Account Number</Label>
                  <Input
                    value={form.bankAccountNumber}
                    onChange={(e) => setForm((f) => ({ ...f, bankAccountNumber: e.target.value }))}
                    className="h-9 rounded-xl font-mono"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">IFSC Code</Label>
                  <Input
                    value={form.ifscCode}
                    onChange={(e) => setForm((f) => ({ ...f, ifscCode: e.target.value.toUpperCase() }))}
                    className="h-9 rounded-xl font-mono uppercase"
                  />
                </div>
              </div>

              <DialogFooter className="pt-2">
                <Button type="button" variant="outline" onClick={() => setSettlementModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting} className="bg-emerald-700 hover:bg-emerald-800 text-white font-bold">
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
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Delete Settlement Record?</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Remove voucher{' '}
              <span className="font-mono font-semibold text-foreground">
                {deleteTarget?.transactionRef || deleteTarget?.id}
              </span>
              ?
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDeleteTarget(null)}>
                Cancel
              </Button>
              <Button type="button" variant="destructive" onClick={confirmDeleteSettlement} disabled={submitting}>
                Delete Voucher
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};

export default SettlementLedgerView;
