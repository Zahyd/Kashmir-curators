import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { 
  Smartphone, 
  QrCode, 
  ShieldCheck, 
  MapPin, 
  Calendar, 
  User, 
  Info, 
  ArrowLeft,
  ChevronRight,
  Sparkles,
  ExternalLink,
  CheckCircle2,
  XCircle,
  Loader2
} from 'lucide-react';
import { TransactionCheckoutShell } from '@/components/dds';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { API_BASE_URL, SOCKET_URL, DEFAULT_SOCKET_OPTIONS } from '@/lib/api';
import { Logo } from '@/components/ui/Logo';
import SeoMeta from '@/components/SeoMeta';
import { io } from 'socket.io-client';

interface PaymentData {
  paymentId: string;
  amount: number;
  customerName: string;
  destination: string;
  duration: string;
  description: string;
  razorpayOrderId: string;
  razorpayKeyId: string;
  createdAt: string;
}

interface RazorpayCheckoutResponse {
  razorpay_order_id?: string;
  razorpay_payment_id?: string;
  razorpay_signature?: string;
}

interface RazorpayInstance {
  open: () => void;
}

type WindowWithRazorpay = Window & {
  Razorpay?: new (options: Record<string, unknown>) => RazorpayInstance;
};

export default function PaymentRequest() {
  const { paymentId } = useParams<{ paymentId: string }>();
  const [loading, setLoading] = useState(true);
  const [paymentData, setPaymentData] = useState<PaymentData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isMobile, setIsMobile] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<'pending' | 'success' | 'failed'>('pending');
  const [isProcessing, setIsProcessing] = useState(false);

  // Load Razorpay Script
  useEffect(() => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    document.body.appendChild(script);
    return () => {
      document.body.removeChild(script);
    };
  }, []);

  // Fetch Payment Details
  useEffect(() => {
    setIsMobile(/iPhone|iPad|iPod|Android/i.test(navigator.userAgent));
    
    const fetchPaymentDetails = async () => {
      setLoading(true);
      try {
        const reqToken = new URLSearchParams(window.location.search).get('t') || '';
        const query = reqToken ? `?t=${encodeURIComponent(reqToken)}` : '';
        const response = await fetch(`${API_BASE_URL}/payments/request/${encodeURIComponent(paymentId || '')}${query}`);
        if (!response.ok) {
          const errData = await response.json();
          throw new Error(errData.error || 'Failed to fetch payment details');
        }
        const data = await response.json();
        setPaymentData(data);
      } catch (err: unknown) {
        console.error('[PaymentRequest] Fetch error:', err);
        setError(err instanceof Error ? err.message : 'Payment request not found or expired.');
      } finally {
        setLoading(false);
      }
    };

    if (paymentId) {
      fetchPaymentDetails();
    }
  }, [paymentId]);

  // WebSocket Subscription for Real-time Updates
  useEffect(() => {
    if (!paymentId) return;

    const socket = io(SOCKET_URL, DEFAULT_SOCKET_OPTIONS);
    
    socket.emit('join-payment', paymentId);
    
    socket.on('payment-success', (data) => {
      console.log('[WebSocket] Payment confirmed:', data);
      setPaymentStatus('success');
      setIsProcessing(false);
    });

    socket.on('payment-failed', (data) => {
      console.error('[WebSocket] Payment failed:', data);
      setPaymentStatus('failed');
      setErrorMessage(data.reason || 'Transaction declined by issuer.');
      setIsProcessing(false);
    });

    return () => {
      socket.disconnect();
    };
  }, [paymentId]);

  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleRazorpayPay = () => {
    if (!paymentData) return;
    setIsProcessing(true);
    
    const options = {
      key: paymentData.razorpayKeyId,
      amount: Math.round(paymentData.amount * 100),
      currency: 'INR',
      name: 'Kashmir Curators',
      description: paymentData.description || `Trip reservation payment - Kashmir Curators`,
      order_id: paymentData.razorpayOrderId,
      handler: async function (response: RazorpayCheckoutResponse) {
        try {
          const reqToken = new URLSearchParams(window.location.search).get('t') || '';
          const verifyRes = await fetch(`${API_BASE_URL}/payments/request/${encodeURIComponent(paymentId || '')}/verify`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              razorpay_order_id: response?.razorpay_order_id || paymentData.razorpayOrderId,
              razorpay_payment_id: response?.razorpay_payment_id,
              razorpay_signature: response?.razorpay_signature,
              ...(reqToken ? { token: reqToken } : {}),
            }),
          });
          if (!verifyRes.ok) {
            const errBody = await verifyRes.json().catch(() => ({}));
            setPaymentStatus('failed');
            if (verifyRes.status === 409) {
              setErrorMessage(
                errBody.error ||
                  'Availability or quote status changed while checkout was open. Do not pay again — contact operations with your payment reference so they can confirm or refund.'
              );
            } else {
              setErrorMessage(errBody.error || 'Payment verification failed. Contact operations with your transaction reference.');
            }
            return;
          }
          setPaymentStatus('success');
        } catch {
          setPaymentStatus('failed');
          setErrorMessage('Network error verifying payment signature.');
        } finally {
          setIsProcessing(false);
        }
      },
      prefill: {
        name: paymentData.customerName,
      },
      theme: {
        color: '#D4AF37' // premium gold
      },
      modal: {
        ondismiss: function() {
          console.log('[Razorpay Modal Closed]');
          setIsProcessing(false);
        }
      }
    };

    try {
      const RazorpayConstructor = (window as WindowWithRazorpay).Razorpay;
      if (!RazorpayConstructor) {
        throw new Error('Razorpay checkout library unavailable');
      }
      const rzp = new RazorpayConstructor(options);
      rzp.open();
    } catch (err) {
      console.error('Failed to open Razorpay modal:', err);
      setError('Failed to load Razorpay library. Please reload the page.');
      setIsProcessing(false);
    }
  };

  if (loading) {
    return (
      <TransactionCheckoutShell titleBadge="256-Bit SSL Checkout">
        <div className="min-h-[60vh] flex flex-col items-center justify-center p-6">
          <div className="w-12 h-12 rounded-full border-2 border-[var(--dds-border-subtle)] border-t-[var(--dds-brand-primary)] animate-spin mb-4" />
          <p className="text-xs font-mono uppercase tracking-widest text-[var(--dds-ink-muted)]">
            Establishing Secure Connection…
          </p>
        </div>
      </TransactionCheckoutShell>
    );
  }

  if (error || !paymentData) {
    return (
      <TransactionCheckoutShell titleBadge="Checkout Unavailable">
        <div className="min-h-[60vh] flex items-center justify-center p-6 text-center">
          <Card className="bg-[var(--dds-bg-surface)] border dds-hairline max-w-md p-8 rounded-2xl">
            <CardContent className="space-y-5 pt-4">
              <div className="w-14 h-14 rounded-xl bg-[var(--dds-status-danger-bg)] flex items-center justify-center mx-auto text-[var(--dds-status-danger)]">
                <Info className="w-7 h-7" />
              </div>
              <div className="space-y-2">
                <h1 className="dds-editorial-title text-2xl text-[var(--dds-ink-primary)]">Payment Link Expired</h1>
                <p className="text-sm text-[var(--dds-ink-muted)] leading-relaxed">
                  {error || 'This payment link is invalid, expired, or has already been completed.'}
                </p>
              </div>
              <Link to="/" className="block">
                <Button variant="outline" className="w-full dds-hairline rounded-xl h-11 font-semibold">
                  <ArrowLeft className="w-4 h-4 mr-2" /> Back to Marketplace
                </Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      </TransactionCheckoutShell>
    );
  }

  return (
    <TransactionCheckoutShell titleBadge="256-Bit SSL Checkout" maxWidthClassName="max-w-5xl">
      <SeoMeta
        title={`Secure Checkout — ${BRAND_CONFIG_FALLBACK_NAME}`}
        description={`Secure payment portal for client ${paymentData.customerName}`}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 w-full items-stretch">
        {/* Left Panel: Invoice Details */}
        <div className="lg:col-span-7 flex flex-col justify-between space-y-6">
          <div className="space-y-3">
            <p className="text-[11px] font-mono uppercase tracking-[0.18em] text-[var(--dds-accent-saffron-ink)] font-semibold">
              Verified Expedition Settlement
            </p>
            <h1 className="dds-editorial-title text-3xl sm:text-5xl text-[var(--dds-ink-primary)] leading-tight">
              Secure Booking Checkout
            </h1>
            <p className="text-sm sm:text-base text-[var(--dds-ink-muted)] max-w-md leading-relaxed">
              Verify your travel details below and complete checkout. Your booking updates in real time once payment clears.
            </p>
          </div>

          <Card className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-8 shadow-[var(--dds-shadow-raised)]">
            <div className="space-y-6">
              <div>
                <span className="text-[11px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] block mb-1">
                  Payable Amount
                </span>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-xl font-semibold text-[var(--dds-accent-saffron-ink)]">₹</span>
                  <span className="font-mono text-4xl font-bold text-[var(--dds-ink-primary)] tabular-nums">
                    {paymentData.amount.toLocaleString('en-IN')}
                  </span>
                  <span className="text-xs text-[var(--dds-ink-muted)] font-mono uppercase">INR</span>
                </div>
              </div>

              <div className="border-t dds-hairline pt-5 grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] flex gap-1.5 items-center">
                    <User className="w-3 h-3 text-[var(--dds-accent-saffron-ink)]" /> Guest Name
                  </span>
                  <p className="text-xs font-semibold text-[var(--dds-ink-primary)] truncate">
                    {paymentData.customerName}
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] flex gap-1.5 items-center">
                    <MapPin className="w-3 h-3 text-[var(--dds-accent-saffron-ink)]" /> Destination
                  </span>
                  <p className="text-xs font-semibold text-[var(--dds-ink-primary)] truncate">
                    {paymentData.destination}
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] flex gap-1.5 items-center">
                    <Calendar className="w-3 h-3 text-[var(--dds-accent-saffron-ink)]" /> Duration
                  </span>
                  <p className="text-xs font-semibold text-[var(--dds-ink-primary)] truncate">
                    {paymentData.duration}
                  </p>
                </div>
                <div className="space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)] flex gap-1.5 items-center">
                    <Info className="w-3 h-3 text-[var(--dds-accent-saffron-ink)]" /> Reference
                  </span>
                  <p className="text-xs font-mono font-semibold text-[var(--dds-ink-muted)] truncate">
                    {paymentData.paymentId}
                  </p>
                </div>
              </div>
            </div>
          </Card>
        </div>

        {/* Right Panel: Razorpay Checkout Card */}
        <div className="lg:col-span-5">
          {paymentStatus === 'pending' && (
            <Card className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-8 flex flex-col justify-between items-center h-full shadow-[var(--dds-shadow-raised)]">
              <div className="w-full text-center space-y-1">
                <h2 className="text-base font-semibold text-[var(--dds-ink-primary)]">Instant Payment Checkout</h2>
                <p className="text-[11px] font-mono uppercase tracking-wider text-[var(--dds-ink-muted)]">
                  Secured by Razorpay Gateway
                </p>
              </div>

              <div className="w-full flex-1 flex flex-col items-center justify-center py-8 text-center space-y-5">
                <div className="w-16 h-16 rounded-2xl bg-[var(--dds-brand-primary-soft)] flex items-center justify-center text-[var(--dds-brand-primary)]">
                  <ShieldCheck className="w-8 h-8" />
                </div>

                <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed max-w-xs">
                  Cards, UPI apps (GPay, PhonePe, Paytm), and netbanking supported with real-time signature verification.
                </p>

                <Button
                  onClick={handleRazorpayPay}
                  disabled={isProcessing}
                  className="w-full bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold text-xs sm:text-sm h-12 rounded-xl gap-2"
                >
                  {isProcessing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Initializing Gateway…
                    </>
                  ) : (
                    <>
                      Pay Securely with Razorpay <ExternalLink className="w-4 h-4 text-[#E4B169]" />
                    </>
                  )}
                </Button>
              </div>

              <div className="w-full border-t dds-hairline pt-4 text-center text-[11px] text-[var(--dds-ink-muted)] font-mono">
                PCI-DSS Encrypted Settlement
              </div>
            </Card>
          )}

          {paymentStatus === 'success' && (
            <Card className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-8 flex flex-col justify-between items-center h-full shadow-[var(--dds-shadow-raised)]">
              <Badge className="bg-[var(--dds-status-success-bg)] text-[var(--dds-status-success)] border-none text-[11px] font-semibold">
                Payment Captured
              </Badge>

              <div className="w-full flex-1 flex flex-col items-center justify-center py-6 text-center space-y-5">
                <CheckCircle2 className="w-14 h-14 text-[var(--dds-status-success)]" />
                <div className="space-y-1.5 max-w-xs">
                  <h2 className="dds-editorial-title text-2xl text-[var(--dds-ink-primary)]">Payment Confirmed</h2>
                  <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed">
                    Your settlement of{' '}
                    <strong className="text-[var(--dds-status-success)]">
                      ₹{paymentData.amount.toLocaleString('en-IN')}
                    </strong>{' '}
                    has been verified.
                  </p>
                </div>

                <div className="bg-[var(--dds-bg-subtle)] border dds-hairline rounded-xl p-4 w-full text-left space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-[var(--dds-ink-muted)]">Booking Ref</span>
                    <span className="font-mono font-semibold truncate max-w-[150px]">{paymentData.paymentId}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-[var(--dds-ink-muted)]">Status</span>
                    <span className="text-[var(--dds-status-success)] font-semibold">CONFIRMED</span>
                  </div>
                </div>

                <Link to="/" className="w-full">
                  <Button variant="outline" className="w-full dds-hairline font-semibold h-11 rounded-xl">
                    Return to Marketplace
                  </Button>
                </Link>
              </div>
            </Card>
          )}

          {paymentStatus === 'failed' && (
            <Card className="bg-[var(--dds-bg-surface)] border dds-hairline rounded-2xl p-6 sm:p-8 flex flex-col justify-between items-center h-full shadow-[var(--dds-shadow-raised)]">
              <Badge className="bg-[var(--dds-status-danger-bg)] text-[var(--dds-status-danger)] border-none text-[11px] font-semibold">
                Transaction Declined
              </Badge>

              <div className="w-full flex-1 flex flex-col items-center justify-center py-6 text-center space-y-5">
                <XCircle className="w-14 h-14 text-[var(--dds-status-danger)]" />
                <div className="space-y-1.5 max-w-xs">
                  <h2 className="dds-editorial-title text-2xl text-[var(--dds-ink-primary)]">Payment Declined</h2>
                  <p className="text-xs text-[var(--dds-ink-muted)] leading-relaxed">
                    {errorMessage || 'The payment gateway could not process this transaction. Please verify details and retry.'}
                  </p>
                </div>

                <Button
                  onClick={() => {
                    setPaymentStatus('pending');
                    setErrorMessage(null);
                  }}
                  className="w-full bg-[var(--dds-brand-primary)] hover:bg-[var(--dds-brand-primary-hover)] text-[var(--dds-brand-on-primary)] font-semibold h-11 rounded-xl"
                >
                  Retry Payment
                </Button>
              </div>

              <div className="w-full border-t dds-hairline pt-4 text-center text-[11px] font-mono text-[var(--dds-ink-muted)]">
                Support Ref: {paymentData.paymentId}
              </div>
            </Card>
          )}
        </div>
      </div>
    </TransactionCheckoutShell>
  );
}

const BRAND_CONFIG_FALLBACK_NAME = 'Kashmir Curators';
