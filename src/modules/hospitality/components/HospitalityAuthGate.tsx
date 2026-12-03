import React, { useState } from 'react';
import { Building2, KeyRound, ShieldCheck, AlertCircle, ArrowRight, Loader2, Sparkles } from 'lucide-react';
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
    } catch (err: any) {
      setError(err?.message || 'Unable to verify Portal Access Key.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4 sm:p-6">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card shadow-xl overflow-hidden">
        <div className="p-6 sm:p-8 border-b border-border bg-gradient-to-br from-emerald-950/90 via-slate-900 to-slate-950 text-white">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="h-11 w-11 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center">
              <Building2 className="h-6 w-6 text-emerald-300" />
            </div>
            <Badge className="bg-emerald-500/20 text-emerald-200 border border-emerald-400/30 text-[11px]">
              <ShieldCheck className="h-3 w-3 mr-1" /> Enterprise RBAC Gate
            </Badge>
          </div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
            Hospitality Portal Access
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-1.5 leading-relaxed">
            Sign in with your Hospitality Portal Access Key (KC-HOSP-...) or authorized internal team credentials to access live hotel inventory &amp; reservations.
          </p>
        </div>

        <form onSubmit={handleVerify} className="p-6 sm:p-8 space-y-5">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 p-3.5 text-xs sm:text-sm text-destructive"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-2">
            <label htmlFor="hospitality-portal-key" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Portal Access Key
            </label>
            <div className="relative">
              <KeyRound className="h-4 w-4 text-muted-foreground absolute left-3.5 top-1/2 -translate-y-1/2" />
              <Input
                id="hospitality-portal-key"
                aria-label="Portal Access Key"
                value={accessKey}
                onChange={(e) => setAccessKey(e.target.value.toUpperCase())}
                placeholder="Enter Portal Access Key (e.g. KC-HOSP-...)"
                autoComplete="off"
                className="pl-10 h-11 font-mono text-sm tracking-wider uppercase"
                disabled={isLoading}
              />
            </div>
          </div>

          <Button type="submit" className="w-full h-11 font-semibold gap-2" disabled={isLoading}>
            {isLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Verifying Key...
              </>
            ) : (
              <>
                Unlock Hospitality Desk
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </Button>

          <div className="pt-3 border-t border-border flex items-center justify-between text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
              Live Socket.IO + PostgreSQL
            </span>
            <a href="/hospitality/landing" className="text-primary hover:underline font-medium">
              Hospitality Overview
            </a>
            <a href="/auth" className="text-primary hover:underline font-medium">
              Staff Team Sign-In
            </a>
          </div>
        </form>
      </div>
    </div>
  );
};

export default HospitalityAuthGate;
