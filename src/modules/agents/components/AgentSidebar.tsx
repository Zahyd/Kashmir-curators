import React from 'react';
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
  X,
  ExternalLink,
  Code2,
  Globe,
  CreditCard,
  Crown,
  UserPlus
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';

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
}

export const AgentSidebar: React.FC<AgentSidebarProps> = ({
  activeTab,
  onTabChange,
  verificationStatus,
  plan = 'STARTER',
  agentCode,
  companyName
}) => {
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const isEnterprise = plan === 'ENTERPRISE';
  const isPro = plan === 'PRO_DMC' || plan === 'PROFESSIONAL' || isEnterprise;

  const navItems = [
    { id: 'overview' as AgentTab, label: 'Control Desk', icon: LayoutDashboard },
    { id: 'crm' as AgentTab, label: 'Travel CRM Leads', icon: Users, badge: 'Live' },
    { id: 'quotes' as AgentTab, label: 'Quote & Itinerary Gen', icon: FileSpreadsheet },
    { id: 'branding' as AgentTab, label: 'White-Label Branding', icon: Sparkles, badge: !isPro ? 'Pro' : undefined },
    { id: 'team' as AgentTab, label: 'Agency Team Seats', icon: UserPlus, badge: isEnterprise ? 'Unlimited' : isPro ? '3 Seats' : 'Pro' },
    { id: 'enterprise-api' as AgentTab, label: 'XML/REST API Feed', icon: Code2, badge: 'Enterprise' },
    { id: 'custom-domain' as AgentTab, label: 'Custom Domain Portal', icon: Globe, badge: 'Enterprise' },
    { id: 'credit' as AgentTab, label: 'Net-15 Supplier Credit', icon: CreditCard, badge: 'Enterprise' },
    { id: 'subscription' as AgentTab, label: 'SaaS Plan & Billing', icon: Receipt },
    { id: 'licensing' as AgentTab, label: 'J&K Tourism License', icon: ShieldCheck, alert: verificationStatus !== 'APPROVED' },
    { id: 'b2b-supply' as AgentTab, label: 'B2B Wholesale Supply', icon: Building2 },
    { id: 'commission' as AgentTab, label: 'Earnings & Ledger', icon: Receipt },
  ];

  const getStatusBadge = () => {
    switch (verificationStatus) {
      case 'APPROVED':
        return (
          <Badge className="bg-[#163D32]/12 text-[#163D32] dark:text-emerald-300 border-[#163D32]/25 flex items-center gap-1 rounded-md">
            <ShieldCheck className="w-3.5 h-3.5 text-[#163D32] dark:text-emerald-400" />
            Verified Partner
          </Badge>
        );
      case 'PENDING':
        return (
          <Badge className="bg-[#C68B3C]/12 text-[#8F5D1B] dark:text-[#E4B169] border-[#C68B3C]/30 rounded-md">
            Verification Pending
          </Badge>
        );
      case 'REJECTED':
        return (
          <Badge className="bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30">
            Action Required
          </Badge>
        );
      default:
        return (
          <Badge variant="outline" className="text-muted-foreground">
            Unlicensed / Guest
          </Badge>
        );
    }
  };

  const NavContent = () => (
    <div className="flex flex-col h-full bg-[var(--dds-bg-surface)]">
      {/* Brand & Partner Profile */}
      <div className="p-5 border-b border-[var(--dds-border-subtle)]">
        <div className="flex items-center gap-2 mb-2">
          <span className="w-2 h-2 rounded-full bg-[#163D32] dark:bg-emerald-400" />
          <span className="text-[11px] font-semibold tracking-[0.14em] uppercase text-[#163D32] dark:text-emerald-400">
            Kashmir Curators B2B
          </span>
        </div>
        <h2 className="font-semibold text-base text-[var(--dds-text-primary)] tracking-tight line-clamp-1">
          {companyName || 'Travel Partner Portal'}
        </h2>
        {agentCode && (
          <p className="text-xs font-mono text-[var(--dds-text-muted)] mt-0.5">
            Code: <span className="text-[#8F5D1B] dark:text-[#E4B169] font-semibold">{agentCode}</span>
          </p>
        )}
        <div className="mt-3">
          {getStatusBadge()}
        </div>
      </div>

      {/* Navigation Links */}
      <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="B2B Partner Navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onTabChange(item.id);
                setMobileOpen(false);
              }}
              className={`w-full min-h-[44px] flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                isActive
                  ? 'bg-[#163D32] text-[#FAF9F6] shadow-xs'
                  : 'text-[var(--dds-text-muted)] hover:text-[var(--dds-text-primary)] hover:bg-[var(--dds-bg-elevated)]'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#FAF9F6]' : 'text-[var(--dds-text-muted)]'}`} />
                <span className="truncate">{item.label}</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {item.badge && (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-md font-semibold ${
                    isActive ? 'bg-white/15 text-[#FAF9F6]' : 'bg-[#C68B3C]/12 text-[#8F5D1B] dark:text-[#E4B169]'
                  }`}>
                    {item.badge}
                  </span>
                )}
                {item.alert && (
                  <span className="w-2 h-2 rounded-full bg-[#C68B3C]" />
                )}
              </div>
            </button>
          );
        })}
      </nav>

      {/* Footer Support Desk */}
      <div className="p-4 border border-[var(--dds-border-subtle)] bg-[var(--dds-bg-elevated)]/60 m-3 rounded-xl">
        <div className="flex items-center gap-2 mb-1.5">
          <PhoneCall className="w-3.5 h-3.5 text-[#163D32] dark:text-[#E4B169]" />
          <span className="text-xs font-semibold text-[var(--dds-text-primary)]">Kashmir Agent Desk</span>
        </div>
        <p className="text-[11px] text-[var(--dds-text-muted)] leading-relaxed">
          Need B2B allotment support or urgent snow pass clearance?
        </p>
        <a
          href="https://wa.me/919906000000?text=Hi%20Kashmir%20Connect%20B2B%20Desk,%20I%20need%20agent%20assistance."
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-[#163D32] dark:text-[#E4B169] font-medium hover:underline mt-2"
        >
          <span>Chat with Operations</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile Top Navbar with Hamburger */}
      <div className="lg:hidden flex items-center justify-between px-4 py-3 bg-card/95 backdrop-blur-md border-b border-border sticky top-0 z-30">
        <div className="min-w-0 pr-2">
          <span className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">Agent CRM</span>
          <h3 className="font-bold text-foreground text-sm line-clamp-1">{companyName || 'Travel Partner'}</h3>
        </div>
        <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
          <SheetTrigger asChild>
            <Button variant="outline" size="icon" className="rounded-xl h-10 w-10 shrink-0" aria-label="Open B2B menu">
              <Menu className="w-5 h-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="p-0 w-[88vw] sm:w-80">
            <NavContent />
          </SheetContent>
        </Sheet>
      </div>

      {/* Desktop Persistent Sidebar */}
      <aside className="hidden lg:block w-72 shrink-0 border-r border-[var(--dds-border-subtle)] bg-[var(--dds-bg-surface)] h-[calc(100dvh-6rem)] sticky top-24 overflow-hidden">
        <NavContent />
      </aside>
    </>
  );
};

export default AgentSidebar;
