import React, { useEffect } from 'react';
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
  Receipt,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Code2,
  Globe,
  CreditCard,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import type { AgentTab } from './AgentSidebar';
import type { LeadItem } from './LeadKanbanBoard';

interface AgentCommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  leads: LeadItem[];
  onNavigateTab: (tab: AgentTab) => void;
  onSelectLead: (lead: LeadItem) => void;
  onNewQuotation: () => void;
  onSyncAll: () => void;
}

const WORKSPACE_COMMANDS: Array<{ tab: AgentTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { tab: 'overview', label: 'Today — Work Queue', icon: LayoutGrid },
  { tab: 'crm', label: 'CRM Leads — Pipeline Board', icon: Users },
  { tab: 'quotes', label: 'Quotations & Itineraries', icon: FileSpreadsheet },
  { tab: 'packages', label: 'My Storefront Packages', icon: Package },
  { tab: 'b2b-supply', label: 'B2B Marketplace', icon: Building2 },
  { tab: 'holds', label: 'Inventory Holds', icon: Clock },
  { tab: 'continuity', label: 'Trip Operations & Advisories', icon: Route },
  { tab: 'commission', label: 'Financials & Commission Ledger', icon: IndianRupee },
  { tab: 'analytics', label: 'Analytics & Funnel', icon: BarChart3 },
];

const SETTINGS_COMMANDS: Array<{ tab: AgentTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { tab: 'subscription', label: 'Settings: Plan & Billing', icon: Receipt },
  { tab: 'licensing', label: 'Settings: Tourism License', icon: ShieldCheck },
  { tab: 'branding', label: 'Settings: White-Label Branding', icon: Sparkles },
  { tab: 'team', label: 'Settings: Agency Team Seats', icon: UserPlus },
  { tab: 'enterprise-api', label: 'Settings: XML / REST Feed', icon: Code2 },
  { tab: 'custom-domain', label: 'Settings: Custom Domain', icon: Globe },
  { tab: 'credit', label: 'Settings: Net-15 Credit', icon: CreditCard },
];

export const AgentCommandPalette: React.FC<AgentCommandPaletteProps> = ({
  open,
  onOpenChange,
  leads,
  onNavigateTab,
  onSelectLead,
  onNewQuotation,
  onSyncAll,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onOpenChange]);

  const run = (fn: () => void) => {
    onOpenChange(false);
    fn();
  };

  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Search leads, destinations, tabs, or actions…" />
      <CommandList>
        <CommandEmpty>No matching workspace actions or leads.</CommandEmpty>

        <CommandGroup heading="Quick Actions">
          <CommandItem onSelect={() => run(onNewQuotation)}>
            <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
            <span>New Quotation</span>
          </CommandItem>
          <CommandItem onSelect={() => run(onSyncAll)}>
            <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
            <span>Sync all workspace data</span>
          </CommandItem>
        </CommandGroup>

        {leads.length > 0 && (
          <>
            <CommandSeparator />
            <CommandGroup heading="Recent Leads">
              {leads.slice(0, 8).map((lead) => (
                <CommandItem
                  key={lead.id}
                  value={`${lead.customerName} ${lead.leadId || ''} ${lead.destination}`}
                  onSelect={() => run(() => onSelectLead(lead))}
                >
                  <Users className="mr-2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <span className="font-medium truncate">{lead.customerName}</span>
                  <span className="ml-auto text-xs text-muted-foreground truncate">
                    {lead.destination}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}

        <CommandSeparator />
        <CommandGroup heading="Workspace">
          {WORKSPACE_COMMANDS.map((cmd) => {
            const Icon = cmd.icon;
            return (
              <CommandItem key={cmd.tab} onSelect={() => run(() => onNavigateTab(cmd.tab))}>
                <Icon className="mr-2 h-4 w-4" aria-hidden="true" />
                <span>{cmd.label}</span>
              </CommandItem>
            );
          })}
        </CommandGroup>

        <CommandSeparator />
        <CommandGroup heading="Agency Settings">
          {SETTINGS_COMMANDS.map((cmd) => {
            const Icon = cmd.icon;
            return (
              <CommandItem key={cmd.tab} onSelect={() => run(() => onNavigateTab(cmd.tab))}>
                <Icon className="mr-2 h-4 w-4" aria-hidden="true" />
                <span>{cmd.label}</span>
              </CommandItem>
            );
          })}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
};
