import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ExternalLink, MapPin, ShieldCheck } from 'lucide-react';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import type {
  CustomAffiliatedCard,
  MarketplaceOperatorSummary,
  PartnerContactCard,
} from '@/lib/marketplaceApi';
import { PartnerContactStrip } from './PartnerContactStrip';
import { cn } from '@/lib/utils';

interface LiveAgentCardProps {
  agent: MarketplaceOperatorSummary;
  contact?: PartnerContactCard | null;
  onRequestQuote?: (operatorSlug: string, operatorName: string) => void;
  className?: string;
}

export const LiveAgentCard: React.FC<LiveAgentCardProps> = ({
  agent,
  contact,
  onRequestQuote,
  className,
}) => {
  const { formatPrice } = useCurrency();
  const { trackEvent } = useMarketplace();
  const [logoFailed, setLogoFailed] = React.useState(false);
  const logoSrc = optimizeImageUrl(agent.branding?.logoUrl || agent.logo, 200, 85);
  const displayName = agent.branding?.agencyName || agent.name;
  const initials = displayName
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');

  return (
    <article
      className={cn(
        'flex flex-col justify-between rounded-xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 gap-4 dds-transition hover:border-[var(--dds-border-strong)] hover:shadow-[var(--dds-shadow-raised)]',
        className
      )}
    >
      <div className="space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-12 h-12 rounded-lg bg-[var(--dds-bg-subtle)] border dds-hairline flex items-center justify-center overflow-hidden shrink-0">
              {logoSrc && !logoFailed ? (
                <img
                  src={logoSrc}
                  alt={`${displayName} logo`}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="font-mono text-sm font-bold text-[var(--dds-brand-primary)]">
                  {initials}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                {agent.isMarketplaceVerified && (
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--dds-brand-primary)] shrink-0" aria-hidden="true" />
                )}
                <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[var(--dds-accent-saffron-ink)] font-semibold truncate">
                  {agent.type.replace('_', ' ')}
                </span>
              </div>
              <h3 className="text-base font-semibold text-[var(--dds-ink-primary)] truncate mt-0.5">
                {displayName}
              </h3>
            </div>
          </div>
        </div>

        <p className="text-xs text-[var(--dds-ink-muted)] line-clamp-2 leading-relaxed">
          {agent.branding?.tagline}
        </p>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--dds-ink-secondary)]">
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
            {agent.city || 'Kashmir'}
          </span>
          <span className="font-mono">{agent.counts.packages} pkg</span>
          <span className="font-mono">{agent.counts.hotels} stays</span>
          <span className="font-mono">{agent.counts.experiences} exp</span>
        </div>

        {typeof agent.startingPackagePriceInr === 'number' && agent.startingPackagePriceInr > 0 && (
          <p className="text-xs text-[var(--dds-ink-muted)]">
            Packages from{' '}
            <span className="font-mono font-bold text-[var(--dds-brand-primary)] tabular-nums">
              {formatPrice(agent.startingPackagePriceInr)}
            </span>{' '}
            / person
          </p>
        )}

        <PartnerContactStrip
          orgId={agent.id}
          partnerName={displayName}
          contact={contact}
        />
      </div>

      <div className="flex items-center gap-2 pt-3 border-t dds-hairline">
        <Link
          to={`/operators/${agent.slug}`}
          onClick={() => trackEvent('OPERATOR_VIEW', { organizationId: agent.id })}
          className="flex-1 h-9 px-3 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 dds-transition"
        >
          <span>View Packages</span>
          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
        {onRequestQuote && (
          <button
            type="button"
            onClick={() => onRequestQuote(agent.slug, displayName)}
            className="h-9 px-3 rounded-lg border dds-hairline bg-[var(--dds-bg-surface)] hover:bg-[var(--dds-bg-subtle)] text-xs font-semibold text-[var(--dds-ink-primary)] dds-transition"
          >
            Best Price
          </button>
        )}
      </div>
    </article>
  );
};

interface AffiliatedCustomCardItemProps {
  card: CustomAffiliatedCard;
  contact?: PartnerContactCard | null;
}

export const AffiliatedCustomCardItem: React.FC<AffiliatedCustomCardItemProps> = ({
  card,
  contact,
}) => {
  const { formatPrice } = useCurrency();
  const { trackEvent } = useMarketplace();
  const [imgFailed, setImgFailed] = React.useState(false);
  const imgSrc = optimizeImageUrl(card.imageUrl, 640, 80);

  return (
    <article className="flex flex-col justify-between rounded-xl border border-[#C68B3C]/35 bg-[var(--dds-bg-surface)] overflow-hidden dds-transition hover:shadow-[var(--dds-shadow-raised)]">
      {imgSrc && !imgFailed && (
        <div className="aspect-[16/9] w-full overflow-hidden bg-[var(--dds-bg-subtle)]">
          <img
            src={imgSrc}
            alt={card.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        </div>
      )}
      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded bg-[var(--dds-accent-saffron-soft)] px-2 py-0.5 text-[10px] font-mono uppercase tracking-wider font-semibold text-[var(--dds-accent-saffron-ink)]">
              {card.badge}
            </span>
            <span className="text-[11px] text-[var(--dds-ink-muted)]">{card.destination}</span>
          </div>
          <h3 className="text-base font-semibold text-[var(--dds-ink-primary)]">{card.title}</h3>
          {card.subtitle && (
            <p className="text-xs text-[var(--dds-ink-muted)] line-clamp-2">{card.subtitle}</p>
          )}
          {card.priceInr && (
            <p className="font-mono text-base font-bold text-[var(--dds-ink-primary)] tabular-nums">
              {formatPrice(card.priceInr)}{' '}
              <span className="text-[11px] font-sans font-normal text-[var(--dds-ink-muted)]">
                {card.priceUnitLabel}
              </span>
            </p>
          )}
          {card.organizationId && (
            <PartnerContactStrip
              orgId={card.organizationId}
              partnerName={card.operatorName || card.title}
              contact={contact}
              compact
            />
          )}
        </div>

        {card.externalUrl ? (
          <a
            href={card.externalUrl}
            target="_blank"
            rel="noopener noreferrer sponsored"
            onClick={() => trackEvent('AFFILIATE_REDIRECT', { organizationId: card.organizationId })}
            className="h-9 px-4 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 dds-transition"
          >
            <span>{card.ctaLabel}</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        ) : (
          <Link
            to={card.ctaHref}
            className="h-9 px-4 rounded-lg bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 dds-transition"
          >
            <span>{card.ctaLabel}</span>
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>
    </article>
  );
};
