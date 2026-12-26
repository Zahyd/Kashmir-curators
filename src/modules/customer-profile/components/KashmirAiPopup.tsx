import React, { useState, useRef, useEffect } from 'react';
import {
  Sparkles,
  Send,
  X,
  RotateCcw,
  Loader2,
  Minimize2,
  AlertTriangle,
} from 'lucide-react';
import { API_BASE_URL } from '@/lib/api';
import { BRAND_CONFIG } from '@/config/brand';
import type { CustomerBooking, CustomerInquiry, LiveAdvisoryItem } from '../types';

export interface AiChatMsg {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  time: string;
  provider?: string;
  requiresConfirmation?: boolean;
  pendingPrompt?: string;
}

interface KashmirAiPopupProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  user: { id?: string; name?: string; email?: string } | null;
  token: string | null;
  bookings: CustomerBooking[];
  inquiries: CustomerInquiry[];
  walletBalance: number;
  advisories: LiveAdvisoryItem[];
  prefillPrompt?: string;
  onPrefillConsumed?: () => void;
  onEscalateToOps?: (msg: string) => void;
}

const MUTATION_PATTERN = /\b(cancel|modify|change\s+dates|reschedule|refund|pay|charge|book\s+now)\b/i;

export const KashmirAiPopup: React.FC<KashmirAiPopupProps> = ({
  open,
  onOpenChange,
  user,
  token,
  bookings,
  inquiries,
  walletBalance,
  advisories,
  prefillPrompt,
  onPrefillConsumed,
  onEscalateToOps,
}) => {
  const [messages, setMessages] = useState<AiChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [pendingActionText, setPendingActionText] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending, open]);

  useEffect(() => {
    if (open && prefillPrompt?.trim()) {
      setInput(prefillPrompt);
      onPrefillConsumed?.();
    }
  }, [open, prefillPrompt, onPrefillConsumed]);

  const executeChat = async (textToSend: string, confirmedEscalation = false) => {
    const nowStr = new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const userMsg: AiChatMsg = { id: `u-${Date.now()}`, sender: 'user', text: textToSend, time: nowStr };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setPendingActionText(null);
    setIsSending(true);

    if (confirmedEscalation) {
      onEscalateToOps?.(textToSend);
    }

    try {
      const res = await fetch(`${API_BASE_URL}/ai/concierge-chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          message: textToSend,
          history: nextHistory.slice(-6).map((m) => ({ sender: m.sender, text: m.text })),
        }),
      });
      if (!res.ok) throw new Error('AI service unavailable');
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: 'assistant',
          text: String(data.reply || 'No response received.'),
          time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          provider: data.provider === 'GEMINI_2_5_FLASH' ? 'Gemini' : 'Grounded',
        },
      ]);
    } catch {
      const advSummary = advisories.length > 0
        ? advisories.slice(0, 2).map((a) => `${a.location}: ${a.status}`).join('; ')
        : 'No published advisories right now';
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          sender: 'assistant',
          text: `The AI service is temporarily unreachable. Your loaded account shows ${bookings.length} booking(s), ${inquiries.length} proposal(s), and ₹${walletBalance.toLocaleString('en-IN')} in wallet credit. Advisories: ${advSummary}.`,
          time: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          provider: 'Offline summary',
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const handleSend = (override?: string) => {
    const text = (override ?? input).trim();
    if (!text || isSending) return;
    if (MUTATION_PATTERN.test(text)) {
      setPendingActionText(text);
      return;
    }
    void executeChat(text, false);
  };

  const phoneDigits = BRAND_CONFIG.supportPhoneE164.replace(/[^0-9]/g, '');

  return (
    <div className="fixed bottom-20 right-4 lg:bottom-6 lg:right-6 z-40 flex flex-col items-end">
      {open && (
        <section
          aria-label="Kashmir Curators AI Concierge"
          className="mb-3 w-[calc(100vw-2rem)] sm:w-[380px] h-[490px] max-h-[70vh] rounded-3xl overflow-hidden flex flex-col text-left border"
          style={{
            background: 'var(--tos-surface)',
            borderColor: 'var(--tos-border-strong)',
            boxShadow: 'var(--tos-shadow-hero)',
          }}
        >
          <header
            className="px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0"
            style={{ background: 'var(--tos-pine)', color: 'var(--tos-on-pine)', borderColor: 'var(--tos-border)' }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <Sparkles className="w-4 h-4 shrink-0 text-[#EFD59F]" aria-hidden="true" />
              <div className="min-w-0">
                <h3 className="text-sm font-semibold truncate">Concierge Assistant</h3>
                <p className="text-[11px] opacity-80 truncate">Read-only until you confirm requests</p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMessages([])}
                  aria-label="Clear conversation"
                  className="p-1.5 rounded-lg hover:bg-white/15"
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="Minimize assistant"
                className="p-1.5 rounded-lg hover:bg-white/15"
              >
                <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {messages.length === 0 && !pendingActionText && (
              <div className="h-full flex flex-col justify-center items-center text-center gap-3 px-2">
                <p className="tos-display text-base font-semibold" style={{ color: 'var(--tos-ink)' }}>
                  How can I help, {(user?.name || 'traveller').split(' ')[0]}?
                </p>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
                  Ask about your bookings, published advisories, stays, or packing. Booking modifications always require explicit confirmation.
                </p>
                <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                  {['My bookings & wallet', 'Travel advisories', 'Gulmarg packing tips'].map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => handleSend(q)}
                      className="tos-tab-chip text-xs min-h-[34px] px-3"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m) => (
              <div key={m.id} className={m.sender === 'user' ? 'flex flex-col items-end' : 'flex flex-col items-start'}>
                <div
                  className="max-w-[88%] px-3.5 py-2.5 rounded-2xl text-xs leading-relaxed whitespace-pre-line"
                  style={
                    m.sender === 'user'
                      ? { background: 'var(--tos-pine)', color: 'var(--tos-on-pine)' }
                      : { background: 'var(--tos-surface-soft)', color: 'var(--tos-ink)' }
                  }
                >
                  {m.text}
                </div>
                <span className="text-[10px] mt-1 px-1" style={{ color: 'var(--tos-ink-muted)' }}>
                  {m.time}{m.provider ? ` · ${m.provider}` : ''}
                </span>
              </div>
            ))}

            {pendingActionText && (
              <div
                role="alertdialog"
                aria-label="Confirm request before sending"
                className="p-3.5 rounded-2xl border space-y-2.5 text-xs"
                style={{ background: 'var(--tos-warn-bg)', borderColor: 'var(--tos-gold)', color: 'var(--tos-ink)' }}
              >
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--tos-warn-ink)' }} aria-hidden="true" />
                  <span>Confirm before sending</span>
                </p>
                <p>
                  This looks like a booking or payment action: “{pendingActionText}”. I will not cancel or charge anything automatically — confirm only to forward this request for desk review.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void executeChat(pendingActionText, true)}
                    className="tos-btn-primary text-xs min-h-[34px] px-3"
                  >
                    Confirm & ask desk
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingActionText(null)}
                    className="tos-btn-secondary text-xs min-h-[34px] px-3"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {isSending && (
              <div className="inline-flex items-center gap-2 px-3 py-2 rounded-2xl text-xs" style={{ background: 'var(--tos-surface-soft)', color: 'var(--tos-ink-muted)' }}>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Checking your records…</span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div className="p-3 border-t space-y-2 shrink-0" style={{ borderColor: 'var(--tos-border)' }}>
            <div className="flex items-center gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSend()}
                placeholder="Ask about your trip or Kashmir..."
                aria-label="Message concierge assistant"
                className="tos-input flex-1"
              />
              <button
                type="button"
                disabled={isSending || !input.trim()}
                onClick={() => handleSend()}
                aria-label="Send message"
                className="w-11 h-11 rounded-full inline-flex items-center justify-center shrink-0 disabled:opacity-50"
                style={{ background: 'var(--tos-pine)', color: 'var(--tos-on-pine)' }}
              >
                <Send className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex items-center justify-between text-[11px] px-1" style={{ color: 'var(--tos-ink-muted)' }}>
              <span>Need a coordinator?</span>
              <a
                href={`https://wa.me/${phoneDigits}`}
                target="_blank"
                rel="noreferrer"
                className="font-semibold hover:underline"
                style={{ color: 'var(--tos-accent-ink)' }}
              >
                WhatsApp desk
              </a>
            </div>
          </div>
        </section>
      )}

      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-label={open ? 'Close concierge assistant' : 'Open concierge assistant'}
        className="inline-flex items-center gap-2 h-11 px-4 rounded-full font-semibold text-xs border transition-transform hover:scale-[1.02]"
        style={
          open
            ? { background: 'var(--tos-surface)', borderColor: 'var(--tos-border-strong)', color: 'var(--tos-ink)', boxShadow: 'var(--tos-shadow-card)' }
            : { background: 'var(--tos-pine)', borderColor: 'var(--tos-pine)', color: 'var(--tos-on-pine)', boxShadow: 'var(--tos-shadow-hero)' }
        }
      >
        {open ? (
          <>
            <X className="w-4 h-4" aria-hidden="true" />
            <span>Close</span>
          </>
        ) : (
          <>
            <Sparkles className="w-4 h-4 text-[#EFD59F]" aria-hidden="true" />
            <span>Concierge</span>
          </>
        )}
      </button>
    </div>
  );
};
