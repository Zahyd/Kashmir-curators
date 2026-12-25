import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, KeyRound, Menu, Moon, Sun, UserRound } from 'lucide-react';
import { ValleyMark } from '@/components/layout/ValleyMark';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { getDriverPortalToken } from '@/lib/authSession';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';
import { getApplicationStatusMeta } from '@/modules/vendor/constants/partnerCategories';
import { getHospitalitySession } from '../utils/hospitalityAuth';

const nav = [
  ['platform', 'Platform'],
  ['earnings', 'Earnings'],
  ['properties', 'Property types'],
  ['getting-started', 'How it works'],
  ['questions', 'FAQs'],
] as const;

export function usePartnerAccess() {
  const { user, portalAccess, isLoading } = useAuth();
  const { teamUser, isTeamLoading } = useTeamAuth();
  const session = getHospitalitySession();
  const hasDriverPortalSession = Boolean(getDriverPortalToken());
  const routing = resolvePortalRouting({
    authUser: user, portalAccess, teamUser, hasDriverPortalSession,
    hasHospitalitySession: Boolean(session?.accessKey),
    hospitalitySessionRole: session?.role,
  });
  const hospitality = routing.resolvePortal('hospitality');
  const vendor = routing.resolvePortal('vendor');
  const applicant = (portalAccess ?? user?.portalAccess)?.partnerProfiles?.supplier;
  const status = getApplicationStatusMeta(applicant?.status);
  const common = {
    loading: isLoading || isTeamLoading,
    signedIn: routing.isAuthenticated,
    otherPortal: hasDriverPortalSession || Boolean(session?.accessKey),
    authorized: hospitality.allowed,
    canApply: false,
    notice: '',
  };

  if (hospitality.allowed) {
    return { ...common, href: hospitality.destination, label: 'Open CRS Desk', short: 'Open CRS' };
  }
  if (user && vendor.allowed) {
    return {
      ...common, href: vendor.destination, label: 'Open Partner Console', short: 'My listings',
      notice: 'Manage your listings in the Partner Console. The CRS desk requires separate access.',
    };
  }
  if (user && applicant && applicant.status && applicant.status.toUpperCase() !== 'NONE') {
    return {
      ...common, href: '/vendor', label: status.canResubmit ? 'Review Application' : 'View Application',
      short: 'Application',
      notice: status.status === 'NONE' ? 'Check the progress of your partner application.' : status.headline,
    };
  }
  return {
    ...common, href: '/vendor?mode=apply', label: 'List Your Property', short: 'List property', canApply: true,
    notice: user ? `Signed in as ${user.name || 'a traveller'}. You can apply with this account.` : '',
  };
}

export type PartnerAccess = ReturnType<typeof usePartnerAccess>;

export function PartnerLink({ access, compact = false }: { access: PartnerAccess; compact?: boolean }) {
  if (access.loading) return <span className="crs-action-loading" role="status"><span className="sr-only">Checking access…</span></span>;
  return <Link className="kc-pill crs-primary" to={access.href}>
    {compact ? access.short : access.label} <ArrowUpRight size={18} aria-hidden="true"/>
  </Link>;
}

export function PartnerSignIn({ access }: { access: PartnerAccess }) {
  const { logout, user } = useAuth();
  const { teamUser, teamLogout } = useTeamAuth();
  const navigate = useNavigate();
  if (access.loading) return null;
  if (access.authorized) return <a className="kc-link" href="#platform">Explore the platform</a>;
  const label = <><KeyRound size={17} aria-hidden="true"/>Partner Sign In</>;
  if (!access.signedIn) return <Link to="/hospitality" className="crs-sign-in">{label}</Link>;

  // The route guard sends signed-in travellers back to this page. Only
  // switch accounts on an explicit request; leave portal keys to their gate.
  return <Dialog>
    <DialogTrigger className="crs-sign-in">{label}</DialogTrigger>
    <DialogContent className="crs-account-dialog">
      <DialogTitle>Use a property access key</DialogTitle>
      <DialogDescription>
        {access.otherPortal
          ? 'Another partner session is active. Sign out there or open the hospitality sign-in page in a private window.'
          : 'This account has no access to the hospitality desk. Sign out of your current session to enter a property key, or stay signed in to manage your application.'}
      </DialogDescription>
      {!access.otherPortal && <button className="kc-pill" onClick={() => {
        if (user) logout();
        if (teamUser) teamLogout();
        navigate('/hospitality');
      }}>Sign out and continue</button>}
      <DialogClose className="kc-link">Stay signed in</DialogClose>
    </DialogContent>
  </Dialog>;
}

