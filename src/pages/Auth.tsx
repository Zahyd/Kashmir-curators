import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { 
  Mail, Lock, User, Eye, EyeOff, Loader2, AlertCircle, 
  Briefcase, Building2, Car, Compass, ShieldCheck, 
  Sparkles, ArrowLeft, Star, Zap, Check, Shield
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { API_BASE_URL } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/ui/Logo';
import { resolvePortalRouting } from '@/lib/portalRoutingEngine';

function sanitizeInternalRedirect(raw?: string | null): string {
  const val = String(raw || '').trim();
  if (!val || !val.startsWith('/') || val.startsWith('//') || val.startsWith('/\\')) {
    return '';
  }
  return val;
}

type UserRoleOption = 'traveler' | 'agent' | 'hotel' | 'driver';

interface PortalContextInfo {
  badge: string;
  title: string;
  description: string;
  icon: any;
  accentColor: string;
  defaultRole: UserRoleOption;
}

export default function Auth() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { 
    user,
    portalAccess,
    login, 
    loginWithGoogleRealtime, 
    signup, 
    isAuthenticated, 
    isLoading, 
    isAdmin 
  } = useAuth();
  
  const redirectParam = sanitizeInternalRedirect(searchParams.get('redirect'));
  const initialMode = searchParams.get('mode') === 'signup' ? 'signup' : 'login';

  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [selectedRole, setSelectedRole] = useState<UserRoleOption>('traveler');
  
  const [showPassword, setShowPassword] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [forgotPasswordOpen, setForgotPasswordOpen] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  
  const [googleClient, setGoogleClient] = useState<any>(null);
  const googleLoginHandlerRef = useRef(loginWithGoogleRealtime);
  googleLoginHandlerRef.current = loginWithGoogleRealtime;

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: ''
  });
  
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Dynamic context according to redirect target (e.g. /agent, /hospitality, /driver)
  const portalContext: PortalContextInfo = useMemo(() => {
    if (redirectParam.startsWith('/agent')) {
      return {
        badge: 'B2B Travel Agent Portal',
        title: 'Partner DMC Command Deck',
        description: 'Sign in to access B2B wholesale tariffs, custom quote builder, and verified fleets.',
        icon: Briefcase,
        accentColor: 'border-[#C68B3C]/40 bg-[#C68B3C]/10 text-[#E4B169]',
        defaultRole: 'agent'
      };
    }
    if (redirectParam.startsWith('/hospitality')) {
      return {
        badge: 'Hospitality Partner Desk',
        title: 'Hotelier & Property Operations',
        description: 'Sign in to manage live room inventory, seasonal pricing, and instant booking approvals.',
        icon: Building2,
        accentColor: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
        defaultRole: 'hotel'
      };
    }
    if (redirectParam.startsWith('/driver')) {
      return {
        badge: 'Fleet & Driver Network',
        title: 'Commercial Transport Console',
        description: 'Sign in to review active passenger manifests, compliance vault, and route radar.',
        icon: Car,
        accentColor: 'border-[#2A6B57]/60 bg-[#163D32]/40 text-[#E4B169]',
        defaultRole: 'driver'
      };
    }
    if (redirectParam.startsWith('/admin')) {
      return {
        badge: 'Director Command Deck',
        title: 'Executive Admin Access',
        description: 'Sign in with elevated supervisory credentials for CMS & financial oversight.',
        icon: ShieldCheck,
        accentColor: 'border-[#C68B3C]/50 bg-[#163D32]/50 text-[#E4B169]',
        defaultRole: 'traveler'
      };
    }
    return {
      badge: 'Traveler OS Access',
      title: 'Destination Operating System',
      description: 'Sign in to access your Kashmir itineraries, digital vouchers, saved corridors, and ground desk.',
      icon: Compass,
      accentColor: 'border-white/15 bg-white/5 text-[#E4B169]',
      defaultRole: 'traveler'
    };
  }, [redirectParam]);

  // Set default role when portal context changes
  useEffect(() => {
    if (portalContext.defaultRole) {
      setSelectedRole(portalContext.defaultRole);
    }
  }, [portalContext]);

  // Dynamic Google Sign-In Script Loading & Initialization
  useEffect(() => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if ((window as any).google) {
        try {
          const client = (window as any).google.accounts.oauth2.initTokenClient({
            client_id: '124706954400-n13pas8rtqqmrg3jn64e69eq7u9c099p.apps.googleusercontent.com',
            scope: 'email profile openid',
            callback: async (tokenResponse: any) => {
              if (tokenResponse && tokenResponse.access_token) {
                setIsProcessing(true);
                try {
                  const res = await googleLoginHandlerRef.current({ accessToken: tokenResponse.access_token });
                  if (res.success) {
                    toast.success('Successfully authenticated via Google!');
                  } else {
                    toast.error(res.error || 'Google Authentication failed');
                  }
                } catch (err) {
                  toast.error('Google authorization error');
                } finally {
                  setIsProcessing(false);
                }
              }
            },
          });
          setGoogleClient(client);
        } catch (e) {
          console.warn('Google client init notice:', e);
        }
      }
    };
    document.body.appendChild(script);

    return () => {
      if (document.body.contains(script)) {
        document.body.removeChild(script);
      }
    };
  }, []);

  const handleGoogleLogin = () => {
    if (googleClient) {
      googleClient.requestAccessToken();
    } else {
      toast.error('Google Sign-In is still initializing or blocked. Please sign in with your Email & Password.');
    }
  };

  // Redirect once authenticated using permission-aware portal routing & safe internal redirect paths
  useEffect(() => {
    if (isAuthenticated && !isLoading) {
      const routing = resolvePortalRouting({ authUser: user, portalAccess });
      const defaultRedirect = isAdmin ? '/admin' : '/profile';
      if (redirectParam.startsWith('/agent')) {
        navigate(routing.resolvePortal('agent').destination, { replace: true });
      } else if (redirectParam.startsWith('/hospitality')) {
        navigate(routing.resolvePortal('hospitality').destination, { replace: true });
      } else if (redirectParam.startsWith('/driver')) {
        navigate(routing.resolvePortal('driver').destination, { replace: true });
      } else if (redirectParam.startsWith('/vendor')) {
        navigate(routing.resolvePortal('vendor').destination, { replace: true });
      } else if (redirectParam.startsWith('/admin')) {
        navigate(routing.canSeeAdminLink ? '/admin' : '/profile', { replace: true });
      } else if (redirectParam.startsWith('/sales')) {
        navigate(routing.canSeeSalesLink ? '/sales/portal' : '/profile', { replace: true });
      } else {
        navigate(redirectParam || defaultRedirect, { replace: true });
      }
    }
  }, [isAuthenticated, isLoading, isAdmin, user, portalAccess, navigate, redirectParam]);

  const validateForm = () => {
    const newErrors: Record<string, string> = {};

    if (mode === 'signup' && !formData.name.trim()) {
      newErrors.name = 'Full name is required';
    }
    if (!formData.email.trim()) {
      newErrors.email = 'Email address is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
      newErrors.email = 'Enter a valid email address';
    }
    if (!formData.password) {
      newErrors.password = 'Password is required';
    } else if (formData.password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const getPasswordStrength = () => {
    const { password } = formData;
    if (!password) return { score: 0, label: '', percent: 0 };
    
    let score = 0;
    if (password.length >= 6) score++;
    if (password.length >= 8) score++;
    if (/[A-Z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;

    const labels = ['Weak', 'Fair', 'Good', 'Strong', 'Very Strong'];
    return { 
      score, 
      label: labels[Math.min(score - 1, 4)] || 'Weak',
      percent: Math.min(score * 20, 100)
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;

    setIsProcessing(true);

    let result;
    if (mode === 'login') {
      result = await login(formData.email, formData.password);
    } else {
      result = await signup(formData.name, formData.email, formData.password);
      if (result.success && selectedRole !== 'traveler') {
        // Store intended portal role preference in localStorage
        localStorage.setItem('user_preferred_role', selectedRole);
      }
    }

    if (result.success) {
      toast.success(mode === 'login' ? 'Welcome back to Kashmir Curators!' : 'Account registered successfully with Neon Auth!');
    } else {
      toast.error(result.error || 'Authentication failed. Please verify credentials.');
    }
    
    setIsProcessing(false);
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = resetEmail.trim().toLowerCase();
    if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      toast.error('Please enter a valid email address');
      return;
    }
    try {
      const res = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalized }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(
          data.message || 'Recovery instructions have been sent. Check your inbox or call +91 9103798448.'
        );
        setForgotPasswordOpen(false);
        navigate('/vendor?view=recovery');
      } else {
        toast.error(data.error || 'Unable to process recovery request.');
      }
    } catch {
      toast.error('Network error while requesting password recovery.');
    }
  };

  const passwordStrength = getPasswordStrength();
  const loading = isLoading || isProcessing;
  const ContextIcon = portalContext.icon;

  return (
    <div className="min-h-screen min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#090F0D] text-[#FAF9F6] flex flex-col justify-between selection:bg-[#C68B3C] selection:text-[#090F0D] dds-os-grid-bg">
      {/* Top OS Command Bar */}
      <header className="relative z-20 w-full px-4 sm:px-6 h-14 flex items-center border-b border-white/10 bg-[#090F0D]/90 backdrop-blur-xl">
        <div className="max-w-[1440px] w-full mx-auto flex items-center justify-between gap-2">
          <Link to="/" className="flex items-center shrink-0">
            <Logo className="h-8 sm:h-9 w-auto" isDarkBg={true} />
            <span className="sr-only">Kashmir Curators Home</span>
          </Link>

          <Link
            to="/"
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-mono uppercase tracking-[0.1em] font-semibold text-white/85 hover:text-[#E4B169] transition-colors shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Back to</span>
            <span>Marketplace</span>
          </Link>
        </div>
      </header>

      {/* Main Dual-Column OS Auth Terminal */}
      <main className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-4 py-6 sm:px-6 lg:px-8 flex items-center">
        <div className="w-full grid lg:grid-cols-12 gap-6 lg:gap-10 items-stretch">
          {/* LEFT COLUMN: Authentication Node */}
          <div className="lg:col-span-6 flex flex-col justify-center w-full max-w-full">
            <div className="w-full max-w-xl mx-auto bg-[#101916] border border-white/15 p-5 sm:p-8 rounded-2xl relative overflow-hidden">
              <div className="absolute top-0 inset-x-0 h-[2px] bg-[#C68B3C]" aria-hidden="true" />

              {/* Dynamic Portal Context Strip */}
              <div className={cn('rounded-xl p-3.5 mb-5 border flex items-center gap-3', portalContext.accentColor)}>
                <div className="w-10 h-10 rounded-lg bg-[#090F0D]/60 border border-white/15 flex items-center justify-center shrink-0">
                  <ContextIcon className="w-4 h-4 text-[#E4B169]" aria-hidden="true" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-mono font-semibold uppercase tracking-[0.14em] text-[#E4B169]">
                      {portalContext.badge}
                    </span>
                    <span className="text-[9px] font-mono uppercase bg-emerald-500/15 text-emerald-300 border border-emerald-400/25 px-1.5 py-0.5 rounded">
                      Better Auth
                    </span>
                  </div>
                  <p className="text-xs text-white/75 leading-snug mt-0.5">
                    {portalContext.description}
                  </p>
                </div>
              </div>

              {/* Header */}
              <div className="mb-5">
                <h1 className="dds-os-display text-2xl sm:text-3xl text-[#FAF9F6] leading-tight">
                  {mode === 'login' ? 'Sign in to Kashmir OS' : 'Create your account'}
                </h1>
                <p className="text-xs sm:text-sm text-white/60 mt-1">
                  {mode === 'login'
                    ? 'Enter your credentials or continue with Google OAuth.'
                    : 'Register to save itineraries, request quotes, and manage trips.'}
                </p>
              </div>

              {/* Mode Switcher */}
              <div className="grid grid-cols-2 p-1 bg-[#090F0D] border border-white/15 rounded-xl mb-5">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setErrors({});
                  }}
                  className={cn(
                    'h-10 text-xs font-mono uppercase tracking-[0.12em] font-bold rounded-lg transition-colors',
                    mode === 'login'
                      ? 'bg-[#C68B3C] text-[#090F0D]'
                      : 'text-white/60 hover:text-white'
                  )}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('signup');
                    setErrors({});
                  }}
                  className={cn(
                    'h-10 text-xs font-mono uppercase tracking-[0.12em] font-bold rounded-lg transition-colors',
                    mode === 'signup'
                      ? 'bg-[#C68B3C] text-[#090F0D]'
                      : 'text-white/60 hover:text-white'
                  )}
                >
                  Create Account
                </button>
              </div>

              {/* Role Selector (Sign Up) */}
              {mode === 'signup' && (
                <div className="mb-5">
                  <label className="text-[10px] font-mono font-semibold text-white/60 uppercase tracking-[0.16em] block mb-2">
                    Account Type
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {[
                      { id: 'traveler', label: 'Traveler', icon: Compass, desc: 'Journeys' },
                      { id: 'agent', label: 'Agent', icon: Briefcase, desc: 'B2B DMC' },
                      { id: 'hotel', label: 'Hotelier', icon: Building2, desc: 'Stays' },
                      { id: 'driver', label: 'Fleet', icon: Car, desc: '4x4 Cabs' },
                    ].map((role) => {
                      const Icon = role.icon;
                      const isSelected = selectedRole === role.id;
                      return (
                        <button
                          key={role.id}
                          type="button"
                          onClick={() => setSelectedRole(role.id as UserRoleOption)}
                          className={cn(
                            'flex flex-col items-center justify-center p-2.5 rounded-lg border text-center transition-colors',
                            isSelected
                              ? 'bg-[#163D32]/60 border-[#C68B3C] text-[#FAF9F6]'
                              : 'bg-[#090F0D] border-white/10 text-white/60 hover:border-white/25 hover:text-white'
                          )}
                        >
                          <Icon className={cn('w-4 h-4 mb-1 shrink-0', isSelected ? 'text-[#E4B169]' : 'text-white/50')} aria-hidden="true" />
                          <span className="text-[11px] font-semibold leading-tight truncate w-full">{role.label}</span>
                          <span className="text-[9px] font-mono text-white/50 truncate w-full">{role.desc}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Form */}
              <form onSubmit={handleSubmit} className="space-y-4">
                {mode === 'signup' && (
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-[0.12em] font-semibold text-white/75">
                      Full Name or Agency Name
                    </label>
                    <div className="relative">
                      <User className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" aria-hidden="true" />
                      <Input
                        placeholder="Zahid Riyaz / Chinar Travels"
                        value={formData.name}
                        onChange={(e) => {
                          setFormData((prev) => ({ ...prev, name: e.target.value }));
                          setErrors((prev) => ({ ...prev, name: '' }));
                        }}
                        className={cn(
                          'pl-10 h-11 text-sm bg-[#090F0D] border-white/15 text-[#FAF9F6] placeholder:text-white/35 rounded-lg focus:border-[#E4B169]',
                          errors.name && 'border-rose-500'
                        )}
                      />
                    </div>
                    {errors.name && (
                      <p className="text-rose-400 text-xs flex items-center gap-1 mt-1">
                        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> {errors.name}
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-[11px] font-mono uppercase tracking-[0.12em] font-semibold text-white/75">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" aria-hidden="true" />
                    <Input
                      type="email"
                      placeholder="partner@kashmircurators.com"
                      value={formData.email}
                      onChange={(e) => {
                        setFormData((prev) => ({ ...prev, email: e.target.value }));
                        setErrors((prev) => ({ ...prev, email: '' }));
                      }}
                      className={cn(
                        'pl-10 h-11 text-sm bg-[#090F0D] border-white/15 text-[#FAF9F6] placeholder:text-white/35 rounded-lg focus:border-[#E4B169]',
                        errors.email && 'border-rose-500'
                      )}
                    />
                  </div>
                  {errors.email && (
                    <p className="text-rose-400 text-xs flex items-center gap-1 mt-1">
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> {errors.email}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-mono uppercase tracking-[0.12em] font-semibold text-white/75">
                      Password
                    </label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => setForgotPasswordOpen(true)}
                        className="text-xs font-medium text-[#E4B169] hover:underline"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" aria-hidden="true" />
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      placeholder="••••••••"
                      value={formData.password}
                      onChange={(e) => {
                        setFormData((prev) => ({ ...prev, password: e.target.value }));
                        setErrors((prev) => ({ ...prev, password: '' }));
                      }}
                      className={cn(
                        'pl-10 pr-10 h-11 text-sm bg-[#090F0D] border-white/15 text-[#FAF9F6] placeholder:text-white/35 rounded-lg focus:border-[#E4B169]',
                        errors.password && 'border-rose-500'
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-white/50 hover:text-white p-1"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="text-rose-400 text-xs flex items-center gap-1 mt-1">
                      <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" /> {errors.password}
                    </p>
                  )}

                  {mode === 'signup' && formData.password && (
                    <div className="mt-2 p-3 rounded-lg bg-[#090F0D] border border-white/10 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-white/55">STRENGTH</span>
                        <span
                          className={cn(
                            'font-bold uppercase',
                            passwordStrength.score <= 2 ? 'text-rose-400' : passwordStrength.score <= 3 ? 'text-[#E4B169]' : 'text-emerald-400'
                          )}
                        >
                          {passwordStrength.label}
                        </span>
                      </div>
                      <div className="w-full bg-white/10 h-1.5 rounded-full overflow-hidden">
                        <div
                          className={cn(
                            'h-full transition-all duration-300',
                            passwordStrength.score <= 2 ? 'bg-rose-500' : passwordStrength.score <= 3 ? 'bg-[#C68B3C]' : 'bg-emerald-400'
                          )}
                          style={{ width: `${passwordStrength.percent}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>

                <Button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 mt-2 bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] font-bold rounded-lg text-xs uppercase tracking-[0.12em] flex items-center justify-center gap-2"
                >
                  {loading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Securing Session...</span>
                    </>
                  ) : mode === 'login' ? (
                    <span>Sign In to {portalContext.badge.split(' ')[0]}</span>
                  ) : (
                    <span>Create Account</span>
                  )}
                </Button>
              </form>

              <div className="relative flex py-5 items-center">
                <div className="flex-grow border-t border-white/10" />
                <span className="flex-shrink mx-3 text-[10px] font-mono uppercase tracking-[0.16em] text-white/45">
                  Or Continue With
                </span>
                <div className="flex-grow border-t border-white/10" />
              </div>

              <button
                type="button"
                onClick={handleGoogleLogin}
                className="w-full h-11 rounded-lg border border-white/15 bg-[#090F0D] hover:bg-white/5 text-[#FAF9F6] font-semibold transition-colors flex items-center justify-center gap-2.5 text-xs sm:text-sm"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                  <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                  <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                  <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="mt-6 pt-5 border-t border-white/10 flex flex-col items-center justify-center gap-1.5">
                <div className="flex items-center gap-2 text-[10px] font-mono text-white/55">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
                  <span>ENCRYPTED BY NEON BETTER AUTH · TLS 1.3</span>
                </div>
                <p className="text-[11px] text-white/45 text-center">
                  By continuing, you agree to <Link to="/terms" className="underline hover:text-white">Terms</Link> and <Link to="/privacy" className="underline hover:text-white">Privacy Policy</Link>.
                </p>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Destination OS Architecture Panel */}
          <div className="hidden lg:flex lg:col-span-6 flex-col justify-between rounded-2xl overflow-hidden border border-white/15 bg-[#101916] p-8 relative">
            <div
              className="absolute inset-0 bg-cover bg-center opacity-35"
              style={{ backgroundImage: "url('/images/planner_hero.webp')" }}
              aria-hidden="true"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#090F0D] via-[#090F0D]/80 to-[#090F0D]/55" aria-hidden="true" />

            <div className="relative z-10 flex items-center justify-between">
              <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#090F0D]/80 border border-white/15 text-[#E4B169] font-mono text-[10px] uppercase tracking-[0.16em]">
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Kashmir Destination OS</span>
              </span>
              <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-white/60">
                34.08°N · 74.79°E
              </span>
            </div>

            <div className="relative z-10 space-y-6 my-auto py-8">
              <h2 className="dds-os-display text-4xl xl:text-5xl text-[#FAF9F6] leading-[0.96] uppercase">
                One Account.<br />
                Every Valley<br />
                Workspace<span className="text-[#E4B169]">.</span>
              </h2>
              <p className="text-sm text-white/75 max-w-md leading-relaxed">
                Tenant-isolated access across traveler bookings, verified B2B operator exchanges, hospitality CRS desks, and mountain fleet dispatch.
              </p>

              <div className="grid grid-cols-1 gap-3 pt-2">
                {[
                  { icon: Briefcase, title: 'B2B Tariff & Quote Exchange', desc: 'Verified supplier contracts with itemized GST and net rates.' },
                  { icon: Shield, title: 'Neon Better Auth & JWKS', desc: 'Role-checked sessions protecting customer and partner data.' },
                  { icon: Zap, title: 'Corridor & Pass Telemetry', desc: 'Direct access to live NH44 status and seasonal guidance.' },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="flex items-start gap-3 p-3.5 rounded-xl bg-[#090F0D]/75 border border-white/15 backdrop-blur-md">
                      <Icon className="w-4 h-4 text-[#E4B169] shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="text-xs font-semibold text-[#FAF9F6]">{item.title}</p>
                        <p className="text-[11px] text-white/60 mt-0.5">{item.desc}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="relative z-10 pt-5 border-t border-white/15 flex items-center justify-between text-[11px] font-mono text-white/60">
              <span>J&amp;K Tourism Registered</span>
              <Link to="/vendor" className="text-[#E4B169] hover:underline">
                Partner Hub →
              </Link>
            </div>
          </div>
        </div>
      </main>

      {/* Forgot Password Modal */}
      {forgotPasswordOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/80 backdrop-blur-md"
            onClick={() => setForgotPasswordOpen(false)}
          />
          <div className="relative z-10 w-full max-w-md bg-[#101916] border border-white/15 p-6 sm:p-8 rounded-2xl text-[#FAF9F6]">
            <h3 className="dds-os-display text-xl">Reset Your Password</h3>
            <p className="text-xs text-white/60 mt-1.5 mb-5">
              Enter your account email or contact Concierge Support (+91 9103798448) for assisted recovery.
            </p>

            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[11px] font-mono uppercase tracking-[0.12em] font-semibold text-white/75">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-white/40" aria-hidden="true" />
                  <Input
                    type="email"
                    placeholder="partner@kashmircurators.com"
                    value={resetEmail}
                    onChange={(e) => setResetEmail(e.target.value)}
                    className="pl-10 h-11 text-sm bg-[#090F0D] border-white/15 text-[#FAF9F6] placeholder:text-white/35 rounded-lg"
                  />
                </div>
              </div>

              <div className="flex gap-2.5 pt-1">
                <Button
                  type="button"
                  onClick={() => setForgotPasswordOpen(false)}
                  variant="outline"
                  className="flex-1 border-white/15 text-white/80 hover:bg-white/5 rounded-lg text-xs h-11"
                >
                  Close
                </Button>
                <Button
                  type="submit"
                  className="flex-1 bg-[#C68B3C] hover:bg-[#D59A49] text-[#090F0D] font-bold rounded-lg text-xs h-11"
                >
                  Send Recovery
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
