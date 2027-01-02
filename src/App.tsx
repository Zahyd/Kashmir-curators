import React, { Suspense, lazy } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { TeamAuthProvider } from "@/contexts/TeamAuthContext";
import { LeadCaptureProvider } from "@/contexts/LeadCaptureContext";
import { MarketplaceProvider } from "@/contexts/MarketplaceContext";
import { CurrencyProvider } from "@/contexts/CurrencyContext";
import { CartProvider } from "@/contexts/CartContext";
import { ProductComparisonDrawer } from "@/components/marketplace/ProductComparisonDrawer";
import { ThemeProvider } from "./contexts/ThemeContext";
import EmergencyBanner from "./components/layout/EmergencyBanner";
import OfflineStatusBanner from "./components/layout/OfflineStatusBanner";
import PageLoading from "./components/layout/PageLoading";
import ErrorBoundary from "./components/common/ErrorBoundary";
import PortalRouteGuard from "./components/auth/PortalRouteGuard";
import { DDSMotionProvider } from "./components/dds/MotionPrimitives";
import { shouldRetryQuery } from "./lib/queryRetry";

const LeadCaptureModal = lazy(() => import("@/components/leads/LeadCaptureModal"));
const CallbackRequestModal = lazy(() => import("@/components/leads/CallbackRequestModal"));

// Lazy-loaded routes for enterprise-grade performance & bundle optimization
const Index = lazy(() => import("./pages/Index"));
const Packages = lazy(() => import("./pages/Packages"));
const ExploreMarketplace = lazy(() => import("./pages/ExploreMarketplace"));
const NorthKashmirCommunity = lazy(() => import("./pages/NorthKashmirCommunity"));
const Experiences = lazy(() => import("./pages/Experiences"));
const OperatorStorefrontPage = lazy(() => import("./pages/OperatorStorefrontPage"));
const WishlistPage = lazy(() => import("./pages/WishlistPage"));
const PackageDetail = lazy(() => import("./pages/PackageDetail"));
const Hotels = lazy(() => import("./pages/Hotels"));
const Cabs = lazy(() => import("./pages/Cabs"));
const Auth = lazy(() => import("./pages/Auth"));
const Profile = lazy(() => import("./pages/Profile"));
const Admin = lazy(() => import("./pages/Admin"));
const TripPlanner = lazy(() => import("./pages/TripPlanner"));
const NotFound = lazy(() => import("./pages/NotFound"));
const BlogList = lazy(() => import("./pages/BlogList"));
const BlogPost = lazy(() => import("./pages/BlogPost"));
const HotelConfirm = lazy(() => import("./pages/HotelConfirm"));
const SupplierConfirm = lazy(() => import("./pages/SupplierConfirm"));
const TravelStatusPage = lazy(() => import("./pages/TravelStatusPage"));
const VendorPortal = lazy(() => import("./pages/VendorPortal"));
const AgentDashboard = lazy(() => import("./modules/agents/pages/AgentDashboard"));
const AgentLandingPage = lazy(() => import("./modules/agents/pages/AgentLandingPage"));
const AgencyOnboardingPage = lazy(() => import("./modules/agents/pages/AgencyOnboardingPage"));
const AgencyStatusPage = lazy(() => import("./modules/agents/pages/AgencyStatusPage"));
const AgencySuccessPage = lazy(() => import("./modules/agents/pages/AgencySuccessPage"));
const AgentPricingPage = lazy(() => import("./modules/agents/pages/AgentPricingPage"));
const PartnerVerifyPage = lazy(() => import("./modules/agents/pages/PartnerVerifyPage"));
const HospitalityDashboard = lazy(() => import("./modules/hospitality/pages/HospitalityDashboard"));
const HospitalityLandingPage = lazy(() => import("./modules/hospitality/pages/HospitalityLandingPage"));
const DriverDashboard = lazy(() => import("./modules/drivers/pages/DriverDashboard"));
const ChauffeurLandingPage = lazy(() => import("./modules/drivers/pages/ChauffeurLandingPage"));
const SalesAuth = lazy(() => import("./pages/SalesAuth"));
const SalesPortal = lazy(() => import("./pages/SalesPortal"));
const PaymentRequest = lazy(() => import("./pages/PaymentRequest"));
const PublicItinerary = lazy(() => import("./pages/PublicItinerary"));
const CartPage = lazy(() => import("./pages/CartPage"));
const About = lazy(() => import("./pages/About"));
const PrivacyPolicy = lazy(() => import("./pages/PrivacyPolicy"));
const TermsOfService = lazy(() => import("./pages/TermsOfService"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 1000 * 60 * 5, // 5 minutes cache
      retry: (failureCount, error) => shouldRetryQuery(failureCount, error, 1),
    },
  },
});

