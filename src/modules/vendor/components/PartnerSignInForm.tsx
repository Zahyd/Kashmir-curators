import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface PartnerSignInFormProps {
  initialEmail?: string;
  onSignIn: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  onStartApplication: () => void;
  onOpenRecovery: (prefillEmail: string) => void;
}

export function PartnerSignInForm({
  initialEmail = '',
  onSignIn,
  onStartApplication,
  onOpenRecovery,
}: PartnerSignInFormProps) {
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (initialEmail) {
      setEmail((prev) => prev || initialEmail);
    }
  }, [initialEmail]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage('Enter the email address associated with your partner account.');
      return;
    }
    if (!password) {
      setErrorMessage('Enter your password to sign in.');
      return;
    }

    setErrorMessage(null);
    setIsSubmitting(true);
    try {
      const result = await onSignIn(cleanEmail, password);
      if (!result.success) {
        setErrorMessage(result.error || 'Email or password did not match an active account.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      aria-labelledby="partner-signin-heading"
      className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0c1218] sm:p-8"
    >
      <div className="mb-6 border-b border-slate-200 pb-5 dark:border-white/10">
        <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
          Partner access
        </p>
        <h1
          id="partner-signin-heading"
          className="mt-1 font-display text-2xl font-bold tracking-tight text-[#111439] dark:text-white sm:text-3xl"
        >
          Sign in to Partner Hub
        </h1>
        <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300">
          Access your partner console, manage listings, or check the status of your application.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-3 text-sm text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700 dark:text-rose-400" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="partner-signin-email"
            className="block text-sm font-semibold text-[#111439] dark:text-slate-200"
          >
            Email address
          </label>
          <Input
            id="partner-signin-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            placeholder="name@yourbusiness.com"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (errorMessage) setErrorMessage(null);
            }}
            className="min-h-[44px] rounded-xl border-slate-300 bg-white px-3.5 text-base text-[#111439] placeholder:text-slate-400 focus-visible:border-amber-500 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:border-white/15 dark:bg-[#080c11] dark:text-white dark:placeholder:text-slate-500 dark:focus-visible:ring-offset-[#0c1218] sm:text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="partner-signin-password"
              className="block text-sm font-semibold text-[#111439] dark:text-slate-200"
            >
              Password
            </label>
            <button
              type="button"
              onClick={() => onOpenRecovery(email.trim())}
              className="inline-flex min-h-[36px] items-center rounded-md px-1 text-sm font-semibold text-amber-700 underline underline-offset-4 transition-colors hover:text-[#111439] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 dark:text-amber-400 dark:hover:text-amber-300"
            >
              Forgot password?
            </button>
          </div>

          <div className="relative">
            <Input
              id="partner-signin-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              placeholder="Enter your password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              className="min-h-[44px] rounded-xl border-slate-300 bg-white pr-12 pl-3.5 text-base text-[#111439] placeholder:text-slate-400 focus-visible:border-amber-500 focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 focus-visible:ring-offset-white dark:border-white/15 dark:bg-[#080c11] dark:text-white dark:placeholder:text-slate-500 dark:focus-visible:ring-offset-[#0c1218] sm:text-sm"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute top-1/2 right-1 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-[#111439] focus-visible:outline-2 focus-visible:outline-amber-500 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="mt-2 min-h-[48px] w-full rounded-xl bg-amber-500 px-5 text-sm font-bold text-slate-950 shadow-sm shadow-amber-500/15 transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 disabled:opacity-60"
        >
          {isSubmitting ? (
            <>
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              <span>Signing in...</span>
            </>
          ) : (
            <span>Sign in</span>
          )}
        </Button>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={() => onOpenRecovery(email.trim())}
            className="font-medium text-[#111439] underline underline-offset-4 hover:text-amber-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 dark:text-slate-200 dark:hover:text-amber-400"
          >
            Recover account access
          </button>
          <Link
            to="/auth?redirect=/vendor"
            className="font-medium text-slate-600 underline underline-offset-4 hover:text-[#111439] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 dark:text-slate-300 dark:hover:text-amber-400"
          >
            Use Google sign-in instead
          </Link>
        </div>
      </form>

      {/* Distinct onboarding callout for new businesses */}
      <div className="mt-7 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.03] sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-bold text-[#111439] dark:text-white">
              New to Kashmir Curators?
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
              Apply in three steps for stays, houseboats, taxis, guides, activities, or dining.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={onStartApplication}
            className="min-h-[44px] shrink-0 rounded-xl border-2 border-[#111439] bg-white px-5 text-sm font-semibold text-[#111439] hover:bg-[#111439] hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-500 dark:border-amber-400/70 dark:bg-transparent dark:text-amber-300 dark:hover:bg-amber-500 dark:hover:text-slate-950"
          >
            <span>Become a partner</span>
            <ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </section>
  );
}
