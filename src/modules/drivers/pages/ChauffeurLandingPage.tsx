import { useState, type ReactNode } from 'react';
import { domAnimation, LazyMotion, m, MotionConfig } from 'motion/react';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { PublicMarketplaceShell } from '@/components/dds';
import { LandingContentProvider } from '@/contexts/LandingContentContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { getDriverPortalToken } from '@/lib/authSession';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';
import { ChauffeurHero } from '../landing/ChauffeurHero';
import { ChauffeurEarnings } from '../landing/ChauffeurEarnings';
import { ChauffeurFleetGallery } from '../landing/ChauffeurFleetGallery';
import { ChauffeurGuideAndClose, ChauffeurKycForm } from '../landing/ChauffeurKycAndGuide';
import { ChauffeurMobileBar } from '../landing/ChauffeurMobileBar';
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

function ChauffeurLandingContent() {
  const [applyOpen, setApplyOpen] = useState(false);

  const { user, token, portalAccess, refreshUserProfile } = useAuth();
  const { teamUser } = useTeamAuth();
  const driverPortalToken = Boolean(getDriverPortalToken());

  const routing = resolvePortalRouting({
    authUser: user,
    teamUser,
    portalAccess,
    hasDriverPortalSession: driverPortalToken,
    driverApprovalStatus: portalAccess?.partnerProfiles?.driver?.approvalStatus,
  });

  const driverPermission = routing.resolvePortal('driver');
  const driverProfile = portalAccess?.partnerProfiles?.driver || null;
  const base = BRAND_CONFIG.domainUrl.replace(/\/$/, '');

  const handleOpenApplyForm = () => {
    setApplyOpen(true);
    setTimeout(() => {
      document.getElementById('driver-kyc-anchor')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  return (
    <PublicMarketplaceShell
      className="pt-page driver-page"
      bottomBar={
        <ChauffeurMobileBar
          isAuthenticated={Boolean(user)}
          canAccessDriverPortal={driverPermission.allowed}
          onOpenApplyForm={handleOpenApplyForm}
        />
      }
    >
      <SeoMeta
        title="Chauffeur Dispatch — Precision Dispatch for Verified Chauffeurs"
        description="Receive live SXR Airport, Gulmarg Gondola, and Pahalgam concierge trip dispatches with PIN-verified pickup, winter snow-chain allowances, and direct UPI payouts."
        canonical={`${base}/driver/landing`}
        image={`${base}/images/kashmir/share.jpg`}
        schema={{
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: `${BRAND_CONFIG.name} Chauffeur Dispatch`,
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web',
          url: `${base}/driver/landing`,
          provider: {
            '@type': 'Organization',
            name: BRAND_CONFIG.name,
            url: base,
          },
          description:
            'Dispatch cockpit and fleet verification platform for licensed Kashmir chauffeurs and 4x4 winter transport operators.',
        }}
      />

      <ChauffeurHero
        isAuthenticated={Boolean(user)}
        userName={user?.name}
        badgeLabel={routing.badgeLabel}
        canAccessDriverPortal={driverPermission.allowed}
        approvalStatus={driverProfile?.approvalStatus}
        licenseNumber={driverProfile?.licenseNumber}
        vehicleRegNo={driverProfile?.vehicleRegNo}
        rejectionReason={driverProfile?.rejectionReason}
        hasDriverProfile={Boolean(driverProfile)}
        onOpenApplyForm={handleOpenApplyForm}
        onToggleApplyForm={() => setApplyOpen((v) => !v)}
      />

      <div id="driver-kyc-anchor">
        {user && applyOpen && !driverPermission.allowed && (
          <ChauffeurKycForm
            token={token}
            onClose={() => setApplyOpen(false)}
            onSubmitted={refreshUserProfile}
          />
        )}
      </div>

      <SectionReveal>
        <ChauffeurEarnings />
      </SectionReveal>

      <SectionReveal>
        <ChauffeurFleetGallery canAccessDriverPortal={driverPermission.allowed} />
      </SectionReveal>

      <SectionReveal>
        <ChauffeurGuideAndClose
          isAuthenticated={Boolean(user)}
          canAccessDriverPortal={driverPermission.allowed}
          onOpenApplyForm={handleOpenApplyForm}
        />
      </SectionReveal>
    </PublicMarketplaceShell>
  );
}

export default function ChauffeurLandingPage() {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>
        <LandingContentProvider>
          <ChauffeurLandingContent />
        </LandingContentProvider>
      </LazyMotion>
    </MotionConfig>
  );
}
