import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Car,
  ShieldCheck,
  Snowflake,
  Mountain,
  CheckCircle2,
  ArrowRight,
  KeyRound,
  Wallet,
  Compass,
  Clock,
  Lock,
  AlertTriangle,
  Loader2,
  FileBadge2,
} from 'lucide-react';
import { toast } from 'sonner';
import Navbar from '@/components/layout/Navbar';
import Footer from '@/components/layout/Footer';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { LandingContentProvider } from '@/contexts/LandingContentContext';
import { useCurrency } from '@/contexts/CurrencyContext';
import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { API_BASE_URL } from '@/lib/api';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';

const WINTER_CORRIDOR_RATES = [
  { id: 'sxr', route: 'SXR Airport → Srinagar Dal/Boulevard', baseFare: 1850, snowBonus: 0 },
  { id: 'gulmarg', route: 'Srinagar → Tangmarg & Gulmarg Gondola', baseFare: 3950, snowBonus: 650 },
  { id: 'pahalgam', route: 'Srinagar → Pahalgam Betaab/Aru Valley', baseFare: 4200, snowBonus: 500 },
  { id: 'sonamarg', route: 'Srinagar → Sonamarg Thajiwas Corridor', baseFare: 4100, snowBonus: 650 },
] as const;

const ChauffeurLandingContent: React.FC = () => {
  const [selectedCorridorId, setSelectedCorridorId] = useState<string>('gulmarg');
  const [weeklyTrips, setWeeklyTrips] = useState<number>(8);
  const [snowChainsActive, setSnowChainsActive] = useState<boolean>(true);
  const [applyOpen, setApplyOpen] = useState<boolean>(false);
  const [isSubmittingKyc, setIsSubmittingKyc] = useState<boolean>(false);

  const [licenseNumber, setLicenseNumber] = useState('');
  const [vehicleRegNo, setVehicleRegNo] = useState('');
  const [psvBadgeNumber, setPsvBadgeNumber] = useState('');
  const [unionName, setUnionName] = useState('All Kashmir Taxi Federation (AKTF)');
  const [upiId, setUpiId] = useState('');

  const { formatPrice } = useCurrency();
  const { user, token, portalAccess, refreshUserProfile } = useAuth();
  const { teamUser } = useTeamAuth();

  const driverPortalToken = (() => {
    try {
      return Boolean(localStorage.getItem('driver_portal_token'));
    } catch {
      return false;
    }
  })();

  const routing = resolvePortalRouting({
    authUser: user,
    teamUser,
    portalAccess,
    hasDriverPortalSession: driverPortalToken,
    driverApprovalStatus: portalAccess?.partnerProfiles?.driver?.approvalStatus,
  });

  const driverPermission = routing.resolvePortal('driver');
  const driverProfile = portalAccess?.partnerProfiles?.driver || null;

  const corridor = WINTER_CORRIDOR_RATES.find((c) => c.id === selectedCorridorId) || WINTER_CORRIDOR_RATES[1];
  const perTripTotal = corridor.baseFare + (snowChainsActive ? corridor.snowBonus : 0);
  const weeklyProjected = perTripTotal * weeklyTrips;
  const monthlyProjected = weeklyProjected * 4;

  const handleSubmitAuthenticatedDriverKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      toast.error('Please sign in first to submit a chauffeur KYC dossier.');
      return;
    }
    if (!licenseNumber.trim() || !vehicleRegNo.trim()) {
      toast.error('Driving license number and vehicle registration plate are required.');
      return;
    }

    setIsSubmittingKyc(true);
    try {
      const res = await fetch(`${API_BASE_URL}/driver/apply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          licenseNumber: licenseNumber.trim().toUpperCase(),
          vehicleRegNo: vehicleRegNo.trim().toUpperCase(),
          psvBadgeNumber: psvBadgeNumber.trim() || undefined,
          unionName: unionName.trim() || undefined,
          upiId: upiId.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit driver KYC application');
      }
      toast.success('Chauffeur KYC Application Submitted', {
        description: 'Command Desk verification is pending. Your role remains protected until Admin approval.',
      });
      setApplyOpen(false);
      await refreshUserProfile();
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : 'Unable to submit KYC application');
    } finally {
      setIsSubmittingKyc(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-white transition-colors">
      <Navbar />

      <main className="flex-1 pt-24 pb-20">
        {/* Contextual KYC / Permission Status Banner */}
        {user && !driverPermission.allowed && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mb-6">
            <div
              data-testid="driver-landing-status-banner"
              className={`rounded-2xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                driverProfile?.approvalStatus === 'REJECTED' || driverProfile?.approvalStatus === 'SUSPENDED'
                  ? 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30'
                  : 'border-sky-500/30 bg-sky-50/90 dark:bg-sky-950/25'
              }`}
            >
              <div className="flex items-start sm:items-center gap-3">
                {driverProfile?.approvalStatus === 'REJECTED' || driverProfile?.approvalStatus === 'SUSPENDED' ? (
                  <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5 sm:mt-0" />
                ) : (
                  <Lock className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0 mt-0.5 sm:mt-0" />
                )}
                <div className="text-xs sm:text-sm text-slate-800 dark:text-slate-200">
                  {driverProfile?.approvalStatus === 'PENDING_APPROVAL' ? (
                    <span>
                      <strong>Chauffeur KYC Under Review:</strong> License <code>{driverProfile.licenseNumber}</code> ({driverProfile.vehicleRegNo}) is awaiting Command Desk approval.
                    </span>
                  ) : driverProfile?.approvalStatus === 'REJECTED' || driverProfile?.approvalStatus === 'SUSPENDED' ? (
                    <span>
                      <strong>Chauffeur Application {driverProfile.approvalStatus}:</strong>{' '}
                      {driverProfile.rejectionReason || 'Verification rejected. Update your compliance details and resubmit.'}
                    </span>
                  ) : (
                    <span>
                      Signed in as <strong>{user.name}</strong> ({routing.badgeLabel}). The Chauffeur Dispatch Cockpit unlocks exclusively after J&amp;K Police/PSV &amp; Taxi Union verification.
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="sm"
                  onClick={() => setApplyOpen((v) => !v)}
                  className="h-8 rounded-full bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs"
                >
                  {driverProfile ? 'Update KYC Dossier' : 'Apply as Chauffeur'}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Inline Authenticated KYC Dossier Form (stays safely on customer role until Admin reviews) */}
        {user && applyOpen && !driverPermission.allowed && (
          <section className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 mb-10">
            <form
              onSubmit={handleSubmitAuthenticatedDriverKyc}
              className="rounded-3xl bg-white dark:bg-[#111622] border border-sky-500/30 p-6 sm:p-8 shadow-xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-display font-bold">Submit Fleet &amp; Union KYC Dossier</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Your account remains protected until our Srinagar Operations Desk verifies your license and commercial permit.
                  </p>
                </div>
                <FileBadge2 className="w-5 h-5 text-sky-500" />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold mb-1.5">Driving License No *</label>
                  <Input
                    value={licenseNumber}
                    onChange={(e) => setLicenseNumber(e.target.value)}
                    placeholder="JK01-2023-889911"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1.5">Vehicle Plate No *</label>
                  <Input
                    value={vehicleRegNo}
                    onChange={(e) => setVehicleRegNo(e.target.value)}
                    placeholder="JK01C-4099"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1.5">PSV / Police Verification Badge</label>
                  <Input
                    value={psvBadgeNumber}
                    onChange={(e) => setPsvBadgeNumber(e.target.value)}
                    placeholder="PSV-SXR-882"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1.5">Taxi Union / Federation</label>
                  <Input
                    value={unionName}
                    onChange={(e) => setUnionName(e.target.value)}
                    placeholder="All Kashmir Taxi Federation"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold mb-1.5">Settlement UPI ID</label>
                  <Input
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="chauffeur@okaxis"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <Button type="button" variant="ghost" onClick={() => setApplyOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={isSubmittingKyc}
                  className="rounded-full bg-sky-600 hover:bg-sky-500 text-white font-bold px-6"
                >
                  {isSubmittingKyc ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" /> Submitting...
                    </>
                  ) : (
                    'Submit for Command Desk Review'
                  )}
                </Button>
              </div>
            </form>
          </section>
        )}

        {/* Hero Section */}
        <section className="relative overflow-hidden border-b border-slate-200/80 dark:border-white/10 pb-16">
          <div className="absolute inset-0 pointer-events-none">
            <div className="absolute top-0 left-1/4 w-[460px] h-[460px] rounded-full bg-sky-500/10 blur-[120px]" />
            <div className="absolute bottom-0 right-1/4 w-[400px] h-[400px] rounded-full bg-amber-500/10 blur-[120px]" />
          </div>

          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 pt-4">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
              <div className="lg:col-span-7 space-y-6">
                <Badge className="bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/30 rounded-full px-3.5 py-1 text-[11px] font-bold tracking-wider uppercase">
                  <Car className="w-3.5 h-3.5 mr-1.5 inline" />
                  Kashmir Fleet &amp; Snow-Chain Pilot Network
                </Badge>

                <h1 className="text-4xl sm:text-5xl lg:text-6xl font-display font-bold tracking-tight leading-[1.08]">
                  Precision Dispatch for <span className="text-sky-600 dark:text-sky-400">Verified Chauffeurs</span>
                </h1>

                <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
                  Receive live SXR Airport, Gulmarg Gondola, and Pahalgam concierge trip dispatches with PIN-verified passenger pickup, standardized snow-chain surcharges, and fast UPI payouts.
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  {driverPermission.allowed ? (
                    <Link to="/driver">
                      <Button className="h-12 px-7 rounded-full bg-sky-600 hover:bg-sky-500 text-white font-bold text-sm gap-2 shadow-lg shadow-sky-600/20">
                        Launch Chauffeur Cockpit <ArrowRight className="w-4 h-4" />
                      </Button>
                    </Link>
                  ) : user ? (
                    <>
                      <Button
                        onClick={() => setApplyOpen(true)}
                        className="h-12 px-7 rounded-full bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white font-extrabold text-sm gap-2 shadow-lg shadow-sky-600/20"
                      >
                        Apply for Fleet KYC Verification <ArrowRight className="w-4 h-4" />
                      </Button>
                      <Link to="/vendor">
                        <Button
                          variant="outline"
                          className="h-12 px-6 rounded-full border-slate-300 dark:border-white/20 font-bold text-sm"
                        >
                          Fleet Operator Onboarding
                        </Button>
                      </Link>
                    </>
                  ) : (
                    <>
                      <Link to="/driver">
                        <Button className="h-12 px-7 rounded-full bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white font-extrabold text-sm gap-2 shadow-lg shadow-sky-600/20">
                          Apply / Sign In to Cockpit <ArrowRight className="w-4 h-4" />
                        </Button>
                      </Link>
                      <Link to="/driver">
                        <Button
                          variant="outline"
                          className="h-12 px-6 rounded-full border-slate-300 dark:border-white/20 font-bold text-sm gap-2"
                        >
                          <KeyRound className="w-4 h-4 text-sky-500" />
                          Use Pilot Key (KC-DRV)
                        </Button>
                      </Link>
                    </>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-200 dark:border-white/10 max-w-xl">
                  <div>
                    <p className="text-2xl font-display font-bold">AKTF / JK</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Union Verified Network</p>
                  </div>
                  <div>
                    <p className="text-2xl font-display font-bold text-sky-600 dark:text-sky-400">4x4 + Chains</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Snow Pass Surcharges</p>
                  </div>
                  <div>
                    <p className="text-2xl font-display font-bold text-emerald-600 dark:text-emerald-400">Instant</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">UPI / Ledger Settlement</p>
                  </div>
                </div>
              </div>

              {/* Right Column: Interactive Corridor Earnings Estimator */}
              <div className="lg:col-span-5">
                <div className="rounded-3xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-white/10 p-6 sm:p-7 shadow-2xl space-y-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-widest text-sky-600 dark:text-sky-400 font-bold">
                        Chauffeur Payout Estimator
                      </p>
                      <h2 className="text-lg font-bold">Corridor Take-Home Simulator</h2>
                    </div>
                    <Wallet className="w-5 h-5 text-sky-500" />
                  </div>

                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Select Primary Dispatch Corridor
                    </label>
                    <div className="grid grid-cols-1 gap-2">
                      {WINTER_CORRIDOR_RATES.map((c) => {
                        const selected = c.id === selectedCorridorId;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => setSelectedCorridorId(c.id)}
                            className={`text-left px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition-all flex items-center justify-between ${
                              selected
                                ? 'bg-sky-500/10 border-sky-500 text-sky-700 dark:text-sky-300'
                                : 'bg-slate-50 dark:bg-white/5 border-slate-200 dark:border-white/10'
                            }`}
                          >
                            <span>{c.route}</span>
                            <span className="font-mono font-bold">{formatPrice(c.baseFare)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-semibold mb-2">
                      <span className="text-slate-600 dark:text-slate-300">Trips Completed Per Week</span>
                      <span className="font-mono">{weeklyTrips} trips/wk</span>
                    </div>
                    <Slider
                      aria-label="Trips Completed Per Week"
                      value={[weeklyTrips]}
                      min={2}
                      max={25}
                      step={1}
                      onValueChange={([v]) => setWeeklyTrips(v)}
                    />
                  </div>

                  <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 px-3.5 py-2.5">
                    <span className="text-xs font-semibold flex items-center gap-2">
                      <Snowflake className="w-4 h-4 text-sky-500" /> Winter Anti-Skid Chains Equipped
                    </span>
                    <button
                      type="button"
                      onClick={() => setSnowChainsActive((v) => !v)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold transition-colors ${
                        snowChainsActive
                          ? 'bg-sky-600 text-white'
                          : 'bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {snowChainsActive ? `+${formatPrice(corridor.snowBonus)}/trip` : 'Standard'}
                    </button>
                  </div>

                  <div className="rounded-2xl bg-sky-500/10 border border-sky-500/25 p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-300">Projected Weekly Gross</span>
                      <span className="font-mono font-bold">{formatPrice(weeklyProjected)}</span>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-sky-500/20">
                      <span className="text-xs font-bold text-sky-700 dark:text-sky-300">Estimated Monthly Earnings</span>
                      <span className="text-xl font-display font-bold text-sky-600 dark:text-sky-400">
                        {formatPrice(monthlyProjected)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Compliance & Safety Grid */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 grid grid-cols-1 md:grid-cols-3 gap-6">
          {[
            {
              icon: ShieldCheck,
              title: 'Zero Unverified Drivers',
              body: 'Every Chauffeur account undergoes Driving License, Commercial RC, Tourist Permit, and Police/PSV badge inspection before cockpit dispatch unlocks.',
            },
            {
              icon: Mountain,
              title: 'Tangmarg Snow-Pass Ready',
              body: 'Flag 4x4 winter capability, ski-rack availability, and anti-skid snow chains directly on your vehicle profile to unlock priority winter mountain dispatches.',
            },
            {
              icon: Clock,
              title: 'Live Bidding & PIN Pickup',
              body: 'Receive instant real-time tourist offers with 30-second countdown alerts, transparent counter-offer negotiation, and OTP-secured trip handoff.',
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="rounded-2xl bg-white dark:bg-[#111622] border border-slate-200 dark:border-white/10 p-6 space-y-3 shadow-sm"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-500/10 flex items-center justify-center border border-sky-500/20">
                  <Icon className="w-5 h-5 text-sky-600 dark:text-sky-400" />
                </div>
                <h3 className="text-lg font-display font-bold">{card.title}</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{card.body}</p>
              </div>
            );
          })}
        </section>

        <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-3xl bg-slate-900 dark:bg-[#111622] border border-slate-800 dark:border-white/10 p-8 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-mono text-sky-400 uppercase font-bold">
                <Compass className="w-4 h-4" /> Command Desk Safety Standard
              </div>
              <h2 className="text-2xl font-display font-bold">Ready to verify your vehicle &amp; union badge?</h2>
              <p className="text-sm text-slate-300 max-w-xl">
                Approved chauffeurs synchronize automatically across mobile and desktop dispatch cockpits as soon as Admin signs off KYC.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              {driverPermission.allowed ? (
                <Link to="/driver">
                  <Button className="rounded-full bg-sky-500 hover:bg-sky-400 text-black font-bold px-6">
                    Open Chauffeur Cockpit
                  </Button>
                </Link>
              ) : user ? (
                <Button
                  onClick={() => setApplyOpen(true)}
                  className="rounded-full bg-sky-500 hover:bg-sky-400 text-black font-bold px-6 gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" /> Submit KYC Now
                </Button>
              ) : (
                <Link to="/driver">
                  <Button className="rounded-full bg-sky-500 hover:bg-sky-400 text-black font-bold px-6">
                    Apply / Pilot Login
                  </Button>
                </Link>
              )}
            </div>
          </div>
        </section>
      </main>

      <Footer />
    </div>
  );
};

export default function ChauffeurLandingPage() {
  return (
    <LandingContentProvider>
      <ChauffeurLandingContent />
    </LandingContentProvider>
  );
}
