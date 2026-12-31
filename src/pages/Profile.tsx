import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Building,
  Car,
  Plane,
  Download,
  FileText,
  MoreHorizontal,
  Search,
  CloudOff,
} from 'lucide-react';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useMarketplace } from '@/contexts/MarketplaceContext';
import { useCart } from '@/contexts/CartContext';
import { API_BASE_URL } from '@/lib/api';
import TripSafetyCardModal from '@/components/common/TripSafetyCardModal';
import { ProfileSidebar } from '@/modules/customer-profile/components/ProfileSidebar';
import { TravelerOverview } from '@/modules/customer-profile/components/TravelerOverview';
import { MyTripsWorkspace } from '@/modules/customer-profile/components/MyTripsWorkspace';
import { TripWorkspaceModal } from '@/modules/customer-profile/components/TripWorkspaceModal';
import { CustomProposalsDesk } from '@/modules/customer-profile/components/CustomProposalsDesk';
import { ExploreRecommendationsDesk } from '@/modules/customer-profile/components/ExploreRecommendationsDesk';
import { SavedItemsDesk } from '@/modules/customer-profile/components/SavedItemsDesk';
import { TravelUpdatesDesk } from '@/modules/customer-profile/components/TravelUpdatesDesk';
import { PaymentsInvoicesDesk } from '@/modules/customer-profile/components/PaymentsInvoicesDesk';
import { DocumentVaultDesk } from '@/modules/customer-profile/components/DocumentVaultDesk';
import { LoyaltyRewardsDesk } from '@/modules/customer-profile/components/LoyaltyRewardsDesk';
import { SupportInboxDesk } from '@/modules/customer-profile/components/SupportInboxDesk';
import { AccountSettingsDesk } from '@/modules/customer-profile/components/AccountSettingsDesk';
import { NotificationsCenter } from '@/modules/customer-profile/components/NotificationsCenter';
import { DriverTrackingModal } from '@/modules/customer-profile/components/DriverTrackingModal';
import { ProfileCommandPalette } from '@/modules/customer-profile/components/ProfileCommandPalette';
import { KashmirAiPopup } from '@/modules/customer-profile/components/KashmirAiPopup';
import { TripContinuityCenter } from '@/modules/continuity/TripContinuityCenter';
import {
  formatInr,
  formatShortIstDate,
  parseProfileVault,
  resolveProfileTab,
  selectPrimaryJourney,
} from '@/modules/customer-profile/journeyEngine';
import {
  isUnauthorizedError,
  travelerKeys,
  useAdvisoriesQuery,
  useOnlineStatus,
  useTravelerActivityQuery,
  useTravelerBookingsQuery,
  useTravelerLedgerQuery,
  useTravelerNotificationsQuery,
  useTravelerQuotesQuery,
  useTravelerRealtime,
  useTravelerRecommendationsQuery,
  useTravelerRewardsQuery,
  useTravelerSessionsQuery,
  useTravelerSupportQuery,
  useWeatherEstimatesQuery,
} from '@/modules/customer-profile/hooks/useTravelerDashboard';
import {
  claimTravelerReward,
  markAllNotificationsRead,
  markNotificationRead,
  revokeAllSessions,
  sendTravelerSupport,
} from '@/modules/customer-profile/services/travelerApi';
import type {
  CustomerBooking,
  ProfileTabId,
  TravelerSupportMessage,
  UploadedDoc,
} from '@/modules/customer-profile/types';
import '@/styles/traveler-os.css';

const TAB_TITLES: Record<ProfileTabId, string> = {
  home: 'Home',
  trips: 'My Trips',
  quotes: 'Quotes',
  explore: 'Explore',
  saved: 'Saved',
  updates: 'Travel Updates',
  payments: 'Payments',
  documents: 'Documents',
  rewards: 'Rewards',
  support: 'Support',
  account: 'Account',
};