export function PartnerNavigation({ access }: { access: PartnerAccess }) {
  const { user, portalAccess } = useAuth();
  const { teamUser } = useTeamAuth();
  const { isDark, toggleTheme } = useTheme();
  const session = getHospitalitySession();
  const routing = resolvePortalRouting({
    authUser: user, portalAccess, teamUser,
    hasDriverPortalSession: Boolean(getDriverPortalToken()),
    hasHospitalitySession: Boolean(session?.accessKey),
    hospitalitySessionRole: session?.role,
  });
  const agentDestination = routing.resolvePortal('agent').destination;
  const driverDestination = routing.resolvePortal('driver').destination;
  const [pastHero, setPastHero] = useState(false);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    const start = document.getElementById('crs-actions');
    const end = document.getElementById('crs-close');
    if (!start || !end || !window.IntersectionObserver) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.target === start) setPastHero(entry.boundingClientRect.bottom <= 76);
        if (entry.target === end) setClosing(entry.isIntersecting);
      }
    }, { rootMargin: '-76px 0px 0px' });
    observer.observe(start);
    observer.observe(end);
    return () => observer.disconnect();
  }, []);

  return <header className="kc-header crs-nav z-40">
    <div className="kc-wrap kc-nav">
      <Link to="/" className="crs-brand"><ValleyMark/><span className="sr-only">Kashmir Curators home</span></Link>
      <nav aria-label="Hospitality" className="hidden lg:flex">
        {nav.map(([id, title]) => <a key={id} href={`#${id}`}>{title}</a>)}
      </nav>
      <div className="crs-nav-actions">
        {pastHero && !closing
          ? <PartnerLink access={access} compact/>
          : <Link className="crs-market-link" to="/explore?tab=stays">Marketplace <ArrowUpRight size={16}/></Link>}
        <DropdownMenu>
          <DropdownMenuTrigger data-testid="navbar-profile-trigger" aria-label="Open navigation menu" className="kc-circle">
            {user ? <UserRound/> : <Menu/>}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="crs-menu w-60" align="end" sideOffset={10}>
            {nav.map(([id, title]) => <DropdownMenuItem key={id} className="lg:hidden" asChild>
              <a href={`#${id}`}>{title}</a>
            </DropdownMenuItem>)}
            <DropdownMenuSeparator className="lg:hidden"/>
            {user && <DropdownMenuItem asChild><Link to="/profile">My account</Link></DropdownMenuItem>}
            {!access.signedIn && <DropdownMenuItem asChild><Link to="/hospitality">Partner Sign In</Link></DropdownMenuItem>}
            {!access.loading && <DropdownMenuItem asChild><Link to={access.href}>{access.label}</Link></DropdownMenuItem>}
            <DropdownMenuItem asChild><Link data-testid="dropdown-portal-agent" to={agentDestination}>B2B Agent Portal</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link data-testid="dropdown-portal-driver" to={driverDestination}>Chauffeur Cockpit</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to="/explore?tab=stays">Explore the marketplace</Link></DropdownMenuItem>
            <DropdownMenuItem onSelect={toggleTheme}>
              {isDark ? <Sun size={16}/> : <Moon size={16}/>} Use {isDark ? 'light' : 'dark'} theme
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  </header>;
}

export function PartnerMobileBar({ access }: { access: PartnerAccess }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const start = document.getElementById('crs-actions');
    const end = document.getElementById('crs-close');
    if (!start || !end || !window.IntersectionObserver) return;
    let pastHero = false;
    let atClose = false;
    const update = () => setVisible(pastHero && !atClose);
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.target === start) pastHero = entry.boundingClientRect.bottom <= 76;
        if (entry.target === end) atClose = entry.isIntersecting;
      }
      update();
    }, { rootMargin: '-76px 0px 0px' });
    observer.observe(start);
    observer.observe(end);
    return () => observer.disconnect();
  }, []);

  if (!visible || access.loading) return null;
  return <div className="crs-mobile-bar md:hidden" role="region" aria-label="Hospitality registration action">
    <span className="crs-mobile-bar-copy">
      <strong>{access.authorized ? 'CRS Desk ready' : 'Hospitality CRS'}</strong>
      <span>{access.authorized ? 'Manage rooms & stays' : 'Direct & agent bookings'}</span>
    </span>
    <PartnerLink access={access} compact/>
  </div>;
}
