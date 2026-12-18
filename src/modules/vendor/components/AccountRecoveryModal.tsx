import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, PhoneCall } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { API_BASE_URL } from '@/lib/api';

interface AccountRecoveryModalProps {
  open: boolean;
  initialEmail?: string;
  onOpenChange: (open: boolean) => void;
  onRecovered: (email: string) => void;
}

export function AccountRecoveryModal({
  open,
  initialEmail = '',
  onOpenChange,
  onRecovered,
}: AccountRecoveryModalProps) {
  const [step, setStep] = useState<'request' | 'verify' | 'done'>('request');
  const [email, setEmail] = useState(initialEmail);
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setEmail(initialEmail || '');
      setErrorMessage(null);
      setStep((prev) => {
        if (prev === 'done') {
          setStatusMessage(null);
          return 'request';
        }
        return prev;
      });
    }
  }, [open, initialEmail]);

  const handleRequestCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMessage('Enter a valid email address.');
      return;
    }

    setErrorMessage(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(data.error || 'Unable to start recovery right now.');
        return;
      }
      setEmail(cleanEmail);
      setStatusMessage(
        data.message ||
          'If an account matches this email, we have sent a 6-digit recovery code.'
      );
      setStep('verify');
    } catch {
      setErrorMessage('Network error while contacting recovery service.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanCode = code.trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      setErrorMessage('Enter the 6-digit code sent to your email.');
      return;
    }
    if (!newPassword || newPassword.length < 6) {
      setErrorMessage('Choose a new password of at least 6 characters.');
      return;
    }

    setErrorMessage(null);
    setIsLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          code: cleanCode,
          newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMessage(data.error || 'Could not reset password. Check your code and try again.');
        return;
      }
      setStatusMessage(data.message || 'Your password has been updated.');
      setCode('');
      setNewPassword('');
      setStep('done');
    } catch {
      setErrorMessage('Network error while resetting password.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-2xl border border-slate-200 bg-white p-6 text-[#111439] shadow-2xl dark:border-white/10 dark:bg-[#0c1218] dark:text-white">
        <DialogHeader className="text-left">
          <DialogTitle className="font-display text-xl font-bold text-[var(--dds-ink-primary)]">
            Recover Partner Hub access
          </DialogTitle>
          <DialogDescription className="text-sm text-slate-600 dark:text-slate-300">
            {step === 'request' &&
              'Enter your partner email address to receive a 6-digit password reset code.'}
            {step === 'verify' &&
              'Enter the 6-digit code from your email and choose a new password.'}
            {step === 'done' &&
              'Password updated. You can now sign in to your Partner Hub account.'}
          </DialogDescription>
        </DialogHeader>

        {errorMessage && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700 dark:text-rose-400" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {statusMessage && step !== 'request' && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        {step === 'request' && (
          <form onSubmit={handleRequestCode} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="recovery-email" className="block text-sm font-semibold text-[#111439] dark:text-slate-200">
                Email address
              </label>
              <Input
                id="recovery-email"
                type="email"
                autoComplete="email"
                required
                placeholder="name@yourbusiness.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                className="min-h-[44px] rounded-xl border-slate-300 bg-white px-3.5 text-base text-[#111439] placeholder:text-slate-400 focus-visible:border-amber-500 focus-visible:ring-amber-500 dark:border-white/15 dark:bg-[#080c11] dark:text-white dark:placeholder:text-slate-500 sm:text-sm"
              />
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="min-h-[44px] flex-1 rounded-xl border-slate-300 bg-white text-[#111439] hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:hover:bg-white/[0.08]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isLoading}
                className="min-h-[44px] flex-1 rounded-xl bg-amber-500 font-bold text-slate-950 hover:bg-amber-400"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Sending code...</span>
                  </>
                ) : (
                  <span>Send recovery code</span>
                )}
              </Button>
            </div>
          </form>
        )}

        {step === 'verify' && (
          <form onSubmit={handleResetPassword} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="recovery-code" className="block text-sm font-semibold text-[#111439] dark:text-slate-200">
                6-digit recovery code
              </label>
              <Input
                id="recovery-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                placeholder="123456"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value.replace(/\D/g, '').slice(0, 6));
                  if (errorMessage) setErrorMessage(null);
                }}
                className="min-h-[44px] rounded-xl border-slate-300 bg-white px-3.5 font-mono text-base tracking-[0.25em] text-[#111439] placeholder:tracking-normal placeholder:text-slate-400 focus-visible:border-amber-500 focus-visible:ring-amber-500 dark:border-white/15 dark:bg-[#080c11] dark:text-white dark:placeholder:text-slate-500 sm:text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="recovery-new-password"
                className="block text-sm font-semibold text-[#111439] dark:text-slate-200"
              >
                New password
              </label>
              <div className="relative">
                <Input
                  id="recovery-new-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={6}
                  placeholder="At least 6 characters"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  className="min-h-[44px] rounded-xl border-slate-300 bg-white pr-12 pl-3.5 text-base text-[#111439] placeholder:text-slate-400 focus-visible:border-amber-500 focus-visible:ring-amber-500 dark:border-white/15 dark:bg-[#080c11] dark:text-white dark:placeholder:text-slate-500 sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                  className="absolute top-1/2 right-1 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 hover:text-[#111439] dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setErrorMessage(null);
                  setStep('request');
                }}
                className="min-h-[44px] flex-1 rounded-xl border-slate-300 bg-white text-[#111439] hover:bg-slate-100 dark:border-white/15 dark:bg-white/[0.04] dark:text-white dark:hover:bg-white/[0.08]"
              >
                Request new code
              </Button>
              <Button
                type="submit"
                disabled={isLoading}
                className="min-h-[44px] flex-1 rounded-xl bg-amber-500 font-bold text-slate-950 hover:bg-amber-400"
              >
                {isLoading ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Updating...</span>
                  </>
                ) : (
                  <span>Update password</span>
                )}
              </Button>
            </div>
          </form>
        )}

        {step === 'done' && (
          <div className="pt-2">
            <Button
              type="button"
              onClick={() => {
                onRecovered(email);
                onOpenChange(false);
              }}
              className="min-h-[44px] w-full rounded-xl bg-amber-500 font-bold text-slate-950 hover:bg-amber-400"
            >
              Return to Sign in
            </Button>
          </div>
        )}

        <div className="border-t border-slate-200 pt-3 text-xs text-slate-600 dark:border-white/10 dark:text-slate-300">
          <p className="flex items-center gap-1.5">
            <PhoneCall className="h-3.5 w-3.5 shrink-0 text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
            <span>
              Signed up with Google or locked out? Use{' '}
              <Link to="/auth?redirect=/vendor" className="font-semibold text-[#111439] underline dark:text-amber-300">
                Google Sign-in
              </Link>{' '}
              or call{' '}
              <a href="tel:+919103798448" className="font-semibold text-[#111439] underline dark:text-amber-300">
                +91 91037 98448
              </a>
              .
            </span>
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
