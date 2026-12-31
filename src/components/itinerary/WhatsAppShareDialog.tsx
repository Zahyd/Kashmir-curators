import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  Lock,
  MessageSquare,
  Send,
  AlertCircle,
} from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/lib/api';
import { getSalesAuthHeaders } from '@/lib/salesApi';
import { cn } from '@/lib/utils';
import {
  buildLocalWhatsAppPreviewText,
  type ItineraryEnvelope,
  type ShareWhatsAppResponse,
  type WhatsAppShareMode,
} from './types';

interface WhatsAppShareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inquiryId: string;
  customerName: string;
  defaultPhone: string;
  destination: string;
  duration: string;
  travelers: string;
  agencyName: string;
  sellingPriceInr: number;
  depositInr?: number | null;
  envelope: ItineraryEnvelope;
  shareUrl: string;
  onEnsureSaved: () => Promise<string | null>;
}

const SHARE_MODES: Array<{ value: WhatsAppShareMode; label: string; hint: string }> = [
  { value: 'FULL_SUMMARY', label: 'Full Day-Wise', hint: 'Highlights, stays, quote & link' },
  { value: 'QUICK_LINK', label: 'Quick Link', hint: 'Short note + proposal link' },
  { value: 'PAYMENT_REMINDER', label: 'Payment Update', hint: 'Hold deposit + checkout link' },
];

