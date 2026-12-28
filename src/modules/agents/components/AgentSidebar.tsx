import React from 'react';
import { Link } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  FileSpreadsheet,
  ShieldCheck,
  Building2,
  Receipt,
  Sparkles,
  PhoneCall,
  Menu,
  ExternalLink,
  Code2,
  Globe,
  CreditCard,
  UserPlus,
  ArrowLeft,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { BRAND_CONFIG } from '@/config/brand';

export type AgentTab =
  | 'overview'
  | 'crm'
  | 'quotes'
  | 'branding'
  | 'team'
  | 'enterprise-api'
  | 'custom-domain'
  | 'credit'
  | 'subscription'
  | 'licensing'
  | 'b2b-supply'
  | 'commission';

interface AgentSidebarProps {
  activeTab: AgentTab;
  onTabChange: (tab: AgentTab) => void;
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NOT_APPLIED';
  plan?: string;
  agentCode?: string;
  companyName?: string;
  teamSeatsCount?: number;
}

interface SidebarInnerProps extends AgentSidebarProps {
  onSelectTab: (tab: AgentTab) => void;
}

const AgentSidebarInner: React.FC<SidebarInnerProps> = ({
  activeTab,
  onSelectTab,
  verificationStatus,
  plan = 'STARTER',
  agentCode,
  companyName,
  teamSeatsCount,
}) => {
  const isEnterprise = plan === 'ENTERPRISE';
  const isPro = plan === 'PRO_DMC' || plan === 'PROFESSIONAL' || isEnterprise;
  const whatsappDigits = BRAND_CONFIG.supportPhoneE164.replace(/\D/g, '');

  const navItems: Array<{
    id: AgentTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
    alert?: boolean;
  }> = [
    { id: 'overview', label: 'Control Desk', icon: LayoutDashboard },
    { id: 'crm', label: 'Travel CRM Leads', icon: Users, badge: 'Live' },
    { id: 'quotes', label: 'Quotes & Itineraries', icon: FileSpreadsheet },
    { id: 'branding', label: 'White-Label Branding', icon: Sparkles, badge: !isPro ? 'Pro' : undefined },
    {
      id: 'team',
      label: 'Agency Team Seats',
      icon: UserPlus,
      badge: teamSeatsCount && teamSeatsCount > 0 ? `${teamSeatsCount}` : !isPro ? 'Pro' : undefined,
    },
    { id: 'enterprise-api', label: 'XML / REST Feed', icon: Code2, badge: !isEnterprise ? 'Enterprise' : undefined },
    { id: 'custom-domain', label: 'Custom Domain', icon: Globe, badge: !isEnterprise ? 'Enterprise' : undefined },
    { id: 'credit', label: 'Net-15 Credit', icon: CreditCard, badge: !isEnterprise ? 'Enterprise' : undefined },
    { id: 'subscription', label: 'Plan & Billing', icon: Receipt },
    { id: 'licensing', label: 'Tourism License', icon: ShieldCheck, alert: verificationStatus !== 'APPROVED' },
    { id: 'b2b-supply', label: 'Wholesale Supply', icon: Building2 },
    { id: 'commission', label: 'Earnings & Ledger', icon: Receipt },
  ];

  const statusBadge =
    verificationStatus === 'APPROVED' ? (
      <Badge className="bg-[var(--ws-ok-bg)] text-[var(--ws-ok-ink)] border-transparent flex items-center gap-1 rounded-full">
        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
        Verified Partner
      </Badge>
    ) : verificationStatus === 'PENDING' ? (
      <Badge className="bg-[var(--ws-warn-bg)] text-[var(--ws-warn-ink)] border-transparent rounded-full">
        Verification Pending
      </Badge>
    ) : verificationStatus === 'REJECTED' ? (
      <Badge className="bg-[var(--ws-err-bg)] text-[var(--ws-err-ink)] border-transparent rounded-full">
        Action Required
      </Badge>
    ) : (
      <Badge variant="outline" style={{ color: 'var(--ws-ink-muted)' }}>
        Pending onboarding
      </Badge>
    );

  return (
    <div className="flex flex-col h-full" style={{ backgroundColor: 'var(--ws-surface)' }}>
      {/* Brand & Partner Profile */}
      <div className="p-4 sm:p-5 border-b" style={{ borderColor: 'var(--ws-border)' }}>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium mb-3 hover:underline"
          style={{ color: 'var(--ws-ink-muted)' }}
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Kashmir Curators</span>
        </Link>
        <h2 className="ws-display font-semibold text-base tracking-tight truncate" style={{ color: 'var(--ws-ink)' }}>
          {companyName || 'Travel Partner Portal'}
        </h2>
        {agentCode && (
          <p className="text-xs font-mono mt-0.5" style={{ color: 'var(--ws-ink-muted)' }}>
            Code:{' '}
            <span className="font-semibold" style={{ color: 'var(--ws-gold-ink)' }}>
              {agentCode}
            </span>
          </p>
        )}
        <div className="mt-2.5">{statusBadge}</div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto min-h-0" aria-label="B2B Partner Navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => onSelectTab(item.id)}
              className="w-full min-h-[42px] flex items-center justify-between px-3 py-2 rounded-xl text-sm font-medium transition-colors text-left"
              style={
                isActive
                  ? { backgroundColor: 'var(--ws-pine)', color: 'var(--ws-on-pine)' }
                  : { color: 'var(--ws-ink-muted)' }
              }
            >
              <div className="flex items-center gap-3 min-w-0">
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {item.badge && (
                  <span
                    className="text-[11px] px-1.5 py-0.5 rounded-md font-semibold"
                    style={
                      isActive
                        ? { backgroundColor: 'rgba(255,255,255,0.18)', color: 'var(--ws-on-pine)' }
                        : { backgroundColor: 'var(--ws-gold-soft)', color: 'var(--ws-gold-ink)' }
                    }
                  >
                    {item.badge}
                  </span>
                )}
                {item.alert && (
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: 'var(--ws-gold)' }}
                    aria-label="Action needed"
                  />
                )}
              </div>
            </button>
          );
        })}
      </nav>

      {/* Footer Support Desk — flows cleanly inside flex column with zero overlap */}
      <div
        className="shrink-0 p-3.5 m-3 rounded-xl border"
        style={{ backgroundColor: 'var(--ws-surface-soft)', borderColor: 'var(--ws-border)' }}
      >
        <div className="flex items-center gap-2 mb-1">
          <PhoneCall className="w-3.5 h-3.5" style={{ color: 'var(--ws-accent-ink)' }} aria-hidden="true" />
          <span className="text-xs font-semibold" style={{ color: 'var(--ws-ink)' }}>
            Kashmir Agent Desk
          </span>
        </div>
        <p className="text-xs leading-relaxed" style={{ color: 'var(--ws-ink-muted)' }}>
          Need allotment help or urgent corridor clearance?
        </p>
        <a
          href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent('Hi Kashmir Curators B2B Desk, I need agent assistance.')}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline mt-2"
          style={{ color: 'var(--ws-accent-ink)' }}
        >
          <span>Chat with operations</span>
          <ExternalLink className="w-3 h-3" aria-hidden="true" />
        </a>
      </div>
    </div>
  );
};

