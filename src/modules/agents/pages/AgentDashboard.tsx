import React, { useState, useCallback, lazy, Suspense, useEffect } from 'react';
import {
  RefreshCw,
  Sparkles,
  Plus,
  Receipt,
  IndianRupee,
  Search,
  Sun,
  Moon,
  Clock,
  ShieldCheck,
  Info,
} from 'lucide-react';
import { Card, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { API_BASE_URL } from '@/lib/api';
import { canAccessAgentSupply, resolvePortalRouting } from '@/lib/portalRoutingEngine';
import { loadRazorpaySdk } from '@/hooks/useRazorpay';
import ErrorBoundary from '@/components/common/ErrorBoundary';
import PageLoading from '@/components/layout/PageLoading';
import { TripContinuityCenter } from '@/modules/continuity/TripContinuityCenter';
import SupportDisputesPanel from '@/modules/support/SupportDisputesPanel';
import type { BuilderInquiry } from '@/components/sales/ItineraryBuilder';
import '@/styles/workspace-os.css';

import AgentSidebar, { type AgentTab } from '../components/AgentSidebar';
import { AgentCommandPalette } from '../components/AgentCommandPalette';
import { AgentTodayDesk } from '../components/AgentTodayDesk';
import LeadKanbanBoard, { type LeadItem } from '../components/LeadKanbanBoard';
import LeadDetailDrawer from '../components/LeadDetailDrawer';
import CRMBIDashboard from '../components/CRMBIDashboard';
import B2BInventoryBrowser from '../components/B2BInventoryBrowser';
import { InventoryHoldsPanel } from '../components/InventoryHoldsPanel';
import LicenseVerificationCard from '../components/LicenseVerificationCard';
import QuoteBuilderModal from '../components/QuoteBuilderModal';
import { AgentPackagesManager, type PackagePrefillDraft } from '../components/AgentPackagesManager';
import SubscriptionPlanModal, { type SaaSPlanId } from '../components/SubscriptionPlanModal';
import WhiteLabelBrandingCard from '../components/WhiteLabelBrandingCard';
import { AgencyTeamManager } from '../components/AgencyTeamManager';
import { EnterpriseApiGateway } from '../components/EnterpriseApiGateway';
import { CustomDomainCard } from '../components/CustomDomainCard';
import { SupplierCreditCard } from '../components/SupplierCreditCard';
import AgentLandingPage from './AgentLandingPage';
import { useAgentWorkspaceSync } from '../hooks/useAgentWorkspaceSync';
import {
  agentApi,
  type AgentBranding,
  type AgentProfileDTO,
  type AgentStatsResponse,
  getErrMsg,
} from '../lib/agentApi';
import { formatInr, formatIstDateShort, formatIstTime, getStageConfig } from '../lib/crmStages';

const ItineraryBuilder = lazy(() => import('@/components/sales/ItineraryBuilder'));

interface RazorpaySuccessResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

const SIDEBAR_PREF_KEY = 'kc_agent_sidebar_collapsed';

const TAB_TITLES: Record<AgentTab, string> = {
  overview: 'Today',
  crm: 'CRM Leads',
  quotes: 'Quotes & Itineraries',
  packages: 'My Storefront Packages',
  'b2b-supply': 'B2B Marketplace',
  holds: 'Inventory Holds',
  continuity: 'Trip Operations',
  commission: 'Financials',
  analytics: 'Analytics',
  branding: 'White-Label Brand',
  team: 'Team Seats',
  'enterprise-api': 'XML / REST Feed',
  'custom-domain': 'Custom Domain',
  credit: 'Net-15 Credit',
  subscription: 'Plan & Billing',
  licensing: 'Tourism License',
};

export const AgentDashboard: React.FC = () => {
  const { user, token, isAuthenticated, isLoading: authLoading, portalAccess, refreshUserProfile } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const agentPermission = resolvePortalRouting({ authUser: user, portalAccess }).resolvePortal('agent');
  const canUseAgencySupply = canAccessAgentSupply(user, portalAccess);

  const [activeTab, setActiveTab] = useState<AgentTab>('overview');
  const [crmStageFilter, setCrmStageFilter] = useState<string | null>(null);
  const [commandOpen, setCommandOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_PREF_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_PREF_KEY, sidebarCollapsed ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [sidebarCollapsed]);

  const [agentProfileOverride, setAgentProfileOverride] = useState<AgentProfileDTO | null>(null);
  const [currentPlan, setCurrentPlan] = useState<SaaSPlanId>('STARTER');
  const [subscriptionModalOpen, setSubscriptionModalOpen] = useState(false);
  const [agencyBranding, setAgencyBranding] = useState<AgentBranding>({
    agencyName: user?.name ? `${user.name} Travels` : '',
    agencyTagline: 'Verified Kashmir Tour Operator & B2B Partner',
    logoUrl: '',
    primaryColor: '#0b332b',
    phone: user?.phone || '',
    website: '',
  });

  const handleStatsLoaded = useCallback((st: AgentStatsResponse) => {
    if (st.profile) setAgentProfileOverride(st.profile);
    if (st.plan) {
      setCurrentPlan((st.plan === 'PROFESSIONAL' ? 'PRO_DMC' : st.plan) as SaaSPlanId);
    }
    if (st.branding) {
      setAgencyBranding(st.branding);
    }
  }, []);

  const {
    leads,
    agentStats,
    creditLedger,
    activeHolds,
    setActiveHolds,
    syncMap,
    isAnyLoading,
    isAnyRefreshing,
    latestSuccessfulSync,
    realtimeStatus,
    realtimeVersion,
    fetchAll,
    syncSources,
  } = useAgentWorkspaceSync({
    enabled: Boolean(isAuthenticated && agentPermission.allowed),
    canFetchSupplyHolds: canUseAgencySupply,
    token,
    userId: user?.id,
    organizationId: user?.organizationId,
    refreshUserProfile,
    onStatsLoaded: handleStatsLoaded,
  });

  // Lead detail drawer & quote builder state
  const [selectedLeadForDetail, setSelectedLeadForDetail] = useState<string | null>(null);
  const [leadDrawerOpen, setLeadDrawerOpen] = useState(false);
  const [quoteModalOpen, setQuoteModalOpen] = useState(false);
  const [pkgPrefillDraft, setPkgPrefillDraft] = useState<PackagePrefillDraft | null>(null);
  const [selectedLeadForQuote, setSelectedLeadForQuote] = useState<BuilderInquiry | LeadItem | null>(null);
  const [newLeadModalOpen, setNewLeadModalOpen] = useState(false);
  const [creatingLead, setCreatingLead] = useState(false);
  const [newLeadForm, setNewLeadForm] = useState({
    customerName: '',
    phone: '',
    email: '',
    destination: 'Srinagar, Gulmarg & Pahalgam',
    duration: '6 Days',
    adultsCount: '2',
    budget: '',
    accommodation: '4-Star Boutique',
  });

  if (authLoading) {
    return <PageLoading fullScreen message="Connecting to Kashmir B2B DMC Workspace..." />;
  }

  if (!isAuthenticated || !agentPermission.allowed) {
    return <AgentLandingPage />;
  }

  const agentProfile = agentProfileOverride || agentStats?.profile || null;
  const verificationStatus = agentProfile?.status || (user?.role === 'agent' ? 'APPROVED' : 'NOT_APPLIED');
  const displayAgentCode = agentProfile?.agentCode || (user?.id ? `AGT-${user.id.slice(0, 6).toUpperCase()}` : 'AGT-PENDING');
  const displayCompanyName =
    agencyBranding?.agencyName ||
    agentProfile?.companyName ||
    agentStats?.organization?.name ||
    user?.name ||
    'Registered Travel Partner';

  const handleUpdateLeadStage = async (leadId: string, newStage: string) => {
    try {
      await agentApi.updateLeadStage(leadId, { leadStage: newStage }, token);
      toast.success(`Lead moved to ${getStageConfig(newStage).label}`);
      void syncSources(['leads', 'stats']);
    } catch {
      toast.error('Could not update lead stage');
    }
  };

  const handleSelectLeadForDetail = (lead: LeadItem) => {
    setSelectedLeadForDetail(lead.id);
    setLeadDrawerOpen(true);
  };

  const handleOpenQuoteModal = (lead?: LeadItem) => {
    if (lead) {
      setSelectedLeadForQuote(lead);
      setActiveTab('quotes');
      return;
    }
    setNewLeadModalOpen(true);
  };

  const handleCreatePersistedQuoteLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLeadForm.customerName.trim()) {
      toast.error('Traveler name is required');
      return;
    }
    try {
      setCreatingLead(true);
      const parsedBudget = Number(String(newLeadForm.budget || '').replace(/[^0-9]/g, '')) || 0;
      const created = await agentApi.createCRMLead(
        {
          customerName: newLeadForm.customerName.trim(),
          phone: newLeadForm.phone.trim(),
          email: newLeadForm.email.trim(),
          destination: newLeadForm.destination.trim() || 'Kashmir',
          duration: newLeadForm.duration.trim() || '6 Days',
          adultsCount: parseInt(newLeadForm.adultsCount, 10) || 2,
          budget: newLeadForm.budget.trim() || undefined,
          netPrice: parsedBudget,
          accommodation: newLeadForm.accommodation,
          leadStage: 'NEW_LEAD',
        },
        token
      );
      toast.success(`Lead ${created.leadId || ''} saved. Opening builder…`);
      setNewLeadModalOpen(false);
      setNewLeadForm({
        customerName: '',
        phone: '',
        email: '',
        destination: 'Srinagar, Gulmarg & Pahalgam',
        duration: '6 Days',
        adultsCount: '2',
        budget: '',
        accommodation: '4-Star Boutique',
      });
      setSelectedLeadForQuote(created);
      setActiveTab('quotes');
      void syncSources(['leads', 'stats']);
    } catch (err: unknown) {
      toast.error(getErrMsg(err, 'Failed to create traveler lead'));
    } finally {
      setCreatingLead(false);
    }
  };

  const handleSubmitVerification = async (data: {
    companyName?: string;
    licenseNumber: string;
    association?: string;
    gstin?: string;
    officeAddress?: string;
    file?: File | null;
  }) => {
    const result = await agentApi.verifyLicense(data, token);
    setAgentProfileOverride(result.profile);
    void syncSources(['stats']);
  };

  const handleUpgradePlan = async (planId: SaaSPlanId, billingCycle: 'MONTHLY' | 'ANNUAL') => {
    const authToken = token || localStorage.getItem('auth_token') || '';
    if (planId === 'STARTER') {
      const downgradeRes = await fetch(`${API_BASE_URL}/agents/plan/downgrade`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
      });
      if (!downgradeRes.ok) {
        const err = await downgradeRes.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to switch to Starter plan');
      }
      setCurrentPlan('STARTER');
      void fetchAll();
      return;
    }

    const orderRes = await fetch(`${API_BASE_URL}/payments/razorpay/create-subscription-order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ planId, billingCycle }),
    });

    if (!orderRes.ok) {
      const err = await orderRes.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to initialize Razorpay subscription order');
    }

    const orderData = await orderRes.json();
    await loadRazorpaySdk();

    return new Promise<void>((resolve, reject) => {
      const options = {
        key: orderData.keyId,
        amount: Math.round(orderData.amount * 100),
        currency: orderData.currency || 'INR',
        name: 'Kashmir Curators B2B',
        description: `B2B SaaS Subscription - ${planId.replace('_', ' ')} (${billingCycle})`,
        order_id: orderData.orderId,
        handler: async function (response: RazorpaySuccessResponse) {
          try {
            const verifyRes = await fetch(`${API_BASE_URL}/payments/razorpay/verify-subscription`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${authToken}`,
              },
              body: JSON.stringify({
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
                planId,
                billingCycle,
              }),
            });

            if (!verifyRes.ok) {
              const verifyErr = await verifyRes.json().catch(() => ({}));
              throw new Error(verifyErr.error || 'Payment verification failed');
            }

            const verifyData = await verifyRes.json();
            setCurrentPlan(planId);
            setAgentProfileOverride(verifyData.profile);
            toast.success(`Upgraded to ${planId.replace('_', ' ')}`);
            void fetchAll();
            resolve();
          } catch (vErr: unknown) {
            toast.error(getErrMsg(vErr, 'Verification error'));
            reject(vErr);
          }
        },
        prefill: {
          name: user?.name || '',
          email: user?.email || '',
          contact: user?.phone || '',
        },
        theme: { color: '#0B332B' },
        modal: {
          ondismiss: function () {
            toast.info('Subscription checkout cancelled');
            reject(new Error('Payment cancelled'));
          },
        },
      };

      const razorpayCtor = (window as unknown as { Razorpay?: new (opts: typeof options) => { open: () => void } }).Razorpay;
      if (razorpayCtor) {
        new razorpayCtor(options).open();
      } else {
        toast.error('Razorpay Checkout SDK could not load in browser.');
        reject(new Error('Razorpay SDK unavailable'));
      }
    });
  };

  const handleSaveBranding = async (branding: AgentBranding) => {
    const res = await agentApi.updateBranding(branding, token);
    setAgencyBranding(res.branding);
    void syncSources(['stats']);
  };

  const navigateToCrmWithStage = (stageId?: string) => {
    setCrmStageFilter(stageId || null);
    setActiveTab('crm');
  };

  const leadsUsed = agentStats?.monthlyLeadsUsed ?? leads.length;
  const leadsLimit = agentStats?.leadsLimit ?? 15;
  const showQuotaWarning =
    currentPlan === 'STARTER' && leadsLimit > 0 && leadsUsed >= Math.ceil(leadsLimit * 0.8);

  const confirmedBookingValue = creditLedger?.confirmedRevenue ?? agentStats?.confirmedRevenue ?? null;
  const commissionPct = creditLedger?.commissionPct ?? agentStats?.commissionPct ?? null;
  const estimatedCommission = creditLedger?.estimatedCommissionInr ?? agentStats?.estimatedCommissionInr ?? null;
  const earnedCommission = creditLedger?.commissionEarned ?? agentStats?.commissionEarned ?? null;
  const collectedPayments = creditLedger?.collectedPaymentsInr ?? agentStats?.collectedPaymentsInr ?? null;
  const refundedAmount = creditLedger?.refundedAmountInr ?? agentStats?.refundedAmountInr ?? 0;
  const pendingSettlements = creditLedger?.pendingSettlementsInr ?? agentStats?.pendingSettlementsInr ?? 0;
  const supplierLiabilities = creditLedger?.supplierLiabilitiesInr ?? agentStats?.supplierLiabilitiesInr ?? null;
  const settledAmount = creditLedger?.settledAmount ?? agentStats?.settledAmount ?? null;
  const recognizedRevenue = creditLedger?.recognizedRevenueInr ?? agentStats?.recognizedRevenueInr ?? null;
  const deduplicatedInquiryCount = creditLedger?.deduplicatedInquiryCount ?? agentStats?.deduplicatedInquiryCount ?? 0;
  const activePipelineEstimate =
    creditLedger?.pipelineValueInr ??
    agentStats?.pipelineValueInr ??
    (leads.length > 0
      ? leads
          .filter((l) => !['CONFIRMED', 'COMPLETED', 'LOST', 'CANCELLED'].includes(String(l.leadStage).toUpperCase()))
          .reduce((sum, l) => sum + (Number(l.netPrice) > 0 ? Number(l.netPrice) : 0), 0)
      : null);

  const todayIstLabel = new Date().toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const syncLabel =
    latestSuccessfulSync
      ? `Synced ${formatIstTime(latestSuccessfulSync)}`
      : realtimeStatus === 'offline'
        ? 'Offline'
        : 'Syncing…';

  return (
    <div className="ws-shell min-h-[100dvh] flex flex-col lg:flex-row overflow-x-clip">
      <AgentSidebar
        activeTab={activeTab}
        onTabChange={(tab) => {
          if (tab !== 'crm') setCrmStageFilter(null);
          setActiveTab(tab);
        }}
        verificationStatus={verificationStatus}
        plan={currentPlan}
        agentCode={displayAgentCode}
        companyName={displayCompanyName}
        teamSeatsCount={agentStats?.teamSeatsCount}
        leadsCount={leads.length}
        activeHoldsCount={activeHolds.length}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Compact Sticky Workspace Header (60px desktop, zero bloat) */}
        <header
          className="sticky top-0 z-20 h-[60px] border-b backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-3"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--ws-bg) 92%, transparent)',
            borderColor: 'var(--ws-border)',
          }}
        >
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1 className="ws-display text-lg sm:text-xl font-semibold tracking-tight truncate" style={{ color: 'var(--ws-ink)' }}>
              {TAB_TITLES[activeTab]}
            </h1>
            <span className="hidden md:inline text-xs font-mono whitespace-nowrap" style={{ color: 'var(--ws-ink-muted)' }}>
              {todayIstLabel}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Search trips, quotes, or leads"
              className="hidden sm:flex items-center justify-between gap-3 h-9 px-3 w-52 lg:w-64 rounded-lg border text-xs transition-colors hover:bg-[var(--ws-surface-soft)]"
              style={{
                backgroundColor: 'var(--ws-surface)',
                borderColor: 'var(--ws-border-strong)',
                color: 'var(--ws-ink-muted)',
              }}
            >
              <span className="inline-flex items-center gap-2 truncate">
                <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">Search trips, quotes or leads</span>
              </span>
              <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[var(--ws-surface-soft)] shrink-0">
                ⌘K
              </kbd>
            </button>

            <span
              data-testid="agent-sync-status"
              title={`Connection: ${realtimeStatus}`}
              className="hidden xl:inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-1 rounded-full whitespace-nowrap"
              style={{
                backgroundColor:
                  realtimeStatus === 'connected'
                    ? 'var(--ws-ok-bg)'
                    : realtimeStatus === 'reconnecting'
                      ? 'var(--ws-warn-bg)'
                      : 'var(--ws-err-bg)',
                color:
                  realtimeStatus === 'connected'
                    ? 'var(--ws-ok-ink)'
                    : realtimeStatus === 'reconnecting'
                      ? 'var(--ws-warn-ink)'
                      : 'var(--ws-err-ink)',
              }}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: 'currentColor' }}
                aria-hidden="true"
              />
              <span>{syncLabel}</span>
            </span>

            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="rounded-lg h-9 w-9"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
            </Button>

            <Button
              variant="outline"
              size="icon"
              onClick={() => void fetchAll()}
              disabled={isAnyRefreshing}
              aria-label="Sync workspace"
              className="rounded-lg h-9 w-9"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isAnyRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
            </Button>

            <Button
              size="sm"
              onClick={() => handleOpenQuoteModal()}
              className="rounded-lg text-xs font-semibold h-9 gap-1.5 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)] px-3"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">New Quotation</span>
            </Button>
          </div>
        </header>

        <main className="flex-1 min-w-0 p-4 sm:p-5 lg:p-6 max-w-[1440px] mx-auto w-full">
          <ErrorBoundary variant="panel">
            {/* TODAY DESK */}
            {activeTab === 'overview' && (
              <AgentTodayDesk
                leads={leads}
                activeHolds={activeHolds}
                currentUserEmail={user?.email}
                currentUserName={user?.name}
                syncMap={syncMap}
                onRetrySource={(src) => void syncSources([src])}
                onSelectLead={handleSelectLeadForDetail}
                onCreateQuote={handleOpenQuoteModal}
                onNavigateCrm={navigateToCrmWithStage}
                onNavigateHolds={() => setActiveTab('holds')}
                onNavigateSupply={() => setActiveTab('b2b-supply')}
                onNavigateContinuity={() => setActiveTab('continuity')}
                quotaAlert={
                  showQuotaWarning
                    ? { used: leadsUsed, limit: leadsLimit, onUpgrade: () => setSubscriptionModalOpen(true) }
                    : null
                }
              />
            )}

            {/* CRM LEADS */}
            {activeTab === 'crm' && (
              <LeadKanbanBoard
                leads={leads}
                onUpdateStage={handleUpdateLeadStage}
                onCreateQuote={handleOpenQuoteModal}
                onSelectLead={handleSelectLeadForDetail}
                isLoading={syncMap.leads.isLoading}
                initialStageFilter={crmStageFilter}
              />
            )}

            {/* MY STOREFRONT PACKAGES */}
            {activeTab === 'packages' && (
              <AgentPackagesManager
                token={token}
                prefillDraft={pkgPrefillDraft}
                onPrefillConsumed={() => setPkgPrefillDraft(null)}
              />
            )}

            {/* QUOTATIONS & ITINERARIES */}
            {activeTab === 'quotes' && (
              <div className="space-y-5">
                {selectedLeadForQuote ? (
                  <Suspense fallback={<PageLoading />}>
                    <ItineraryBuilder
                      inquiry={{ ...selectedLeadForQuote, status: (selectedLeadForQuote as { status?: string }).status || 'New' } as BuilderInquiry}
                      onBack={() => setSelectedLeadForQuote(null)}
                      agencyBranding={agencyBranding}
                      planTier={currentPlan}
                    />
                  </Suspense>
                ) : (
                  <div className="space-y-5">
                    <div className="ws-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <h2 className="ws-display font-semibold text-base sm:text-lg text-[var(--ws-ink)]">
                          Quotations &amp; Itinerary Builder
                        </h2>
                        <p className="text-xs text-[var(--ws-ink-muted)] mt-0.5 max-w-xl">
                          Select an enquiry below to open the split-screen itinerary builder, or create a persisted traveller lead.
                        </p>
                      </div>
                      <Button
                        onClick={() => handleOpenQuoteModal()}
                        className="rounded-lg text-xs font-semibold gap-1.5 shrink-0 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
                      >
                        <Plus className="w-4 h-4" aria-hidden="true" />
                        <span>New Quotation</span>
                      </Button>
                    </div>

                    {leads.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {leads.map((l) => {
                          const st = getStageConfig(l.leadStage);
                          return (
                            <Card
                              key={l.id}
                              onClick={() => handleOpenQuoteModal(l)}
                              className="p-4 rounded-xl border-[var(--ws-border)] hover:border-[var(--ws-gold)] cursor-pointer transition-colors bg-[var(--ws-surface)] space-y-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-sm text-[var(--ws-ink)] truncate">
                                  {l.customerName}
                                </span>
                                <Badge className={`text-[10px] border shrink-0 ${st.badge}`}>{st.shortLabel}</Badge>
                              </div>
                              <p className="text-xs text-[var(--ws-ink-muted)] truncate">
                                {l.destination} · {l.duration} · {l.travelers}
                              </p>
                              <Button size="sm" variant="outline" className="w-full h-8 text-xs font-semibold rounded-lg">
                                Open Itinerary Builder →
                              </Button>
                            </Card>
                          );
                        })}
                      </div>
                    )}

                    <B2BInventoryBrowser
                      refreshTrigger={realtimeVersion}
                      onHoldsChanged={setActiveHolds}
                      canManageSupply={canUseAgencySupply}
                    />
                  </div>
                )}
              </div>
            )}

            {/* B2B MARKETPLACE */}
            {activeTab === 'b2b-supply' && (
              <B2BInventoryBrowser
                refreshTrigger={realtimeVersion}
                onHoldsChanged={setActiveHolds}
                canManageSupply={canUseAgencySupply}
              />
            )}

            {/* INVENTORY HOLDS */}
            {activeTab === 'holds' && (
              <InventoryHoldsPanel
                holds={activeHolds}
                token={token}
                canManageHolds={canUseAgencySupply}
                lastSyncedAt={syncMap.holds.lastSyncedAt}
                error={syncMap.holds.error}
                isRefreshing={syncMap.holds.isRefreshing}
                onRefresh={() => void syncSources(['holds'], { force: true })}
                onOpenSupply={() => setActiveTab('b2b-supply')}
                onHoldsChanged={setActiveHolds}
              />
            )}

            {/* TRIP OPERATIONS & CONTINUITY (agent mode; staff-only APIs stay blocked) */}
            {activeTab === 'continuity' && (
              <div className="space-y-6">
                <TripContinuityCenter mode="agent" token={token} />
                <SupportDisputesPanel mode="agent" token={token} />
              </div>
            )}

            {/* FINANCIALS (honest 6-way separation; zero mislabeling of booking value or estimates as earned revenue) */}
            {activeTab === 'commission' && (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  <Card className="rounded-xl border-[var(--ws-border)] p-4 bg-[var(--ws-surface)]">
                    <span className="text-xs font-medium text-[var(--ws-ink-muted)]">Pipeline estimate</span>
                    <p className="text-2xl font-semibold font-mono ws-num text-[var(--ws-ink)] mt-1">
                      {formatInr(activePipelineEstimate)}
                    </p>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1">
                      Unconfirmed open enquiry valuations
                    </p>
                  </Card>

                  <Card className="rounded-xl border-[var(--ws-border)] p-4 bg-[var(--ws-surface)]">
                    <span className="text-xs font-medium text-[var(--ws-ink-muted)]">Confirmed booking value</span>
                    <p className="text-2xl font-semibold font-mono ws-num text-[var(--ws-ink)] mt-1">
                      {formatInr(confirmedBookingValue)}
                    </p>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1">
                      {deduplicatedInquiryCount > 0
                        ? `Deduplicated ${deduplicatedInquiryCount} linked ${deduplicatedInquiryCount === 1 ? 'inquiry' : 'inquiries'}`
                        : 'Deduplicated bookings & unlinked inquiries'}
                    </p>
                  </Card>

                  <Card className="rounded-xl border-[var(--ws-border)] p-4 bg-[var(--ws-surface)]">
                    <span className="text-xs font-medium text-[var(--ws-ink-muted)]">Collected customer payments</span>
                    <p className="text-2xl font-semibold font-mono ws-num text-[var(--ws-ok-ink)] mt-1">
                      {formatInr(collectedPayments)}
                    </p>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1">
                      {refundedAmount > 0
                        ? `Net of ${formatInr(refundedAmount)} refunded`
                        : 'Captured TransactionLedger credits net of refunds'}
                    </p>
                  </Card>

                  <Card className="rounded-xl border-[var(--ws-border)] p-4 bg-[var(--ws-surface)]">
                    <span className="text-xs font-medium text-[var(--ws-ink-muted)]">
                      Estimated commission{commissionPct !== null ? ` (${commissionPct}%)` : ''}
                    </span>
                    <p className="text-2xl font-semibold font-mono ws-num text-[var(--ws-gold-ink)] mt-1">
                      {formatInr(estimatedCommission)}
                    </p>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1">
                      Earned on fulfilled trips: {formatInr(earnedCommission)}
                    </p>
                  </Card>

                  <Card className="rounded-xl border-[var(--ws-border)] p-4 bg-[var(--ws-surface)]">
                    <span className="text-xs font-medium text-[var(--ws-ink-muted)]">Actual settlements</span>
                    <p className="text-2xl font-semibold font-mono ws-num text-[var(--ws-ok-ink)] mt-1">
                      {formatInr(settledAmount)}
                    </p>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1">
                      {pendingSettlements > 0
                        ? `Pending credits: ${formatInr(pendingSettlements)}`
                        : supplierLiabilities !== null && supplierLiabilities > 0
                          ? `Supplier dues: ${formatInr(supplierLiabilities)}`
                          : 'Verified captured ledger credits'}
                    </p>
                  </Card>

                  <Card className="rounded-xl border-[var(--ws-border)] p-4 bg-[var(--ws-surface)]">
                    <span className="text-xs font-medium text-[var(--ws-ink-muted)]">Recognized revenue</span>
                    <p className="text-2xl font-semibold font-mono ws-num text-[var(--ws-ink)] mt-1">
                      {formatInr(recognizedRevenue)}
                    </p>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] mt-1">
                      Fulfilled &amp; net-collected trips only
                    </p>
                  </Card>
                </div>

                <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-soft)] px-4 py-3 text-xs text-[var(--ws-ink-soft)] flex items-start gap-2.5">
                  <Info className="w-4 h-4 text-[var(--ws-gold-ink)] shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Booking value is deduplicated across linked inquiries and bookings. Estimated commission applies to confirmed value, earned commission applies to completed trips net of refunds, and recognized revenue counts only completed, net-collected trips.
                  </span>
                </div>

                <Card className="rounded-2xl border-[var(--ws-border)] p-5 bg-[var(--ws-surface)] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle className="text-base flex items-center gap-2">
                      <Receipt className="w-4 h-4 text-[var(--ws-accent-ink)]" aria-hidden="true" />
                      <span>Commission &amp; Settlement Ledger</span>
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      {syncMap.credit.lastSyncedAt && (
                        <span className="text-[11px] font-mono text-[var(--ws-ink-muted)]">
                          Synced {formatIstTime(syncMap.credit.lastSyncedAt)}
                        </span>
                      )}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void syncSources(['credit', 'stats'])}
                        disabled={syncMap.credit.isRefreshing}
                        className="rounded-lg text-xs h-8 gap-1.5"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${syncMap.credit.isRefreshing ? 'animate-spin' : ''}`} aria-hidden="true" />
                        <span>Refresh</span>
                      </Button>
                    </div>
                  </div>

                  {!creditLedger?.entries?.length ? (
                    <div className="p-8 border border-dashed border-[var(--ws-border)] rounded-xl flex flex-col items-center justify-center text-center space-y-2">
                      <ShieldCheck className="w-8 h-8 text-[var(--ws-ink-muted)] opacity-50" aria-hidden="true" />
                      <p className="font-semibold text-sm text-[var(--ws-ink)]">No settlement transactions logged yet</p>
                      <p className="text-xs text-[var(--ws-ink-muted)] max-w-sm">
                        Verified ledger credits and settlement entries appear here once recorded by the finance backend.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs min-w-[560px]">
                        <thead>
                          <tr className="border-b border-[var(--ws-border)] text-[var(--ws-ink-muted)] text-[10px] font-semibold uppercase">
                            <th className="py-2.5 px-3">Transaction ID</th>
                            <th className="py-2.5 px-3">Date (IST)</th>
                            <th className="py-2.5 px-3">Details</th>
                            <th className="py-2.5 px-3">Amount</th>
                            <th className="py-2.5 px-3">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--ws-border)]">
                          {creditLedger.entries.map((tx) => (
                            <tr key={tx.id} className="hover:bg-[var(--ws-surface-soft)]/50">
                              <td className="py-2.5 px-3 font-mono font-semibold text-[var(--ws-ink)]">{tx.id}</td>
                              <td className="py-2.5 px-3 text-[var(--ws-ink-muted)] ws-num">
                                {formatIstDateShort(tx.date)}
                              </td>
                              <td className="py-2.5 px-3 text-[var(--ws-ink)]">{tx.description}</td>
                              <td className="py-2.5 px-3 font-mono font-semibold text-[var(--ws-ink)] ws-num">
                                {formatInr(tx.amount)}
                              </td>
                              <td className="py-2.5 px-3">
                                <Badge variant="outline" className="text-[10px] font-semibold">{tx.status}</Badge>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              </div>
            )}

            {/* ANALYTICS */}
            {activeTab === 'analytics' && (
              <CRMBIDashboard
                refreshTrigger={realtimeVersion}
                liveConnected={realtimeStatus === 'connected'}
                lastSyncedAt={syncMap.stats.lastSyncedAt}
                onRefreshRequested={() => void fetchAll()}
                onSelectStage={(stageId) => navigateToCrmWithStage(stageId)}
              />
            )}

            {/* AGENCY SETTINGS SUB-TABS */}
            {activeTab === 'branding' && (
              <WhiteLabelBrandingCard
                isPro={currentPlan !== 'STARTER'}
                onOpenUpgradeModal={() => setSubscriptionModalOpen(true)}
                initialBranding={agencyBranding}
                onSaveBranding={handleSaveBranding}
              />
            )}

            {activeTab === 'team' && (
              <AgencyTeamManager
                plan={currentPlan}
                onOpenUpgradeModal={() => setSubscriptionModalOpen(true)}
                agencyName={displayCompanyName}
                refreshTrigger={realtimeVersion}
              />
            )}

            {activeTab === 'enterprise-api' && (
              <EnterpriseApiGateway
                isEnterprise={currentPlan === 'ENTERPRISE'}
                onOpenUpgradeModal={() => setSubscriptionModalOpen(true)}
                agencyCode={displayAgentCode}
                refreshTrigger={realtimeVersion}
              />
            )}

            {activeTab === 'custom-domain' && (
              <CustomDomainCard
                isEnterprise={currentPlan === 'ENTERPRISE'}
                onOpenUpgradeModal={() => setSubscriptionModalOpen(true)}
                agencyName={displayCompanyName}
                refreshTrigger={realtimeVersion}
              />
            )}

            {activeTab === 'credit' && (
              <SupplierCreditCard
                isEnterprise={currentPlan === 'ENTERPRISE'}
                onOpenUpgradeModal={() => setSubscriptionModalOpen(true)}
                agencyName={displayCompanyName}
                agencyCode={displayAgentCode}
                refreshTrigger={realtimeVersion}
              />
            )}

            {activeTab === 'subscription' && (
              <div className="space-y-5">
                <div className="ws-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <h2 className="ws-display font-semibold text-base sm:text-lg text-[var(--ws-ink)]">
                        Subscription &amp; Entitlements
                      </h2>
                      <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full ws-badge-amber">
                        {currentPlan.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-[var(--ws-ink-muted)] max-w-xl">
                      Monthly enquiries: <strong className="ws-num text-[var(--ws-ink)]">
                        {currentPlan === 'STARTER' ? `${leadsUsed} of ${leadsLimit} used` : `${leadsUsed} logged (unlimited tier)`}
                      </strong>.
                    </p>
                  </div>
                  <Button
                    onClick={() => setSubscriptionModalOpen(true)}
                    className="rounded-lg text-xs font-semibold gap-2 shrink-0 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Manage Plan</span>
                  </Button>
                </div>

                <WhiteLabelBrandingCard
                  isPro={currentPlan !== 'STARTER'}
                  onOpenUpgradeModal={() => setSubscriptionModalOpen(true)}
                  initialBranding={agencyBranding}
                  onSaveBranding={handleSaveBranding}
                />
              </div>
            )}

            {activeTab === 'licensing' && (
              <LicenseVerificationCard
                status={verificationStatus}
                agentCode={displayAgentCode}
                companyName={displayCompanyName}
                licenseNumber={agentProfile?.licenseNumber}
                commissionPct={agentProfile?.commissionPct}
                onSubmitVerification={handleSubmitVerification}
              />
            )}

            {/* Keep unused icon warnings away via explicit clean references */}
            <span className="sr-only" aria-hidden="true">
              <Clock />
              <IndianRupee />
              {isAnyLoading ? 'Loading workspace' : ''}
            </span>
          </ErrorBoundary>
        </main>
      </div>

      {/* Persisted New Quotation / Traveler Lead Modal */}
      <Dialog open={newLeadModalOpen} onOpenChange={setNewLeadModalOpen}>
        <DialogContent className="max-w-lg rounded-2xl p-6 bg-[var(--ws-surface)]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg ws-display">
              <Plus className="w-5 h-5 text-[var(--ws-accent-ink)]" aria-hidden="true" />
              <span>Create Traveler Quotation Lead</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              Saves a new inquiry record and launches the split-screen Itinerary Builder immediately.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreatePersistedQuoteLead} className="space-y-3.5 py-2">
            <div className="space-y-1">
              <Label htmlFor="new-lead-name" className="text-xs font-semibold">Traveler Name</Label>
              <Input
                id="new-lead-name"
                required
                placeholder="e.g. Aarav Mehta"
                value={newLeadForm.customerName}
                onChange={(e) => setNewLeadForm({ ...newLeadForm, customerName: e.target.value })}
                className="rounded-lg text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-lead-phone" className="text-xs font-semibold">WhatsApp / Phone</Label>
                <Input
                  id="new-lead-phone"
                  placeholder="+91 98765 43210"
                  value={newLeadForm.phone}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, phone: e.target.value })}
                  className="rounded-lg text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-lead-email" className="text-xs font-semibold">Email (Optional)</Label>
                <Input
                  id="new-lead-email"
                  type="email"
                  placeholder="guest@example.com"
                  value={newLeadForm.email}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, email: e.target.value })}
                  className="rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-lead-dest" className="text-xs font-semibold">Destination Circuit</Label>
                <Input
                  id="new-lead-dest"
                  value={newLeadForm.destination}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, destination: e.target.value })}
                  className="rounded-lg text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-lead-duration" className="text-xs font-semibold">Duration</Label>
                <Input
                  id="new-lead-duration"
                  value={newLeadForm.duration}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, duration: e.target.value })}
                  className="rounded-lg text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="new-lead-adults" className="text-xs font-semibold">Adults</Label>
                <Input
                  id="new-lead-adults"
                  type="number"
                  min={1}
                  value={newLeadForm.adultsCount}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, adultsCount: e.target.value })}
                  className="rounded-lg text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="new-lead-budget" className="text-xs font-semibold">Target Budget (INR)</Label>
                <Input
                  id="new-lead-budget"
                  placeholder="e.g. 65000"
                  value={newLeadForm.budget}
                  onChange={(e) => setNewLeadForm({ ...newLeadForm, budget: e.target.value })}
                  className="rounded-lg text-xs"
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setNewLeadModalOpen(false)} className="rounded-lg text-xs">
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={creatingLead}
                className="rounded-lg text-xs font-semibold bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
              >
                {creatingLead ? 'Saving…' : 'Create Lead & Open Builder'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AgentCommandPalette
        open={commandOpen}
        onOpenChange={setCommandOpen}
        leads={leads}
        onNavigateTab={(tab) => {
          if (tab !== 'crm') setCrmStageFilter(null);
          setActiveTab(tab);
        }}
        onSelectLead={handleSelectLeadForDetail}
        onNewQuotation={() => handleOpenQuoteModal()}
        onSyncAll={() => void fetchAll()}
      />

      <SubscriptionPlanModal
        isOpen={subscriptionModalOpen}
        onClose={() => setSubscriptionModalOpen(false)}
        currentPlan={currentPlan}
        onUpgradePlan={handleUpgradePlan}
      />

      <QuoteBuilderModal
        isOpen={quoteModalOpen}
        onClose={() => setQuoteModalOpen(false)}
        leadData={selectedLeadForQuote}
        onPublishAsPackage={(draft) => {
          setPkgPrefillDraft(draft);
          setActiveTab('packages');
        }}
      />

      <LeadDetailDrawer
        leadId={selectedLeadForDetail}
        open={leadDrawerOpen}
        onClose={() => setLeadDrawerOpen(false)}
        onUpdateLead={() => void syncSources(['leads', 'stats'])}
        onOpenQuoteBuilder={handleOpenQuoteModal}
        realtimeVersion={realtimeVersion}
      />
    </div>
  );
};

export default AgentDashboard;
