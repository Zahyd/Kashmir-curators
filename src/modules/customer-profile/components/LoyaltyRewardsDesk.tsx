import React, { useState } from 'react';
import { Award, Check, Copy, Gift, Loader2, ShieldCheck, Wallet } from 'lucide-react';
import { toast } from 'sonner';
import { formatInr, formatShortIstDate } from '../journeyEngine';
import type { ServerRewardItem, TravelerRewardsResponse } from '../types';
import { DashboardSkeletonCards, QueryErrorState } from './QueryStateBanner';

interface LoyaltyRewardsDeskProps {
  data?: TravelerRewardsResponse | null;
  loading: boolean;
  error: string | null;
  isOffline: boolean;
  isUnauthorized: boolean;
  onRetry: () => void;
  claimingId: string | null;
  onClaimReward: (rewardId: string) => Promise<void>;
}

export const LoyaltyRewardsDesk: React.FC<LoyaltyRewardsDeskProps> = ({
  data,
  loading,
  error,
  isOffline,
  isUnauthorized,
  onRetry,
  claimingId,
  onClaimReward,
}) => {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const handleCopy = (code: string) => {
    void navigator.clipboard.writeText(code);
    setCopiedCode(code);
    toast.success('Voucher code copied.');
    setTimeout(() => setCopiedCode(null), 2000);
  };

  if (loading) return <DashboardSkeletonCards count={3} />;
  if (error) {
    return (
      <QueryErrorState
        title="Could not load rewards & wallet"
        message={error}
        isOffline={isOffline}
        isUnauthorized={isUnauthorized}
        onRetry={onRetry}
      />
    );
  }
  if (!data) return null;

  return (
    <div className="space-y-6 text-left">
      <section className="tos-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="tos-display text-2xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
            Rewards & Travel Wallet
          </h2>
          <p className="text-sm mt-0.5" style={{ color: 'var(--tos-ink-muted)' }}>
            Server-verified tier eligibility, issued voucher codes, and wallet balance.
          </p>
        </div>
        <span className="tos-pill tos-pill-gold text-xs px-3.5 py-1.5 self-start sm:self-auto">
          <Award className="w-4 h-4" aria-hidden="true" />
          <span>{data.stats.tier} tier</span>
        </span>
      </section>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="tos-card p-5 space-y-1">
          <span className="text-xs font-medium flex items-center gap-1.5" style={{ color: 'var(--tos-ink-muted)' }}>
            <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Wallet balance</span>
          </span>
          <p className="tos-display tos-num text-3xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
            {formatInr(data.wallet.balance)}
          </p>
        </div>
        <div className="tos-card p-5 space-y-1">
          <span className="text-xs font-medium" style={{ color: 'var(--tos-ink-muted)' }}>
            Reward points
          </span>
          <p className="tos-display tos-num text-3xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
            {data.stats.loyaltyPoints.toLocaleString('en-IN')}
          </p>
        </div>
        <div className="tos-card p-5 space-y-1">
          <span className="text-xs font-medium" style={{ color: 'var(--tos-ink-muted)' }}>
            Verified spend
          </span>
          <p className="tos-display tos-num text-3xl font-semibold" style={{ color: 'var(--tos-ink)' }}>
            {formatInr(data.stats.totalSpendInr)}
          </p>
          <span className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
            {data.stats.activeOrCompletedTrips} confirmed/completed trip(s)
          </span>
        </div>
      </div>

      <section aria-label="Eligible privileges" className="space-y-3">
        <h3 className="tos-display text-lg font-semibold flex items-center gap-2" style={{ color: 'var(--tos-ink)' }}>
          <Gift className="w-4 h-4" style={{ color: 'var(--tos-gold-ink)' }} aria-hidden="true" />
          <span>Member privileges</span>
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {data.rewards.map((reward: ServerRewardItem) => (
            <article key={reward.id} className="tos-card p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <span
                  className={`tos-pill ${
                    reward.claimed ? 'tos-pill-ok' : reward.eligible ? 'tos-pill-gold' : 'tos-pill-neutral'
                  }`}
                >
                  {reward.claimed ? 'Issued' : reward.eligible ? 'Eligible' : reward.requirementLabel}
                </span>
                <h4 className="tos-display text-base font-semibold" style={{ color: 'var(--tos-ink)' }}>
                  {reward.name}
                </h4>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--tos-ink-muted)' }}>
                  {reward.description}
                </p>
                {reward.claimed && reward.code && (
                  <div className="tos-card-soft p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold" style={{ color: 'var(--tos-ink)' }}>
                        {reward.code}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(reward.code!)}
                        className="p-1.5 rounded-lg hover:bg-[var(--tos-surface)]"
                        aria-label={`Copy code for ${reward.name}`}
                      >
                        {copiedCode === reward.code ? (
                          <Check className="w-3.5 h-3.5" style={{ color: 'var(--tos-ok-ink)' }} />
                        ) : (
                          <Copy className="w-3.5 h-3.5" style={{ color: 'var(--tos-ink-soft)' }} />
                        )}
                      </button>
                    </div>
                    {reward.expiresAt && (
                      <p className="text-[11px]" style={{ color: 'var(--tos-ink-muted)' }}>
                        Valid until {formatShortIstDate(reward.expiresAt)}
                      </p>
                    )}
                    {reward.serverIssued && (
                      <p className="text-[11px] inline-flex items-center gap-1" style={{ color: 'var(--tos-ok-ink)' }}>
                        <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                        Server-verified
                      </p>
                    )}
                  </div>
                )}
              </div>

              {!reward.claimed && (
                <button
                  type="button"
                  disabled={!reward.eligible || claimingId === reward.id}
                  onClick={() => void onClaimReward(reward.id)}
                  className="tos-btn-primary text-xs w-full"
                >
                  {claimingId === reward.id ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      <span>Issuing…</span>
                    </>
                  ) : reward.eligible ? (
                    'Claim privilege'
                  ) : (
                    'Not yet eligible'
                  )}
                </button>
              )}
            </article>
          ))}
        </div>
      </section>

      <section aria-label="Wallet ledger" className="tos-card p-5 sm:p-6 space-y-3">
        <h3 className="tos-display text-lg font-semibold" style={{ color: 'var(--tos-ink)' }}>
          Wallet transactions
        </h3>
        {data.wallet.history.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--tos-ink-muted)' }}>
            No wallet transactions recorded yet. Verified credits and refunds appear here automatically.
          </p>
        ) : (
          <ul className="divide-y" style={{ borderColor: 'var(--tos-border)' }}>
            {data.wallet.history.map((tx) => (
              <li key={tx.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium truncate" style={{ color: 'var(--tos-ink)' }}>{tx.description}</p>
                  <p className="text-xs" style={{ color: 'var(--tos-ink-muted)' }}>
                    {formatShortIstDate(tx.createdAt)}
                    {tx.source ? ` · ${tx.source.replace(/_/g, ' ')}` : ''}
                  </p>
                </div>
                <span
                  className="tos-num font-semibold shrink-0"
                  style={{ color: tx.type === 'CREDIT' ? 'var(--tos-ok-ink)' : 'var(--tos-err-ink)' }}
                >
                  {tx.type === 'CREDIT' ? '+' : '-'}{formatInr(Number(tx.amount))}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
