import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Building2,
  Car,
  CheckCircle2,
  Compass,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  User,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import SeoMeta from '@/components/SeoMeta';
import { BRAND_CONFIG } from '@/config/brand';
import { useAuth } from '@/contexts/AuthContext';
import { useTeamAuth } from '@/contexts/TeamAuthContext';
import { useTheme } from '@/contexts/ThemeContext';
import { API_BASE_URL } from '@/lib/api';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';
import { cn } from '@/lib/utils';
import '@/styles/workspace-os.css';

function sanitizeInternalRedirect(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val || /[\r\n\t]/.test(val)) return '';
  let decoded = val;
  try {
    decoded = decodeURIComponent(val);
  } catch {
    return '';
  }
  if (!val.startsWith('/') || val.startsWith('//') || val.startsWith('/\\')) return '';
  if (!decoded.startsWith('/') || decoded.startsWith('//') || decoded.startsWith('/\\')) return '';
  if (val === '/auth' || val.startsWith('/auth?') || val.startsWith('/auth/')) return '';
  return val;
}

type UserRoleOption = 'traveler' | 'agent' | 'hotel' | 'driver';

interface PortalContextInfo {
  eyebrow: string;
  heading: string;
  emphasis: string;
  description: string;
  signInCta: string;
  emailPlaceholder: string;
  icon: typeof Compass;
  defaultRole: UserRoleOption;
}

const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  '124706954400-n13pas8rtqqmrg3jn64e69eq7u9c099p.apps.googleusercontent.com';

