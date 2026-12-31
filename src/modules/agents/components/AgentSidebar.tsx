import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LayoutGrid,
  Users,
  FileSpreadsheet,
  Package,
  Building2,
  Clock,
  Route,
  IndianRupee,
  BarChart3,
  Settings,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Code2,
  Globe,
  CreditCard,
  Receipt,
  Menu,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  ExternalLink,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTrigger } from '@/components/ui/sheet';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { BRAND_CONFIG } from '@/config/brand';
import { cn } from '@/lib/utils';

export type AgentTab =
  | 'overview'
  | 'crm'
  | 'quotes'
  | 'packages'
  | 'b2b-supply'
  | 'holds'
  | 'continuity'
  | 'commission'
  | 'analytics'
  | 'branding'
  | 'team'
  | 'enterprise-api'
  | 'custom-domain'
  | 'credit'
  | 'subscription'
  | 'licensing';

export const SETTINGS_TABS: readonly AgentTab[] = [
  'subscription',
  'licensing',
  'branding',
  'team',
  'enterprise-api',
  'custom-domain',
  'credit',
];

interface AgentSidebarProps {
  activeTab: AgentTab;
  onTabChange: (tab: AgentTab) => void;
  verificationStatus: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NOT_APPLIED';
  plan?: string;
  agentCode?: string;
  companyName?: string;
  teamSeatsCount?: number;
  leadsCount?: number;
  activeHoldsCount?: number;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

interface NavItem {
  id: AgentTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  count?: number;
  tag?: string;
  alert?: boolean;
}

function getInitials(name?: string): string {
  const parts = String(name || 'TP').trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase() || '').join('') || 'TP';
}

function formatPlanLabel(plan?: string): string {
  const p = String(plan || 'STARTER').toUpperCase();
  if (p === 'ENTERPRISE') return 'Enterprise';
  if (p === 'PRO_DMC' || p === 'PROFESSIONAL') return 'Pro DMC';
  return 'Starter';
}

const AgentSidebarInner: React.FC<
  AgentSidebarProps & { onSelectTab: (tab: AgentTab) => void; compact?: boolean }
