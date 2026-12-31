import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Copy, Globe2, Loader2, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import {
  platformApi,
  type FxRatesResponse,
  type MfaSetupPayload,
  type MfaStatus,
} from '@/lib/platformApi';

export default function CMSSecurityMfa() {
  const [mfa, setMfa] = useState<MfaStatus | null>(null);
  const [setup, setSetup] = useState<MfaSetupPayload | null>(null);
  const [code, setCode] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [fx, setFx] = useState<FxRatesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mfaRes, fxRes] = await Promise.all([
        platformApi.getMfaStatus(),
        platformApi.getFxRates(),
      ]);
      setMfa(mfaRes);
      setFx(fxRes);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to load security status.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleStartSetup = async () => {
    setBusy(true);
    try {
      const payload = await platformApi.setupMfa();
      setSetup(payload);
      toast.info('Scan the QR code in your authenticator app and save recovery codes.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start MFA setup.');
    } finally {
      setBusy(false);
    }
  };

  const handleEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await platformApi.enableMfa(code.trim());
      setSetup(null);
      setCode('');
      toast.success('Two-factor authentication (TOTP) enabled.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Invalid TOTP code.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await platformApi.disableMfa(disableCode.trim());
      setDisableCode('');
      toast.info('Two-factor authentication disabled.');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not disable MFA.');
    } finally {
      setBusy(false);
    }
  };

  const handleRefreshFx = async () => {
    setBusy(true);
    try {
      const next = await platformApi.refreshFxRates();
      setFx(next);
      toast.success('Live INR exchange rates refreshed.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'FX provider unreachable.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-white/60 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading Security &amp; FX Controls…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-white flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-[#E4B169]" />
          Security (MFA/TOTP) &amp; Live FX Controls
        </h2>
        <p className="text-xs text-white/65 mt-1">
          Protect privileged admin/finance actions with RFC 6238 authenticator apps and manage cached INR exchange rates.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* TOTP MFA Card */}
        <Card className="bg-white/[0.03] border-white/10 text-white rounded-2xl">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <CardTitle className="text-base">Two-Factor Authentication (TOTP)</CardTitle>
            <Badge className={mfa?.enabled ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'}>
              {mfa?.enabled ? 'Enabled' : 'Not Enabled'}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            {mfa?.enabled ? (
              <>
                <p className="text-white/75 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  Protected · {mfa.remainingRecoveryCodes} unused recovery code(s) remaining.
                </p>
                <form onSubmit={(e) => void handleDisable(e)} className="flex gap-2 pt-2">
                  <Input
                    required
                    value={disableCode}
                    onChange={(e) => setDisableCode(e.target.value)}
                    placeholder="6-digit TOTP or recovery code"
                    className="bg-white/5 border-white/15 font-mono text-xs"
                  />
                  <Button type="submit" disabled={busy} variant="outline" className="border-rose-400/30 text-rose-300 hover:bg-rose-500/10 gap-1 shrink-0">
                    <ShieldOff className="w-3.5 h-3.5" /> Disable
                  </Button>
                </form>
              </>
            ) : setup ? (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-4 items-center">
                  <img src={setup.qrDataUrl} alt="Authenticator QR code" className="w-40 h-40 rounded-xl bg-[#FAF9F6] p-2 shrink-0" />
                  <div className="space-y-2 min-w-0">
                    <p className="text-white/75">Scan with Google Authenticator, 1Password, or Authy.</p>
                    <div className="flex items-center gap-2">
                      <code className="px-2 py-1 rounded bg-white/10 font-mono text-[11px] break-all">{setup.manualKey}</code>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard.writeText(setup.manualKey);
                          toast.success('Secret key copied');
                        }}
                        aria-label="Copy secret key"
                      >
                        <Copy className="w-3.5 h-3.5 text-white/60 hover:text-white" />
                      </button>
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 space-y-1.5">
                  <p className="font-semibold text-amber-300">Save your one-time recovery codes (shown once)</p>
                  <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                    {setup.recoveryCodes.map((rc) => (
                      <span key={rc} className="bg-black/30 rounded px-2 py-1 text-center">{rc}</span>
                    ))}
                  </div>
                </div>
                <form onSubmit={(e) => void handleEnable(e)} className="flex gap-2">
                  <Input
                    required
                    maxLength={6}
                    value={code}
                    onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="Enter 6-digit code"
                    className="bg-white/5 border-white/15 font-mono text-sm tracking-widest"
                  />
                  <Button type="submit" disabled={busy || code.length !== 6} className="bg-[#C68B3C] text-[#101714] font-semibold shrink-0">
                    Verify &amp; Enable
                  </Button>
                </form>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-white/70">
                  {mfa?.requiredForRole
                    ? 'Recommended for your privileged role (admin, director, or finance) before payouts or banking edits.'
                    : 'Add an extra security layer using any RFC 6238 authenticator app.'}
                </p>
                <Button onClick={() => void handleStartSetup()} disabled={busy} className="bg-[#C68B3C] text-[#101714] font-semibold text-xs">
                  Setup Authenticator App
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Live Multi-Currency FX Card */}
        <Card className="bg-white/[0.03] border-white/10 text-white rounded-2xl">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Globe2 className="w-4 h-4 text-[#E4B169]" /> Multi-Currency FX Cache (Base INR)
            </CardTitle>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => void handleRefreshFx()} className="h-8 border-white/15 bg-transparent text-white text-xs gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </Button>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {fx?.available ? (
              <div className="space-y-2">
                {Object.values(fx.rates).map((r) => (
                  <div key={r.currency} className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2">
                    <div>
                      <span className="font-mono font-bold text-[#E4B169]">1 INR → {r.currency}</span>
                      <span className="ml-2 text-white/50 text-[10px]">{r.source}</span>
                    </div>
                    <span className="font-mono tabular-nums">{r.rateFromInr.toFixed(6)}</span>
                  </div>
                ))}
                {fx.updatedAt && (
                  <p className="text-[11px] text-white/50 pt-1">
                    Last updated: {new Date(fx.updatedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST
                  </p>
                )}
              </div>
            ) : (
              <p className="text-white/60">
                No cached FX rates stored yet. Click <strong>Refresh</strong> to pull live INR exchange rates from the upstream FX provider.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
