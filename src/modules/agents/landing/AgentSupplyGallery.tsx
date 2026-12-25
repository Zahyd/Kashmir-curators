import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { Landscape } from '@/components/marketplace/ValleyScenes';
import { useCurrency } from '@/contexts/CurrencyContext';

interface AgentSupplyGalleryProps {
  hotelsCount?: number;
  packagesCount?: number;
  cabsCount?: number;
  minPackagePrice?: number;
}

export function AgentSupplyGallery({
  hotelsCount = 0,
  packagesCount = 0,
  cabsCount = 0,
  minPackagePrice = 24500,
}: AgentSupplyGalleryProps) {
  const { formatPrice } = useCurrency();

  return (
    <section id="supply" className="pt-section kc-wrap" aria-labelledby="agent-supply-title">
      <div className="pt-heading-row">
        <div className="pt-heading-copy">
          <p className="pt-eyebrow">Direct Kashmir Ground Supply</p>
          <h2 id="agent-supply-title" className="pt-h2">
            Contracted supply, <em>ready to quote.</em>
          </h2>
          <p className="pt-lead">
            Build complete Valley circuits from audited hotels, heritage houseboats, ready-to-brand itineraries, and commercial 4x4 winter fleets.
          </p>
        </div>
        <Link to="/agent/apply" className="pt-link">
          <span>Request wholesale access</span>
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>

      <div className="pt-gallery">
        <article className="pt-gallery-card">
          <div className="pt-gallery-media">
            <Landscape name="lounge" widths={[640, 1280, 1920]} sizes="(max-width:680px) 92vw, 31vw" alt="Timber resort lounge interior in Srinagar" />
            <span className="pt-gallery-chip">{hotelsCount} properties indexed</span>
          </div>
          <div className="pt-gallery-body">
            <h3 className="pt-h3">Ski Chalets &amp; Heritage Houseboats</h3>
            <p className="pt-muted">
              Contracted seasonal blocks across Gulmarg, Nigeen Lake, and Pahalgam with direct reception CRS confirmation.
            </p>
          </div>
        </article>

        <article className="pt-gallery-card">
          <div className="pt-gallery-media">
            <Landscape name="dal" widths={[640, 1280, 1920]} sizes="(max-width:680px) 92vw, 31vw" alt="Dal Lake beneath the Zabarwan mountains in Srinagar" />
            <span className="pt-gallery-chip">{packagesCount} active packages</span>
          </div>
          <div className="pt-gallery-body">
            <h3 className="pt-h3">Ready-to-Quote Tour Circuits</h3>
            <p className="pt-muted">
              Wholesale baselines starting from {formatPrice(minPackagePrice)} with customizable white-label margins for every season.
            </p>
          </div>
        </article>

        <article className="pt-gallery-card">
          <div className="pt-gallery-media">
            <img
              src="/images/tourist_innova.png"
              alt="Commercial Toyota Innova Crysta ready for Kashmir mountain corridors"
              loading="lazy"
              decoding="async"
              width={640}
              height={400}
            />
            <span className="pt-gallery-chip">{cabsCount} commercial cabs</span>
          </div>
          <div className="pt-gallery-body">
            <h3 className="pt-h3">Verified 4x4 &amp; Winter Snow Fleet</h3>
            <p className="pt-muted">
              Permit Crystas, Fortuners, and Urbanias with verified chauffeurs and anti-skid snow chain dispatch for alpine passes.
            </p>
          </div>
        </article>
      </div>
    </section>
  );
}