export default function Auth() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { theme, toggleTheme } = useTheme();
  const {
    user,
    portalAccess,
    login,
    loginWithGoogleRealtime,
    signup,
    logout,
    isAuthenticated,
    isLoading,
    isAdmin,
  } = useAuth();
  const { teamUser, isTeamAuthenticated, teamLogout } = useTeamAuth();

  const redirectParam = sanitizeInternalRedirect(searchParams.get('redirect'));
  const queryMode = searchParams.get('mode') === 'signup' ? 'signup' : 'login';

  const [mode, setMode] = useState<'login' | 'signup'>(queryMode);
  const [selectedRole, setSelectedRole] = useState<UserRoleOption>('traveler');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateEmailHint, setDuplicateEmailHint] = useState(false);

  // Two-step inline password recovery modal
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryStep, setRecoveryStep] = useState<'request' | 'reset'>('request');
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const forgotTriggerRef = useRef<HTMLButtonElement | null>(null);

  const [googleClient, setGoogleClient] = useState<{ requestAccessToken: () => void } | null>(null);
  const googleLoginHandlerRef = useRef(loginWithGoogleRealtime);
  googleLoginHandlerRef.current = loginWithGoogleRealtime;

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Sync mode reactively when ?mode= changes after mount
  useEffect(() => {
    setMode(queryMode);
    setErrors({});
    setFormError(null);
    setDuplicateEmailHint(false);
  }, [queryMode]);

  const portalContext: PortalContextInfo = useMemo(() => {
    if (redirectParam.startsWith('/agent')) {
      return {
        eyebrow: 'B2B Agency Workspace',
        heading: 'Welcome back to',
        emphasis: 'your desk.',
        description: 'Access contracted Kashmir rates, client quotations, and agency team tools.',
        signInCta: 'Continue to Agent CRM',
        emailPlaceholder: 'desk@youragency.com',
        icon: Briefcase,
        defaultRole: 'agent',
      };
    }
    if (redirectParam.startsWith('/hospitality')) {
      return {
        eyebrow: 'Hospitality Desk',
        heading: 'Manage your',
        emphasis: 'property.',
        description: 'Confirm reservations, manage room inventory, seasonal rates, and guest vouchers.',
        signInCta: 'Continue to Hospitality Desk',
        emailPlaceholder: 'reservations@yourproperty.com',
        icon: Building2,
        defaultRole: 'hotel',
      };
    }
    if (redirectParam.startsWith('/driver')) {
      return {
        eyebrow: 'Chauffeur Network',
        heading: 'Sign in to',
        emphasis: 'dispatch.',
        description: 'Review assigned airport and valley transfers, compliance documents, and payouts.',
        signInCta: 'Continue to Chauffeur Cockpit',
        emailPlaceholder: 'driver@example.com',
        icon: Car,
        defaultRole: 'driver',
      };
    }
    if (redirectParam.startsWith('/admin') || redirectParam.startsWith('/sales')) {
      return {
        eyebrow: 'Operations Access',
        heading: 'Sign in to',
        emphasis: 'operations.',
        description: 'Authorized staff credentials required for oversight and dispatch management.',
        signInCta: 'Continue to Console',
        emailPlaceholder: 'staff@kashmircurators.com',
        icon: ShieldCheck,
        defaultRole: 'traveler',
      };
    }
    return {
      eyebrow: 'Kashmir Curators',
      heading: 'Sign in to',
      emphasis: 'your journeys.',
      description: 'Manage bookings, compare custom proposals, download vouchers, and reach our valley desk.',
      signInCta: 'Sign in',
      emailPlaceholder: 'you@example.com',
      icon: Compass,
      defaultRole: 'traveler',
    };
  }, [redirectParam]);

  useEffect(() => {
    setSelectedRole(portalContext.defaultRole);
  }, [portalContext.defaultRole]);

  // Escape-key handling + focus return for recovery dialog
  useEffect(() => {
    if (!recoveryOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRecoveryOpen(false);
        forgotTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [recoveryOpen]);

  // Load Google Identity Services client with popup/cancel error handling
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      const g = (window as { google?: { accounts?: { oauth2?: { initTokenClient: (cfg: Record<string, unknown>) => { requestAccessToken: () => void } } } } }).google;
      if (!g?.accounts?.oauth2) return;
      try {
        const client = g.accounts.oauth2.initTokenClient({
          client_id: GOOGLE_CLIENT_ID,
          scope: 'email profile openid',
          callback: async (tokenResponse: { access_token?: string; error?: string }) => {
            if (tokenResponse?.error) {
              setFormError('Google sign-in was cancelled or denied. You can continue with email and password.');
              return;
            }
            if (tokenResponse?.access_token) {
              setIsProcessing(true);
              setFormError(null);
              try {
                const res = await googleLoginHandlerRef.current({ accessToken: tokenResponse.access_token });
                if (res.success) {
                  toast.success('Signed in with Google.');
                } else {
                  setFormError(res.error || 'Google sign-in could not be verified.');
                }
              } catch {
                setFormError('Unable to complete Google sign-in right now.');
              } finally {
                setIsProcessing(false);
              }
            }
          },
          error_callback: () => {
            setIsProcessing(false);
            setFormError('Google sign-in popup was closed or blocked by your browser.');
          },
        });
        setGoogleClient(client);
      } catch {
        // Fallback to email/password gracefully
      }
    };
    document.body.appendChild(script);
    return () => {
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }
    };
  }, []);

  const resolveDestination = useMemo(() => {
    return (roleHint?: UserRoleOption) => {
      const routing = resolvePortalRouting({ authUser: user, portalAccess });
      const defaultRedirect = isAdmin ? '/admin' : '/profile';
      if (mode === 'signup' && roleHint && !redirectParam) {
        if (roleHint === 'agent') return '/agent/onboarding';
        if (roleHint === 'hotel') return '/vendor?mode=apply&category=HOTEL';
        if (roleHint === 'driver') return '/driver/landing';
      }
      if (redirectParam.startsWith('/agent')) return routing.resolvePortal('agent').destination;
      if (redirectParam.startsWith('/hospitality')) return routing.resolvePortal('hospitality').destination;
      if (redirectParam.startsWith('/driver')) return routing.resolvePortal('driver').destination;
      if (redirectParam.startsWith('/vendor')) return routing.resolvePortal('vendor').destination;
      if (redirectParam.startsWith('/admin')) return routing.canSeeAdminLink ? '/admin' : '/profile';
      if (redirectParam.startsWith('/sales')) return routing.canSeeSalesLink ? '/sales/portal' : '/profile';
      return redirectParam || defaultRedirect;
    };
  }, [user, portalAccess, isAdmin, redirectParam, mode]);

  // Redirect after fresh auth submission only; if already signed in and targeting a different partner portal, show account-switch notice
  const justAuthenticatedRef = useRef(false);
  const showAlreadySignedInNotice =
    !isLoading &&
    !justAuthenticatedRef.current &&
    (isAuthenticated || isTeamAuthenticated) &&
    Boolean(redirectParam && !redirectParam.startsWith('/profile'));

  useEffect(() => {
    if (isAuthenticated && !isLoading && !showAlreadySignedInNotice) {
      navigate(resolveDestination(selectedRole), { replace: true });
    }
  }, [isAuthenticated, isLoading, showAlreadySignedInNotice, navigate, resolveDestination, selectedRole]);

  const switchMode = (nextMode: 'login' | 'signup') => {
    setMode(nextMode);
    setErrors({});
    setFormError(null);
    setDuplicateEmailHint(false);
    const nextParams = new URLSearchParams(searchParams);
    if (nextMode === 'signup') nextParams.set('mode', 'signup');
    else nextParams.delete('mode');
    setSearchParams(nextParams, { replace: true });
  };

  const passwordStrength = useMemo(() => {
    const pw = formData.password;
    if (!pw) return { score: 0, label: '', percent: 0 };
    let score = 0;
    if (pw.length >= 6) score++;
    if (pw.length >= 8) score++;
    if (/[A-Z]/.test(pw)) score++;
    if (/[0-9]/.test(pw)) score++;
    if (/[^A-Za-z0-9]/.test(pw)) score++;
    const labels = ['Weak', 'Fair', 'Good', 'Strong', 'Very strong'];
    return {
      score,
      label: labels[Math.min(score - 1, 4)] || 'Weak',
      percent: Math.min(score * 20, 100),
    };
  }, [formData.password]);

  const validateForm = () => {
    const nextErrors: Record<string, string> = {};
    if (mode === 'signup' && !formData.name.trim()) {
      nextErrors.name = 'Enter your full name.';
    }
    const cleanEmail = formData.email.trim();
    if (!cleanEmail) {
      nextErrors.email = 'Enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      nextErrors.email = 'Enter a valid email address.';
    }
    if (!formData.password) {
      nextErrors.password = 'Enter your password.';
    } else if (formData.password.length < 6) {
      nextErrors.password = 'Password must be at least 6 characters.';
    } else if (formData.password.length > 128) {
      nextErrors.password = 'Password must be 128 characters or fewer.';
    }
    if (mode === 'signup' && formData.confirmPassword !== formData.password) {
      nextErrors.confirmPassword = 'Passwords do not match.';
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setDuplicateEmailHint(false);
    if (!validateForm()) return;

    setIsProcessing(true);
    try {
      const cleanEmail = formData.email.trim().toLowerCase();
      const result =
        mode === 'login'
          ? await login(cleanEmail, formData.password)
          : await signup(formData.name.trim(), cleanEmail, formData.password);

      if (result.success) {
        justAuthenticatedRef.current = true;
        toast.success(mode === 'login' ? 'Welcome back.' : 'Your account is ready.');
      } else {
        const msg = result.error || 'Could not complete sign in. Please verify your credentials.';
        setFormError(msg);
        if (mode === 'signup' && /already exists|already in use/i.test(msg)) {
          setDuplicateEmailHint(true);
        }
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleGoogleLogin = () => {
    if (loading) return;
    setFormError(null);
    if (googleClient) {
      googleClient.requestAccessToken();
    } else {
      setFormError('Google sign-in is unavailable or blocked right now. Please continue with email and password.');
    }
  };

  const openRecovery = () => {
    setRecoveryEmail(formData.email.trim());
    setRecoveryCode('');
    setRecoveryNewPassword('');
    setRecoveryError(null);
    setRecoveryNotice(null);
    setRecoveryStep('request');
    setRecoveryOpen(true);
  };

  const closeRecovery = () => {
    if (recoveryBusy) return;
    setRecoveryOpen(false);
    forgotTriggerRef.current?.focus();
  };

  const handleRequestRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);
    const normalized = recoveryEmail.trim().toLowerCase();
    if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setRecoveryError('Enter a valid email address.');
      return;
    }
    setRecoveryBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalized }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setRecoveryNotice(data.message || 'If an account exists for this email, a 6-digit code has been sent.');
        setRecoveryStep('reset');
      } else {
        setRecoveryError(data.error || 'Unable to send a recovery code right now.');
      }
    } catch {
      setRecoveryError('Network error while requesting recovery. Please try again.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const handleCompleteRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryError(null);
    if (!/^\d{6}$/.test(recoveryCode.trim())) {
      setRecoveryError('Enter the 6-digit code from your email.');
      return;
    }
    if (recoveryNewPassword.length < 6 || recoveryNewPassword.length > 128) {
      setRecoveryError('New password must be between 6 and 128 characters.');
      return;
    }
    setRecoveryBusy(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: recoveryEmail.trim().toLowerCase(),
          code: recoveryCode.trim(),
          newPassword: recoveryNewPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success('Password updated. Sign in with your new password.');
        setFormData((prev) => ({ ...prev, email: recoveryEmail.trim().toLowerCase(), password: '' }));
        setRecoveryOpen(false);
        switchMode('login');
        forgotTriggerRef.current?.focus();
      } else {
        setRecoveryError(data.error || 'Could not verify the recovery code.');
      }
    } catch {
      setRecoveryError('Network error while resetting password.');
    } finally {
      setRecoveryBusy(false);
    }
  };

  const loading = isLoading || isProcessing;
  const ContextIcon = portalContext.icon;
  const base = BRAND_CONFIG.domainUrl.replace(/\/$/, '');

  return (
    <div className="ws-shell flex flex-col">
      <SeoMeta
        title={mode === 'login' ? 'Sign In — Kashmir Curators' : 'Create Account — Kashmir Curators'}
        description="Sign in to manage Kashmir bookings, custom proposals, vouchers, and verified partner desks."
        canonical={`${base}/auth`}
      />
      <a
        href="#auth-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-full focus:bg-[var(--ws-pine)] focus:text-white"
      >
        Skip to sign-in form
      </a>

      {/* Editorial Top Bar */}
      <header
        className="sticky top-0 z-30 h-16 px-4 sm:px-8 border-b flex items-center"
        style={{
          backgroundColor: 'var(--ws-bg)',
          borderColor: 'var(--ws-border)',
        }}
      >
        <div className="max-w-[1320px] w-full mx-auto flex items-center justify-between gap-3">
          <Link
            to="/"
            className="inline-flex items-center gap-2 min-h-[44px] ws-display text-lg sm:text-xl font-semibold"
            style={{ color: 'var(--ws-ink)' }}
          >
            <span>Kashmir Curators</span>
          </Link>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              className="inline-flex items-center justify-center w-11 h-11 rounded-full border transition-colors"
              style={{
                borderColor: 'var(--ws-border-strong)',
                backgroundColor: 'var(--ws-surface)',
                color: 'var(--ws-ink)',
              }}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
            </button>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full border text-sm font-medium transition-colors"
              style={{
                borderColor: 'var(--ws-border-strong)',
                backgroundColor: 'var(--ws-surface)',
                color: 'var(--ws-ink)',
              }}
            >
              <ArrowLeft className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Back to marketplace</span>
              <span className="sm:hidden">Home</span>
            </Link>
          </div>
        </div>
      </header>

      <main id="auth-main" className="flex-1 max-w-[1320px] w-full mx-auto px-4 sm:px-8 py-6 sm:py-10 flex items-center">
        <div className="w-full grid lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
          {/* Left Column: Sign-in / Sign-up Card */}
          <section className="lg:col-span-6 flex flex-col justify-center">
            <div className="ws-card w-full max-w-[540px] mx-auto p-6 sm:p-9">
              {/* Context strip */}
              <div
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold mb-4"
                style={{ backgroundColor: 'var(--ws-pine-soft)', color: 'var(--ws-accent-ink)' }}
              >
                <ContextIcon className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{portalContext.eyebrow}</span>
              </div>

              <h1 className="ws-display text-3xl sm:text-4xl font-semibold leading-tight" style={{ color: 'var(--ws-ink)' }}>
                {mode === 'login' ? (
                  <>
                    {portalContext.heading}{' '}
                    <em className="ws-serif" style={{ color: 'var(--ws-accent-ink)' }}>
                      {portalContext.emphasis}
                    </em>
                  </>
                ) : (
                  <>
                    Create your{' '}
                    <em className="ws-serif" style={{ color: 'var(--ws-accent-ink)' }}>
                      account.
                    </em>
                  </>
                )}
              </h1>
              <p className="text-sm mt-2 leading-relaxed" style={{ color: 'var(--ws-ink-muted)' }}>
                {mode === 'login'
                  ? portalContext.description
                  : 'Save itineraries, receive verified quotes, and manage every Kashmir trip in one workspace.'}
              </p>

              {/* Already signed-in account switch state */}
              {showAlreadySignedInNotice && (
                <div
                  className="mt-5 p-4 rounded-2xl border space-y-3"
                  style={{
                    backgroundColor: 'var(--ws-surface-soft)',
                    borderColor: 'var(--ws-border-strong)',
                  }}
                >
                  <p className="text-sm font-medium" style={{ color: 'var(--ws-ink)' }}>
                    You are currently signed in as{' '}
                    <strong>{user?.name || teamUser?.name || user?.email}</strong>.
                  </p>
                  <p className="text-xs" style={{ color: 'var(--ws-ink-muted)' }}>
                    Continue to your permitted workspace, or sign out to switch to a different account.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(resolveDestination(selectedRole), { replace: true })}
                      className="ws-btn-primary text-sm"
                    >
                      <span>Continue</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (isAuthenticated) logout();
                        if (isTeamAuthenticated) teamLogout();
                        toast.success('Signed out. Enter your other account details.');
                      }}
                      className="ws-btn-secondary text-sm"
                    >
                      Switch account
                    </button>
                  </div>
                </div>
              )}

              {/* Mode Tabs */}
              <div
                role="tablist"
                aria-label="Account access mode"
                className="grid grid-cols-2 p-1 rounded-full border mt-6 mb-5"
                style={{
                  backgroundColor: 'var(--ws-surface-soft)',
                  borderColor: 'var(--ws-border)',
                }}
              >
                <button
                  role="tab"
                  type="button"
                  aria-selected={mode === 'login'}
                  onClick={() => switchMode('login')}
                  className={cn(
                    'min-h-[40px] rounded-full text-sm font-semibold transition-colors',
                    mode === 'login'
                      ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]'
                      : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
                  )}
                >
                  Sign in
                </button>
                <button
                  role="tab"
                  type="button"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  className={cn(
                    'min-h-[40px] rounded-full text-sm font-semibold transition-colors',
                    mode === 'signup'
                      ? 'bg-[var(--ws-pine)] text-[var(--ws-on-pine)]'
                      : 'text-[var(--ws-ink-muted)] hover:text-[var(--ws-ink)]'
                  )}
                >
                  Create account
                </button>
              </div>

              {/* Persistent inline server error banner */}
              {formError && (
                <div
                  role="alert"
                  className="mb-4 p-3.5 rounded-xl border flex items-start gap-2.5 text-sm"
                  style={{
                    backgroundColor: 'var(--ws-err-bg)',
                    borderColor: 'color-mix(in srgb, var(--ws-err-ink) 30%, transparent)',
                    color: 'var(--ws-err-ink)',
                  }}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1.5">
                    <p>{formError}</p>
                    {duplicateEmailHint && (
                      <button
                        type="button"
                        onClick={() => switchMode('login')}
                        className="font-semibold underline text-xs"
                      >
                        Sign in with this email instead
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Role selector on signup */}
              {mode === 'signup' && (
                <fieldset className="mb-5">
                  <legend className="text-xs font-semibold mb-2" style={{ color: 'var(--ws-ink-soft)' }}>
                    What brings you to Kashmir Curators?
                  </legend>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'traveler', label: 'Traveler', icon: Compass },
                      { id: 'agent', label: 'Agent', icon: Briefcase },
                      { id: 'hotel', label: 'Hotelier', icon: Building2 },
                      { id: 'driver', label: 'Chauffeur', icon: Car },
                    ].map((opt) => {
                      const Icon = opt.icon;
                      const active = selectedRole === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedRole(opt.id as UserRoleOption)}
                          className={cn(
                            'flex flex-col items-center justify-center min-h-[60px] p-2 rounded-xl border text-center transition-colors',
                            active
                              ? 'border-[var(--ws-pine)] bg-[var(--ws-pine-soft)] text-[var(--ws-accent-ink)] font-semibold'
                              : 'border-[var(--ws-border)] bg-[var(--ws-surface)] text-[var(--ws-ink-muted)] hover:border-[var(--ws-border-strong)]'
                          )}
                        >
                          <Icon className="w-4 h-4 mb-1" aria-hidden="true" />
                          <span className="text-xs">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {selectedRole !== 'traveler' && (
                    <p className="text-xs mt-2" style={{ color: 'var(--ws-ink-muted)' }}>
                      After signup we will guide you straight into the{' '}
                      {selectedRole === 'agent'
                        ? 'agency onboarding application.'
                        : selectedRole === 'hotel'
                          ? 'property partner application.'
                          : 'chauffeur verification portal.'}
                    </p>
                  )}
                </fieldset>
              )}

              <form onSubmit={handleSubmit} noValidate className="space-y-4">
                {mode === 'signup' && (
                  <div className="space-y-1.5">
                    <label htmlFor="auth-name" className="text-xs font-semibold block" style={{ color: 'var(--ws-ink-soft)' }}>
                      Full name
                    </label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none" style={{ color: 'var(--ws-ink-muted)' }} aria-hidden="true" />
                      <input
                        id="auth-name"
                        name="name"
                        type="text"
                        autoComplete="name"
                        placeholder="Aarav Mehta"
                        value={formData.name}
                        aria-invalid={Boolean(errors.name)}
                        aria-describedby={errors.name ? 'auth-name-error' : undefined}
                        onChange={(e) => {
                          setFormData((prev) => ({ ...prev, name: e.target.value }));
                          setErrors((prev) => ({ ...prev, name: '' }));
                        }}
                        className={cn('ws-input pl-10 pr-3', errors.name && 'border-[var(--ws-err-ink)]')}
                      />
                    </div>
                    {errors.name && (
                      <p id="auth-name-error" className="text-xs flex items-center gap-1" style={{ color: 'var(--ws-err-ink)' }}>
                        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> {errors.name}
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label htmlFor="auth-email" className="text-xs font-semibold block" style={{ color: 'var(--ws-ink-soft)' }}>
                    Email address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none" style={{ color: 'var(--ws-ink-muted)' }} aria-hidden="true" />
                    <input
                      id="auth-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      placeholder={portalContext.emailPlaceholder}
                      value={formData.email}
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={errors.email ? 'auth-email-error' : undefined}
                      onChange={(e) => {
                        setFormData((prev) => ({ ...prev, email: e.target.value }));
                        setErrors((prev) => ({ ...prev, email: '' }));
                        setFormError(null);
                      }}
                      className={cn('ws-input pl-10 pr-3', errors.email && 'border-[var(--ws-err-ink)]')}
                    />
                  </div>
                  {errors.email && (
                    <p id="auth-email-error" className="text-xs flex items-center gap-1" style={{ color: 'var(--ws-err-ink)' }}>
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> {errors.email}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="auth-password" className="text-xs font-semibold" style={{ color: 'var(--ws-ink-soft)' }}>
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        ref={forgotTriggerRef}
                        type="button"
                        onClick={openRecovery}
                        className="text-xs font-semibold hover:underline min-h-[28px]"
                        style={{ color: 'var(--ws-accent-ink)' }}
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none" style={{ color: 'var(--ws-ink-muted)' }} aria-hidden="true" />
                    <input
                      id="auth-password"
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                      placeholder={mode === 'login' ? 'Enter your password' : 'At least 6 characters'}
                      value={formData.password}
                      aria-invalid={Boolean(errors.password)}
                      aria-describedby={errors.password ? 'auth-password-error' : mode === 'signup' ? 'auth-password-help' : undefined}
                      onChange={(e) => {
                        setFormData((prev) => ({ ...prev, password: e.target.value }));
                        setErrors((prev) => ({ ...prev, password: '' }));
                      }}
                      className={cn('ws-input pl-10 pr-12', errors.password && 'border-[var(--ws-err-ink)]')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center rounded-lg transition-colors"
                      style={{ color: 'var(--ws-ink-muted)' }}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                    </button>
                  </div>
                  {errors.password && (
                    <p id="auth-password-error" className="text-xs flex items-center gap-1" style={{ color: 'var(--ws-err-ink)' }}>
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> {errors.password}
                    </p>
                  )}
                  {mode === 'signup' && (
                    <div id="auth-password-help" className="pt-1 space-y-1">
                      <div className="flex items-center justify-between text-xs" style={{ color: 'var(--ws-ink-muted)' }}>
                        <span>Use 8+ chars with a number & symbol for best security.</span>
                        {passwordStrength.label && (
                          <span className="font-semibold shrink-0 ml-2" style={{ color: 'var(--ws-ink)' }}>
                            {passwordStrength.label}
                          </span>
                        )}
                      </div>
                      {formData.password && (
                        <div className="h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: 'var(--ws-surface-tint)' }}>
                          <div
                            className="h-full transition-all duration-200 rounded-full"
                            style={{
                              width: `${passwordStrength.percent}%`,
                              backgroundColor:
                                passwordStrength.score <= 2
                                  ? 'var(--ws-err-ink)'
                                  : passwordStrength.score <= 3
                                    ? 'var(--ws-gold)'
                                    : 'var(--ws-ok-ink)',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {mode === 'signup' && (
                  <div className="space-y-1.5">
                    <label htmlFor="auth-confirm-password" className="text-xs font-semibold block" style={{ color: 'var(--ws-ink-soft)' }}>
                      Confirm password
                    </label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none" style={{ color: 'var(--ws-ink-muted)' }} aria-hidden="true" />
                      <input
                        id="auth-confirm-password"
                        name="confirmPassword"
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Repeat your password"
                        value={formData.confirmPassword}
                        aria-invalid={Boolean(errors.confirmPassword)}
                        aria-describedby={errors.confirmPassword ? 'auth-confirm-error' : undefined}
                        onChange={(e) => {
                          setFormData((prev) => ({ ...prev, confirmPassword: e.target.value }));
                          setErrors((prev) => ({ ...prev, confirmPassword: '' }));
                        }}
                        className={cn('ws-input pl-10 pr-12', errors.confirmPassword && 'border-[var(--ws-err-ink)]')}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((prev) => !prev)}
                        aria-label={showConfirmPassword ? 'Hide confirmed password' : 'Show confirmed password'}
                        className="absolute right-0.5 top-1/2 -translate-y-1/2 w-11 h-11 flex items-center justify-center rounded-lg"
                        style={{ color: 'var(--ws-ink-muted)' }}
                      >
                        {showConfirmPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                      </button>
                    </div>
                    {errors.confirmPassword && (
                      <p id="auth-confirm-error" className="text-xs flex items-center gap-1" style={{ color: 'var(--ws-err-ink)' }}>
                        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> {errors.confirmPassword}
                      </p>
                    )}
                  </div>
                )}

                <button type="submit" disabled={loading} className="ws-btn-primary w-full mt-2">
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Please wait…</span>
                    </>
                  ) : mode === 'login' ? (
                    <span>{portalContext.signInCta}</span>
                  ) : (
                    <span>Create account</span>
                  )}
                </button>
              </form>

              <div className="flex items-center gap-3 my-5">
                <div className="h-px flex-1" style={{ backgroundColor: 'var(--ws-border)' }} />
                <span className="text-xs" style={{ color: 'var(--ws-ink-muted)' }}>or</span>
                <div className="h-px flex-1" style={{ backgroundColor: 'var(--ws-border)' }} />
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="ws-btn-secondary w-full"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>Continue with Google</span>
              </button>

              <p className="text-xs text-center mt-6 leading-relaxed" style={{ color: 'var(--ws-ink-muted)' }}>
                By continuing, you agree to our{' '}
                <Link to="/terms" className="underline hover:opacity-80">Terms</Link> and{' '}
                <Link to="/privacy" className="underline hover:opacity-80">Privacy Policy</Link>.
              </p>
            </div>
          </section>

          {/* Right Column: Authentic Kashmir Editorial Panel */}
          <aside className="hidden lg:flex lg:col-span-6 relative rounded-[28px] overflow-hidden min-h-[600px] flex-col justify-between p-10" style={{ boxShadow: 'var(--ws-shadow-hero)' }}>
            <img
              src="/images/kashmir/dal-1280.webp"
              alt="Dal Lake wooden shikaras in morning mist, Srinagar"
              width={1280}
              height={853}
              className="absolute inset-0 w-full h-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0"
              style={{
                background:
                  'linear-gradient(180deg, rgba(16, 23, 20, 0.34) 0%, rgba(16, 23, 20, 0.68) 54%, rgba(16, 23, 20, 0.94) 100%)',
              }}
            />

            <div className="relative z-10 flex items-center justify-between text-[#FAF9F6]">
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-[#101714]/65 border border-white/20">
                Verified Kashmir travel network
              </span>
              <Link to="/vendor" className="text-xs font-semibold underline hover:text-[#EFD59F]">
                Partner Hub →
              </Link>
            </div>

            <div className="relative z-10 space-y-6 text-[#FAF9F6]">
              <h2 className="ws-display text-4xl xl:text-5xl font-semibold leading-[1.06]">
                One account for every{' '}
                <em className="ws-serif text-[#EFD59F]">Kashmir journey.</em>
              </h2>
              <p className="text-sm text-white/85 max-w-md leading-relaxed">
                From houseboat stays and Gulmarg ski transfers to agency proposals and property operations — synced directly with our Srinagar desk.
              </p>

              <ul className="space-y-3 pt-2">
                {[
                  { title: 'Trips, quotes & vouchers', desc: 'Keep bookings, invoices, and driver updates in one calm workspace.' },
                  { title: 'Role-protected access', desc: 'Separate workspaces for travelers, travel agents, hotels, and chauffeurs.' },
                  { title: 'Seasonal travel guidance', desc: 'Weather estimates and verified operator advisories alongside your itinerary.' },
                ].map((item) => (
                  <li key={item.title} className="flex items-start gap-3">
                    <CheckCircle2 className="w-4 h-4 text-[#EFD59F] shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="text-sm font-semibold text-white">{item.title}</p>
                      <p className="text-xs text-white/80">{item.desc}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      </main>

      {/* Inline 2-step Password Recovery Modal */}
      {recoveryOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={closeRecovery} aria-hidden="true" />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="recovery-title"
            className="relative z-10 w-full max-w-md ws-card p-6 sm:p-8"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="recovery-title" className="ws-display text-2xl font-semibold" style={{ color: 'var(--ws-ink)' }}>
                  {recoveryStep === 'request' ? 'Reset your password' : 'Enter verification code'}
                </h2>
                <p className="text-xs mt-1" style={{ color: 'var(--ws-ink-muted)' }}>
                  {recoveryStep === 'request'
                    ? 'We will send a 6-digit recovery code to your registered email address.'
                    : `Check ${recoveryEmail} for the 6-digit code and choose a new password.`}
                </p>
              </div>
              <button
                type="button"
                onClick={closeRecovery}
                aria-label="Close password reset dialog"
                className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
                style={{ color: 'var(--ws-ink-muted)', backgroundColor: 'var(--ws-surface-soft)' }}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            {recoveryError && (
              <div
                role="alert"
                className="mt-4 p-3 rounded-xl text-xs border flex items-start gap-2"
                style={{ backgroundColor: 'var(--ws-err-bg)', color: 'var(--ws-err-ink)', borderColor: 'transparent' }}
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{recoveryError}</span>
              </div>
            )}

            {recoveryNotice && (
              <div
                className="mt-4 p-3 rounded-xl text-xs flex items-start gap-2"
                style={{ backgroundColor: 'var(--ws-ok-bg)', color: 'var(--ws-ok-ink)' }}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{recoveryNotice}</span>
              </div>
            )}

            {recoveryStep === 'request' ? (
              <form onSubmit={handleRequestRecovery} noValidate className="mt-5 space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="recovery-email" className="text-xs font-semibold block" style={{ color: 'var(--ws-ink-soft)' }}>
                    Email address
                  </label>
                  <input
                    id="recovery-email"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={recoveryEmail}
                    onChange={(e) => setRecoveryEmail(e.target.value)}
                    className="ws-input px-3.5"
                  />
                </div>
                <div className="flex gap-2.5">
                  <button type="button" onClick={closeRecovery} className="ws-btn-secondary flex-1">
                    Cancel
                  </button>
                  <button type="submit" disabled={recoveryBusy} className="ws-btn-primary flex-1">
                    {recoveryBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : 'Send code'}
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleCompleteRecovery} noValidate className="mt-5 space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="recovery-code" className="text-xs font-semibold block" style={{ color: 'var(--ws-ink-soft)' }}>
                    6-digit code
                  </label>
                  <input
                    id="recovery-code"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="123456"
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="ws-input px-3.5 tracking-[0.25em] ws-num"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="recovery-new-password" className="text-xs font-semibold block" style={{ color: 'var(--ws-ink-soft)' }}>
                    New password
                  </label>
                  <input
                    id="recovery-new-password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="At least 6 characters"
                    value={recoveryNewPassword}
                    onChange={(e) => setRecoveryNewPassword(e.target.value)}
                    className="ws-input px-3.5"
                  />
                </div>
                <div className="flex gap-2.5">
                  <button type="button" onClick={() => setRecoveryStep('request')} className="ws-btn-secondary flex-1">
                    Resend
                  </button>
                  <button type="submit" disabled={recoveryBusy} className="ws-btn-primary flex-1">
                    {recoveryBusy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : 'Update password'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
