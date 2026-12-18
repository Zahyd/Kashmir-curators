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
import { getDriverPortalToken } from '@/lib/authSession';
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
    <div className="min-h-screen flex flex-col bg-[var(--dds-bg-canvas)] text-[var(--dds-ink-primary)] dds-transition">
      <Navbar />

      <main className="flex-1 pt-14 pb-20">
        {/* Hero Section — Asymmetric 12-Col Destination OS Fleet Dispatch */}
        <section className="relative overflow-hidden border-b border-white/10 bg-[#090F0D] dds-os-grid-bg text-white py-10 sm:py-14 lg:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
            {/* Contextual KYC / Permission Status Banner */}
            {user && !driverPermission.allowed && (
              <div
                data-testid="driver-landing-status-banner"
                className={`mb-6 rounded-xl border px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  driverProfile?.approvalStatus === 'REJECTED' || driverProfile?.approvalStatus === 'SUSPENDED'
                    ? 'border-rose-400/50 bg-rose-500/15'
                    : 'border-[#C68B3C]/50 bg-[#C68B3C]/15'
                }`}
              >
                <div className="flex items-start sm:items-center gap-3">
                  {driverProfile?.approvalStatus === 'REJECTED' || driverProfile?.approvalStatus === 'SUSPENDED' ? (
                    <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5 sm:mt-0" />
                  ) : (
                    <Lock className="w-4 h-4 text-[#E4B169] shrink-0 mt-0.5 sm:mt-0" />
                  )}
                  <div className="text-xs sm:text-sm text-white/90">
                    {driverProfile?.approvalStatus === 'PENDING_APPROVAL' ? (
                      <span>
                        <strong className="text-white">Chauffeur KYC Under Review:</strong> License <code className="font-mono text-[#E4B169]">{driverProfile.licenseNumber}</code> ({driverProfile.vehicleRegNo}) is awaiting Command Desk approval.
                      </span>
                    ) : driverProfile?.approvalStatus === 'REJECTED' || driverProfile?.approvalStatus === 'SUSPENDED' ? (
                      <span>
                        <strong className="text-white">Chauffeur Application {driverProfile.approvalStatus}:</strong>{' '}
                        {driverProfile.rejectionReason || 'Verification rejected. Update your compliance details and resubmit.'}
                      </span>
                    ) : (
                      <span>
                        Signed in as <strong className="text-white">{user.name}</strong> ({routing.badgeLabel}). The Chauffeur Dispatch Cockpit unlocks exclusively after J&amp;K Police/PSV &amp; Taxi Union verification.
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    onClick={() => setApplyOpen((v) => !v)}
                    className="h-9 rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold text-xs"
                  >
                    {driverProfile ? 'Update KYC Dossier' : 'Apply as Chauffeur'}
                  </Button>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-white/10 bg-[#0D1613] p-6 sm:p-8 lg:p-10 space-y-6">
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E4B169]/40 bg-[#C68B3C]/15 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-[0.14em] text-[#E4B169]">
                      <Car className="w-3.5 h-3.5 shrink-0" />
                      03 / Fleet Dispatch · 4x4 &amp; Snow Chains
                    </span>
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-300">
                      <span className="h-2 w-2 rounded-full bg-emerald-400" />
                      PIN-Verified Handoff
                    </span>
                  </div>

                  <h1 className="dds-os-display text-4xl sm:text-5xl lg:text-6xl uppercase tracking-[-0.03em] text-white leading-[0.98]">
                    Precision Dispatch{' '}
                    <span className="text-[#E4B169]">For Verified Chauffeurs</span>
                  </h1>

                  <p className="text-sm sm:text-base text-white/75 max-w-2xl leading-relaxed">
                    Receive live SXR Airport, Gulmarg Gondola, and Pahalgam concierge trip dispatches with PIN-verified passenger pickup, standardized snow-chain surcharges, and fast UPI payouts.
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {driverPermission.allowed ? (
                      <Link to="/driver">
                        <Button className="h-11 px-6 rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold text-sm gap-2">
                          Launch Chauffeur Cockpit <ArrowRight className="w-4 h-4" />
                        </Button>
                      </Link>
                    ) : user ? (
                      <>
                        <Button
                          onClick={() => setApplyOpen(true)}
                          className="h-11 px-6 rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold text-sm gap-2"
                        >
                          Apply for Fleet KYC Verification <ArrowRight className="w-4 h-4" />
                        </Button>
                        <Link to="/vendor">
                          <Button
                            variant="outline"
                            className="h-11 px-5 rounded-lg border-white/25 bg-white/5 hover:bg-white/10 text-white font-semibold text-sm"
                          >
                            Fleet Operator Onboarding
                          </Button>
                        </Link>
                      </>
                    ) : (
                      <>
                        <Link to="/driver">
                          <Button className="h-11 px-6 rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold text-sm gap-2">
                            Apply / Sign In to Cockpit <ArrowRight className="w-4 h-4" />
                          </Button>
                        </Link>
                        <Link to="/driver">
                          <Button
                            variant="outline"
                            className="h-11 px-5 rounded-lg border-white/25 bg-white/5 hover:bg-white/10 text-white font-semibold text-sm gap-2"
                          >
                            <KeyRound className="w-4 h-4 text-[#E4B169]" />
                            Use Pilot Key (KC-DRV)
                          </Button>
                        </Link>
                      </>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-4 pt-6 border-t border-white/10">
                  <div>
                    <p className="dds-os-display text-2xl sm:text-3xl text-white">AKTF / JK</p>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-white/70 mt-1">
                      Union Verified
                    </p>
                  </div>
                  <div>
                    <p className="dds-os-display text-2xl sm:text-3xl text-[#E4B169]">4x4 + Chains</p>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-white/70 mt-1">
                      Snow Pass Tier
                    </p>
                  </div>
                  <div>
                    <p className="dds-os-display text-2xl sm:text-3xl text-emerald-300">Instant</p>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-white/70 mt-1">
                      UPI Settlement
                    </p>
                  </div>
                </div>
              </div>

              {/* Right Column: Interactive Corridor Earnings Estimator */}
              <div className="lg:col-span-5 flex flex-col">
                <div className="flex-1 rounded-xl bg-[#101916] border border-white/15 p-6 sm:p-7 flex flex-col justify-between space-y-5">
                  <div className="flex items-center justify-between border-b border-white/10 pb-3.5">
                    <div>
                      <p className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#E4B169] font-bold">
                        Chauffeur Payout Estimator
                      </p>
                      <h2 className="dds-os-display text-lg text-white mt-0.5">
                        Corridor Take-Home Simulator
                      </h2>
                    </div>
                    <Wallet className="w-5 h-5 text-emerald-400 shrink-0" />
                  </div>

                  <div className="space-y-2">
                    <label className="font-mono text-[11px] uppercase tracking-wider text-white/75 block">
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
                            className={`text-left px-3.5 py-2.5 rounded-lg border text-xs font-semibold transition-all flex items-center justify-between ${
                              selected
                                ? 'bg-[#C68B3C]/20 border-[#E4B169] text-white'
                                : 'bg-white/5 border-white/10 text-white/75 hover:bg-white/10 hover:text-white'
                            }`}
                          >
                            <span>{c.route}</span>
                            <span className="font-mono font-bold text-[#E4B169] tabular-nums">
                              {formatPrice(c.baseFare)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <div className="flex justify-between text-xs font-semibold mb-2">
                      <span className="text-white/75">Trips Completed Per Week</span>
                      <span className="font-mono text-white tabular-nums">{weeklyTrips} trips/wk</span>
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

                  <div className="flex items-center justify-between rounded-lg bg-white/5 border border-white/10 px-3.5 py-2.5">
                    <span className="text-xs font-semibold text-white/90 flex items-center gap-2">
                      <Snowflake className="w-4 h-4 text-[#E4B169]" /> Winter Anti-Skid Chains
                    </span>
                    <button
                      type="button"
                      onClick={() => setSnowChainsActive((v) => !v)}
                      className={`px-3 py-1 rounded-md text-[11px] font-mono font-bold transition-colors ${
                        snowChainsActive
                          ? 'bg-[#C68B3C] text-[#090F0D]'
                          : 'bg-white/10 text-white/75 hover:bg-white/20'
                      }`}
                    >
                      {snowChainsActive ? `+${formatPrice(corridor.snowBonus)}/trip` : 'Standard'}
                    </button>
                  </div>

                  <div className="rounded-lg bg-emerald-500/10 border border-emerald-400/30 p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-white/75">Projected Weekly Gross</span>
                      <span className="font-mono font-bold text-white tabular-nums">{formatPrice(weeklyProjected)}</span>
                    </div>
                    <div className="flex items-center justify-between pt-1.5 border-t border-emerald-400/20">
                      <span className="text-xs font-bold text-emerald-300">Estimated Monthly Earnings</span>
                      <span className="dds-os-display text-2xl text-emerald-300 tabular-nums">
                        {formatPrice(monthlyProjected)}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Inline Authenticated KYC Dossier Form (stays safely on customer role until Admin reviews) */}
        {user && applyOpen && !driverPermission.allowed && (
          <section className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 pt-10">
            <form
              onSubmit={handleSubmitAuthenticatedDriverKyc}
              className="rounded-xl bg-[var(--dds-bg-surface)] border border-[#C68B3C]/40 p-6 sm:p-8 shadow-sm space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="dds-os-display text-lg text-[var(--dds-ink-primary)]">Submit Fleet &amp; Union KYC Dossier</h2>
                  <p className="text-xs text-[var(--dds-ink-muted)] mt-1">
                    Your account remains protected until our Srinagar Operations Desk verifies your license and commercial permit.
                  </p>
                </div>
                <FileBadge2 className="w-5 h-5 text-[var(--dds-accent-saffron-ink)] shrink-0" />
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
                  className="rounded-lg bg-[#163D32] hover:bg-[#1E4F41] text-[#FAF9F6] font-bold px-6"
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
                className="rounded-xl bg-[var(--dds-bg-surface)] border border-[var(--dds-border-strong)] p-6 space-y-3 shadow-sm"
              >
                <div className="w-10 h-10 rounded-lg bg-[#C68B3C]/15 flex items-center justify-center border border-[#C68B3C]/30">
                  <Icon className="w-5 h-5 text-[var(--dds-accent-saffron-ink)]" />
                </div>
                <h3 className="dds-os-display text-lg text-[var(--dds-ink-primary)]">{card.title}</h3>
                <p className="text-sm text-[var(--dds-ink-muted)] leading-relaxed">{card.body}</p>
              </div>
            );
          })}
        </section>

        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="rounded-xl bg-[#090F0D] dds-os-grid-bg border border-white/15 p-8 text-white flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-mono text-[#E4B169] uppercase font-bold tracking-[0.12em]">
                <Compass className="w-4 h-4" /> Command Desk Safety Standard
              </div>
              <h2 className="dds-os-display text-2xl">Ready to verify your vehicle &amp; union badge?</h2>
              <p className="text-sm text-white/75 max-w-xl">
                Approved chauffeurs synchronize automatically across mobile and desktop dispatch cockpits as soon as Admin signs off KYC.
              </p>
            </div>
            <div className="flex flex-wrap gap-3 shrink-0">
              {driverPermission.allowed ? (
                <Link to="/driver">
                  <Button className="rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold px-6">
                    Open Chauffeur Cockpit
                  </Button>
                </Link>
              ) : user ? (
                <Button
                  onClick={() => setApplyOpen(true)}
                  className="rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold px-6 gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" /> Submit KYC Now
                </Button>
              ) : (
                <Link to="/driver">
                  <Button className="rounded-lg bg-[#C68B3C] hover:bg-[#D49A4D] text-[#090F0D] font-bold px-6">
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
