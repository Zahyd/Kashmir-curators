import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Lock, Phone, Mail, MessageCircle, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import type { PartnerContactCard } from '@/lib/marketplaceApi';
import { BRAND_CONFIG } from '@/config/brand';
import { cn } from '@/lib/utils';

interface PartnerContactStripProps {
  orgId?: string | null;
  partnerName?: string;
  contact?: PartnerContactCard | null;
  compact?: boolean;
  className?: string;
}

function toWhatsAppHref(rawPhone: string, partnerName?: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  const full = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(
    `Hello ${partnerName || 'Partner'}, I found your listing on ${BRAND_CONFIG.name} and would like to enquire.`
  );
  return `https://wa.me/${full}?text=${text}`;
}

export const PartnerContactStrip: React.FC<PartnerContactStripProps> = ({
  orgId,
  partnerName,
  contact,
  compact = false,
  className,
}) => {
  const { isAuthenticated } = useAuth();
  const { trackEvent } = useMarketplace();
  const location = useLocation();

  const returnTo = `${location.pathname}${location.search}`;
  const authHref = `/auth?mode=login&redirect=${encodeURIComponent(returnTo)}&intent=contact`;

  if (!isAuthenticated) {
    return (
      <Link
        to={authHref}
        className={cn(
          'flex items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--dds-border-strong)] bg-[var(--dds-bg-subtle)] px-3 py-2 text-xs text-[var(--dds-ink-secondary)] hover:border-[var(--dds-brand-primary)] hover:text-[var(--dds-brand-primary)] dds-transition dds-focus-ring',
          className
        )}
      >
        <span className="inline-flex items-center gap-1.5 min-w-0">
          <Lock className="w-3.5 h-3.5 shrink-0 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
          <span className="truncate font-medium">Sign in for direct phone &amp; WhatsApp</span>
        </span>
        <span className="font-semibold text-[var(--dds-brand-primary)] shrink-0">Unlock →</span>
      </Link>
    );
  }

  const directPhone = contact?.phone || null;
  const directWhatsapp = contact?.whatsapp || directPhone;
  const directEmail = contact?.email || null;
  const hasAnyDirect = Boolean(directPhone || directWhatsapp || directEmail);

  if (!hasAnyDirect) {
    return (
      <div
        className={cn(
          'flex items-center justify-between gap-2 rounded-lg border dds-hairline bg-[var(--dds-bg-subtle)] px-3 py-2 text-xs',
          className
        )}
      >
        <span className="inline-flex items-center gap-1.5 text-[var(--dds-ink-secondary)] truncate">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[var(--dds-brand-primary)]" aria-hidden="true" />
          <span className="truncate">Concierge desk: {BRAND_CONFIG.supportPhoneDisplay}</span>
        </span>
        <a
          href={`tel:${BRAND_CONFIG.supportPhoneE164}`}
          onClick={() => trackEvent('PARTNER_CONTACT_VIEW', { organizationId: orgId || null, metadata: { channel: 'concierge_phone' } })}
          className="font-semibold text-[var(--dds-brand-primary)] hover:underline shrink-0"
        >
          Call
        </a>
      </div>
    );
  }

  return (
    <div
      data-testid="partner-contact-revealed"
      className={cn(
        'rounded-lg border border-[var(--dds-brand-primary)]/25 bg-[var(--dds-brand-primary-soft)] px-3 py-2 space-y-1.5',
        className
      )}
    >
      {!compact && (
        <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--dds-brand-primary)]">
          <span className="inline-flex items-center gap-1 truncate">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">Direct Verified Contact</span>
          </span>
          {contact?.licenseNumber && (
            <span className="font-mono text-[10px] text-[var(--dds-ink-muted)] shrink-0">
              Lic: {contact.licenseNumber}
            </span>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {directPhone && (
          <a
            href={`tel:${directPhone.replace(/\s+/g, '')}`}
            onClick={() =>
              trackEvent('PARTNER_CONTACT_VIEW', {
                organizationId: orgId || null,
                metadata: { channel: 'phone' },
              })
            }
            className="inline-flex items-center gap-1 rounded-md bg-[var(--dds-bg-surface)] border dds-hairline px-2 py-1 text-[11px] font-semibold text-[var(--dds-ink-primary)] hover:border-[var(--dds-brand-primary)] dds-transition"
          >
            <Phone className="w-3 h-3 text-[var(--dds-brand-primary)]" aria-hidden="true" />
            <span className="font-mono">{directPhone}</span>
          </a>
        )}
        {directWhatsapp && (
          <a
            href={toWhatsAppHref(directWhatsapp, partnerName)}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() =>
              trackEvent('PARTNER_CONTACT_VIEW', {
                organizationId: orgId || null,
                metadata: { channel: 'whatsapp' },
              })
            }
            className="inline-flex items-center gap-1 rounded-md bg-[#163D32] px-2 py-1 text-[11px] font-semibold text-[#FAF9F6] hover:bg-[#0F2B23] dds-transition"
          >
            <MessageCircle className="w-3 h-3" aria-hidden="true" />
            <span>WhatsApp</span>
          </a>
        )}
        {directEmail && (
          <a
            href={`mailto:${directEmail}`}
            onClick={() =>
              trackEvent('PARTNER_CONTACT_VIEW', {
                organizationId: orgId || null,
                metadata: { channel: 'email' },
              })
            }
            className="inline-flex items-center gap-1 rounded-md bg-[var(--dds-bg-surface)] border dds-hairline px-2 py-1 text-[11px] font-medium text-[var(--dds-ink-secondary)] hover:text-[var(--dds-ink-primary)] truncate max-w-[190px] dds-transition"
          >
            <Mail className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{directEmail}</span>
          </a>
        )}
      </div>
    </div>
  );
};
