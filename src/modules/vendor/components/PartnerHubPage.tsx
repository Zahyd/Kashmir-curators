import { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { PublicMarketplaceShell } from '@/components/dds';
import { Button } from '@/components/ui/button';
import { API_BASE_URL } from '@/lib/api';
import { getPrimaryAuthToken } from '@/lib/authSession';
import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';
import { getPortalDestinationForRole } from '@/lib/rbac';
import {
  PartnerApplicationDraft,
  buildVendorSubmissionPayload,
  createInitialApplicationDraft,
  getCategoryMeta,
} from '../constants/partnerCategories';
import { PartnerVisualPanel } from './PartnerVisualPanel';
import { PartnerSignInForm } from './PartnerSignInForm';
import { AccountRecoveryModal } from './AccountRecoveryModal';
import { PartnerApplicationWizard } from './PartnerApplicationWizard';
import {
  ApplicationStatusCard,
  PartnerApplicationRecord,
} from './ApplicationStatusCard';
import '@/styles/partner-editorial.css';

export function PartnerHubPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    user,
    token,
    isAuthenticated,
    isLoading: authLoading,
    portalAccess,
    login,
    logout,
    refreshUserProfile,
  } = useAuth();
  const { teamUser } = useTeamAuth();

  const initialModeParam = String(searchParams.get('mode') || '').toLowerCase();
  const [activeView, setActiveView] = useState<'signin' | 'apply' | 'resubmit'>(
    initialModeParam === 'apply' || initialModeParam === 'register' ? 'apply' : 'signin'
  );
  const [recoveryOpen, setRecoveryOpen] = useState(
    String(searchParams.get('view') || '').toLowerCase() === 'recovery'
  );
  const [recoveryEmailPrefill, setRecoveryEmailPrefill] = useState('');
  const [signInEmailPrefill, setSignInEmailPrefill] = useState('');

  const [draft, setDraft] = useState<PartnerApplicationDraft>(() => {
    // The hospitality gallery can suggest a category. The applicant still
    // reviews it in the first step, and existing applications load separately.
    const category = searchParams.get('category');
    return createInitialApplicationDraft(
      activeView === 'apply' && (category === 'HOTEL' || category === 'HOMESTAY') ? { category } : {}
    );
  });
  const [application, setApplication] = useState<PartnerApplicationRecord | null>(null);
  const [loadingApplication, setLoadingApplication] = useState(false);

  const routing = resolvePortalRouting({ authUser: user, teamUser, portalAccess });
  const role = String(user?.role || '').trim().toLowerCase();

  const loadMyApplication = useCallback(async (explicitToken?: string) => {
    const authToken = explicitToken || token || getPrimaryAuthToken();
    if (!authToken) {
      setApplication(null);
      return null;
    }
    setLoadingApplication(true);
    try {
      const res = await fetch(`${API_BASE_URL}/vendors/my-application`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        return null;
      }
      const data = await res.json();
      setApplication(data.application || null);
      return data;
    } catch {
      return null;
    } finally {
      setLoadingApplication(false);
    }
  }, [token]);

  // Redirect already-authorized vendors cleanly to /vendor/portal
  useEffect(() => {
    if (authLoading || !isAuthenticated || !user) return;
    if ((role === 'supplier' || role === 'vendor') && routing.portals.vendor.allowed) {
      navigate('/vendor/portal', { replace: true });
    }
  }, [authLoading, isAuthenticated, user, role, routing.portals.vendor.allowed, navigate]);

  const userId = user?.id;
  const userName = user?.name || '';
  const userEmail = user?.email || '';
  const userPhone = user?.phone || '';

  // Pre-fill authenticated contact details & load application status
  useEffect(() => {
    if (!isAuthenticated || !userId) {
      setApplication(null);
      return;
    }
    setDraft((prev) => ({
      ...prev,
      contactPerson: prev.contactPerson || userName,
      email: userEmail || prev.email,
      phone: prev.phone || userPhone,
    }));
    void loadMyApplication();
  }, [isAuthenticated, userId, userName, userEmail, userPhone, loadMyApplication]);

  const handleOpenApplication = () => {
    setActiveView('apply');
    setSearchParams({ mode: 'apply' }, { replace: true });
  };

  const handleBackToSignIn = () => {
    setActiveView('signin');
    setSearchParams({}, { replace: true });
  };

  const handleSignIn = async (email: string, password: string) => {
    const result = await login(email, password);
    if (!result.success) {
      return result;
    }

    const nextUser = result.user || user;
    const nextAccess = result.portalAccess || portalAccess;
    const nextRouting = resolvePortalRouting({
      authUser: nextUser,
      teamUser,
      portalAccess: nextAccess,
    });
    const nextRole = String(nextUser?.role || '').trim().toLowerCase();

    if (nextRouting.portals.vendor.allowed && (nextRole === 'supplier' || nextRole === 'vendor')) {
      toast.success('Signed in to Partner Console.');
      navigate('/vendor/portal', { replace: true });
      return result;
    }
    if (nextRole === 'driver' && nextRouting.portals.driver.allowed) {
      toast.success('Signed in. Opening Chauffeur Cockpit.');
      navigate('/driver', { replace: true });
      return result;
    }
    if (nextRole === 'agent' && nextRouting.portals.agent.allowed) {
      toast.success('Signed in. Opening B2B Agent Desk.');
      navigate('/agent', { replace: true });
      return result;
    }
    if ((nextRole === 'hotel' || nextRole === 'hospitality') && nextRouting.portals.hospitality.allowed) {
      toast.success('Signed in. Opening Hospitality CRS Desk.');
      navigate('/hospitality', { replace: true });
      return result;
    }
    if (['admin', 'director', 'operations'].includes(nextRole)) {
      toast.success('Signed in with Partner Operations access.');
      navigate('/vendor/portal', { replace: true });
      return result;
    }
    if (['sales', 'finance', 'marketing'].includes(nextRole)) {
      navigate(getPortalDestinationForRole(nextRole), { replace: true });
      return result;
    }

    await loadMyApplication();
    return result;
  };

  const handleSubmitApplication = async (
    payload: ReturnType<typeof buildVendorSubmissionPayload>
  ) => {
    const activeToken = token || localStorage.getItem('auth_token');
    const endpoint =
      activeView === 'resubmit'
        ? `${API_BASE_URL}/vendors/my-application`
        : isAuthenticated && activeToken
          ? `${API_BASE_URL}/vendors/register`
          : `${API_BASE_URL}/vendors/onboard`;

    const method = activeView === 'resubmit' ? 'PUT' : 'POST';

    try {
      const res = await fetch(endpoint, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(isAuthenticated && activeToken ? { Authorization: `Bearer ${activeToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 409 && isAuthenticated && (data.code === 'DUPLICATE_APPLICATION' || data.code === 'ALREADY_VERIFIED')) {
          if (data.supplier) {
            setApplication(data.supplier);
          } else {
            await loadMyApplication();
          }
          setActiveView('signin');
          toast.info(data.error || 'Loaded your existing partner application.');
          return { success: true };
        }
        return {
          success: false,
          conflictCode: data.code,
          error: data.error || 'Could not submit partner application.',
          fieldErrors: data.fieldErrors,
        };
      }

      if (data.token) {
        localStorage.setItem('auth_token', data.token);
      }

      if (data.supplier) {
        setApplication(data.supplier);
      }
      await refreshUserProfile();
      await loadMyApplication(data.token || activeToken || undefined);

      setActiveView('signin');
      setSearchParams({}, { replace: true });
      toast.success('Partner application submitted. Your status is now pending review.');
      return { success: true };
    } catch {
      return {
        success: false,
        error: 'Network error while submitting your application. Check your connection and try again.',
      };
    }
  };

  const handleStartResubmit = () => {
    if (!application) return;
    const d = application.categoryDetails || {};
    const validCat = getCategoryMeta(application.type)?.id || '';
    setDraft(
      createInitialApplicationDraft({
        category: validCat,
        companyName: application.companyName || '',
        contactPerson: application.contactPerson || user?.name || '',
        phone: application.phone || user?.phone || '',
        email: application.email || user?.email || '',
        location: application.location || 'Srinagar',
        accommodationType: d.accommodationType ? String(d.accommodationType) : '',
        unitCount: d.unitCount ? String(d.unitCount) : '',
        vehicleType: d.vehicleType ? String(d.vehicleType) : '',
        seatingCapacity: d.seatingCapacity ? String(d.seatingCapacity) : '',
        serviceOffered: d.serviceOffered ? String(d.serviceOffered) : '',
        languages: d.languages ? String(d.languages) : '',
        sessionDuration: d.sessionDuration ? String(d.sessionDuration) : '',
        basePrice: application.basePrice ? String(application.basePrice) : '',
        gstin: application.gstin || '',
        payoutUpi: application.payoutUpiOrBank || '',
        description: application.description || '',
      })
    );
    setActiveView('resubmit');
  };

  // Detect if signed-in user belongs to an active non-vendor partner/staff portal
  const alternatePortalShortcut = (() => {
    if (!isAuthenticated || !user) return null;
    if (role === 'driver' && routing.portals.driver.allowed) {
      return { label: 'Open Chauffeur Cockpit', to: '/driver' };
    }
    if (role === 'agent' && routing.portals.agent.allowed) {
      return { label: 'Open B2B Agent Desk', to: '/agent' };
    }
    if ((role === 'hotel' || role === 'hospitality') && routing.portals.hospitality.allowed) {
      return { label: 'Open Hospitality CRS Desk', to: '/hospitality' };
    }
    if (['admin', 'director', 'operations'].includes(role)) {
      return { label: 'Open Vendor Operations Console', to: '/vendor/portal' };
    }
    if (['sales', 'finance', 'marketing'].includes(role)) {
      return { label: 'Open SalesPro Concierge', to: getPortalDestinationForRole(role) };
    }
    return null;
  })();

  const renderPrimaryColumn = () => {
    if (authLoading || (isAuthenticated && loadingApplication && !application)) {
      return (
        <div className="pt-vendor-card flex min-h-[360px] flex-col items-center justify-center p-8 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-[var(--pt-accent)]" aria-hidden="true" />
          <p className="mt-3 text-sm font-medium text-[var(--pt-ink-muted)]">Checking partner account...</p>
        </div>
      );
    }

    if (activeView === 'apply' || activeView === 'resubmit') {
      return (
        <PartnerApplicationWizard
          draft={draft}
          onChangeDraft={setDraft}
          isAuthenticated={isAuthenticated}
          userEmail={user?.email}
          mode={activeView === 'resubmit' ? 'resubmit' : 'onboard'}
          onSubmitApplication={handleSubmitApplication}
          onBackToSignIn={handleBackToSignIn}
          onConflictSignIn={(conflictEmail) => {
            setSignInEmailPrefill(conflictEmail);
            handleBackToSignIn();
          }}
        />
      );
    }

    if (isAuthenticated && application) {
      return (
        <ApplicationStatusCard
          application={application}
          isRefreshing={loadingApplication}
          onRefreshStatus={() => {
            void refreshUserProfile();
            void loadMyApplication();
          }}
          onEditAndResubmit={handleStartResubmit}
          onOpenConsole={() => navigate('/vendor/portal')}
          onSignOut={() => {
            logout();
            setApplication(null);
            setDraft(createInitialApplicationDraft());
          }}
        />
      );
    }

    if (isAuthenticated && user) {
      return (
        <section className="pt-vendor-card p-6 sm:p-8 lg:p-9">
          <div className="mb-6 border-b border-[var(--pt-border)] pb-5">
            <span className="pt-badge pt-badge-ok">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Signed in as {user.name || user.email}</span>
            </span>
            <h1 className="mt-3 font-display text-3xl font-medium tracking-tight text-[var(--pt-ink)]">
              Partner{' '}
              <em className="font-normal text-[var(--pt-pine-ink)]" style={{ fontFamily: 'var(--kc-serif)' }}>
                Hub
              </em>
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--pt-ink-muted)]">
              {alternatePortalShortcut
                ? 'Your account already has active dashboard access, or you can apply with a business listing.'
                : 'No partner application is linked to this account yet. Submit a three-step application to join our verified network.'}
            </p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {alternatePortalShortcut && (
              <Link to={alternatePortalShortcut.to} className="pt-btn-primary">
                <span>{alternatePortalShortcut.label}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}

            <Button
              type="button"
              variant={alternatePortalShortcut ? 'outline' : 'default'}
              onClick={handleOpenApplication}
              className={
                alternatePortalShortcut
                  ? 'pt-btn-secondary min-h-[46px] rounded-full px-5'
                  : 'pt-btn-primary min-h-[46px] rounded-full px-6'
              }
            >
              <span>Become a partner</span>
              <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
            </Button>

            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                logout();
                setApplication(null);
              }}
              className="min-h-[46px] rounded-full px-4 text-sm font-semibold text-[var(--pt-ink-muted)] hover:bg-[var(--pt-surface-soft)] hover:text-[var(--pt-ink)]"
            >
              <LogOut className="mr-2 h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </Button>
          </div>
        </section>
      );
    }

    return (
      <PartnerSignInForm
        initialEmail={signInEmailPrefill}
        onSignIn={handleSignIn}
        onStartApplication={handleOpenApplication}
        onOpenRecovery={(prefill) => {
          setRecoveryEmailPrefill(prefill);
          setRecoveryOpen(true);
        }}
      />
    );
  };

  const base = BRAND_CONFIG.domainUrl.replace(/\/$/, '');

  return (
    <PublicMarketplaceShell className="pt-page vendor-page">
      <SeoMeta
        title="Partner Hub — Sign In & Onboarding"
        description="Apply to list your Kashmir hotel, houseboat, homestay, cab fleet, guide service, activity, or dining experience on Kashmir Curators."
        canonical={`${base}/vendor`}
        image={`${base}/images/kashmir/share.jpg`}
      />

      {/* Editorial top strip (div, not section, so mobile main section always points to the form card first) */}
      <div className="pt-vendor-strip">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Link
              to="/"
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-2 py-1 -ml-2 text-sm font-medium text-[var(--pt-ink-soft)] transition-colors hover:text-[var(--pt-ink)]"
            >
              <ArrowLeft className="h-4 w-4 shrink-0 text-[var(--pt-accent)]" aria-hidden="true" />
              <span>Back to traveler site</span>
            </Link>
            <p className="pt-eyebrow-plain">Partner Onboarding · Verified Supply Registry</p>
          </div>

          <ol
            aria-label="Partner onboarding steps"
            className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs font-medium text-[var(--pt-ink-muted)]"
          >
            <li className="pt-badge pt-badge-accent">Apply / Sign In</li>
            <span aria-hidden="true">→</span>
            <li className="pt-badge">Local KYC Review</li>
            <span aria-hidden="true">→</span>
            <li className="pt-badge pt-badge-ok">Storefront Live</li>
          </ol>
        </div>
      </div>

      <div className="mx-auto grid w-full max-w-6xl flex-1 grid-cols-1 gap-6 px-4 py-8 sm:px-6 sm:py-12 lg:grid-cols-12 lg:items-start lg:gap-8">
        <div className="order-1 lg:col-span-7">{renderPrimaryColumn()}</div>
        <PartnerVisualPanel />
      </div>

      <AccountRecoveryModal
        open={recoveryOpen}
        initialEmail={recoveryEmailPrefill}
        onOpenChange={setRecoveryOpen}
        onRecovered={(recoveredEmail) => {
          setSignInEmailPrefill(recoveredEmail);
          toast.success('Password updated. Sign in with your new password.');
        }}
      />
    </PublicMarketplaceShell>
  );
}
