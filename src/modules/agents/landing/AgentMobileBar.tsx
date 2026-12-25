import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';

export function AgentMobileBar({ canAccessAgentPortal }: { canAccessAgentPortal: boolean }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const start = document.getElementById('agent-hero-actions');
    const end = document.getElementById('agent-close');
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
    <div className="pt-mobile-bar md:hidden" role="region" aria-label="Travel agency registration action">
      <span className="pt-mobile-bar-copy">
        <strong>{canAccessAgentPortal ? 'Agent Desk ready' : 'Travel Agency OS'}</strong>
        <span>{canAccessAgentPortal ? 'Open wholesale CRM' : 'Wholesale net tariffs'}</span>
      </span>
      <Link to={canAccessAgentPortal ? '/agent' : '/agent/apply'} className="pt-btn-primary !min-h-[40px] !px-4 !text-xs">
        <span>{canAccessAgentPortal ? 'Open Desk' : 'Apply Now'}</span>
        <ArrowRight size={14} aria-hidden="true" />
      </Link>
    </div>
  );
}
