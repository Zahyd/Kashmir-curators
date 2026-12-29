import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Key,
  Loader2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Lock,
  ShieldCheck,
  RefreshCw,
  CheckCircle2,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import {
  canAccessAdminDashboard,
  canAccessSalesPortal,
  getPortalDestinationForRole,
  isB2BAgentRole,
} from '@/lib/rbac';
import { SOCKET_URL } from '@/lib/api';
import { Logo } from '@/components/ui/Logo';
import SeoMeta from '@/components/SeoMeta';
import '@/styles/workspace-os.css';

type GatewayStatus = 'untested' | 'checking' | 'online' | 'degraded' | 'offline';

export default function SalesAuth() {
  const navigate = useNavigate();
  const { teamUser, isTeamAuthenticated, teamSendOtp, teamVerifyOtp, teamLogout } = useTeamAuth();
  const [employeeCode, setEmployeeCode] = useState('');
  const [otp, setOtp] = useState('');
  const [isOtpSent, setIsOtpSent] = useState(false);
  const [maskedContact, setMaskedContact] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);
  const [gatewayStatus, setGatewayStatus] = useState<GatewayStatus>('untested');
  const [gatewayLatencyMs, setGatewayLatencyMs] = useState<number | null>(null);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setTimeout(() => setResendCooldown((prev) => Math.max(0, prev - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (isTeamAuthenticated && teamUser) {
      if (canAccessAdminDashboard(teamUser.role) || canAccessSalesPortal(teamUser.role)) {
        navigate(getPortalDestinationForRole(teamUser.role), { replace: true });
      } else {
        const msg = isB2BAgentRole(teamUser.role)
          ? 'B2B partner accounts cannot enter the staff terminal. Please sign in at /agent.'
          : `Account role '${teamUser.role}' is not authorized for the staff terminal.`;
        setError(msg);
        toast.error(msg);
        teamLogout();
      }
    }
  }, [isTeamAuthenticated, teamUser, navigate, teamLogout]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = employeeCode.trim().toUpperCase();
    if (!cleanCode) {
      setError('Enter your assigned employee ID code.');
      return;
    }

    setIsProcessing(true);
    setError('');

    const slowNotice = window.setTimeout(() => {
      toast.info('Connecting to authentication service. The first request may take a moment…', {
        duration: 6000,
      });
    }, 4000);

    try {
      if (!isOtpSent) {
        const result = await teamSendOtp(cleanCode);
        if (result.success) {
          setEmployeeCode(cleanCode);
          setIsOtpSent(true);
          setMaskedContact(result.phone || '');
          setResendCooldown(30);
          toast.success('Verification code sent to your registered staff email.');
        } else {
          setError(result.error || 'Could not send verification code. Confirm your employee ID.');
        }
      } else {
        const cleanOtp = otp.replace(/\D/g, '');
        if (cleanOtp.length < 4) {
          setError('Enter the verification code sent to your registered email.');
          return;
        }
        const result = await teamVerifyOtp(cleanCode, cleanOtp);
        if (result.success) {
          toast.success('Staff session verified.');
        } else {
          setError(result.error || 'Invalid or expired verification code.');
        }
      }
    } finally {
      window.clearTimeout(slowNotice);
      setIsProcessing(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || isProcessing) return;
    setIsProcessing(true);
    setError('');
    try {
      const result = await teamSendOtp(employeeCode.trim().toUpperCase());
      if (result.success) {
        setMaskedContact(result.phone || '');
        setResendCooldown(30);
        toast.success('New verification code sent.');
      } else {
        setError(result.error || 'Unable to resend code right now.');
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const runDiagnostics = async () => {
    setGatewayStatus('checking');
    const started = Date.now();
    try {
      const [healthRes, dbRes] = await Promise.all([
        fetch(`${SOCKET_URL}/health-check`),
        fetch(`${SOCKET_URL}/db-check`),
      ]);
      setGatewayLatencyMs(Math.max(1, Date.now() - started));
      if (healthRes.ok && dbRes.ok) {
        setGatewayStatus('online');
      } else if (healthRes.ok) {
        setGatewayStatus('degraded');
      } else {
        setGatewayStatus('offline');
      }
    } catch {
      setGatewayLatencyMs(null);
      setGatewayStatus('offline');
    }
  };

  return (
    <div className="ws-shell min-h-[100dvh] flex flex-col justify-between p-4 sm:p-6 lg:p-10">
      <SeoMeta
        title="Staff Sign In | Kashmir Curators"
        description="Authorized staff authentication using employee ID and one-time email verification."
      />

      <header className="w-full max-w-5xl mx-auto flex items-center justify-between gap-4 py-2">
        <Link
          to="/"
          className="inline-flex items-center gap-3 rounded-xl px-2 py-1.5 dds-focus-ring hover:bg-[var(--ws-surface-soft)] dds-transition-fast"
        >
          <Logo className="h-8 w-auto" />
          <span className="hidden sm:inline border-l border-[var(--ws-border-strong)] pl-3 text-[11px] font-mono uppercase tracking-[0.16em] text-[var(--ws-ink-muted)]">
            Staff Terminal
          </span>
        </Link>

        <Link
          to="/"
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ws-ink)] hover:bg-[var(--ws-surface-soft)] dds-transition-fast dds-focus-ring"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Back to marketplace</span>
        </Link>
      </header>

      <main id="main-content" className="w-full max-w-md mx-auto my-8 space-y-6">
        <div className="text-center space-y-2.5">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3 py-1 text-[11px] font-mono uppercase tracking-[0.14em] text-[var(--ws-gold-ink)]">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Authorized Personnel Only</span>
          </div>
          <h1 className="ws-display text-3xl sm:text-4xl font-bold text-[var(--ws-ink)] tracking-tight">
            Operations <span className="ws-serif font-normal text-[var(--ws-pine)]">sign in.</span>
          </h1>
          <p className="text-sm text-[var(--ws-ink-muted)] leading-relaxed">
            Sign in with your assigned employee ID and the one-time verification code sent to your registered email.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="ws-card p-6 sm:p-7 space-y-5" noValidate>
          {!isOtpSent ? (
            <div className="space-y-2">
              <Label htmlFor="staff-employee-code" className="text-xs font-semibold text-[var(--ws-ink)]">
                Employee ID
              </Label>
              <div className="relative">
                <Key
                  className="w-4 h-4 text-[var(--ws-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <Input
                  id="staff-employee-code"
                  name="employeeCode"
                  type="text"
                  autoComplete="username"
                  spellCheck={false}
                  placeholder="Enter your employee ID"
                  value={employeeCode}
                  onChange={(e) => {
                    setEmployeeCode(e.target.value.toUpperCase());
                    if (error) setError('');
                  }}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'staff-auth-error' : 'staff-auth-hint'}
                  className="ws-input pl-10 font-mono uppercase tracking-wider"
                />
              </div>
              <p id="staff-auth-hint" className="text-xs text-[var(--ws-ink-muted)]">
                No preset accounts are shown here. Contact your administrator if you need access.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface-soft)] px-3.5 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Lock className="w-4 h-4 text-[var(--ws-pine)] shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-semibold text-[var(--ws-ink)] truncate">
                      {employeeCode}
                    </p>
                    <p className="text-[11px] text-[var(--ws-ink-muted)] truncate">
                      {maskedContact ? `Code sent to ${maskedContact}` : 'Code sent to registered email'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsOtpSent(false);
                    setOtp('');
                    setError('');
                  }}
                  className="text-xs font-semibold text-[var(--ws-pine)] hover:underline dds-focus-ring rounded shrink-0"
                >
                  Change ID
                </button>
              </div>

              <div className="space-y-2">
                <Label htmlFor="staff-otp-code" className="text-xs font-semibold text-[var(--ws-ink)]">
                  One-time verification code
                </Label>
                <Input
                  id="staff-otp-code"
                  name="otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={otp}
                  onChange={(e) => {
                    setOtp(e.target.value.replace(/\D/g, ''));
                    if (error) setError('');
                  }}
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'staff-auth-error' : undefined}
                  className="ws-input text-center font-mono text-xl font-bold tracking-[0.35em]"
                />
              </div>
            </div>
          )}

          {error && (
            <div
              id="staff-auth-error"
              role="alert"
              className="rounded-xl border border-[var(--ws-err-ink)]/25 bg-[var(--ws-err-bg)] px-3.5 py-2.5 flex items-start gap-2 text-xs text-[var(--ws-err-ink)]"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <Button type="submit" disabled={isProcessing} className="ws-btn-primary w-full">
            {isProcessing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>{isOtpSent ? 'Verifying code…' : 'Sending verification code…'}</span>
              </>
            ) : (
              <>
                <span>{isOtpSent ? 'Verify & continue' : 'Send verification code'}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </>
            )}
          </Button>

          {isOtpSent && (
            <div className="text-center">
              <button
                type="button"
                disabled={resendCooldown > 0 || isProcessing}
                onClick={handleResendOtp}
                className={cn(
                  'text-xs font-medium dds-focus-ring rounded',
                  resendCooldown > 0
                    ? 'text-[var(--ws-ink-muted)] cursor-not-allowed'
                    : 'text-[var(--ws-pine)] hover:underline'
                )}
              >
                {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend verification code'}
              </button>
            </div>
          )}
        </form>

        <div className="rounded-xl border border-[var(--ws-border)] bg-[var(--ws-surface)] px-4 py-3 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 min-w-0 text-[var(--ws-ink-muted)]">
            {gatewayStatus === 'online' && <CheckCircle2 className="w-4 h-4 text-[var(--ws-ok-ink)] shrink-0" aria-hidden="true" />}
            {gatewayStatus === 'degraded' && <AlertCircle className="w-4 h-4 text-[var(--ws-warn-ink)] shrink-0" aria-hidden="true" />}
            {gatewayStatus === 'offline' && <WifiOff className="w-4 h-4 text-[var(--ws-err-ink)] shrink-0" aria-hidden="true" />}
            <span className="truncate">
              {gatewayStatus === 'untested' && 'API status not checked yet'}
              {gatewayStatus === 'checking' && 'Checking API and database…'}
              {gatewayStatus === 'online' && `API and database reachable${gatewayLatencyMs ? ` (${gatewayLatencyMs} ms)` : ''}`}
              {gatewayStatus === 'degraded' && 'API reachable; database check reported an issue'}
              {gatewayStatus === 'offline' && 'API unreachable right now'}
            </span>
          </div>
          <button
            type="button"
            onClick={runDiagnostics}
            disabled={gatewayStatus === 'checking'}
            className="inline-flex items-center gap-1.5 font-semibold text-[var(--ws-pine)] hover:underline shrink-0 dds-focus-ring rounded disabled:opacity-60"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', gatewayStatus === 'checking' && 'animate-spin')} aria-hidden="true" />
            <span>Check</span>
          </button>
        </div>

        <p className="text-center text-xs text-[var(--ws-ink-muted)]">
          Traveler, agent, hotel, or chauffeur?{' '}
          <Link to="/auth" className="font-semibold text-[var(--ws-pine)] hover:underline">
            Use the main sign-in page
          </Link>
          .
        </p>
      </main>

      <footer className="w-full max-w-5xl mx-auto py-3 text-center text-[11px] text-[var(--ws-ink-muted)]">
        &copy; {new Date().getFullYear()} Kashmir Curators
      </footer>
    </div>
  );
}