const App = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <TeamAuthProvider>
        <AuthProvider>
          <MarketplaceProvider>
          <CurrencyProvider>
            <LeadCaptureProvider>
              <ThemeProvider>
                <TooltipProvider>
                  <DDSMotionProvider>
                  <Toaster />
                  <Sonner />
                  <BrowserRouter>
                    <CartProvider>
                    <OfflineStatusBanner />
                    <EmergencyBanner />
                    <Suspense fallback={null}>
                      <LeadCaptureModal />
                      <CallbackRequestModal />
                    </Suspense>
                    <ErrorBoundary variant="page">
                      <Suspense fallback={<PageLoading fullScreen />}>
                        <Routes>
                        <Route path="/" element={<Index />} />
                        <Route path="/explore" element={<ExploreMarketplace />} />
                        <Route path="/community" element={<NorthKashmirCommunity />} />
                        <Route path="/experiences" element={<Experiences />} />
                        <Route path="/operators/:slug" element={<OperatorStorefrontPage />} />
                        <Route path="/wishlist" element={<WishlistPage />} />
                        <Route path="/cart" element={<CartPage />} />
                        <Route path="/packages" element={<Packages />} />
                        <Route path="/packages/:id" element={<PackageDetail />} />
                        <Route path="/hotels" element={<Hotels />} />
                        <Route path="/cabs" element={<Cabs />} />
                        <Route path="/auth" element={<Auth />} />
                        <Route path="/profile" element={<Profile />} />
                        <Route
                          path="/admin"
                          element={
                            <PortalRouteGuard portal="admin" fallbackPath="/sales/auth">
                              <Admin />
                            </PortalRouteGuard>
                          }
                        />
                        <Route path="/planner" element={<TripPlanner />} />
                        <Route path="/itinerary/:inquiryId" element={<PublicItinerary />} />
                        <Route path="/blog" element={<BlogList />} />
                        <Route path="/blog/:slug" element={<BlogPost />} />
                        <Route path="/sales/auth" element={<SalesAuth />} />
                        <Route path="/sales/login" element={<SalesAuth />} />
                        <Route
                          path="/sales/portal"
                          element={
                            <PortalRouteGuard portal="sales" fallbackPath="/sales/auth">
                              <SalesPortal />
                            </PortalRouteGuard>
                          }
                        />
                        <Route path="/sales" element={<SalesAuth />} />
                        <Route path="/sales/" element={<SalesAuth />} />
                        <Route path="/payment-request/:paymentId" element={<PaymentRequest />} />
                        <Route path="/hotel/confirm/:tokenOrId" element={<HotelConfirm />} />
                        <Route path="/reception/confirm/:tokenOrId" element={<HotelConfirm />} />
                        <Route path="/confirm/:token" element={<SupplierConfirm />} />
                        <Route path="/agent/apply" element={<AgencyOnboardingPage />} />
                        <Route path="/agent/status" element={<AgencyStatusPage />} />
                        <Route path="/agent/pricing" element={<AgentPricingPage />} />
                        <Route path="/agent/success" element={<AgencySuccessPage />} />
                        <Route path="/agent/landing" element={<AgentLandingPage />} />
                        <Route path="/verify/:agentCode" element={<PartnerVerifyPage />} />
                        <Route
                          path="/agent"
                          element={
                            <PortalRouteGuard portal="agent" fallbackPath="/agent/landing">
                              <AgentDashboard />
                            </PortalRouteGuard>
                          }
                        />
                        <Route
                          path="/agent/*"
                          element={
                            <PortalRouteGuard portal="agent" fallbackPath="/agent/landing">
                              <AgentDashboard />
                            </PortalRouteGuard>
                          }
                        />
                        <Route path="/hospitality/landing" element={<HospitalityLandingPage />} />
                        <Route path="/hospitality/overview" element={<HospitalityLandingPage />} />
                        <Route
                          path="/hospitality"
                          element={
                            <PortalRouteGuard portal="hospitality" allowUnauthenticatedGate fallbackPath="/hospitality/landing">
                              <HospitalityDashboard />
                            </PortalRouteGuard>
                          }
                        />
                        <Route
                          path="/hospitality/*"
                          element={
                            <PortalRouteGuard portal="hospitality" allowUnauthenticatedGate fallbackPath="/hospitality/landing">
                              <HospitalityDashboard />
                            </PortalRouteGuard>
                          }
                        />
                        <Route path="/driver/landing" element={<ChauffeurLandingPage />} />
                        <Route path="/chauffeur/landing" element={<ChauffeurLandingPage />} />
                        <Route
                          path="/driver"
                          element={
                            <PortalRouteGuard portal="driver" allowUnauthenticatedGate fallbackPath="/driver/landing">
                              <DriverDashboard />
                            </PortalRouteGuard>
                          }
                        />
                        <Route
                          path="/driver/*"
                          element={
                            <PortalRouteGuard portal="driver" allowUnauthenticatedGate fallbackPath="/driver/landing">
                              <DriverDashboard />
                            </PortalRouteGuard>
                          }
                        />
                        <Route
                          path="/drivers"
                          element={
                            <PortalRouteGuard portal="driver" allowUnauthenticatedGate fallbackPath="/driver/landing">
                              <DriverDashboard />
                            </PortalRouteGuard>
                          }
                        />
                        <Route path="/travel-status" element={<TravelStatusPage />} />
                        <Route path="/vendor" element={<VendorPortal />} />
                        <Route path="/vendor/auth" element={<VendorPortal />} />
                        <Route path="/vendor/onboard" element={<VendorPortal />} />
                        <Route
                          path="/vendor/portal"
                          element={
                            <PortalRouteGuard portal="vendor" allowUnauthenticatedGate fallbackPath="/vendor">
                              <VendorPortal />
                            </PortalRouteGuard>
                          }
                        />
                        <Route path="/partner" element={<VendorPortal />} />
                        <Route path="/safety-card/:token" element={<TravelStatusPage />} />
                        <Route path="/about" element={<About />} />
                        <Route path="/privacy" element={<PrivacyPolicy />} />
                        <Route path="/terms" element={<TermsOfService />} />
                        <Route path="/contact" element={<About />} />
                        <Route path="/operations" element={<Navigate to="/admin?section=dashboard" replace />} />
                        <Route path="*" element={<NotFound />} />
                      </Routes>
                      </Suspense>
                    </ErrorBoundary>
                    <Suspense fallback={null}>
                      <ProductComparisonDrawer />
                    </Suspense>
                    </CartProvider>
                  </BrowserRouter>
                  </DDSMotionProvider>
                </TooltipProvider>
              </ThemeProvider>
            </LeadCaptureProvider>
          </CurrencyProvider>
          </MarketplaceProvider>
        </AuthProvider>
      </TeamAuthProvider>
    </QueryClientProvider>
  );
};

export default App;
