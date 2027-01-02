import { useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { API_BASE_URL } from '@/lib/api';
import { toast } from 'sonner';

interface SupplierWhatsAppConfirmButtonProps {
  entityType: 'HOTEL_RESERVATION' | 'BOOKING' | 'CAB_RESERVATION';
  entityId: string;
  supplierName?: string;
  supplierPhone?: string;
  ttlHours?: number;
  className?: string;
  size?: 'sm' | 'default';
}

interface IssuedLink {
  tokenUrl: string;
  waUrl: string;
  whatsappSent: boolean;
  expiresAt: string;
}

export function SupplierWhatsAppConfirmButton({
  entityType,
  entityId,
  supplierName,
  supplierPhone,
  ttlHours = 48,
  className,
  size = 'sm',
}: SupplierWhatsAppConfirmButtonProps) {
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<IssuedLink | null>(null);
  const [copied, setCopied] = useState(false);

  const issue = async () => {
    setBusy(true);
    try {
      const token = localStorage.getItem('token') || localStorage.getItem('kc_team_token') || '';
      const res = await fetch(`${API_BASE_URL}/supplier-confirm/links`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          entityType,
          entityId,
          ...(supplierName ? { supplierName } : {}),
          ...(supplierPhone ? { supplierPhone } : {}),
          ttlHours,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error || 'Could not generate WhatsApp confirmation link.');
        return;
      }
      setIssued({
        tokenUrl: data.tokenUrl,
        waUrl: data.waUrl,
        whatsappSent: Boolean(data.whatsappSent),
        expiresAt: data.expiresAt,
      });
      toast.success(
        data.whatsappSent
          ? '1-tap confirmation sent via WhatsApp API.'
          : '1-tap link ready — tap Open WhatsApp to send.'
      );
    } catch {
      toast.error('Network error while creating confirmation link.');
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async () => {
    if (!issued?.tokenUrl) return;
    try {
      await navigator.clipboard.writeText(issued.tokenUrl);
      setCopied(true);
      toast.success('Confirmation link copied.');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Could not copy link.');
    }
  };

  if (issued) {
    return (
      <div className={`inline-flex flex-wrap items-center gap-1.5 ${className || ''}`}>
        <a
          href={issued.waUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-semibold bg-[#E5F3EB] text-[#14532D] hover:opacity-90 border border-emerald-700/20"
        >
          <ExternalLink className="w-3 h-3" aria-hidden="true" />
          <span>Open WhatsApp</span>
        </a>
        <Button type="button" size="sm" variant="outline" onClick={() => void copyLink()} className="h-8 px-2 text-[11px] gap-1">
          {copied ? <Check className="w-3 h-3" aria-hidden="true" /> : <Copy className="w-3 h-3" aria-hidden="true" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </Button>
      </div>
    );
  }

  return (
    <Button
      type="button"
      size={size}
      variant="outline"
      disabled={busy}
      onClick={() => void issue()}
      className={`gap-1.5 border-emerald-600/35 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-500/15 ${className || ''}`}
    >
      {busy ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <MessageCircle className="w-3.5 h-3.5" aria-hidden="true" />
      )}
      <span>WhatsApp Confirm Link</span>
    </Button>
  );
}
