import { useCallback, useEffect, useState } from 'react';
import { FileText, Loader2, Printer, RefreshCw, RotateCcw } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { commerceApi, type InvoiceRecord } from '@/lib/commerceApi';

function inr(v: unknown) {
  return `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export default function CMSInvoices() {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [bookingIdInput, setBookingIdInput] = useState('');
  const [issuing, setIssuing] = useState(false);
  const [creditTarget, setCreditTarget] = useState<InvoiceRecord | null>(null);
  const [creditAmount, setCreditAmount] = useState('');
  const [creditReason, setCreditReason] = useState('Booking cancellation refund');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await commerceApi.listInvoicesAdmin();
      setInvoices(rows);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load GST invoices.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleIssue = async () => {
    if (!bookingIdInput.trim()) return;
    setIssuing(true);
    try {
      const inv = await commerceApi.issueBookingInvoice(bookingIdInput.trim());
      toast.success(`Invoice ${inv.invoiceNumber} ready.`);
      setBookingIdInput('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to issue invoice.');
    } finally {
      setIssuing(false);
    }
  };

  const handlePrint = async (invoiceId: string) => {
    try {
      const html = await commerceApi.fetchInvoiceHtml(invoiceId, true);
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not open invoice.');
    }
  };

  const handleCreditNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!creditTarget) return;
    try {
      const cn = await commerceApi.issueCreditNote(creditTarget.id, {
        refundAmountInr: Number(creditAmount),
        reason: creditReason,
      });
      toast.success(`Credit Note ${cn.invoiceNumber} issued.`);
      setCreditTarget(null);
      setCreditAmount('');
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to issue credit note.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-white flex items-center gap-2">
            <FileText className="w-6 h-6 text-[#E4B169]" />
            GST Tax Invoices &amp; Credit Notes
          </h2>
          <p className="text-xs text-white/65 mt-1">
            FY-sequential tax documents (KC/YY-YY/0001) and refund credit notes (KCCN/YY-YY/0001).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={bookingIdInput}
            onChange={(e) => setBookingIdInput(e.target.value)}
            placeholder="Booking ID to invoice"
            className="h-9 w-56 bg-white/5 border-white/15 text-xs font-mono text-white"
          />
          <Button disabled={issuing || !bookingIdInput.trim()} onClick={() => void handleIssue()} className="h-9 bg-[#C68B3C] text-[#101714] font-semibold text-xs">
            {issuing ? 'Issuing…' : 'Issue Invoice'}
          </Button>
          <Button variant="outline" size="icon" onClick={() => void load()} className="h-9 w-9 border-white/15 bg-transparent text-white">
            <RefreshCw className="w-4 h-4" />
          </Button>
        </div>
      </div>

      <Card className="bg-white/[0.03] border-white/10 overflow-x-auto rounded-2xl">
        {loading ? (
          <div className="py-12 text-center text-white/60 text-sm flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading GST register…
          </div>
        ) : invoices.length === 0 ? (
          <p className="py-12 text-center text-sm text-white/60">No GST invoices issued yet.</p>
        ) : (
          <table className="w-full text-left text-xs text-white/85 min-w-[760px]">
            <thead className="border-b border-white/10 text-[10px] uppercase tracking-wider text-white/50">
              <tr>
                <th className="p-3.5">Number</th>
                <th className="p-3.5">Kind</th>
                <th className="p-3.5">Customer</th>
                <th className="p-3.5">SAC</th>
                <th className="p-3.5 text-right">Taxable</th>
                <th className="p-3.5 text-right">GST</th>
                <th className="p-3.5 text-right">Total</th>
                <th className="p-3.5">Status</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {invoices.map((inv) => (
                <tr key={inv.id} className="hover:bg-white/[0.02]">
                  <td className="p-3.5 font-mono font-semibold text-[#E4B169]">{inv.invoiceNumber}</td>
                  <td className="p-3.5">
                    <Badge className={inv.kind === 'CREDIT_NOTE' ? 'bg-rose-500/15 text-rose-300' : 'bg-emerald-500/15 text-emerald-300'}>
                      {inv.kind === 'CREDIT_NOTE' ? 'Credit Note' : 'Tax Invoice'}
                    </Badge>
                  </td>
                  <td className="p-3.5">{inv.customerName}</td>
                  <td className="p-3.5 font-mono">{inv.sacCode}</td>
                  <td className="p-3.5 text-right font-mono">{inr(inv.taxableInr)}</td>
                  <td className="p-3.5 text-right font-mono">{inr(inv.totalGstInr)}</td>
                  <td className="p-3.5 text-right font-mono font-semibold">{inr(inv.grandTotalInr)}</td>
                  <td className="p-3.5">{inv.status}</td>
                  <td className="p-3.5 text-right space-x-1.5">
                    <Button variant="ghost" size="sm" onClick={() => void handlePrint(inv.id)} className="h-7 px-2 text-xs text-white/80 hover:bg-white/10 gap-1">
                      <Printer className="w-3.5 h-3.5" /> PDF
                    </Button>
                    {inv.kind === 'TAX_INVOICE' && inv.status !== 'REFUNDED' && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setCreditTarget(inv);
                          setCreditAmount(String(inv.grandTotalInr));
                        }}
                        className="h-7 px-2 text-xs text-amber-300 hover:bg-amber-500/10 gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" /> Credit Note
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      <Dialog open={Boolean(creditTarget)} onOpenChange={(o) => !o && setCreditTarget(null)}>
        <DialogContent className="bg-[#101714] border-white/15 text-white max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>Issue Credit Note · {creditTarget?.invoiceNumber}</DialogTitle>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreditNote(e)} className="space-y-3 text-xs">
            <div>
              <label className="text-white/70 block mb-1">Refund Amount (INR, max {inr(creditTarget?.grandTotalInr)})</label>
              <Input
                required
                type="number"
                min="1"
                step="0.01"
                max={Number(creditTarget?.grandTotalInr || 0)}
                value={creditAmount}
                onChange={(e) => setCreditAmount(e.target.value)}
                className="bg-white/5 border-white/15 font-mono"
              />
            </div>
            <div>
              <label className="text-white/70 block mb-1">Reason</label>
              <Input required value={creditReason} onChange={(e) => setCreditReason(e.target.value)} className="bg-white/5 border-white/15" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setCreditTarget(null)} className="border-white/15 bg-transparent text-white">Cancel</Button>
              <Button type="submit" className="bg-[#C68B3C] text-[#101714] font-semibold">Issue Credit Note</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