export const WhatsAppShareDialog: React.FC<WhatsAppShareDialogProps> = ({
  open,
  onOpenChange,
  inquiryId,
  customerName,
  defaultPhone,
  destination,
  duration,
  travelers,
  agencyName,
  sellingPriceInr,
  depositInr,
  envelope,
  shareUrl,
  onEnsureSaved,
}) => {
  const [phone, setPhone] = useState(defaultPhone || '');
  const [mode, setMode] = useState<WhatsAppShareMode>('FULL_SUMMARY');
  const [customNote, setCustomNote] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ShareWhatsAppResponse | null>(null);
  const [copiedKey, setCopiedKey] = useState<'msg' | 'link' | null>(null);

  useEffect(() => {
    if (open) {
      setPhone(defaultPhone || '');
      setErrorMsg(null);
      setResult(null);
    }
  }, [open, defaultPhone]);

  const previewText = useMemo(() => {
    if (result?.messageText) return result.messageText;
    return buildLocalWhatsAppPreviewText({
      agencyName,
      customerName,
      destination,
      duration,
      travelers,
      sellingPriceInr,
      depositInr,
      envelope,
      shareUrl,
      mode,
      customNote,
    });
  }, [
    result?.messageText,
    agencyName,
    customerName,
    destination,
    duration,
    travelers,
    sellingPriceInr,
    depositInr,
    envelope,
    shareUrl,
    mode,
    customNote,
  ]);

  const handleCopy = async (text: string, key: 'msg' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success(key === 'link' ? 'Proposal link copied' : 'WhatsApp message copied');
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      toast.error('Clipboard permission denied. Select and copy manually.');
    }
  };

  const handleShare = async () => {
    setErrorMsg(null);
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      setErrorMsg('Enter a valid WhatsApp number (7–15 digits, including country code if outside India).');
      return;
    }

    setIsSending(true);
    try {
      const savedId = await onEnsureSaved();
      const targetId = savedId || inquiryId;
      if (!targetId) {
        throw new Error('Could not save itinerary before sharing. Please save first.');
      }

      const res = await fetch(`${API_BASE_URL}/inquiries/${encodeURIComponent(targetId)}/share-whatsapp`, {
        method: 'POST',
        headers: getSalesAuthHeaders(),
        body: JSON.stringify({
          phone: phone.trim(),
          mode,
          customNote: customNote.trim() || undefined,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as Partial<ShareWhatsAppResponse> & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || `Failed to prepare WhatsApp share (${res.status})`);
      }

      setResult(data as ShareWhatsAppResponse);
      if (data.delivered) {
        toast.success('Itinerary delivered via WhatsApp & logged to CRM.');
      } else {
        toast.info('Logged to CRM. Open WhatsApp below to send the prepared message.');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to share itinerary on WhatsApp.';
      setErrorMsg(message);
      toast.error(message);
    } finally {
      setIsSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="ws-shell max-w-2xl rounded-2xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-0 overflow-hidden shadow-2xl">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/70">
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-[var(--ws-ink)]">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)]">
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
            </span>
            Share Itinerary on WhatsApp
          </DialogTitle>
          <DialogDescription className="text-xs text-[var(--ws-ink-muted)] flex flex-wrap items-center gap-2 pt-0.5">
            <span>Auto-saves your latest changes and logs the outbound share to CRM.</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--ws-gold-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ws-gold-ink)]">
              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
              Net costs stripped on server
            </span>
          </DialogDescription>
        </DialogHeader>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* Format Mode Selector */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {SHARE_MODES.map((item) => {
              const active = mode === item.value;
              return (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => {
                    setMode(item.value);
                    setResult(null);
                  }}
                  aria-pressed={active}
                  className={cn(
                    'rounded-xl border px-3 py-2.5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ws-pine)]',
                    active
                      ? 'border-[var(--ws-pine)] bg-[var(--ws-pine-soft)] text-[var(--ws-ink)]'
                      : 'border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-[var(--ws-ink-soft)] hover:border-[var(--ws-pine)]/50'
                  )}
                >
                  <p className="text-xs font-semibold">{item.label}</p>
                  <p className="text-[11px] text-[var(--ws-ink-muted)] mt-0.5">{item.hint}</p>
                </button>
              );
            })}
          </div>

          {/* Phone & Personal Intro */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="wa-recipient-phone" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                Tourist WhatsApp Number
              </label>
              <Input
                id="wa-recipient-phone"
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setResult(null);
                }}
                placeholder="+91 98765 43210"
                className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-sm font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="wa-custom-note" className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                Opening Line (optional)
              </label>
              <Input
                id="wa-custom-note"
                value={customNote}
                onChange={(e) => {
                  setCustomNote(e.target.value);
                  setResult(null);
                }}
                placeholder="e.g. Updated with heated room as discussed"
                className="h-10 rounded-xl border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-sm"
              />
            </div>
          </div>

          {/* Customer-Safe WhatsApp Bubble Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[var(--ws-ink-soft)]">
                Customer-Safe Message Preview
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCopy(result?.shareUrl || shareUrl, 'link')}
                  className="h-7 rounded-lg px-2 text-[11px] gap-1"
                >
                  {copiedKey === 'link' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  Copy link
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCopy(previewText, 'msg')}
                  className="h-7 rounded-lg px-2 text-[11px] gap-1"
                >
                  {copiedKey === 'msg' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  Copy message
                </Button>
              </div>
            </div>
            <Textarea
              readOnly
              value={previewText}
              aria-label="WhatsApp message preview"
              rows={9}
              className="rounded-xl border border-[var(--ws-ok-ink)]/20 bg-[var(--ws-ok-bg)]/45 text-[var(--ws-ink)] font-sans text-xs leading-relaxed resize-none"
            />
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-xl border border-[var(--ws-err-ink)]/30 bg-[var(--ws-err-bg)] px-3.5 py-2.5 text-xs text-[var(--ws-err-ink)] flex items-start gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Post-Send Result Banner (Honest delivery vs manual fallback) */}
          {result && (
            <div
              role="status"
              data-testid="whatsapp-share-result"
              className={cn(
                'rounded-xl border p-4 space-y-3',
                result.delivered
                  ? 'border-[var(--ws-ok-ink)]/30 bg-[var(--ws-ok-bg)]/60 text-[var(--ws-ok-ink)]'
                  : 'border-[var(--ws-gold)]/50 bg-[var(--ws-gold-soft)] text-[var(--ws-gold-ink)]'
              )}
            >
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-0.5 text-xs">
                  <p className="font-semibold">
                    {result.delivered
                      ? 'Delivered via WhatsApp Business API & logged to CRM'
                      : 'Logged to CRM — Open WhatsApp to send'}
                  </p>
                  <p className="opacity-85">
                    {result.delivered
                      ? `Outbound message recorded for ${phone.trim()}.`
                      : 'Automated WhatsApp Business delivery is not active on this server. Your share event is logged; launch WhatsApp below with the pre-filled proposal.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <a
                  href={result.manualFallbackUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-[var(--ws-pine)] px-4 text-xs font-semibold text-[var(--ws-on-pine)] hover:bg-[var(--ws-pine-hover)] transition-colors"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Open WhatsApp to send
                </a>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => handleCopy(result.messageText, 'msg')}
                  className="h-9 rounded-xl border-current/25 bg-transparent text-xs font-semibold"
                >
                  Copy message
                </Button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 px-6 py-4 border-t border-[var(--ws-border)] bg-[var(--ws-surface-soft)]/50">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="h-10 rounded-xl border-[var(--ws-border-strong)] text-xs font-semibold"
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={handleShare}
            disabled={isSending}
            className="h-10 rounded-xl bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] px-5 text-xs font-semibold gap-1.5"
          >
            {isSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            {result ? 'Re-log & Prepare Again' : 'Send via WhatsApp & Log to CRM'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