export const AgentSidebar: React.FC<AgentSidebarProps> = (props) => {
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const handleSelectTab = (tab: AgentTab) => {
    props.onTabChange(tab);
    setMobileOpen(false);
  };

  return (
    <>
      {/* Mobile Top Workspace Header */}
      <div
        className="lg:hidden flex items-center justify-between px-4 border-b sticky top-0 z-30 h-[68px]"
        style={{ backgroundColor: 'var(--ws-surface)', borderColor: 'var(--ws-border)' }}
      >
        <div className="min-w-0 pr-2">
          <span className="text-[11px] uppercase tracking-wider font-semibold" style={{ color: 'var(--ws-gold-ink)' }}>
            Agent CRM
          </span>
          <h3 className="ws-display font-semibold text-sm truncate" style={{ color: 'var(--ws-ink)' }}>
            {props.companyName || 'Travel Partner'}
          </h3>
        </div>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" size="icon" className="rounded-xl h-11 w-11 shrink-0" aria-label="Open B2B menu">
              <Menu className="w-5 h-5" aria-hidden="true" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="p-0 w-[88vw] sm:w-80 ws-shell">
            <AgentSidebarInner {...props} onSelectTab={handleSelectTab} />
          </SheetContent>
        </Sheet>
      </div>

      {/* Desktop Persistent Sidebar (full viewport height, zero blank gap) */}
      <aside
        className="hidden lg:block w-72 shrink-0 border-r h-[100dvh] sticky top-0 overflow-hidden"
        style={{ backgroundColor: 'var(--ws-surface)', borderColor: 'var(--ws-border)' }}
      >
        <AgentSidebarInner {...props} onSelectTab={handleSelectTab} />
      </aside>
    </>
  );
};

export default AgentSidebar;
