import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';
import SeoMeta from '@/components/SeoMeta';
import { API_BASE_URL } from '@/lib/api';
import { BRAND_CONFIG } from '@/config/brand';
import '@/styles/workspace-os.css';

interface VerificationResult {
  verified: boolean;
  agentCode?: string;
  companyName?: string;
  city?: string;
  logo?: string | null;
  status?: string;
  planTier?: string;
  verifiedSince?: string;
  error?: string;
}

export default function PartnerVerifyPage() {
  const { agentCode = '' } = useParams<{ agentCode: string }>();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<VerificationResult | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`${API_BASE_URL}/agents/verify/${encodeURIComponent(agentCode)}`)
      .then(async (res) => {
        const json = (await res.json().catch(() => ({}))) as VerificationResult;
        if (!active) return;
        setData(res.ok ? json : { verified: false, error: json.error || 'Partner code could not be verified.' });
      })
      .catch(() => {
        if (active) setData({ verified: false, error: 'Unable to reach verification service.' });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [agentCode]);

  const base = BRAND_CONFIG.domainUrl.replace(/\/$/, '');

  return (
    <div className="ws-shell min-h-[100dvh] flex flex-col">
      <SeoMeta
        title={`Partner Verification — ${agentCode.toUpperCase()} | Kashmir Curators`}
        description="Verify an authorized Kashmir Curators B2B travel partner."
        canonical={`${base}/verify/${encodeURIComponent(agentCode)}`}
      />
      <header className="h-16 px-4 sm:px-8 border-b flex items-center" style={{ borderColor: 'var(--ws-border)', backgroundColor: 'var(--ws-surface)' }}>
        <div className="max-w-3xl w-full mx-auto flex items-center justify-between">
          <Link to="/" className="ws-display text-lg font-semibold" style={{ color: 'var(--ws-ink)' }}>
            Kashmir Curators
          </Link>
          <Link to="/" className="ws-btn-secondary text-xs min-h-[40px] px-3.5">
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Marketplace</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="ws-card w-full max-w-lg p-6 sm:p-9 space-y-5 text-center">
          {loading ? (
            <div className="py-10 flex flex-col items-center gap-3">
              <Loader2 className="w-7 h-7 animate-spin" style={{ color: 'var(--ws-accent-ink)' }} aria-hidden="true" />
              <p className="text-sm" style={{ color: 'var(--ws-ink-muted)' }}>
                Checking partner registry…
              </p>
            </div>
          ) : data?.verified ? (
            <>
              <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center" style={{ backgroundColor: 'var(--ws-ok-bg)', color: 'var(--ws-ok-ink)' }}>
                <ShieldCheck className="w-7 h-7" aria-hidden="true" />
              </div>
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-full" style={{ backgroundColor: 'var(--ws-ok-bg)', color: 'var(--ws-ok-ink)' }}>
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Verified Partner
                </span>
                <h1 className="ws-display text-2xl sm:text-3xl font-semibold pt-2" style={{ color: 'var(--ws-ink)' }}>
                  {data.companyName}
                </h1>
                <p className="text-sm" style={{ color: 'var(--ws-ink-muted)' }}>
                  {data.city}
                </p>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-left p-4 rounded-2xl border" style={{ backgroundColor: 'var(--ws-surface-soft)', borderColor: 'var(--ws-border)' }}>
                <div>
                  <dt className="text-xs" style={{ color: 'var(--ws-ink-muted)' }}>Partner code</dt>
                  <dd className="font-mono text-sm font-semibold mt-0.5">{data.agentCode}</dd>
                </div>
                <div>
                  <dt className="text-xs" style={{ color: 'var(--ws-ink-muted)' }}>Tier</dt>
                  <dd className="text-sm font-semibold mt-0.5">{String(data.planTier || 'STARTER').replace(/_/g, ' ')}</dd>
                </div>
              </dl>
              <Link to="/" className="ws-btn-primary w-full">
                Explore Kashmir Curators
              </Link>
            </>
          ) : (
            <>
              <div className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center" style={{ backgroundColor: 'var(--ws-err-bg)', color: 'var(--ws-err-ink)' }}>
                <AlertCircle className="w-7 h-7" aria-hidden="true" />
              </div>
              <h1 className="ws-display text-2xl font-semibold" style={{ color: 'var(--ws-ink)' }}>
                Verification not found
              </h1>
              <p className="text-sm" style={{ color: 'var(--ws-ink-muted)' }}>
                {data?.error || 'This partner code is not currently approved in our registry.'}
              </p>
              <Link to="/" className="ws-btn-secondary w-full">
                Return to marketplace
              </Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
