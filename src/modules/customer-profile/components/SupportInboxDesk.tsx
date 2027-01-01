import React, { useState } from 'react';
import { LifeBuoy, Loader2, MessageSquare, Phone, Send, Sparkles } from 'lucide-react';
import { BRAND_CONFIG } from '@/config/brand';
import { formatIstTimestamp } from '../journeyEngine';
import type { CustomerBooking, TravelerSupportMessage } from '../types';
import { QueryErrorState } from './QueryStateBanner';

interface SupportInboxDeskProps {
  userName?: string | null;
  bookings: CustomerBooking[];
  messages: TravelerSupportMessage[];
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  onRetry: () => void;
  onSendMessage: (payload: {
    message: string;
    category: TravelerSupportMessage['category'];
    bookingRef?: string;
  }) => Promise<boolean>;
  onOpenAi: (prompt?: string) => void;
}

export const SupportInboxDesk: React.FC<SupportInboxDeskProps> = ({
  userName,
  bookings,
  messages,
  loading,
  error,
  isOffline,
  onRetry,
  onSendMessage,
  onOpenAi,
}) => {
  const [text, setText] = useState('');
  const [category, setCategory] = useState<TravelerSupportMessage['category']>('GENERAL');
  const [bookingRef, setBookingRef] = useState('');
  const [sending, setSending] = useState(false);

  const phoneDigits = BRAND_CONFIG.supportPhoneE164.replace(/[^0-9]/g, '');
  const waHref = `https://wa.me/${phoneDigits}?text=${encodeURIComponent(
    `Hello ${BRAND_CONFIG.name} desk, I am ${userName || 'a traveller'}${bookingRef ? ` (Ref: ${bookingRef})` : ''}. I need assistance.`
  )}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || sending) return;
    setSending(true);
    const ok = await onSendMessage({
      message: text.trim(),
      category,
      bookingRef: bookingRef || undefined,
    });
    setSending(false);
    if (ok) setText('');
  };

  return (
    <div className="space-y-5 text-left">
      <section className="tos-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
            Support & Concierge
          </h2>
          <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
            Message the Srinagar desk persistently, call directly, or ask the permission-aware AI assistant.
          </p>
        </div>
        <button type="button" onClick={() => onOpenAi()} className="tos-btn-primary text-xs self-start sm:self-auto">
          <Sparkles className="w-4 h-4" aria-hidden="true" />
          <span>Open AI assistant</span>
        </button>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <a
          href={`tel:${BRAND_CONFIG.supportPhoneE164}`}
          className="tos-card p-5 flex items-center gap-4 hover:border-[var(--tos-pine)] transition-colors"
        >
          <span
            className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: 'var(--tos-pine-soft)', color: 'var(--tos-accent-ink)' }}
          >
            <Phone className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
              Call operations desk
            </p>
            <p className="text-xs tos-num" style={{ color: 'var(--tos-ink-muted)' }}>
              {BRAND_CONFIG.supportPhoneDisplay}
            </p>
          </div>
        </a>

        <a
          href={waHref}
          target="_blank"
          rel="noreferrer"
          className="tos-card p-5 flex items-center gap-4 hover:border-[var(--tos-pine)] transition-colors"
        >
          <span
            className="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0"
            style={{ background: 'var(--tos-ok-bg)', color: 'var(--tos-ok-ink)' }}
          >
            <MessageSquare className="w-5 h-5" aria-hidden="true" />
          </span>
          <div>
            <p className="text-sm font-semibold" style={{ color: 'var(--tos-ink)' }}>
              WhatsApp support
            </p>
            <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
              Verified business line
            </p>
          </div>
        </a>
      </div>

      <section className="tos-card p-5 sm:p-6 space-y-5">
        <h3 className="tos-display text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
          <LifeBuoy className="w-4 h-4" style={{ color: 'var(--tos-accent-ink)' }} aria-hidden="true" />
          <span>Support tickets</span>
        </h3>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="sup-cat" className="text-xs font-semibold block mb-1" style={{ color: 'var(--tos-ink-soft)' }}>
                Topic
              </label>
              <select
                id="sup-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as TravelerSupportMessage['category'])}
                className="tos-input"
              >
                <option value="GENERAL">General inquiry</option>
                <option value="BOOKING">Booking change or question</option>
                <option value="PAYMENT">Payment or refund</option>
                <option value="DRIVER">Driver or pickup</option>
                <option value="SAFETY">Safety assistance</option>
              </select>
            </div>
            <div>
              <label htmlFor="sup-ref" className="text-xs font-semibold block mb-1" style={{ color: 'var(--tos-ink-soft)' }}>
                Related booking (optional)
              </label>
              <select
                id="sup-ref"
                value={bookingRef}
                onChange={(e) => setBookingRef(e.target.value)}
                className="tos-input"
              >
                <option value="">None</option>
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.itemName} (#{b.id.slice(0, 8).toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="sup-msg" className="text-xs font-semibold block mb-1" style={{ color: 'var(--tos-ink-soft)' }}>
              Message
            </label>
            <textarea
              id="sup-msg"
              rows={3}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Describe how our team can help..."
              className="tos-input py-3 min-h-[96px]"
              required
            />
          </div>
          <button type="submit" disabled={sending || !text.trim()} className="tos-btn-primary text-xs">
            {sending ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
            <span>Send to support desk</span>
          </button>
        </form>

        <div className="pt-4 border-t space-y-3" style={{ borderColor: 'var(--tos-border)' }}>
          {error ? (
            <QueryErrorState compact message={error} isOffline={isOffline} onRetry={onRetry} />
          ) : loading ? (
            <div className="tos-skeleton h-20" />
          ) : messages.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--tos-ink-muted)' }}>
              No support messages sent yet.
            </p>
          ) : (
            <ul className="space-y-3">
              {[...messages].reverse().map((m, idx) => (
                <li
                  key={`${m.id}-${m.createdAt}-${idx}`}
                  className="tos-card-soft p-4 space-y-1.5"
                  style={
                    m.sender === 'desk'
                      ? { borderLeft: '3px solid #0B332B' }
                      : undefined
                  }
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold" style={{ color: 'var(--tos-gold-ink)' }}>
                        {m.id} · {m.category.replace(/_/g, ' ')}
                      </span>
                      <span className="tos-pill tos-pill-neutral">
                        {m.sender === 'desk' ? 'Operations Desk' : 'You'}
                      </span>
                      {m.bookingRef && (
                        <span className="text-[11px] font-mono" style={{ color: 'var(--tos-ink-muted)' }}>
                          Ref: {m.bookingRef}
                        </span>
                      )}
                    </div>
                    <span className="tos-pill tos-pill-neutral">{m.status.replace(/_/g, ' ')}</span>
                  </div>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--tos-ink)' }}>
                    {m.message}
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--tos-ink-muted)' }}>
                    {m.sender === 'desk' ? 'Replied' : 'Sent'} {formatIstTimestamp(m.createdAt)} IST
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};
