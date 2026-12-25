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
      className="pt-vendor-card p-6 sm:p-8 lg:p-9"
    >
      <div className="mb-6 border-b border-[var(--pt-border)] pb-5">
        <p className="pt-eyebrow">Partner Access</p>
        <h1
          id="partner-signin-heading"
          className="mt-2 font-display text-3xl font-medium tracking-tight text-[var(--pt-ink)] sm:text-[34px]"
        >
          Sign in to{' '}
          <em className="font-normal text-[var(--pt-pine-ink)]" style={{ fontFamily: 'var(--kc-serif)' }}>
            Partner Hub
          </em>
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-[var(--pt-ink-muted)]">
          Access your partner console, manage listings, or check the status of your application.
        </p>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-2xl border border-[var(--pt-danger-ink)]/30 bg-[var(--pt-danger-bg)] px-4 py-3 text-sm text-[var(--pt-danger-ink)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="partner-signin-email"
            className="block text-sm font-semibold text-[var(--pt-ink)]"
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
            className="min-h-[46px] rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-bg)] px-3.5 text-base text-[var(--pt-ink)] placeholder:text-[var(--pt-ink-muted)]/70 focus-visible:border-[var(--pt-pine-ink)] focus-visible:ring-2 focus-visible:ring-[var(--pt-pine-ink)] sm:text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="partner-signin-password"
              className="block text-sm font-semibold text-[var(--pt-ink)]"
            >
              Password
            </label>
            <button
              type="button"
              onClick={() => onOpenRecovery(email.trim())}
              className="inline-flex min-h-[36px] items-center rounded-md px-1 text-sm font-semibold text-[var(--pt-accent)] underline underline-offset-4 transition-colors hover:text-[var(--pt-pine-ink)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pt-pine-ink)]"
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
              className="min-h-[46px] rounded-xl border-[var(--pt-border-strong)] bg-[var(--pt-bg)] pr-12 pl-3.5 text-base text-[var(--pt-ink)] placeholder:text-[var(--pt-ink-muted)]/70 focus-visible:border-[var(--pt-pine-ink)] focus-visible:ring-2 focus-visible:ring-[var(--pt-pine-ink)] sm:text-sm"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute top-1/2 right-1 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[var(--pt-ink-muted)] transition-colors hover:bg-[var(--pt-surface-soft)] hover:text-[var(--pt-ink)] focus-visible:outline-2 focus-visible:outline-[var(--pt-pine-ink)]"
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
          className="pt-btn-primary mt-2 min-h-[48px] w-full rounded-full"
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

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-[var(--pt-ink-muted)]">
          <button
            type="button"
            onClick={() => onOpenRecovery(email.trim())}
            className="font-medium text-[var(--pt-ink-soft)] underline underline-offset-4 hover:text-[var(--pt-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pt-pine-ink)]"
          >
            Recover account access
          </button>
          <Link
            to="/auth?redirect=/vendor"
            className="font-medium text-[var(--pt-ink-soft)] underline underline-offset-4 hover:text-[var(--pt-accent)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--pt-pine-ink)]"
          >
            Use Google sign-in instead
          </Link>
        </div>
      </form>

      <div className="mt-7 rounded-2xl border border-[var(--pt-border)] bg-[var(--pt-surface-soft)] p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--pt-ink)]">
              New to Kashmir Curators?
            </h2>
            <p className="mt-1 text-sm text-[var(--pt-ink-muted)]">
              Apply in three steps for stays, houseboats, taxis, guides, activities, or dining.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            onClick={onStartApplication}
            className="pt-btn-secondary min-h-[44px] shrink-0 rounded-full px-5"
          >
            <span>Become a partner</span>
            <ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" />
          </Button>
        </div>
      </div>
    </section>
  );
}
