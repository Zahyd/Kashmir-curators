import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Loader2,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import { PublicMarketplaceShell } from '@/components/dds';
import { MarketplaceMobileBottomBar } from '@/components/marketplace/MarketplaceMobileBottomBar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useCart } from '@/contexts/CartContext';
import { ResilientImage } from '@/components/dds/ResilientImage';
import { commerceApi, type CartSummary } from '@/lib/commerceApi';

const INDIAN_STATES = [
  'Jammu and Kashmir',
  'Delhi',
  'Maharashtra',
  'Karnataka',
  'Gujarat',
  'Tamil Nadu',
  'Uttar Pradesh',
  'West Bengal',
  'Rajasthan',
  'Telangana',
  'Kerala',
  'Punjab',
  'Haryana',
  'Himachal Pradesh',
  'Ladakh',
];

function formatInr(amount: number) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

export default function CartPage() {
  const { token } = useAuth();
  const { guestItems, removeGuestItem, updateGuestQty, setCartSummary, isSyncing } = useCart();
  const navigate = useNavigate();

  const [cart, setCart] = useState<CartSummary | null>(null);
  const [loading, setLoading] = useState(Boolean(token));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [couponInput, setCouponInput] = useState('');
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const [billingState, setBillingState] = useState('Jammu and Kashmir');
  const [customerGstin, setCustomerGstin] = useState('');
  const [checkingOut, setCheckingOut] = useState(false);

  const loadCart = useCallback(async (stateOverride?: string) => {
    if (!token) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const data = await commerceApi.getCart(stateOverride || billingState);
      setCart(data);
      setCartSummary(data);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not load your cart.');
    } finally {
      setLoading(false);
    }
  }, [token, billingState, setCartSummary]);

  useEffect(() => {
    if (!isSyncing) {
      void loadCart();
    }
  }, [loadCart, isSyncing]);

  const handleQty = async (itemId: string, nextQty: number) => {
    if (nextQty < 1 || nextQty > 50) return;
    setBusyId(itemId);
    try {
      const updated = await commerceApi.updateCartItem(itemId, { quantity: nextQty });
      setCart(updated);
      setCartSummary(updated);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not update quantity.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (itemId: string) => {
    setBusyId(itemId);
    try {
      const updated = await commerceApi.removeCartItem(itemId);
      setCart(updated);
      setCartSummary(updated);
      toast.success('Removed from trip cart.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not remove item.');
    } finally {
      setBusyId(null);
    }
  };

  const handleApplyCoupon = async () => {
    if (!couponInput.trim()) return;
    setApplyingCoupon(true);
    try {
      const updated = await commerceApi.applyCoupon(couponInput.trim());
      setCart(updated);
      setCartSummary(updated);
      setCouponInput('');
      toast.success(`Coupon ${updated.couponCode} applied.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Coupon could not be applied.');
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleClearCoupon = async () => {
    setApplyingCoupon(true);
    try {
      const updated = await commerceApi.applyCoupon(null);
      setCart(updated);
      setCartSummary(updated);
      toast.info('Coupon removed.');
    } catch {
      // Ignore
    } finally {
      setApplyingCoupon(false);
    }
  };

  const handleCheckout = async () => {
    setCheckingOut(true);
    try {
      const res = await commerceApi.checkoutCart({
        customerState: billingState,
        customerGstin: customerGstin.trim() || undefined,
      });
      setCartSummary(null);
      toast.success('Booking request created with verified GST summary. Complete payment in My Trips.');
      navigate(`/profile?tab=trips&booking=${encodeURIComponent(res.booking.id)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setCheckingOut(false);
    }
  };

  const guestEstimateSubtotal = guestItems.reduce(
    (sum, item) => sum + Number(item.unitPriceInr || 0) * item.quantity,
    0
  );

  return (
    <PublicMarketplaceShell bottomBar={<MarketplaceMobileBottomBar />}>
      <main className="flex-1 container mx-auto max-w-6xl px-4 sm:px-6 pt-24 sm:pt-28 pb-24 space-y-6 text-[var(--dds-ink-primary)]">
        <div className="flex flex-wrap items-end justify-between gap-3 pb-4 border-b dds-hairline">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
              Unified Checkout
            </p>
            <h1 className="dds-os-display text-3xl sm:text-4xl text-[var(--dds-ink-primary)] mt-1">
              Your Kashmir Trip Cart
            </h1>
          </div>
          <Link
            to="/explore"
            className="text-xs font-semibold text-[var(--dds-brand-primary)] underline underline-offset-4"
          >
            Continue exploring
          </Link>
        </div>

        {!token ? (
          guestItems.length === 0 ? (
            <div className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-10 text-center space-y-4">
              <ShoppingBag className="w-10 h-10 mx-auto text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
              <h2 className="text-lg font-semibold text-[var(--dds-ink-primary)]">Your trip cart is empty</h2>
              <p className="text-sm text-[var(--dds-ink-muted)] max-w-md mx-auto">
                Combine verified stays, houseboats, private cabs, and holiday packages into one transparent GST invoice. Sign in anytime to sync and check out.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Button
                  onClick={() => navigate('/explore')}
                  className="rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] h-11 px-6 text-xs font-semibold"
                >
                  Explore Marketplace
                </Button>
                <Button
                  variant="outline"
                  onClick={() => navigate('/auth?mode=login&redirect=/cart')}
                  className="rounded-xl dds-hairline h-11 px-6 text-xs font-semibold"
                >
                  Sign in to access saved cart
                </Button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <div className="lg:col-span-8 space-y-4">
                {guestItems.map((item) => (
                  <article
                    key={item.localId}
                    className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 flex flex-col sm:flex-row gap-4"
                  >
                    <div className="w-full sm:w-36 aspect-[4/3] rounded-xl overflow-hidden bg-[var(--dds-bg-subtle)] shrink-0">
                      <ResilientImage
                        src={item.imageUrl || undefined}
                        alt={item.title}
                        category={item.itemType.toLowerCase()}
                        optimizeWidth={400}
                      />
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <span className="inline-block rounded-full bg-[var(--dds-bg-subtle)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--dds-brand-primary)]">
                            {item.itemType} · Saved on this device
                          </span>
                          <h3 className="text-base font-semibold text-[var(--dds-ink-primary)] mt-1 truncate">
                            {item.title}
                          </h3>
                          {item.location && (
                            <p className="text-xs text-[var(--dds-ink-muted)]">{item.location}</p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => removeGuestItem(item.localId)}
                          aria-label={`Remove ${item.title}`}
                          className="p-2 rounded-lg text-[var(--dds-ink-muted)] hover:text-[var(--dds-status-danger)] hover:bg-[var(--dds-status-danger-bg)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t dds-hairline">
                        <div className="inline-flex items-center gap-2 rounded-xl border dds-hairline px-2 py-1">
                          <button
                            type="button"
                            disabled={item.quantity <= 1}
                            onClick={() => updateGuestQty(item.localId, item.quantity - 1)}
                            aria-label="Decrease quantity"
                            className="p-1 disabled:opacity-30"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-xs font-mono font-semibold w-5 text-center">
                            {item.quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateGuestQty(item.localId, item.quantity + 1)}
                            aria-label="Increase quantity"
                            className="p-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] text-[var(--dds-ink-muted)]">Estimated before GST</p>
                          <p className="text-base font-mono font-bold text-[var(--dds-brand-primary)] tabular-nums">
                            {item.unitPriceInr ? formatInr(item.unitPriceInr * item.quantity) : 'Calculated at sign-in'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
              <aside className="lg:col-span-4 rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 sm:p-6 space-y-4 lg:sticky lg:top-28">
                <h2 className="text-base font-semibold text-[var(--dds-ink-primary)]">Ready to verify &amp; check out</h2>
                <div className="flex justify-between items-baseline text-sm border-t dds-hairline pt-3">
                  <span className="text-[var(--dds-ink-muted)]">Preview subtotal</span>
                  <span className="font-mono font-bold text-[var(--dds-ink-primary)] tabular-nums">
                    {formatInr(guestEstimateSubtotal)}
                  </span>
                </div>
                <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed">
                  Items added on this browser sync automatically when you sign in. Live rates, promo codes, and GST splits are calculated authoritatively on our server.
                </p>
                <Button
                  type="button"
                  onClick={() => navigate('/auth?mode=login&redirect=/cart')}
                  className="w-full h-11 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold gap-2"
                >
                  Sign in to calculate GST &amp; checkout
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Button>
              </aside>
            </div>
          )
        ) : loading || isSyncing ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-4">
              <div className="h-32 rounded-2xl bg-[var(--dds-bg-subtle)] animate-pulse" />
              <div className="h-32 rounded-2xl bg-[var(--dds-bg-subtle)] animate-pulse" />
            </div>
            <div className="lg:col-span-4 h-72 rounded-2xl bg-[var(--dds-bg-subtle)] animate-pulse" />
          </div>
        ) : !cart || cart.items.length === 0 ? (
          <div className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-10 text-center space-y-4">
            <ShoppingBag className="w-10 h-10 mx-auto text-[var(--dds-accent-saffron-ink)]" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-[var(--dds-ink-primary)]">Your trip cart is empty</h2>
            <p className="text-sm text-[var(--dds-ink-muted)] max-w-md mx-auto">
              Add stays, private cabs, experiences, or curated Kashmir packages to review live pricing and apply promo codes.
            </p>
            <Button
              onClick={() => navigate('/packages')}
              className="rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] h-11 px-6 text-xs font-semibold"
            >
              Browse Packages
            </Button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Items */}
            <div className="lg:col-span-8 space-y-4">
              {cart.items.map((item) => (
                <article
                  key={item.id}
                  className="rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-4 sm:p-5 flex flex-col sm:flex-row gap-4 shadow-sm"
                >
                  <div className="w-full sm:w-36 aspect-[4/3] rounded-xl overflow-hidden bg-[var(--dds-bg-subtle)] shrink-0">
                    <ResilientImage
                      src={item.imageUrl || undefined}
                      alt={item.title}
                      category={item.itemType.toLowerCase()}
                      optimizeWidth={400}
                    />
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="inline-block rounded-full bg-[var(--dds-status-success-bg)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--dds-status-success)]">
                          {item.itemType} · SAC {item.sacCode}
                        </span>
                        <h3 className="text-base font-semibold text-[var(--dds-ink-primary)] mt-1 truncate">
                          {item.title}
                        </h3>
                        {item.location && (
                          <p className="text-xs text-[var(--dds-ink-muted)]">{item.location}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={busyId === item.id}
                        onClick={() => void handleRemove(item.id)}
                        aria-label={`Remove ${item.title}`}
                        className="p-2 rounded-lg text-[var(--dds-ink-muted)] hover:text-[var(--dds-status-danger)] hover:bg-[var(--dds-status-danger-bg)]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t dds-hairline">
                      <div className="inline-flex items-center gap-2 rounded-xl border dds-hairline px-2 py-1">
                        <button
                          type="button"
                          disabled={busyId === item.id || item.quantity <= 1}
                          onClick={() => void handleQty(item.id, item.quantity - 1)}
                          aria-label="Decrease quantity"
                          className="p-1 disabled:opacity-30"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="text-xs font-mono font-semibold w-5 text-center">
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={busyId === item.id}
                          onClick={() => void handleQty(item.id, item.quantity + 1)}
                          aria-label="Increase quantity"
                          className="p-1 disabled:opacity-30"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="text-right">
                        <p className="text-[11px] text-[var(--dds-ink-muted)]">
                          {formatInr(item.unitPriceInr)} × {item.quantity}
                          {item.nights > 1 ? ` × ${item.nights} nights` : ''}
                        </p>
                        <p className="text-base font-mono font-bold text-[var(--dds-brand-primary)] tabular-nums">
                          {formatInr(item.lineTotalInr)}
                        </p>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            {/* Summary */}
            <aside className="lg:col-span-4 rounded-2xl border dds-hairline bg-[var(--dds-bg-surface)] p-5 sm:p-6 shadow-sm space-y-5 lg:sticky lg:top-28">
              <h2 className="text-base font-semibold text-[var(--dds-ink-primary)]">Order &amp; GST Summary</h2>

              {/* Coupon Box */}
              <div className="space-y-2">
                <label htmlFor="cart-coupon" className="text-[11px] font-semibold uppercase tracking-wider text-[var(--dds-ink-muted)] inline-flex items-center gap-1">
                  <Tag className="w-3 h-3" /> Promo Code
                </label>
                {cart.couponCode && cart.couponStatus?.valid ? (
                  <div className="flex items-center justify-between rounded-xl bg-[var(--dds-status-success-bg)] px-3 py-2 text-xs text-[var(--dds-status-success)]">
                    <span className="font-mono font-semibold">{cart.couponCode} (-{formatInr(cart.discountInr)})</span>
                    <button type="button" onClick={() => void handleClearCoupon()} aria-label="Remove coupon">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Input
                      id="cart-coupon"
                      value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="Enter coupon code"
                      className="h-9 rounded-xl font-mono text-xs uppercase bg-[var(--dds-bg-canvas)] border dds-hairline"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={applyingCoupon || !couponInput.trim()}
                      onClick={() => void handleApplyCoupon()}
                      className="h-9 rounded-xl text-xs font-semibold shrink-0 dds-hairline"
                    >
                      {applyingCoupon ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Apply'}
                    </Button>
                  </div>
                )}
              </div>

              {/* Billing State & GSTIN */}
              <div className="grid grid-cols-1 gap-3 pt-3 border-t dds-hairline">
                <div className="space-y-1">
                  <label htmlFor="billing-state" className="text-[11px] font-semibold text-[var(--dds-ink-muted)]">
                    Billing State (determines CGST/SGST vs IGST)
                  </label>
                  <select
                    id="billing-state"
                    value={billingState}
                    onChange={(e) => setBillingState(e.target.value)}
                    className="h-9 w-full rounded-xl border dds-hairline bg-[var(--dds-bg-canvas)] px-2.5 text-xs text-[var(--dds-ink-primary)]"
                  >
                    {INDIAN_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label htmlFor="billing-gstin" className="text-[11px] font-semibold text-[var(--dds-ink-muted)]">
                    B2B GSTIN (optional)
                  </label>
                  <Input
                    id="billing-gstin"
                    value={customerGstin}
                    onChange={(e) => setCustomerGstin(e.target.value.toUpperCase())}
                    maxLength={15}
                    placeholder="e.g. 01ABCDE1234F1Z5"
                    className="h-9 rounded-xl font-mono text-xs uppercase bg-[var(--dds-bg-canvas)] border dds-hairline"
                  />
                </div>
              </div>

              {/* Authoritative Tax Breakdown */}
              <div className="space-y-2 text-xs pt-3 border-t dds-hairline">
                <div className="flex justify-between">
                  <span className="text-[var(--dds-ink-muted)]">Subtotal</span>
                  <span className="font-mono tabular-nums">{formatInr(cart.subtotalInr)}</span>
                </div>
                {cart.discountInr > 0 && (
                  <div className="flex justify-between text-[var(--dds-status-success)] font-medium">
                    <span>Promo Discount</span>
                    <span className="font-mono tabular-nums">-{formatInr(cart.discountInr)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[var(--dds-ink-muted)]">Taxable Value</span>
                  <span className="font-mono tabular-nums">{formatInr(cart.tax.taxableInr)}</span>
                </div>
                {cart.tax.isIntraState ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-[var(--dds-ink-muted)]">CGST ({(cart.tax.taxRatePct / 2).toFixed(2)}%)</span>
                      <span className="font-mono tabular-nums">{formatInr(cart.tax.cgstInr)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[var(--dds-ink-muted)]">SGST ({(cart.tax.taxRatePct / 2).toFixed(2)}%)</span>
                      <span className="font-mono tabular-nums">{formatInr(cart.tax.sgstInr)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between">
                    <span className="text-[var(--dds-ink-muted)]">IGST ({cart.tax.taxRatePct.toFixed(2)}%)</span>
                    <span className="font-mono tabular-nums">{formatInr(cart.tax.igstInr)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-3 border-t dds-hairline">
                  <span className="font-semibold text-sm text-[var(--dds-ink-primary)]">Grand Total</span>
                  <span className="font-mono text-xl font-bold text-[var(--dds-brand-primary)] tabular-nums">
                    {formatInr(cart.tax.grandTotalInr)}
                  </span>
                </div>
              </div>

              <Button
                type="button"
                disabled={checkingOut}
                onClick={() => void handleCheckout()}
                className="w-full h-11 rounded-xl bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] text-xs font-semibold gap-2"
              >
                {checkingOut ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                Create Booking Request
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Button>

              <p className="text-[11px] text-[var(--dds-ink-muted)] flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0 text-[var(--dds-status-success)] mt-0.5" />
                <span>Prices, discounts, and GST are verified server-side. Reservations confirm only after verified payment.</span>
              </p>
            </aside>
          </div>
        )}
      </main>
    </PublicMarketplaceShell>
  );
}
