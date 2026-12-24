// Failed attempts also use DEBIT. Only provider-confirmed refunds reduce
// collections; the payment ID in the description identifies the original credit.
export function isRefundEntry(entry: { type: string; description?: string | null }) {
  return entry.type === 'DEBIT' && /^(Razorpay|Stripe) refund of \S+$/.test(entry.description ?? '');
}
