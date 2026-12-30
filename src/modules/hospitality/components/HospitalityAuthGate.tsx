import React, { useState } from 'react';
import { Building2, KeyRound, ShieldCheck, AlertCircle, ArrowRight, Loader2, Radio } from 'lucide-react';
import '@/styles/workspace-os.css';
import '@/styles/hospitality-os.css';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { hospitalityApi } from '@/lib/hospitalityApi';
import { setHospitalitySession } from '../utils/hospitalityAuth';
import type { HospitalitySession } from '../types/hospitality';

interface HospitalityAuthGateProps {
  onAuthenticated: (session: HospitalitySession) => void;
  restrictedMessage?: string;
}

export const HospitalityAuthGate: React.FC<HospitalityAuthGateProps> = ({
  onAuthenticated,
  restrictedMessage,
}) => {
  const [accessKey, setAccessKey] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(restrictedMessage || null);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = accessKey.trim().toUpperCase();
    if (!cleaned) {
      setError('Please enter your assigned Portal Access Key (e.g. KC-HOSP-XXXXXX).');
      return;
    }

    setIsLoading(true);
    setError(null);
    try {
      const data = await hospitalityApi.verifyAccess(cleaned, 'HOSPITALITY');
      if (!data?.session || !data?.token) {
        throw new Error('Invalid server verification response.');
      }
      setHospitalitySession(data.session, data.token);
      onAuthenticated(data.session);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to verify Portal Access Key.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="ws-shell hosp-os min-h-[100dvh] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] shadow-[var(--ws-shadow-hover)] overflow-hidden">
        <div className="hosp-hero-band p-6 sm:p-8 relative min-h-[196px]">
          <div className="hosp-gold-rule h-[2px] absolute inset-x-0 bottom-0" aria-hidden="true" />
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="h-11 w-11 rounded-xl bg-[#D4A052]/20 border border-[#D4A052]/45 flex items-center justify-center">
              <Building2 className="h-5 w-5 text-[#F0CF8F]" aria-hidden="true" />
            </div>
            <Badge className="bg-white/10 text-[#F8F9F6] border border-[#D4A052]/40 text-[11px] rounded-full gap-1">
              <ShieldCheck className="h-3 w-3 text-[#F0CF8F]" aria-hidden="true" /> Enterprise RBAC
            </Badge>
          </div>
          <h1 className="ws-display text-xl sm:text-2xl font-semibold tracking-tight text-[#F8F9F6]">
            Hospitality Portal Access
          </h1>
          <p className="text-xs sm:text-sm text-[#F8F9F6]/75 mt-1.5 leading-relaxed">
            Unlock the Kashmir Curators CRS with your assigned Portal Access Key (KC-HOSP-…) or authorized staff credentials.
          </p>
        </div>

        <form onSubmit={handleVerify} className="p-6 sm:p-8 space-y-5">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-[var(--ws-err-ink)]/25 bg-[var(--ws-err-bg)] p-3.5 text-xs sm:text-sm text-[var(--ws-err-ink)]"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2">
            <label
              htmlFor="hospitality-portal-key"
              className="text-[11px] font-semibold uppercase tracking-wider text-[var(--ws-ink-muted)]"
            >
              Portal Access Key
            </label>
            <div className="relative">
              <KeyRound
                className="h-4 w-4 text-[var(--ws-ink-muted)] absolute left-3.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <Input
                id="hospitality-portal-key"
                aria-label="Portal Access Key"
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value.toUpperCase())}
                placeholder="Enter Portal Access Key (e.g. KC-HOSP-...)"
                autoComplete="off"
                className="pl-10 h-11 font-mono text-sm tracking-wider uppercase rounded-xl bg-[var(--ws-bg)] border-[var(--ws-border-strong)]"
                disabled={isLoading}
              />
            </div>
          </div>

          <Button
            type="submit"
            className="w-full h-11 rounded-xl font-semibold gap-2 bg-[var(--ws-pine)] hover:bg-[var(--ws-pine-hover)] text-[var(--ws-on-pine)]"
            disabled={isLoading}
          >
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                Verifying Key…
              </>
            ) : (
              <>
                Unlock Hospitality Desk
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </>
            )}
          </Button>

          <div className="pt-4 border-t border-[var(--ws-border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ws-ink-muted)]">
            <span className="inline-flex items-center gap-1.5">
              <Radio className="h-3.5 w-3.5 text-[var(--ws-ok-ink)]" aria-hidden="true" />
              Live CRS &amp; RBAC
            </span>
            <div className="flex items-center gap-3">
              <a href="/hospitality/landing" className="text-[var(--ws-accent-ink)] hover:underline font-medium">
                Overview
              </a>
              <a href="/auth" className="text-[var(--ws-accent-ink)] hover:underline font-medium">
                Staff Sign-In
              </a>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export default HospitalityAuthGate;
