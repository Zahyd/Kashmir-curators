import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';

const FLEET_TIERS = [
  {
    name: 'Toyota Innova Crysta',
    tag: 'Most requested',
    image: '/images/tourist_innova.png',
    caption: 'Family airport pickups, Srinagar circuits, and multi-day valley charters.',
  },
  {
    name: '4x4 Fortuner & Snow SUV',
    tag: 'Winter pass ready',
    image: '/images/tourist_fortuner.png',
    caption: 'High-clearance alpine vehicles equipped for Tangmarg and Gulmarg snow chains.',
  },
  {
    name: 'Force Urbania & Tempo',
    tag: 'Group charters',
    image: '/images/tourist_urbania.png',
    caption: 'Spacious group transfers for corporate retreats, weddings, and outbound tours.',
  },
] as const;

export function ChauffeurFleetGallery({ canAccessDriverPortal }: { canAccessDriverPortal: boolean }) {
  return (
    <section id="fleet" className="pt-section kc-wrap" aria-labelledby="driver-fleet-title">
      <div className="pt-heading-row">
        <div className="pt-heading-copy">
          <p className="pt-eyebrow">Verified Fleet Classes</p>
          <h2 id="driver-fleet-title" className="pt-h2">
            Built for every <em>mountain corridor.</em>
          </h2>
          <p className="pt-lead">
            List your commercial permit sedan, MPV, 4x4 SUV, or luxury group van after document and union verification.
          </p>
        </div>
        <Link to={canAccessDriverPortal ? '/driver' : '/vendor?mode=apply'} className="pt-link">
          <span>{canAccessDriverPortal ? 'Manage cockpit' : 'Register a fleet'}</span>
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      </div>

      <div className="pt-gallery">
        {FLEET_TIERS.map((tier) => (
          <article key={tier.name} className="pt-gallery-card">
            <div className="pt-gallery-media">
              <img
                src={tier.image}
                alt={tier.name}
                loading="lazy"
                decoding="async"
                width={640}
                height={400}
              />
              <span className="pt-gallery-chip">{tier.tag}</span>
            </div>
            <div className="pt-gallery-body">
              <h3 className="pt-h3">{tier.name}</h3>
              <p className="pt-muted">{tier.caption}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
