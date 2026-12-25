import { useMemo, useState, type ReactNode } from 'react';
import { domAnimation, LazyMotion, m, MotionConfig } from 'motion/react';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { PublicMarketplaceShell } from '@/components/dds';
import { LandingContentProvider } from '@/contexts/LandingContentContext';
import { useLandingPageContent } from '@/hooks/useLandingPageContent';
import { usePackages } from '@/hooks/useCMSData';
import { useAgentPlans } from '@/hooks/useAgentPlans';
import { useAuth } from '@/contexts/AuthContext';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';
import { AgentHero } from '../landing/AgentHero';
import { AgentWorkbench, type WorkbenchTabId } from '../landing/AgentWorkbench';
import { AgentSupplyGallery } from '../landing/AgentSupplyGallery';
import { AgentPlansAndGuide } from '../landing/AgentPlansAndGuide';
import { AgentMobileBar } from '../landing/AgentMobileBar';
import '@/styles/partner-editorial.css';

function SectionReveal({ children }: { children: ReactNode }) {
  return (
    <m.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 'some' }}
      transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </m.div>
  );
}

function AgentLandingContent() {
  const [activeTab, setActiveTab] = useState<WorkbenchTabId>('kanban');
  const [selectedPkgId, setSelectedPkgId] = useState('');
  const [agencyBrandName, setAgencyBrandName] = useState('Your Travel Agency');
  const [markupPct, setMarkupPct] = useState(20);

  const { liveSummary, advisories, weatherAlerts } = useLandingPageContent();
  const { data: packages = [] } = usePackages();
  const { data: plans = [] } = useAgentPlans();
  const { user, portalAccess } = useAuth();

  const agentRouting = resolvePortalRouting({ authUser: user, portalAccess });
  const agentPortalResolution = agentRouting.resolvePortal('agent');
  const agentProfile = portalAccess?.partnerProfiles?.agent || null;

  const activePackage = useMemo(() => {
    if (!Array.isArray(packages) || packages.length === 0) return null;
    return packages.find((p) => p.id === selectedPkgId) || packages[0];
  }, [packages, selectedPkgId]);

  const retailFloorInr = activePackage?.price
    ? Number(activePackage.price)
    : liveSummary?.minPackagePrice || 38500;
  const netWholesaleInr = Math.round(retailFloorInr * 0.85);
  const marginGainInr = Math.round((netWholesaleInr * markupPct) / 100);
  const finalQuoteInr = netWholesaleInr + marginGainInr;

  const sampleBoardCols = useMemo(() => {
    const p1 = Number(packages[0]?.price) || liveSummary?.minPackagePrice || 28500;
    const p2 = Number(packages[1]?.price) || Math.round(p1 * 1.35);
    const p3 = Number(packages[2]?.price) || Math.round(p1 * 1.6);
    const totalPipeline = p1 + p2 + p3;

    return {
      totalPipeline,
      columns: [
        {
          stage: 'Fresh Inquiries',
          dot: 'bg-sky-500',
          title: packages[0]?.name || 'Dal Houseboat & Gulmarg 5N',
          meta: packages[0]?.destination || 'Srinagar • Gulmarg',
          value: p1,
          badge: 'New Lead',
          tone: 'neutral' as const,
        },
        {
          stage: 'Quote Sent',
          dot: 'bg-indigo-500',
          title: packages[1]?.name || 'Pahalgam & Gondola Private 6N',
          meta: packages[1]?.destination || 'Pahalgam • Gulmarg',
          value: p2,
          badge: 'PDF Viewed',
          tone: 'accent' as const,
        },
        {
          stage: 'Negotiation',
          dot: 'bg-amber-500',
          title: 'Corporate Offsite Suite Hold',
          meta: '12 Guests • Cedar Houseboats',
          value: p3,
          badge: 'Hold 24h',
          tone: 'warn' as const,
        },
        {
          stage: 'Confirmed',
          dot: 'bg-emerald-600',
          title: packages[2]?.name || 'Grand 5-Valley Luxury Circuit',
          meta: 'Chauffeur + Vouchers Synced',
          value: Math.round(p3 * 1.15),
          badge: 'Escrow',
          tone: 'ok' as const,
        },
      ],
    };
  }, [packages, liveSummary?.minPackagePrice]);

  const base = BRAND_CONFIG.domainUrl.replace(/\/$/, '');

  const handleOpenQuoteSimulator = () => {
    setActiveTab('quotes');
    document.getElementById('crm-workbench')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <PublicMarketplaceShell
      className="pt-page agent-page"
      bottomBar={<AgentMobileBar canAccessAgentPortal={agentPortalResolution.allowed} />}
    >
      <SeoMeta
        title="Travel Agency OS — Direct Kashmir Net Tariffs & AI Agency CRM"
        description="Connect directly to audited Kashmir stays, commercial 4x4 fleets, white-label quoting, live Road Radar, and AI itinerary curation on Kashmir Curators."
        canonical={`${base}/agent/landing`}
        image={`${base}/images/kashmir/share.jpg`}
        schema={{
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: `${BRAND_CONFIG.name} Travel Agency OS`,
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web',
          url: `${base}/agent/landing`,
          provider: {
            '@type': 'Organization',
            name: BRAND_CONFIG.name,
            url: base,
          },
          description:
            'B2B travel agency CRM and wholesale Kashmir inventory desk with white-label proposals, live road advisories, and AI curation.',
        }}
      />

      <AgentHero
        userName={user?.name}
        badgeLabel={agentRouting.badgeLabel}
        canAccessAgentPortal={agentPortalResolution.allowed}
        applicationStatus={agentProfile?.status}
        applicationRef={agentProfile?.applicationRef}
        hotelsCount={liveSummary?.hotelsCount}
        cabsCount={liveSummary?.cabsCount}
        packagesCount={liveSummary?.packagesCount}
        approvedAgentsCount={liveSummary?.approvedAgentsCount}
        retailFloorInr={retailFloorInr}
        netWholesaleInr={netWholesaleInr}
        marginGainInr={marginGainInr}
        finalQuoteInr={finalQuoteInr}
        markupPct={markupPct}
        onOpenQuoteSimulator={handleOpenQuoteSimulator}
      />

      <SectionReveal>
        <AgentWorkbench
          activeTab={activeTab}
          onChangeTab={setActiveTab}
          packages={packages}
          activePackage={activePackage}
          selectedPkgId={selectedPkgId}
          onSelectPkgId={setSelectedPkgId}
          agencyBrandName={agencyBrandName}
          onChangeAgencyBrandName={setAgencyBrandName}
          markupPct={markupPct}
          onChangeMarkupPct={setMarkupPct}
          retailFloorInr={retailFloorInr}
          netWholesaleInr={netWholesaleInr}
          marginGainInr={marginGainInr}
          finalQuoteInr={finalQuoteInr}
          advisories={Array.isArray(advisories) ? advisories : []}
          weatherAlerts={Array.isArray(weatherAlerts) ? weatherAlerts : []}
          sampleBoardCols={sampleBoardCols}
        />
      </SectionReveal>

      <SectionReveal>
        <AgentSupplyGallery
          hotelsCount={liveSummary?.hotelsCount}
          packagesCount={liveSummary?.packagesCount}
          cabsCount={liveSummary?.cabsCount}
          minPackagePrice={liveSummary?.minPackagePrice}
        />
      </SectionReveal>

      <SectionReveal>
        <AgentPlansAndGuide
          plans={plans}
          canAccessAgentPortal={agentPortalResolution.allowed}
        />
      </SectionReveal>
    </PublicMarketplaceShell>
  );
}

export const AgentLandingPage = () => (
  <MotionConfig reducedMotion="user">
    <LazyMotion features={domAnimation}>
      <LandingContentProvider>
        <AgentLandingContent />
      </LandingContentProvider>
    </LazyMotion>
  </MotionConfig>
);

export default AgentLandingPage;
