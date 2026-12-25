import { lazy, Suspense, type ReactNode } from 'react';
import { domAnimation, LazyMotion, m, MotionConfig } from 'motion/react';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { PublicMarketplaceShell, SkeletonPreset } from '@/components/dds';
import { LandingContentProvider, useOptionalLandingContext } from '@/contexts/LandingContentContext';
import { PartnerMobileBar, PartnerNavigation, usePartnerAccess } from '../landing/PartnerNavigation';
import { PropertyHero } from '../landing/PropertyHero';
import { PropertyGallery } from '../landing/PropertyGallery';
import { Distribution } from '../landing/Distribution';
import { ClosingInvitation, PartnerGuide } from '../landing/PartnerGuide';
import { readPublication } from '../landing/publication';
import '@/styles/hospitality-landing.css';

const PlatformTour = lazy(() => import('../landing/PlatformTour'));
const Earnings = lazy(() => import('../landing/Earnings'));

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

function HospitalityLandingContent() {
  const access = usePartnerAccess();
  const landing = useOptionalLandingContext();
  const editorialSource =
    landing?.content?.hospitality?.content ?? landing?.content?.hospitalityLanding?.content;
  const publication = readPublication(editorialSource);
  const base = BRAND_CONFIG.domainUrl.replace(/\/$/, '');

  return (
    <PublicMarketplaceShell
      className="crs-page"
      header={<PartnerNavigation access={access} />}
      bottomBar={<PartnerMobileBar access={access} />}
    >
      <SeoMeta
        title="Hospitality CRS — Your Property. Our Marketplace."
        description="Manage room inventory, seasonal rates, direct reception confirmations, and affiliated agent reservations on the Kashmir Curators Hospitality CRS."
        canonical={`${base}/hospitality/landing`}
        image={`${base}/images/kashmir/hospitality-share.jpg`}
        schema={{
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: `${BRAND_CONFIG.name} Hospitality CRS`,
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web',
          url: `${base}/hospitality/landing`,
          provider: {
            '@type': 'Organization',
            name: BRAND_CONFIG.name,
            url: base,
          },
          description:
            'Central reservation system and marketplace distribution platform for Kashmir hotels, resorts, heritage houseboats, homestays, and mountain retreats.',
        }}
      />

      <PropertyHero access={access} />

      <SectionReveal>
        <Suspense
          fallback={
            <div className="kc-section kc-wrap">
              <SkeletonPreset variant="card" count={2} />
            </div>
          }
        >
          <PlatformTour />
        </Suspense>
      </SectionReveal>

      <SectionReveal>
        <Suspense
          fallback={
            <div className="kc-section kc-wrap">
              <SkeletonPreset variant="card" count={2} />
            </div>
          }
        >
          <Earnings commission={publication.commission} />
        </Suspense>
      </SectionReveal>

      <SectionReveal>
        <PropertyGallery access={access} />
      </SectionReveal>

      <SectionReveal>
        <Distribution publication={publication} />
      </SectionReveal>

      <SectionReveal>
        <PartnerGuide />
      </SectionReveal>

      <ClosingInvitation access={access} />
    </PublicMarketplaceShell>
  );
}

export default function HospitalityLandingPage() {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation}>
        <LandingContentProvider>
          <HospitalityLandingContent />
        </LandingContentProvider>
      </LazyMotion>
    </MotionConfig>
  );
}
