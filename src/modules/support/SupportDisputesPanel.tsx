import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, MessageSquare, Plus, Scale, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { cn } from '@/lib/utils';

interface SupportTicketRow {
  id: string;
  ticketRef: string;
  category: string;
  priority: string;
  status: string;
  subject: string;
  bookingId: string | null;
  hotelReservationId: string | null;
  appealOutcome: string | null;
  slaDueAt: string;
  slaBreached: boolean;
  resolutionNote: string | null;
  createdAt: string;
}

interface SupportMessageRow {
  id: string;
  authorRole: string;
  body: string;
  createdAt: string;
}

interface SupportDisputesPanelProps {
  mode: 'supplier' | 'agent';
  token?: string | null;
  className?: string;
}

const CATEGORIES_BY_MODE = {
  supplier: ['RELIABILITY_APPEAL', 'PAYMENT', 'BOOKING', 'DISPUTE', 'GENERAL'],
  agent: ['BOOKING', 'PAYMENT', 'REFUND', 'DISPUTE', 'CHARGEBACK', 'GENERAL'],
} as const;

export default function SupportDisputesPanel({ mode, token, className }: SupportDisputesPanelProps) {
  const resolveToken = () =>
    token ||
    localStorage.getItem('vendor_token') ||
    localStorage.getItem('agent_token') ||
    localStorage.getItem('auth_token') ||
    localStorage.getItem('token') ||
    '';

  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ ticket: SupportTicketRow; messages: SupportMessageRow[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);

  const [category, setCategory] = useState<string>(mode === 'supplier' ? 'RELIABILITY_APPEAL' : 'BOOKING');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [hotelReservationId, setHotelReservationId] = useState('');
  const [replyBody, setReplyBody] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const loadTickets = useCallback(async () => {
    const auth = resolveToken();
    if (!auth) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/support/tickets?limit=30`, {
        headers: { Authorization: `Bearer ${auth}` },
      });
      if (!res.ok) throw new Error('Unable to load support tickets.');
      const json = await res.json();
      setTickets(Array.isArray(json?.tickets) ? json.tickets : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load tickets');
      setTickets([]);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const loadDetail = useCallback(async (id: string) => {
    const auth = resolveToken();
    if (!auth) return;
    try {
      const res = await fetch(`${API_BASE_URL}/support/tickets/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${auth}` },
      });
      if (!res.ok) throw new Error('Unable to load conversation.');
      const json = await res.json();
      setDetail({ ticket: json.ticket, messages: Array.isArray(json?.messages) ? json.messages : [] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load thread');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId, loadDetail]);

  const handleCreate = async () => {
    if (subject.trim().length < 3 || body.trim().length < 2) {
      toast.error('Please enter a subject and detailed message.');
      return;
    }
    if (category === 'RELIABILITY_APPEAL' && !bookingId.trim() && !hotelReservationId.trim()) {
      toast.error('Reliability appeals require a booking ID or hotel reservation ID.');
      return;
    }
    const auth = resolveToken();
    setCreating(true);
    try {
      const endpoint = category === 'RELIABILITY_APPEAL' ? '/support/appeals' : '/support/tickets';
      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth}` },
        body: JSON.stringify({
          category,
          subject: subject.trim(),
          body: body.trim(),
          ...(bookingId.trim() ? { bookingId: bookingId.trim() } : {}),
          ...(hotelReservationId.trim() ? { hotelReservationId: hotelReservationId.trim() } : {}),
          ...(category === 'RELIABILITY_APPEAL' ? { appealEvidence: body.trim() } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Could not create ticket.');
        return;
      }
      toast.success(
        category === 'RELIABILITY_APPEAL'
          ? 'Appeal submitted. Scores remain unchanged until staff review completes.'
          : `Ticket ${json?.ticket?.ticketRef || ''} created.`
      );
      setSubject('');
      setBody('');
      setBookingId('');
      setHotelReservationId('');
      setShowForm(false);
      await loadTickets();
      if (json?.ticket?.id) setSelectedId(json.ticket.id);
    } catch {
      toast.error('Network error submitting request.');
    } finally {
      setCreating(false);
    }
  };

  const handleReply = async () => {
    if (!selectedId || !replyBody.trim()) return;
    setSendingReply(true);
    try {
      const res = await fetch(`${API_BASE_URL}/support/tickets/${encodeURIComponent(selectedId)}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resolveToken()}` },
        body: JSON.stringify({ body: replyBody.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error || 'Reply failed.');
        return;
      }
      setReplyBody('');
      await loadDetail(selectedId);
      await loadTickets();
    } catch {
      toast.error('Network error sending reply.');
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <section
      className={cn('rounded-2xl border border-[#151A17]/10 bg-[#FAF9F6] text-[#151A17] p-5 sm:p-6 space-y-5', className)}
      aria-label="Support tickets and reliability appeals"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-display text-xl font-semibold text-[#0B332B] flex items-center gap-2">
            {mode === 'supplier' ? <Scale className="h-5 w-5 text-[#C99A54]" aria-hidden="true" /> : <MessageSquare className="h-5 w-5 text-[#C99A54]" aria-hidden="true" />}
            {mode === 'supplier' ? 'Support & Reliability Appeals' : 'Agency Support & Disputes'}
          </h3>
          <p className="text-xs text-[#151A17]/65 mt-0.5">
            {mode === 'supplier'
              ? 'Dispute operational penalties with evidence. Filing an appeal never alters scores until staff review completes.'
              : 'Raise booking, refund, payment, or chargeback escalations linked to your agency references.'}
          </p>
        </div>
        <Button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="min-h-[44px] px-4 rounded-xl bg-[#0B332B] text-[#FAF9F6] hover:bg-[#0B332B]/90 gap-1.5"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          {showForm ? 'Close Form' : mode === 'supplier' ? 'New Ticket / Appeal' : 'New Support Ticket'}
        </Button>
      </div>

      {showForm && (
        <div className="rounded-xl border border-[#0B332B]/15 bg-white p-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sp-category" className="block text-xs font-semibold mb-1">Category</label>
              <select
                id="sp-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-[#151A17]/20 bg-white px-3 text-sm"
              >
                {CATEGORIES_BY_MODE[mode].map((cat) => (
                  <option key={cat} value={cat}>{cat.replace(/_/g, ' ')}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sp-subject" className="block text-xs font-semibold mb-1">Subject</label>
              <Input
                id="sp-subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of the issue"
                className="min-h-[44px] bg-white border-[#151A17]/20"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sp-booking-ref" className="block text-xs font-semibold mb-1">Booking ID (optional)</label>
              <Input
                id="sp-booking-ref"
                value={bookingId}
                onChange={(e) => setBookingId(e.target.value)}
                placeholder="e.g. bkg-..."
                className="min-h-[44px] bg-white border-[#151A17]/20"
              />
            </div>
            <div>
              <label htmlFor="sp-res-ref" className="block text-xs font-semibold mb-1">Hotel Reservation ID (if applicable)</label>
              <Input
                id="sp-res-ref"
                value={hotelReservationId}
                onChange={(e) => setHotelReservationId(e.target.value)}
                placeholder="e.g. res-..."
                className="min-h-[44px] bg-white border-[#151A17]/20"
              />
            </div>
          </div>

          <div>
            <label htmlFor="sp-body" className="block text-xs font-semibold mb-1">
              {category === 'RELIABILITY_APPEAL' ? 'Evidence & Explanation' : 'Details'}
            </label>
            <Textarea
              id="sp-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              placeholder="Provide factual context, timestamps, or evidence references..."
              className="bg-white border-[#151A17]/20"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setShowForm(false)} className="min-h-[44px]">
              Cancel
            </Button>
            <Button
              type="button"
              disabled={creating}
              onClick={handleCreate}
              className="min-h-[44px] bg-[#0B332B] text-[#FAF9F6] hover:bg-[#0B332B]/90"
            >
              {creating ? 'Submitting...' : 'Submit Ticket'}
            </Button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-4">
        <div className="space-y-2">
          {loading ? (
            <div className="h-24 rounded-xl bg-[#151A17]/10 animate-pulse" />
          ) : tickets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#151A17]/20 p-6 text-center text-xs text-[#151A17]/65">
              No tickets or appeals filed yet.
            </div>
          ) : (
            tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedId(t.id)}
                className={cn(
                  'w-full text-left rounded-xl border p-3.5 transition-colors space-y-1',
                  selectedId === t.id
                    ? 'border-[#0B332B] bg-white shadow-sm'
                    : 'border-[#151A17]/10 bg-white/70 hover:bg-white'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[#0B332B]">{t.ticketRef}</span>
                  <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-[#C99A54]/20 text-[#0B332B]">
                    {t.status.replace(/_/g, ' ')}
                  </span>
                </div>
                <div className="text-sm font-semibold line-clamp-1">{t.subject}</div>
                <div className="flex items-center justify-between text-[11px] text-[#151A17]/60">
                  <span>{t.category.replace(/_/g, ' ')}</span>
                  {t.slaBreached && (
                    <span className="inline-flex items-center gap-0.5 text-red-700 font-semibold">
                      <AlertTriangle className="h-3 w-3" /> SLA
                    </span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>

        <div className="rounded-xl border border-[#151A17]/10 bg-white p-4 min-h-[240px] flex flex-col">
          {!detail ? (
            <div className="flex-1 flex items-center justify-center text-xs text-[#151A17]/60">
              Select a ticket to view the conversation and status timeline.
            </div>
          ) : (
            <div className="flex flex-col gap-3 flex-1">
              <div className="border-b border-[#151A17]/10 pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold text-base text-[#0B332B]">{detail.ticket.subject}</h4>
                  <span className="text-xs font-mono text-[#151A17]/60">{detail.ticket.ticketRef}</span>
                </div>
                {detail.ticket.appealOutcome && (
                  <p className="mt-1.5 text-xs font-semibold text-[#0B332B] bg-[#C99A54]/15 rounded-lg px-2.5 py-1 inline-block">
                    Appeal decision: {detail.ticket.appealOutcome}
                  </p>
                )}
              </div>

              <div className="space-y-2.5 flex-1 max-h-72 overflow-y-auto pr-1">
                {detail.messages.map((m) => (
                  <div
                    key={m.id}
                    className={cn(
                      'rounded-xl p-3 text-sm',
                      ['admin', 'director', 'operations', 'finance'].includes(m.authorRole)
                        ? 'bg-[#0B332B]/5 border border-[#0B332B]/15'
                        : 'bg-[#FAF9F6] border border-[#151A17]/10'
                    )}
                  >
                    <div className="flex items-center justify-between text-[11px] text-[#151A17]/60 mb-1">
                      <span className="font-semibold uppercase">{m.authorRole}</span>
                      <span>{new Date(m.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</span>
                    </div>
                    <p className="leading-relaxed">{m.body}</p>
                  </div>
                ))}
              </div>

              <div className="flex gap-2 pt-2 border-t border-[#151A17]/10">
                <Input
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write a reply..."
                  className="min-h-[44px] bg-white"
                />
                <Button
                  type="button"
                  disabled={sendingReply || !replyBody.trim()}
                  onClick={handleReply}
                  className="min-h-[44px] px-4 bg-[#0B332B] text-[#FAF9F6] hover:bg-[#0B332B]/90 gap-1.5 shrink-0"
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  Send
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