export default function Profile() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    user,
    token,
    isAuthenticated,
    isLoading,
    inquiries,
    cancelBooking,
    logout,
    sendSupportRequest,
    updateProfile,
    updateInquiry,
  } = useAuth();
  const { wishlist } = useMarketplace();
  const { itemCount: cartCount } = useCart();
  const isOffline = !useOnlineStatus();

  const activeTab = resolveProfileTab(searchParams.get('tab'));
  const setActiveTab = useCallback(
    (tab: ProfileTabId) => {
      if (tab === 'home') {
        setSearchParams({}, { replace: true });
      } else {
        setSearchParams({ tab }, { replace: true });
      }
    },
    [setSearchParams]
  );

  // Shell UI states
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [aiPopupOpen, setAiPopupOpen] = useState(false);
  const [aiPrefillPrompt, setAiPrefillPrompt] = useState('');

  // Modal states
  const [selectedTripBooking, setSelectedTripBooking] = useState<CustomerBooking | null>(null);
  const [trackingBooking, setTrackingBooking] = useState<CustomerBooking | null>(null);
  const [activeSlip, setActiveSlip] = useState<{ type: 'hotel' | 'flight' | 'cab'; booking: CustomerBooking } | null>(null);
  const [activeInvoice, setActiveInvoice] = useState<CustomerBooking | null>(null);
  const [safetyCardToken, setSafetyCardToken] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [claimingRewardId, setClaimingRewardId] = useState<string | null>(null);

  // Profile & preferences form state
  const [editName, setEditName] = useState(user?.name || '');
  const [editPhone, setEditPhone] = useState(user?.phone || '');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [notifyWhatsApp, setNotifyWhatsApp] = useState(true);
  const [notifySMS, setNotifySMS] = useState(true);
  const [notifyBiometrics, setNotifyBiometrics] = useState(false);
  const [preferredPace, setPreferredPace] = useState<'relaxed' | 'balanced' | 'active'>('balanced');
  const [dietary, setDietary] = useState('Standard / Wazwan');

  // Document Vault upload state
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedDocType, setSelectedDocType] = useState<'Aadhaar Card' | 'Passport' | 'Flight Ticket' | 'Other'>('Aadhaar Card');

  // Redirect unauthenticated visitors cleanly
  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      navigate('/auth?redirect=/profile');
    }
  }, [isAuthenticated, isLoading, navigate]);

  // Auto-open concierge assistant if legacy ?tab=ai-companion requested
  useEffect(() => {
    if (searchParams.get('tab') === 'ai-companion') {
      setAiPopupOpen(true);
    }
  }, [searchParams]);

  // Hydrate profile form & preferences from user object
  useEffect(() => {
    if (!user) return;
    setEditName(user.name || '');
    setEditPhone(user.phone || '');
    const vault = parseProfileVault(user.uploadedDocuments);
    setNotifyWhatsApp(vault.preferences.notifyWhatsApp);
    setNotifySMS(vault.preferences.notifySMS);
    setNotifyBiometrics(vault.preferences.notifyBiometrics);
    setPreferredPace(vault.preferences.preferredPace);
    setDietary(vault.preferences.dietary);
  }, [user]);

  // Live Socket.IO cache reconciliation
  useTravelerRealtime(user?.id, token);

  // User-scoped TanStack Query server state
  const bookingsQuery = useTravelerBookingsQuery(user?.id, token);
  const quotesQuery = useTravelerQuotesQuery(user?.id, token);
  const ledgerQuery = useTravelerLedgerQuery(user?.id, token, activeTab === 'home' || activeTab === 'payments');
  const rewardsQuery = useTravelerRewardsQuery(user?.id, token, activeTab === 'rewards');
  const notificationsQuery = useTravelerNotificationsQuery(user?.id, token);
  const supportQuery = useTravelerSupportQuery(user?.id, token, activeTab === 'support');
  const sessionsQuery = useTravelerSessionsQuery(user?.id, token, activeTab === 'account');
  const activityQuery = useTravelerActivityQuery(user?.id, token, activeTab === 'account');
  const recommendationsQuery = useTravelerRecommendationsQuery(user?.id, token, activeTab === 'home' || activeTab === 'explore');
  const advisoriesQuery = useAdvisoriesQuery();
  const weatherQuery = useWeatherEstimatesQuery();

  const bookings = useMemo(() => bookingsQuery.data || [], [bookingsQuery.data]);
  const marketplaceQuotes = useMemo(() => quotesQuery.data || [], [quotesQuery.data]);
  const advisories = advisoriesQuery.data || [];
  const notifications = notificationsQuery.data?.notifications || [];
  const unreadNotifications = notificationsQuery.data?.unreadCount || 0;

  // Single canonical journey selection engine shared across all views
  const journey = useMemo(
    () => selectPrimaryJourney(bookings, marketplaceQuotes.length > 0 ? marketplaceQuotes : inquiries),
    [bookings, marketplaceQuotes, inquiries]
  );

  const profileVault = parseProfileVault(user?.uploadedDocuments);
  const uploadedDocs: UploadedDoc[] = profileVault.docs;

  const openAiPopup = useCallback((prompt?: string) => {
    if (prompt) setAiPrefillPrompt(prompt);
    setAiPopupOpen(true);
  }, []);

  if (isLoading) {
    return (
      <div className="tos-shell flex flex-col">
        <Navbar />
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 pt-5 pb-24 lg:pb-14">
          <div className="tos-skeleton min-h-[290px] sm:min-h-[320px] w-full rounded-[24px]" aria-busy="true" aria-label="Loading workspace" />
        </main>
        <Footer />
      </div>
    );
  }

  if (!isAuthenticated) {
    return null;
  }

  const buildVaultPayload = (overrides?: {
    docs?: UploadedDoc[];
    preferences?: Partial<typeof profileVault.preferences>;
  }) =>
    JSON.stringify({
      docs: overrides?.docs ?? uploadedDocs,
      preferences: {
        notifyWhatsApp,
        notifySMS,
        notifyBiometrics,
        preferredPace,
        dietary,
        ...(overrides?.preferences || {}),
      },
    });

  const handleCancel = async (bookingId: string) => {
    setCancellingId(bookingId);
    try {
      await cancelBooking(bookingId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: travelerKeys.bookings(user?.id) }),
        queryClient.invalidateQueries({ queryKey: travelerKeys.ledger(user?.id) }),
        queryClient.invalidateQueries({ queryKey: travelerKeys.rewards(user?.id) }),
      ]);
      toast.success('Booking cancelled.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not cancel this booking.');
    } finally {
      setCancellingId(null);
    }
  };

  const handleLogout = () => {
    queryClient.removeQueries({ queryKey: travelerKeys.all(user?.id) });
    logout();
    navigate('/');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingProfile(true);
    const res = await updateProfile({
      name: editName,
      phone: editPhone,
      uploadedDocuments: buildVaultPayload(),
    });
    setIsSavingProfile(false);
    if (res.success) toast.success('Profile saved.');
    else toast.error(res.error || 'Failed to save changes.');
  };

  const handleSavePreferences = async (overrides?: Partial<typeof profileVault.preferences>) => {
    const res = await updateProfile({
      uploadedDocuments: buildVaultPayload({ preferences: overrides }),
    });
    if (res.success) toast.success('Preference saved.');
    else toast.error('Could not save preference.');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('File exceeds 5 MB limit.');
      return;
    }

    const formData = new FormData();
    formData.append('file', file);
    setIsUploadingDoc(true);
    toast.loading(`Uploading ${selectedDocType}…`);
    try {
      const res = await fetch(`${API_BASE_URL}/media/upload`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      toast.dismiss();
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        toast.error(err?.error || 'Upload failed.');
        return;
      }
      const media = await res.json();
      const newDoc: UploadedDoc = {
        id: media.id,
        name: file.name,
        url: media.url,
        type: selectedDocType,
        uploadedAt: new Date().toLocaleDateString('en-IN'),
      };
      const updateRes = await updateProfile({
        uploadedDocuments: buildVaultPayload({ docs: [...uploadedDocs, newDoc] }),
      });
      if (updateRes.success) toast.success(`${selectedDocType} uploaded.`);
      else toast.error('Could not link uploaded document.');
    } catch {
      toast.dismiss();
      toast.error('Network error uploading document.');
    } finally {
      setIsUploadingDoc(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDocDelete = async (docId: string, docName: string) => {
    toast.loading(`Deleting ${docName}…`);
    try {
      await fetch(`${API_BASE_URL}/media/${encodeURIComponent(docId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const updateRes = await updateProfile({
        uploadedDocuments: buildVaultPayload({ docs: uploadedDocs.filter((d) => d.id !== docId) }),
      });
      toast.dismiss();
      if (updateRes.success) toast.success('Document removed.');
      else toast.error('Could not update vault.');
    } catch {
      toast.dismiss();
      toast.error('Network error deleting document.');
    }
  };

  const handleClaimReward = async (rewardId: string) => {
    setClaimingRewardId(rewardId);
    try {
      const res = await claimTravelerReward(token, rewardId);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: travelerKeys.rewards(user?.id) }),
        queryClient.invalidateQueries({ queryKey: travelerKeys.notifications(user?.id) }),
        queryClient.invalidateQueries({ queryKey: travelerKeys.activity(user?.id) }),
      ]);
      toast.success(`Voucher issued: ${res.claim.code}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Unable to claim privilege.');
    } finally {
      setClaimingRewardId(null);
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    try {
      await markNotificationRead(token, id);
      void queryClient.invalidateQueries({ queryKey: travelerKeys.notifications(user?.id) });
    } catch {
      toast.error('Could not update notification.');
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    try {
      await markAllNotificationsRead(token);
      void queryClient.invalidateQueries({ queryKey: travelerKeys.notifications(user?.id) });
    } catch {
      toast.error('Could not mark notifications read.');
    }
  };

  const handleSendSupport = async (payload: {
    message: string;
    category: TravelerSupportMessage['category'];
    bookingRef?: string;
  }) => {
    try {
      await sendTravelerSupport(token, payload);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: travelerKeys.support(user?.id) }),
        queryClient.invalidateQueries({ queryKey: travelerKeys.activity(user?.id) }),
      ]);
      toast.success('Support request logged.');
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to send support message.');
      return false;
    }
  };

  const handleRevokeAllSessions = async () => {
    try {
      const res = await revokeAllSessions(token);
      toast.success(res.message);
      handleLogout();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not sign out devices.');
    }
  };

  const downloadElementAsPdf = async (elementId: string, filename: string, hideSelector: string) => {
    const el = document.getElementById(elementId);
    if (!el) {
      toast.error('Printable summary not ready.');
      return;
    }
    toast.loading('Generating PDF…');
    try {
      const actions = el.querySelector(hideSelector);
      actions?.classList.add('hidden');
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ]);
      const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff' });
      actions?.classList.remove('hidden');
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'px',
        format: [canvas.width / 2, canvas.height / 2],
      });
      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, canvas.width / 2, canvas.height / 2);
      pdf.save(filename);
      toast.dismiss();
      toast.success('PDF downloaded.');
    } catch {
      toast.dismiss();
      toast.error('Failed to generate PDF.');
    }
  };

  return (
    <div className="tos-shell flex flex-col">
      <Navbar />

      <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-6 pt-5 pb-24 lg:pb-14">
        {/* Offline Banner */}
        {isOffline && (
          <div
            role="status"
            className="mb-4 px-4 py-2.5 rounded-2xl flex items-center gap-2 text-xs font-medium border"
            style={{ background: 'var(--tos-warn-bg)', color: 'var(--tos-warn-ink)', borderColor: 'var(--tos-gold)' }}
          >
            <CloudOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>You appear to be offline. Cached items remain visible, but live updates are paused.</span>
          </div>
        )}

        {/* Compact Workspace Utility Bar */}
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold uppercase tracking-[0.12em] truncate" style={{ color: 'var(--tos-ink-muted)' }}>
              {TAB_TITLES[activeTab]}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setCommandPaletteOpen(true)}
              aria-label="Open command search"
              className="w-10 h-10 rounded-full inline-flex items-center justify-center border transition-colors"
              style={{ background: 'var(--tos-surface)', borderColor: 'var(--tos-border)', color: 'var(--tos-ink)' }}
            >
              <Search className="w-4 h-4" aria-hidden="true" />
            </button>

            <NotificationsCenter
              notifications={notifications}
              unreadCount={unreadNotifications}
              isError={notificationsQuery.isError}
              onMarkRead={(id) => void handleMarkNotificationRead(id)}
              onMarkAllRead={() => void handleMarkAllNotificationsRead()}
            />

            <button
              type="button"
              onClick={() => setMoreSheetOpen(true)}
              aria-label="More workspace sections"
              className="lg:hidden w-10 h-10 rounded-full inline-flex items-center justify-center border transition-colors"
              style={{ background: 'var(--tos-surface)', borderColor: 'var(--tos-border)', color: 'var(--tos-ink)' }}
            >
              <MoreHorizontal className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-6 items-start">
          <ProfileSidebar
            activeTab={activeTab}
            onTabChange={setActiveTab}
            collapsed={sidebarCollapsed}
            onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
            tripsCount={journey.activeBookings.length}
            quotesCount={journey.actionableQuoteCount}
            savedCount={wishlist.length}
            cartCount={cartCount}
            documentsCount={uploadedDocs.length}
            unreadNotifications={unreadNotifications}
            onLogout={handleLogout}
            onOpenCommandPalette={() => setCommandPaletteOpen(true)}
            moreSheetOpen={moreSheetOpen}
            onMoreSheetOpenChange={setMoreSheetOpen}
          />

          <div className="flex-1 min-w-0 w-full">
            {activeTab === 'home' && (
              <TravelerOverview
                userName={user?.name}
                journey={journey}
                bookingsLoading={bookingsQuery.isLoading}
                bookingsError={bookingsQuery.isError ? (bookingsQuery.error instanceof Error ? bookingsQuery.error.message : 'Unable to load bookings.') : null}
                bookingsUnauthorized={isUnauthorizedError(bookingsQuery.error)}
                onRetryBookings={() => void bookingsQuery.refetch()}
                ledger={ledgerQuery.data}
                advisories={advisories}
                advisoriesError={advisoriesQuery.isError}
                notifications={notifications}
                recommendations={recommendationsQuery.data?.recommendations || []}
                cartCount={cartCount}
                isOffline={isOffline}
                onNavigateTab={setActiveTab}
                onOpenTripDetails={setSelectedTripBooking}
                onOpenSafetyCard={(id) => setSafetyCardToken(id)}
                onOpenTracking={setTrackingBooking}
                onOpenAi={openAiPopup}
              />
            )}

            {activeTab === 'trips' && (
              <MyTripsWorkspace
                bookings={bookings}
                isLoading={bookingsQuery.isLoading}
                error={bookingsQuery.isError ? (bookingsQuery.error instanceof Error ? bookingsQuery.error.message : 'Unable to load bookings.') : null}
                isOffline={isOffline}
                isUnauthorized={isUnauthorizedError(bookingsQuery.error)}
                onRetry={() => void bookingsQuery.refetch()}
                onCancelBooking={handleCancel}
                cancellingId={cancellingId}
                onShowSlip={setActiveSlip}
                onShowSafetyCard={(id) => setSafetyCardToken(id || journey.primaryBooking?.id || '')}
                onOpenTripDetails={setSelectedTripBooking}
                onOpenDriverTracking={setTrackingBooking}
                highlightedBookingId={searchParams.get('booking')}
              />
            )}

            {activeTab === 'quotes' && (
              <CustomProposalsDesk
                inquiries={inquiries}
                marketplaceRequests={marketplaceQuotes}
                loading={quotesQuery.isLoading}
                error={quotesQuery.isError ? (quotesQuery.error instanceof Error ? quotesQuery.error.message : 'Could not load quotes.') : null}
                isOffline={isOffline}
                onRetry={() => void quotesQuery.refetch()}
                onUpdateInquiryFeedback={async (id, feedback) => {
                  const result = await updateInquiry(id, { feedback });
                  if (!result.success) {
                    toast.error(result.error || 'Could not submit revision request.');
                    return false;
                  }
                  void quotesQuery.refetch();
                  return true;
                }}
                onNavigateToConcierge={(msg) => openAiPopup(msg)}
              />
            )}

            {activeTab === 'explore' && (
              <ExploreRecommendationsDesk
                recommendations={recommendationsQuery.data?.recommendations || []}
                personalizedFor={recommendationsQuery.data?.personalizedFor || []}
                loading={recommendationsQuery.isLoading}
                error={recommendationsQuery.isError ? 'Unable to load recommendations.' : null}
                isOffline={isOffline}
                onRetry={() => void recommendationsQuery.refetch()}
              />
            )}

            {activeTab === 'saved' && <SavedItemsDesk />}

            {activeTab === 'updates' && (
              <div className="space-y-6">
                <TravelUpdatesDesk
                  advisories={advisories}
                  advisoriesError={advisoriesQuery.isError ? 'Advisory feed unavailable.' : null}
                  advisoriesLoading={advisoriesQuery.isLoading}
                  weatherEstimates={weatherQuery.data || []}
                  weatherError={weatherQuery.isError ? 'Weather guide unavailable.' : null}
                  isOffline={isOffline}
                  lastSyncedAt={advisoriesQuery.dataUpdatedAt || undefined}
                  onRefresh={async () => {
                    await Promise.all([advisoriesQuery.refetch(), weatherQuery.refetch()]);
                  }}
                />
                <TripContinuityCenter mode="traveler" token={token} />
              </div>
            )}

            {activeTab === 'payments' && (
              <PaymentsInvoicesDesk
                bookings={bookings}
                ledger={ledgerQuery.data}
                loading={ledgerQuery.isLoading}
                error={ledgerQuery.isError ? (ledgerQuery.error instanceof Error ? ledgerQuery.error.message : 'Could not load ledger.') : null}
                isOffline={isOffline}
                isUnauthorized={isUnauthorizedError(ledgerQuery.error)}
                onRetry={() => void ledgerQuery.refetch()}
                onViewInvoice={setActiveInvoice}
              />
            )}

            {activeTab === 'documents' && (
              <DocumentVaultDesk
                documents={uploadedDocs}
                isUploading={isUploadingDoc}
                onUploadFile={handleFileUpload}
                onDeleteDocument={handleDocDelete}
                fileInputRef={fileInputRef}
                selectedDocType={selectedDocType}
                onSelectDocType={setSelectedDocType}
              />
            )}

            {activeTab === 'rewards' && (
              <LoyaltyRewardsDesk
                data={rewardsQuery.data}
                loading={rewardsQuery.isLoading}
                error={rewardsQuery.isError ? (rewardsQuery.error instanceof Error ? rewardsQuery.error.message : 'Could not load rewards.') : null}
                isOffline={isOffline}
                isUnauthorized={isUnauthorizedError(rewardsQuery.error)}
                onRetry={() => void rewardsQuery.refetch()}
                claimingId={claimingRewardId}
                onClaimReward={handleClaimReward}
              />
            )}

            {activeTab === 'support' && (
              <SupportInboxDesk
                userName={user?.name}
                bookings={bookings}
                messages={supportQuery.data || []}
                loading={supportQuery.isLoading}
                error={supportQuery.isError ? 'Could not load support tickets.' : null}
                isOffline={isOffline}
                onRetry={() => void supportQuery.refetch()}
                onSendMessage={handleSendSupport}
                onOpenAi={openAiPopup}
              />
            )}

            {activeTab === 'account' && (
              <AccountSettingsDesk
                user={user}
                editName={editName}
                setEditName={setEditName}
                editPhone={editPhone}
                setEditPhone={setEditPhone}
                isSaving={isSavingProfile}
                onSaveProfile={handleSaveProfile}
                notifyWhatsApp={notifyWhatsApp}
                setNotifyWhatsApp={setNotifyWhatsApp}
                notifySMS={notifySMS}
                setNotifySMS={setNotifySMS}
                notifyBiometrics={notifyBiometrics}
                setNotifyBiometrics={setNotifyBiometrics}
                preferredPace={preferredPace}
                setPreferredPace={setPreferredPace}
                dietary={dietary}
                setDietary={setDietary}
                onSavePreferences={handleSavePreferences}
                sessions={sessionsQuery.data?.sessions || []}
                activeBrowserAgent={sessionsQuery.data?.activeBrowserAgent}
                activity={activityQuery.data || []}
                onRevokeAllSessions={handleRevokeAllSessions}
                onLogout={handleLogout}
              />
            )}
          </div>
        </div>
      </main>

      {/* Dynamic Trip Details Modal */}
      <TripWorkspaceModal
        booking={selectedTripBooking}
        token={token}
        open={Boolean(selectedTripBooking)}
        onOpenChange={(open) => !open && setSelectedTripBooking(null)}
        onShowSlip={setActiveSlip}
        onShowSafetyCard={(id) => setSafetyCardToken(id)}
        onOpenDriverTracking={setTrackingBooking}
      />

      {/* Real Authenticated Chauffeur Status Modal */}
      <DriverTrackingModal
        open={Boolean(trackingBooking)}
        onOpenChange={(open) => !open && setTrackingBooking(null)}
        booking={trackingBooking}
        token={token}
      />

      {/* Stay / Flight / Driver Voucher Dialog */}
      <Dialog open={Boolean(activeSlip)} onOpenChange={(open) => !open && setActiveSlip(null)}>
        {activeSlip && (
          <DialogContent id={`slip-panel-${activeSlip.booking.id}`} className="tos-dialog p-6 max-w-lg">
            <DialogHeader className="text-left border-b pb-3" style={{ borderColor: 'var(--tos-border)' }}>
              <DialogTitle className="tos-display text-xl font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
                {activeSlip.type === 'hotel' && <Building className="w-5 h-5" style={{ color: 'var(--tos-accent-ink)' }} />}
                {activeSlip.type === 'flight' && <Plane className="w-5 h-5" style={{ color: 'var(--tos-accent-ink)' }} />}
                {activeSlip.type === 'cab' && <Car className="w-5 h-5" style={{ color: 'var(--tos-accent-ink)' }} />}
                <span>
                  {activeSlip.type === 'hotel' ? 'Stay details' : activeSlip.type === 'flight' ? 'Flight details' : 'Driver details'}
                </span>
              </DialogTitle>
            </DialogHeader>
            <div className="py-4 text-left text-sm space-y-3">
              <div className="tos-card-soft p-3.5 flex items-center justify-between gap-2">
                <span className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>Booking reference</span>
                <span className="font-mono font-semibold text-xs" style={{ color: 'var(--tos-ink)' }}>
                  {activeSlip.booking.id.toUpperCase().slice(0, 12)}
                </span>
              </div>
              {activeSlip.type === 'hotel' && (
                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between border-b pb-2" style={{ borderColor: 'var(--tos-border)' }}>
                    <dt style={{ color: 'var(--tos-ink-muted)' }}>Property</dt>
                    <dd className="font-semibold text-right">{activeSlip.booking.itemName}</dd>
                  </div>
                  <div className="flex justify-between border-b pb-2" style={{ borderColor: 'var(--tos-border)' }}>
                    <dt style={{ color: 'var(--tos-ink-muted)' }}>Room category</dt>
                    <dd className="font-medium">{activeSlip.booking.details?.roomType || activeSlip.booking.details?.roomCategory || 'Pending confirmation'}</dd>
                  </div>
                  <div className="flex justify-between border-b pb-2" style={{ borderColor: 'var(--tos-border)' }}>
                    <dt style={{ color: 'var(--tos-ink-muted)' }}>Check-in</dt>
                    <dd className="font-medium">{formatShortIstDate(activeSlip.booking.details?.checkIn || activeSlip.booking.bookingDate)}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt style={{ color: 'var(--tos-ink-muted)' }}>Meal plan</dt>
                    <dd className="font-medium">{activeSlip.booking.details?.mealPlan || 'Pending confirmation'}</dd>
                  </div>
                </dl>
              )}
              {activeSlip.type === 'flight' && (
                <p className="text-sm" style={{ color: 'var(--tos-ink-soft)' }}>
                  {activeSlip.booking.details?.flightNo
                    ? `${activeSlip.booking.details.airline || 'Airline'} ${activeSlip.booking.details.flightNo} · ${activeSlip.booking.details.departure || ''} → ${activeSlip.booking.details.destination || ''}`
                    : 'No flight ticket details are attached to this reservation.'}
                </p>
              )}
              {activeSlip.type === 'cab' && (
                <p className="text-sm" style={{ color: 'var(--tos-ink-soft)' }}>
                  {activeSlip.booking.details?.driverName || activeSlip.booking.details?.cabAllocation?.driverName
                    ? `${activeSlip.booking.details.cabAllocation?.driverName || activeSlip.booking.details.driverName} · ${activeSlip.booking.details.cabAllocation?.registrationNo || activeSlip.booking.details.registrationNo || 'Plate pending'}`
                    : 'Driver details are pending dispatch assignment.'}
                </p>
              )}
            </div>
            <DialogFooter className="slip-actions gap-2">
              <button
                type="button"
                onClick={() =>
                  void downloadElementAsPdf(
                    `slip-panel-${activeSlip.booking.id}`,
                    `Voucher_${activeSlip.booking.id.slice(0, 8).toUpperCase()}.pdf`,
                    '.slip-actions'
                  )
                }
                className="tos-btn-primary text-xs flex-1"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Download PDF</span>
              </button>
              <button type="button" onClick={() => setActiveSlip(null)} className="tos-btn-secondary text-xs">
                Close
              </button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {/* Booking Summary / Invoice Dialog */}
      <Dialog open={Boolean(activeInvoice)} onOpenChange={(open) => !open && setActiveInvoice(null)}>
        {activeInvoice && (
          <DialogContent id={`invoice-panel-${activeInvoice.id}`} className="tos-dialog p-6 max-w-lg">
            <DialogHeader className="text-left border-b pb-3" style={{ borderColor: 'var(--tos-border)' }}>
              <DialogTitle className="tos-display text-xl font-semibold flex items-center justify-between gap-2" style={{ color: 'var(--tos-ink)' }}>
                <span className="flex items-center gap-2">
                  <FileText className="w-5 h-5" style={{ color: 'var(--tos-accent-ink)' }} />
                  Booking summary
                </span>
                <span className="tos-pill tos-pill-neutral">
                  {activeInvoice.paymentUnderReview ? 'Payment under review' : activeInvoice.status}
                </span>
              </DialogTitle>
            </DialogHeader>
            <div className="py-4 text-left space-y-4 text-sm">
              <div className="flex justify-between gap-3 text-xs">
                <div>
                  <p className="font-semibold" style={{ color: 'var(--tos-ink)' }}>{user?.name}</p>
                  <p style={{ color: 'var(--tos-ink-muted)' }}>{user?.email}</p>
                </div>
                <div className="text-right">
                  <p className="font-mono font-semibold">{activeInvoice.id.slice(0, 12).toUpperCase()}</p>
                  <p style={{ color: 'var(--tos-ink-muted)' }}>{formatShortIstDate(activeInvoice.createdAt)}</p>
                </div>
              </div>
              <div className="tos-card-soft p-4 space-y-2 tos-num">
                <div className="flex justify-between gap-2">
                  <span>{activeInvoice.itemName}</span>
                  <strong>{formatInr(activeInvoice.totalAmount)}</strong>
                </div>
                {Number(activeInvoice.details?.amountReceived) > 0 && (
                  <div className="flex justify-between gap-2 text-xs" style={{ color: 'var(--tos-ok-ink)' }}>
                    <span>Payment received</span>
                    <span>{formatInr(Number(activeInvoice.details.amountReceived))}</span>
                  </div>
                )}
                {Number(activeInvoice.details?.amountRefunded) > 0 && (
                  <div className="flex justify-between gap-2 text-xs" style={{ color: 'var(--tos-err-ink)' }}>
                    <span>Refunded</span>
                    <span>{formatInr(Number(activeInvoice.details.amountRefunded))}</span>
                  </div>
                )}
              </div>
              <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                Formal GST tax invoices and credit notes can be issued and downloaded inside the Payments tab.
              </p>
            </div>
            <DialogFooter className="invoice-actions gap-2">
              <button
                type="button"
                onClick={() =>
                  void downloadElementAsPdf(
                    `invoice-panel-${activeInvoice.id}`,
                    `Summary_${activeInvoice.id.slice(0, 8).toUpperCase()}.pdf`,
                    '.invoice-actions'
                  )
                }
                className="tos-btn-primary text-xs"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Download PDF</span>
              </button>
              <button type="button" onClick={() => setActiveInvoice(null)} className="tos-btn-secondary text-xs">
                Close
              </button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      {safetyCardToken && (
        <TripSafetyCardModal
          shareToken={safetyCardToken}
          isOpen={Boolean(safetyCardToken)}
          onClose={() => setSafetyCardToken(null)}
        />
      )}

      <ProfileCommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        onSelectTab={setActiveTab}
        onOpenSafetyCard={() => setSafetyCardToken(journey.primaryBooking?.id || '')}
        onOpenDriverTracking={() => journey.primaryBooking && setTrackingBooking(journey.primaryBooking)}
        onOpenAi={() => openAiPopup()}
      />

      <KashmirAiPopup
        open={aiPopupOpen}
        onOpenChange={setAiPopupOpen}
        user={user}
        token={token}
        bookings={bookings}
        inquiries={inquiries}
        walletBalance={ledgerQuery.data?.summary.walletBalanceInr ?? rewardsQuery.data?.wallet.balance ?? 0}
        advisories={advisories}
        prefillPrompt={aiPrefillPrompt}
        onPrefillConsumed={() => setAiPrefillPrompt('')}
        onEscalateToOps={(msg) => sendSupportRequest(msg)}
      />

      <Footer />
    </div>
  );
}
