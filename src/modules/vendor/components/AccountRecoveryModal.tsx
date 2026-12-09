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
      <DialogContent className="max-w-md rounded-2xl border border-[#E4DDD0] bg-[#FAF7F2] p-6 text-[#1A2420] shadow-xl">
        <DialogHeader className="text-left">
          <DialogTitle className="font-display text-xl font-bold text-[#14362B]">
            Recover Partner Hub access
          </DialogTitle>
          <DialogDescription className="text-sm text-[#4B5952]">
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
            className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {statusMessage && step !== 'request' && (
          <div
            role="status"
            className="flex items-start gap-2 rounded-xl border border-[#14362B]/25 bg-white px-3.5 py-2.5 text-sm text-[#1A2420]"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#14362B]" aria-hidden="true" />
            <span>{statusMessage}</span>
          </div>
        )}

        {step === 'request' && (
          <form onSubmit={handleRequestCode} noValidate className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="recovery-email" className="block text-sm font-semibold text-[#1A2420]">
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
                className="min-h-[44px] rounded-xl border-[#D6CEBF] bg-white px-3.5 text-base text-[#1A2420] placeholder:text-[#6E7B73] focus-visible:ring-[#14362B] sm:text-sm"
              />
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="min-h-[44px] flex-1 rounded-xl border-[#C7BEB0] bg-white text-[#1A2420] hover:bg-[#F3EDE2]"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={isLoading}
                className="min-h-[44px] flex-1 rounded-xl bg-[#14362B] font-semibold text-white hover:bg-[#0F2920]"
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
              <label htmlFor="recovery-code" className="block text-sm font-semibold text-[#1A2420]">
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
                className="min-h-[44px] rounded-xl border-[#D6CEBF] bg-white px-3.5 font-mono text-base tracking-[0.25em] text-[#1A2420] placeholder:tracking-normal placeholder:text-[#6E7B73] focus-visible:ring-[#14362B] sm:text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="recovery-new-password"
                className="block text-sm font-semibold text-[#1A2420]"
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
                  className="min-h-[44px] rounded-xl border-[#D6CEBF] bg-white pr-12 pl-3.5 text-base text-[#1A2420] placeholder:text-[#6E7B73] focus-visible:ring-[#14362B] sm:text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide new password' : 'Show new password'}
                  className="absolute top-1/2 right-1 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-lg text-[#4B5952] hover:bg-[#F3EDE2] hover:text-[#14362B]"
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
                className="min-h-[44px] flex-1 rounded-xl border-[#C7BEB0] bg-white text-[#1A2420] hover:bg-[#F3EDE2]"
              >
                Request new code
              </Button>
              <Button
                type="submit"
                disabled={isLoading}
                className="min-h-[44px] flex-1 rounded-xl bg-[#14362B] font-semibold text-white hover:bg-[#0F2920]"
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
              className="min-h-[44px] w-full rounded-xl bg-[#14362B] font-semibold text-white hover:bg-[#0F2920]"
            >
              Return to Sign in
            </Button>
          </div>
        )}

        <div className="border-t border-[#E4DDD0] pt-3 text-xs text-[#4B5952]">
          <p className="flex items-center gap-1.5">
            <PhoneCall className="h-3.5 w-3.5 shrink-0 text-[#9A5B0B]" aria-hidden="true" />
            <span>
              Signed up with Google or locked out? Use{' '}
              <Link to="/auth?redirect=/vendor" className="font-semibold text-[#14362B] underline">
                Google Sign-in
              </Link>{' '}
              or call{' '}
              <a href="tel:+919103798448" className="font-semibold text-[#14362B] underline">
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
