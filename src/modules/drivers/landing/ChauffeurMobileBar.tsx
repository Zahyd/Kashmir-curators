import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

interface ChauffeurMobileBarProps {
  isAuthenticated: boolean;
  canAccessDriverPortal: boolean;
  onOpenApplyForm: () => void;
}

export function ChauffeurMobileBar({
  isAuthenticated,
  canAccessDriverPortal,
  onOpenApplyForm,
}: ChauffeurMobileBarProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const start = document.getElementById('driver-hero-actions');
    const end = document.getElementById('driver-close');
    if (!start || !end || !window.IntersectionObserver) return;
    let pastHero = false;
    let atClose = false;
    const update = () => setVisible(pastHero && !atClose);
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.target === start) pastHero = entry.boundingClientRect.bottom <= 76;
          if (entry.target === end) atClose = entry.isIntersecting;
        }
        update();
      },
      { rootMargin: '-76px 0px 0px' }
    );
    observer.observe(start);
    observer.observe(end);
    return () => observer.disconnect();
  }, []);

  if (!visible) return null;

  return (
    <div className="pt-mobile-bar md:hidden" role="region" aria-label="Chauffeur registration action">
      <span className="pt-mobile-bar-copy">
        <strong>{canAccessDriverPortal ? 'Cockpit ready' : 'Chauffeur Dispatch'}</strong>
        <span>{canAccessDriverPortal ? 'Live trip queue' : 'Verified 4x4 & union'}</span>
      </span>
      {canAccessDriverPortal ? (
        <Link to="/driver" className="pt-btn-primary !min-h-[40px] !px-4 !text-xs">
          <span>Open Cockpit</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      ) : isAuthenticated ? (
        <button type="button" onClick={onOpenApplyForm} className="pt-btn-primary !min-h-[40px] !px-4 !text-xs">
          <span>Submit KYC</span>
          <ArrowRight size={14} aria-hidden="true" />
        </button>
      ) : (
        <Link to="/driver" className="pt-btn-primary !min-h-[40px] !px-4 !text-xs">
          <span>Apply Now</span>
          <ArrowRight size={14} aria-hidden="true" />
        </Link>
      )}
    </div>
  );
}