> = ({
  activeTab,
  onSelectTab,
  verificationStatus,
  plan = 'STARTER',
  agentCode,
  companyName,
  teamSeatsCount,
  leadsCount,
  activeHoldsCount,
  compact = false,
  onToggleCollapse,
}) => {
  const isEnterprise = plan === 'ENTERPRISE';
  const isPro = plan === 'PRO_DMC' || plan === 'PROFESSIONAL' || isEnterprise;
  const isSettingsActive = SETTINGS_TABS.includes(activeTab);
  const [settingsOpen, setSettingsOpen] = useState(isSettingsActive);
  const whatsappDigits = BRAND_CONFIG.supportPhoneE164.replace(/\D/g, '');

  const primaryItems: NavItem[] = [
    { id: 'overview', label: 'Today', icon: LayoutGrid },
    { id: 'crm', label: 'CRM Leads', icon: Users, count: leadsCount && leadsCount > 0 ? leadsCount : undefined },
    { id: 'quotes', label: 'Quotes & Trips', icon: FileSpreadsheet },
    { id: 'packages', label: 'My Packages', icon: Package },
    { id: 'b2b-supply', label: 'B2B Marketplace', icon: Building2 },
    { id: 'holds', label: 'Inventory Holds', icon: Clock, count: activeHoldsCount && activeHoldsCount > 0 ? activeHoldsCount : undefined },
    { id: 'continuity', label: 'Trip Operations', icon: Route },
    { id: 'commission', label: 'Financials', icon: IndianRupee },
    { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  ];

  const settingsItems: NavItem[] = [
    { id: 'subscription', label: 'Plan & Billing', icon: Receipt, tag: formatPlanLabel(plan) },
    { id: 'licensing', label: 'Tourism License', icon: ShieldCheck, alert: verificationStatus !== 'APPROVED' },
    { id: 'branding', label: 'White-Label Brand', icon: Sparkles, tag: !isPro ? 'Pro' : undefined },
    {
      id: 'team',
      label: 'Team Seats',
      icon: UserPlus,
      count: teamSeatsCount && teamSeatsCount > 0 ? teamSeatsCount : undefined,
      tag: !isPro ? 'Pro' : undefined,
    },
    { id: 'enterprise-api', label: 'XML / REST Feed', icon: Code2, tag: !isEnterprise ? 'Ent.' : undefined },
    { id: 'custom-domain', label: 'Custom Domain', icon: Globe, tag: !isEnterprise ? 'Ent.' : undefined },
    { id: 'credit', label: 'Net-15 Credit', icon: CreditCard, tag: !isEnterprise ? 'Ent.' : undefined },
  ];

  const renderNavButton = (item: NavItem, nested = false) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    const btn = (
      <button
        key={item.id}
        type="button"
        aria-current={isActive ? 'page' : undefined}
        onClick={() => onSelectTab(item.id)}
        className={cn(
          'w-full flex items-center rounded-lg font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C99A54]',
          compact
            ? 'h-10 w-10 mx-auto justify-center px-0'
            : cn('min-h-[38px] justify-between px-3 text-[13px]', nested && 'min-h-[36px] text-[12.5px] pl-3.5'),
          isActive
            ? 'bg-white/15 text-[#FAF9F6]'
            : 'text-[#FAF9F6]/78 hover:bg-white/[0.08] hover:text-[#FAF9F6]'
        )}
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
          {!compact && <span className="truncate">{item.label}</span>}
        </span>

        {!compact && (
          <span className="flex items-center gap-1.5 shrink-0">
            {typeof item.count === 'number' && (
              <span
                className={cn(
                  'min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-semibold inline-flex items-center justify-center ws-num',
                  isActive ? 'bg-[#FBF1DE] text-[#73440A]' : 'bg-[#FBF1DE] text-[#73440A]'
                )}
              >
                {item.count}
              </span>
            )}
            {item.tag && !item.count && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-white/10 text-[#F5DFAF]">
                {item.tag}
              </span>
            )}
            {item.alert && (
              <span
                className="w-2 h-2 rounded-full bg-[#C99A54]"
                aria-label="Action needed"
              />
            )}
          </span>
        )}
      </button>
    );

    if (compact) {
      return (
        <Tooltip key={item.id} delayDuration={120}>
          <TooltipTrigger asChild>{btn}</TooltipTrigger>
          <TooltipContent side="right" className="text-xs font-medium">
            {item.label}
            {typeof item.count === 'number' ? ` (${item.count})` : ''}
          </TooltipContent>
        </Tooltip>
      );
    }
    return btn;
  };

  return (
    <TooltipProvider>
      <div className="flex flex-col h-full ws-sidebar-dark select-none">
        {/* Brand Row */}
        <div
          className={cn(
            'h-[60px] shrink-0 flex items-center border-b px-4',
            compact ? 'justify-center px-2' : 'justify-between'
          )}
          style={{ borderColor: 'var(--ws-sidebar-border)' }}
        >
          <Link
            to="/"
            className={cn(
              'flex items-center gap-2 text-[#FAF9F6] min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#C99A54] rounded-md',
              compact && 'justify-center'
            )}
            title="Back to Kashmir Curators"
          >
            <svg
              viewBox="0 0 36 24"
              aria-hidden="true"
              className="w-7 h-5 shrink-0 text-[#FAF9F6]"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M2 18L11 6l7 9 5-6 11 9" />
              <path d="M4 21c5-2 9-2 14 0s9 2 14 0" stroke="#C99A54" />
            </svg>
            {!compact && (
              <span className="ws-display font-semibold text-[15px] tracking-tight truncate">
                Kashmir Curators
              </span>
            )}
          </Link>

          {onToggleCollapse && !compact && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              className="hidden lg:inline-flex w-7 h-7 items-center justify-center rounded-md text-[#FAF9F6]/65 hover:text-[#FAF9F6] hover:bg-white/10 transition-colors"
            >
              <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav
          className="flex-1 min-h-0 overflow-y-auto px-2.5 py-3 space-y-4"
          aria-label="B2B Partner Navigation"
        >
          <div className="space-y-1">
            {!compact && (
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#FAF9F6]/50">
                Workspace
              </p>
            )}
            {primaryItems.map((item) => renderNavButton(item))}
          </div>

          <div className="pt-2 border-t" style={{ borderColor: 'var(--ws-sidebar-border)' }}>
            {compact ? (
              <div className="space-y-1">
                {renderNavButton({ id: 'subscription', label: 'Agency Settings', icon: Settings, alert: verificationStatus !== 'APPROVED' })}
              </div>
            ) : (
              <div>
                <button
                  type="button"
                  aria-expanded={settingsOpen || isSettingsActive}
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  className={cn(
                    'w-full min-h-[36px] flex items-center justify-between px-3 rounded-lg text-[12px] font-semibold transition-colors',
                    isSettingsActive ? 'text-[#F5DFAF]' : 'text-[#FAF9F6]/70 hover:text-[#FAF9F6] hover:bg-white/[0.06]'
                  )}
                >
                  <span className="flex items-center gap-2">
                    <Settings className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Agency Settings</span>
                  </span>
                  {settingsOpen || isSettingsActive ? (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                </button>
                {(settingsOpen || isSettingsActive) && (
                  <div className="mt-1 space-y-0.5">
                    {settingsItems.map((item) => renderNavButton(item, true))}
                  </div>
                )}
              </div>
            )}
          </div>
        </nav>

        {/* Expand Button when collapsed */}
        {compact && onToggleCollapse && (
          <div className="hidden lg:flex justify-center py-2 border-t" style={{ borderColor: 'var(--ws-sidebar-border)' }}>
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Expand sidebar"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#FAF9F6]/70 hover:text-[#FAF9F6] hover:bg-white/10 transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Bottom Compact Agency Profile + Operations Desk Link */}
        <div
          className={cn('shrink-0 border-t p-3', compact && 'p-2')}
          style={{ borderColor: 'var(--ws-sidebar-border)' }}
        >
          {compact ? (
            <Tooltip delayDuration={120}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onSelectTab('subscription')}
                  aria-label={`${companyName || 'Agency'} — ${formatPlanLabel(plan)}`}
                  className="w-10 h-10 mx-auto rounded-full bg-white/12 text-[#F5DFAF] font-semibold text-xs flex items-center justify-center hover:bg-white/20 transition-colors"
                >
                  {getInitials(companyName)}
                </button>
              </TooltipTrigger>
              <TooltipContent side="right" className="text-xs">
                <p className="font-semibold">{companyName || 'Travel Partner'}</p>
                <p className="text-muted-foreground">
                  {formatPlanLabel(plan)} · {agentCode || 'Pending'}
                </p>
              </TooltipContent>
            </Tooltip>
          ) : (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => onSelectTab('subscription')}
                className="w-full flex items-center gap-2.5 p-1.5 -m-1.5 rounded-xl hover:bg-white/[0.08] transition-colors text-left"
              >
                <span className="w-9 h-9 rounded-full bg-white/14 border border-[#C99A54]/35 text-[#F5DFAF] text-xs font-semibold flex items-center justify-center shrink-0">
                  {getInitials(companyName)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13px] font-semibold text-[#FAF9F6] truncate">
                    {companyName || 'Travel Partner'}
                  </span>
                  <span className="flex items-center gap-1.5 text-[11px] text-[#FAF9F6]/65 truncate">
                    <span>{formatPlanLabel(plan)}</span>
                    {agentCode && (
                      <>
                        <span>·</span>
                        <span className="font-mono text-[#F5DFAF]">{agentCode}</span>
                      </>
                    )}
                  </span>
                </span>
              </button>

              <a
                href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent('Hi Kashmir Curators B2B Desk, I need agent assistance.')}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between text-[11px] text-[#FAF9F6]/70 hover:text-[#F5DFAF] px-1 pt-1 transition-colors"
              >
                <span className="inline-flex items-center gap-1.5">
                  <PhoneCall className="w-3 h-3" aria-hidden="true" />
                  <span>Agent Desk Support</span>
                </span>
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
};

export const AgentSidebar: React.FC<AgentSidebarProps> = (props) => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleSelectTab = (tab: AgentTab) => {
    props.onTabChange(tab);
    setMobileOpen(false);
  };

  return (
    <>
      {/* Mobile Top Workspace Header */}
      <div
        className="lg:hidden flex items-center justify-between px-4 border-b sticky top-0 z-30 h-[58px]"
        style={{ backgroundColor: 'var(--ws-sidebar-bg)', borderColor: 'var(--ws-sidebar-border)' }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="rounded-lg h-11 w-11 shrink-0 text-[#FAF9F6] hover:bg-white/10 hover:text-[#FAF9F6]"
                aria-label="Open B2B menu"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </Button>
            </SheetTrigger>
            <SheetContent side="left" className="p-0 w-[276px] border-0 ws-sidebar-dark">
              <AgentSidebarInner {...props} compact={false} onSelectTab={handleSelectTab} />
            </SheetContent>
          </Sheet>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-[0.14em] font-semibold text-[#F5DFAF]">
              Kashmir Curators
            </p>
            <h3 className="ws-display font-semibold text-sm text-[#FAF9F6] truncate">
              {props.companyName || 'Travel Partner'}
            </h3>
          </div>
        </div>
        {props.agentCode && (
          <span className="text-[10px] font-mono px-2 py-1 rounded bg-white/10 text-[#F5DFAF] shrink-0">
            {props.agentCode}
          </span>
        )}
      </div>

      {/* Desktop Persistent Collapsible Sidebar (248px / 68px) */}
      <aside
        className={cn(
          'hidden lg:block shrink-0 border-r h-[100dvh] sticky top-0 overflow-hidden transition-[width] duration-200 ease-out',
          props.collapsed ? 'w-[68px]' : 'w-[248px]'
        )}
        style={{ backgroundColor: 'var(--ws-sidebar-bg)', borderColor: 'var(--ws-sidebar-border)' }}
      >
        <AgentSidebarInner {...props} compact={props.collapsed} onSelectTab={handleSelectTab} />
      </aside>
    </>
  );
};

export default AgentSidebar;
