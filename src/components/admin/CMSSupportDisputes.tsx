import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Download,
  Lock,
  Printer,
  Scale,
  Search,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { cn } from '@/lib/utils';

interface StaffTicket {
  id: string;
  ticketRef: string;
  category: string;
  priority: string;
  status: string;
  subject: string;
  bookingId: string | null;
  hotelReservationId: string | null;
  supplierId: string | null;
  appealOutcome: string | null;
  slaDueAt: string;
  slaBreached: boolean;
  reopenedCount: number;
  resolutionNote: string | null;
  assignedToId: string | null;
  createdAt: string;
}

interface StaffMessage {
  id: string;
  authorRole: string;
  isInternal: boolean;
  body: string;
  createdAt: string;
}

export default function CMSSupportDisputes() {
  const { teamUser } = useTeamAuth();
  const role = String(teamUser?.role || '').toLowerCase();
  const canExportChargeback = ['admin', 'director', 'finance'].includes(role);
  const canAdjudicateAppeals = ['admin', 'director', 'operations'].includes(role);

  const getToken = () => localStorage.getItem('auth_token') || localStorage.getItem('token') || '';

  const [tickets, setTickets] = useState<StaffTicket[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ ticket: StaffTicket; messages: StaffMessage[] } | null>(null);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);

  const [replyBody, setReplyBody] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [sending, setSending] = useState(false);

  const [resolutionNote, setResolutionNote] = useState('');
  const [appealOutcome, setAppealOutcome] = useState<'UPHELD' | 'OVERTURNED' | 'PARTIAL'>('UPHELD');
  const [appealReason, setAppealReason] = useState('');

  const loadQueue = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '40' });
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (categoryFilter !== 'ALL') qs.set('category', categoryFilter);
      if (search.trim()) qs.set('q', search.trim());
      const res = await fetch(`${API_BASE_URL}/support/tickets?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Unable to load support queue.');
      const json = await res.json();
      setTickets(Array.isArray(json?.tickets) ? json.tickets : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load support queue');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, categoryFilter, search]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const res = await fetch(`${API_BASE_URL}/support/tickets/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Could not open ticket.');
      const json = await res.json();
      setDetail({ ticket: json.ticket, messages: Array.isArray(json?.messages) ? json.messages : [] });
      setResolutionNote(json.ticket?.resolutionNote || '');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load ticket');
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const handleReply = async () => {
    if (!selectedId || !replyBody.trim()) return;
    setSending(true);
    try {
      const res = await fetch(`${API_BASE_URL}/support/tickets/${encodeURIComponent(selectedId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({
          body: replyBody.trim(),
          isInternal,
          markWaitingCustomer: !isInternal,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Failed to post message.');
        return;
      }
      toast.success(isInternal ? 'Private staff note saved.' : 'Reply sent to requester.');
      setReplyBody('');
      await loadDetail(selectedId);
      await loadQueue();
    } finally {
      setSending(false);
    }
  };

  const handlePatch = async (payload: Record<string, unknown>) => {
    if (!selectedId) return;
    const res = await fetch(`${API_BASE_URL}/support/tickets/${encodeURIComponent(selectedId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(json?.error || 'Update failed.');
      return;
    }
    toast.success('Ticket updated.');
    await loadDetail(selectedId);
    await loadQueue();
  };

  const handleResolveAppeal = async () => {
    if (!selectedId || appealReason.trim().length < 10) {
      toast.error('Please enter at least 10 characters explaining the appeal decision.');
      return;
    }
    const res = await fetch(`${API_BASE_URL}/support/tickets/${encodeURIComponent(selectedId)}/resolve-appeal`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
      body: JSON.stringify({ outcome: appealOutcome, reason: appealReason.trim() }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error(json?.error || 'Appeal decision failed.');
      return;
    }
    toast.success(`Appeal resolved: ${appealOutcome}`);
    setAppealReason('');
    await loadDetail(selectedId);
    await loadQueue();
  };

  const handleChargebackExport = async (format: 'json' | 'html') => {
    if (!selectedId || !canExportChargeback) return;
    const res = await fetch(
      `${API_BASE_URL}/support/tickets/${encodeURIComponent(selectedId)}/chargeback-evidence?format=${format}`,
      { headers: { Authorization: `Bearer ${getToken()}` } }
    );
    if (!res.ok) {
      toast.error('Not authorized to export chargeback evidence.');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chargeback-evidence-${detail?.ticket.ticketRef || selectedId}.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-semibold text-[#FAF9F6]">
            Support, Disputes &amp; Reliability Appeals
          </h1>
          <p className="text-sm text-[#FAF9F6]/65 mt-1">
            Internal notes are strictly isolated from customer replies, notifications, and evidence exports.
          </p>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="flex flex-wrap gap-2">
          {['ALL', 'OPEN', 'IN_PROGRESS', 'WAITING_CUSTOMER', 'RESOLVED', 'CLOSED'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={cn(
                'min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors',
                statusFilter === st
                  ? 'bg-[#C99A54] text-[#151A17]'
                  : 'bg-white/5 text-[#FAF9F6]/75 hover:bg-white/10'
              )}
            >
              {st.replace(/_/g, ' ')}
            </button>
          ))}
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="min-h-[38px] rounded-xl bg-[#101714] border border-white/15 px-3 text-sm text-[#FAF9F6]"
          >
            {['ALL', 'BOOKING', 'PAYMENT', 'REFUND', 'DISPUTE', 'CHARGEBACK', 'RELIABILITY_APPEAL', 'GENERAL'].map((c) => (
              <option key={c} value={c}>{c.replace(/_/g, ' ')}</option>
            ))}
          </select>
          <div className="relative">
            <Search className="h-4 w-4 text-[#FAF9F6]/45 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref, subject..."
              className="pl-9 min-h-[38px] bg-[#101714] border-white/15 text-[#FAF9F6]"
            />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-[360px_1fr] gap-5">
        <div className="space-y-2.5">
          {loading ? (
            <div className="h-28 rounded-2xl bg-white/5 animate-pulse" />
          ) : tickets.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 p-8 text-center text-sm text-[#FAF9F6]/60">
              No tickets match the current filters.
            </div>
          ) : (
            tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={cn(
                  'w-full text-left rounded-2xl border p-4 space-y-1.5 transition-colors',
                  selectedId === t.id
                    ? 'border-[#C99A54] bg-white/[0.07]'
                    : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.05]'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[#C99A54] font-semibold">{t.ticketRef}</span>
                  <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-white/10 text-[#FAF9F6]">
                    {t.priority}
                  </span>
                </div>
                <div className="text-sm font-semibold text-[#FAF9F6] line-clamp-1">{t.subject}</div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#FAF9F6]/60">
                  <span>{t.category.replace(/_/g, ' ')} · {t.status.replace(/_/g, ' ')}</span>
                  {t.slaBreached && (
                    <span className="inline-flex items-center gap-1 text-red-300 font-semibold">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> SLA Breached
                    </span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 space-y-5 min-h-[380px]">
          {!detail ? (
            <div className="h-full flex items-center justify-center text-sm text-[#FAF9F6]/55">
              Select a ticket from the queue to review details, post internal notes, or export evidence.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span className="font-mono text-xs text-[#C99A54]">{detail.ticket.ticketRef}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/10">{detail.ticket.category}</span>
                    <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300">
                      {detail.ticket.status}
                    </span>
                  </div>
                  <h2 className="text-lg font-semibold text-[#FAF9F6]">{detail.ticket.subject}</h2>
                  <p className="text-xs text-[#FAF9F6]/55 mt-0.5">
                    Booking: {detail.ticket.bookingId || '—'} · Hotel Res: {detail.ticket.hotelReservationId || '—'} · SLA due:{' '}
                    {new Date(detail.ticket.slaDueAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => handlePatch({ escalate: true })}
                    className="min-h-[40px] border-amber-500/40 text-amber-300 gap-1.5"
                  >
                    <ShieldAlert className="h-4 w-4" aria-hidden="true" /> Escalate
                  </Button>
                  {canExportChargeback && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleChargebackExport('json')}
                        className="min-h-[40px] border-[#C99A54]/45 text-[#C99A54] gap-1.5"
                      >
                        <Download className="h-4 w-4" aria-hidden="true" /> Evidence JSON
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handleChargebackExport('html')}
                        className="min-h-[40px] border-[#C99A54]/45 text-[#C99A54] gap-1.5"
                      >
                        <Printer className="h-4 w-4" aria-hidden="true" /> Printable Pack
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {detail.messages.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      'rounded-xl p-3.5 text-sm border',
                      m.isInternal
                        ? 'bg-amber-500/10 border-amber-400/35 text-amber-100'
                        : 'bg-[#101714] border-white/10 text-[#FAF9F6]'
                    )}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] mb-1 opacity-75">
                      <span className="inline-flex items-center gap-1 font-semibold uppercase">
                        {m.isInternal && <Lock className="h-3 w-3 text-amber-300" aria-hidden="true" />}
                        {m.isInternal ? 'Internal Staff Note' : m.authorRole}
                      </span>
                      <span>{new Date(m.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span>
                    </div>
                    <p className="leading-relaxed">{m.body}</p>
                  </div>
                ))}
              </div>

              <div className="space-y-2.5 pt-3 border-t border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-[#FAF9F6]/80 cursor-pointer min-h-[36px]">
                    <input
                      type="checkbox"
                      checked={isInternal}
                      onChange={(e) => setIsInternal(e.target.checked)}
                      className="rounded border-white/30"
                    />
                    <Lock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                    Post as private internal note (never visible to requester or exports)
                  </label>
                </div>
                <Textarea
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  rows={3}
                  placeholder={isInternal ? 'Add internal investigation notes...' : 'Reply to customer or supplier...'}
                  className="bg-[#101714] border-white/15 text-[#FAF9F6]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-2 items-center">
                    <Input
                      value={resolutionNote}
                      onChange={(e) => setResolutionNote(e.target.value)}
                      placeholder="Resolution summary..."
                      className="min-h-[40px] w-56 bg-[#101714] border-white/15 text-[#FAF9F6]"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handlePatch({ status: 'RESOLVED', resolutionNote })}
                      className="min-h-[40px]"
                    >
                      Mark Resolved
                    </Button>
                    {['RESOLVED', 'CLOSED'].includes(detail.ticket.status) && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => handlePatch({ status: 'OPEN', reason: 'Reopened by staff' })}
                        className="min-h-[40px]"
                      >
                        Reopen
                      </Button>
                    )}
                  </div>
                  <Button
                    type="button"
                    disabled={sending || !replyBody.trim()}
                    onClick={handleReply}
                    className={cn(
                      'min-h-[40px] gap-1.5',
                      isInternal
                        ? 'bg-amber-600 hover:bg-amber-500 text-white'
                        : 'bg-[#C99A54] hover:bg-[#b58946] text-[#151A17]'
                    )}
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    {isInternal ? 'Save Internal Note' : 'Send Reply'}
                  </Button>
                </div>
              </div>

              {detail.ticket.category === 'RELIABILITY_APPEAL' && canAdjudicateAppeals && !detail.ticket.appealOutcome && (
                <div className="rounded-xl border border-[#C99A54]/35 bg-[#C99A54]/10 p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-[#C99A54] flex items-center gap-1.5">
                    <Scale className="h-4 w-4" aria-hidden="true" />
                    Adjudicate Supplier Reliability Appeal
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    {(['UPHELD', 'OVERTURNED', 'PARTIAL'] as const).map((o) => (
                      <button
                        key={o}
                        type="button"
                        onClick={() => setAppealOutcome(o)}
                        className={cn(
                          'min-h-[38px] px-3 rounded-xl text-xs font-semibold',
                          appealOutcome === o ? 'bg-[#0B332B] text-[#FAF9F6]' : 'bg-white/10 text-[#FAF9F6]/80'
                        )}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                  <Textarea
                    value={appealReason}
                    onChange={(e) => setAppealReason(e.target.value)}
                    placeholder="Evidence-backed decision reason (only OVERTURNED excludes the event from scoring)..."
                    rows={2}
                    className="bg-[#101714] border-white/15 text-[#FAF9F6]"
                  />
                  <Button
                    type="button"
                    onClick={handleResolveAppeal}
                    className="min-h-[40px] bg-[#0B332B] text-[#FAF9F6] hover:bg-[#0B332B]/90"
                  >
                    Record Appeal Decision
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
