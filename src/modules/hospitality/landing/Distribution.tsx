import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, BadgeCheck, BedDouble } from 'lucide-react';
import { useInView } from 'motion/react';
import { SkeletonPreset } from '@/components/dds/SkeletonPreset';
import { ErrorRecoveryBanner } from '@/components/dds/EmptyState';
import { useMarketplaceHome } from '@/hooks/useMarketplaceHome';
import { useCurrency } from '@/contexts/CurrencyContext';
import { optimizeImageUrl } from '@/lib/imageOptimizer';
import type { MarketplaceProduct } from '@/lib/marketplaceApi';
import type { PartnerPublication } from './publication';

function Listing({ stay }: { stay: MarketplaceProduct }) {
  const { formatPrice } = useCurrency();
  const [broken, setBroken] = useState(false);
  const src = stay.image || stay.images?.[0];
  const thumb = optimizeImageUrl(src, 240);
  const large = optimizeImageUrl(src, 480);
  const [path, query] = stay.detailHref.split('?');
  const params = new URLSearchParams(query);
  if (stay.organization?.slug) params.set('operatorSlug', stay.organization.slug);
  return <Link className="crs-listing" to={{ pathname: path, search: params.toString() }}>
    <span className="crs-listing-image">
      {thumb && !broken ? <img alt="" width="240" height="180" loading="lazy" decoding="async"
        src={thumb} srcSet={large === thumb ? undefined : `${thumb} 240w, ${large} 480w`}
        sizes="(max-width:600px) 80px, 136px" onError={() => setBroken(true)}/> : <BedDouble/>}
    </span>
    <span>
      <strong>{stay.title}</strong>
      <span>{[stay.destination, stay.organization?.name].filter(Boolean).join(' · ')}</span>
      {stay.priceInr > 0 && stay.priceUnitLabel && <span>{formatPrice(stay.priceInr)} {stay.priceUnitLabel}</span>}
    </span>
    <ArrowUpRight size={19} aria-hidden="true"/>
  </Link>;
}

function MarketplaceExamples({ approvedLogoOrganizationIds }: Pick<PartnerPublication, 'approvedLogoOrganizationIds'>) {
  const { data, isLoading, isError, refetch, isFetching } = useMarketplaceHome();
  if (isLoading) return <SkeletonPreset variant="row" count={3}/>;
  if (isError || !data) return <ErrorRecoveryBanner title="Listings are temporarily unavailable"
    message="You can still register a property or explore the product tour." onRetry={() => void refetch()} retrying={isFetching}/>;

  const stays = [...new Map([...(data.stays ?? []), ...(data.houseboats ?? [])]
    .filter(stay => stay.title && /^\/(?!\/)/.test(stay.detailHref))
    .map(stay => [`${stay.itemType}:${stay.id}`, stay])).values()].slice(0, 3);
  const agents = (data.agents ?? []).filter(org => org.isMarketplaceVerified && org.slug && org.name);
  const affiliations = new Set(data.affiliatedCustomCards?.filter(card => card.verified).map(card => card.organizationId));
  const hotels = data.stats?.hotelsCount;
  const operators = data.stats?.verifiedOperatorsCount;
  return <>
    {stays.length ? stays.map(stay => <Listing key={`${stay.itemType}:${stay.id}`} stay={stay}/>) :
      <p className="crs-empty-listings">There are no published stays to preview right now.</p>}
    {(hotels > 0 || operators > 0) && <p className="crs-network-size">
      {[
        hotels > 0 && `${hotels.toLocaleString('en-IN')} verified hotel listing${hotels === 1 ? '' : 's'}`,
        operators > 0 && `${operators.toLocaleString('en-IN')} verified operator${operators === 1 ? '' : 's'}`,
      ].filter(Boolean).join(' · ')} on the marketplace
    </p>}
    {agents.length > 0 && <div className="crs-operators">
      {agents.slice(0, 3).map(org => {
        const logo = org.branding?.logoUrl || org.logo;
        return <Link key={org.id} to={`/operators/${encodeURIComponent(org.slug)}`}>
          {logo && approvedLogoOrganizationIds.includes(org.id) &&
            <img loading="lazy" alt="" src={optimizeImageUrl(logo, 120)} width={36} height={36}
              onError={event => { event.currentTarget.hidden = true; }}/>}
          <BadgeCheck size={15} aria-hidden="true"/>
          <span className="sr-only">Verified operator: </span>{org.name}
          {affiliations.has(org.id) && <span> · Affiliated</span>}
        </Link>;
      })}
    </div>}
  </>;
}

export function Distribution({ publication }: { publication: PartnerPublication }) {
  const preview = useRef<HTMLDivElement>(null);
  const approaching = useInView(preview, { once: true, margin: '500px 0px' });
  return <>
    <section id="distribution" className="kc-section kc-wrap kc-grid crs-distribution" aria-labelledby="network-title">
      <div>
        <h2 id="network-title">Where guests <em>find you.</em></h2>
        <p>Travellers can discover a published stay alongside the destination, compare offers and send a reservation request.</p>
        <p>Affiliated travel agents can include eligible stays in their itineraries. Your agreements determine who can offer your rooms and at which rates.</p>
        <Link className="kc-link" to="/explore?tab=stays">Browse the marketplace <ArrowUpRight size={17}/></Link>
      </div>
      <div ref={preview} className="crs-listings">
        {approaching ? <MarketplaceExamples approvedLogoOrganizationIds={publication.approvedLogoOrganizationIds}/> : <SkeletonPreset variant="row" count={3}/>}
      </div>
    </section>
    {publication.testimonials.length > 0 && <section className="kc-section kc-wrap crs-voices" aria-label="Hotelier testimonials">
      {publication.testimonials.slice(0, 3).map(item => <figure key={`${item.property}:${item.name}`}>
        <blockquote>“{item.quote}”</blockquote><figcaption>{item.name} · {item.property}</figcaption>
      </figure>)}
    </section>}
  </>;
}
