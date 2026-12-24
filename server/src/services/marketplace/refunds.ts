import prisma from '../../lib/prisma';
import { linkedBooking, marketplaceReference } from './checkout';

interface ProcessedRefund {
  gateway: 'Razorpay' | 'Stripe';
  refundId: string;
  paymentId: string;
  amountPaise: number;
  currency: string;
}

// Process only a provider's final refund notification. A refund is a debit
// against the original captured amount, which may be just a deposit. It is
// never authority to cancel a guest's stay or initiate another transfer.
export async function recordProviderRefund(refund: ProcessedRefund) {
  const { gateway, refundId, paymentId, amountPaise, currency } = refund;
  const credit = await prisma.transactionLedger.findUnique({ where: { paymentId } });
  if (!credit) return { status: 'missing_capture' } as const;
  const order = await prisma.booking.findUnique({ where: { id: credit.bookingId } });
  if (!order || credit.type !== 'CREDIT' || /^pending/i.test(credit.description ?? '') ||
      (credit.organizationId && credit.organizationId !== order.organizationId)) {
    return { status: 'unlinked' } as const;
  }
  const reference = marketplaceReference(order.details);
  const validAmount = currency?.toUpperCase() === 'INR' && Number.isSafeInteger(amountPaise) && amountPaise > 0;
  const description = `${gateway} refund of ${paymentId}`;
  const debit = {
    bookingId: order.id, organizationId: order.organizationId, amount: amountPaise / 100, type: 'DEBIT',
    paymentId: refundId, orderId: credit.orderId, description,
  };
  const captured = Math.round(credit.amount * 100);

  // Older Razorpay orders have no quote. Bind them to the original credit
  // too, never to a booking ID from arbitrary refund notes.
  if (!reference) {
    if (!validAmount || gateway !== 'Razorpay' || !credit.description?.startsWith('Razorpay ')) {
      return { status: 'unlinked' } as const;
    }
    return prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Booking" WHERE "id" = ${order.id} FOR UPDATE`;
      const existing = await tx.transactionLedger.findUnique({ where: { paymentId: refundId } });
      if (existing) return { status: 'ignored' } as const;
      const prior = await tx.transactionLedger.findMany({
        where: { bookingId: order.id, type: 'DEBIT', description }, select: { amount: true },
      });
      const total = prior.reduce((sum, row) => sum + Math.round(row.amount * 100), amountPaise);
      if (total > captured) return { status: 'unlinked' } as const;
      await tx.transactionLedger.create({ data: debit });
      const booking = await tx.booking.update({
        where: { id: order.id },
        data: total === captured && credit.amount === order.totalAmount ? { status: 'refunded' } : {},
        select: { id: true, userId: true, status: true, itemName: true },
      });
      return { status: 'recorded', booking } as const;
    });
  }

  return prisma.$transaction(async tx => {
    const { inquiryId } = reference;
    // Use the same lock order as cancellation and reception. Different
    // refund IDs for one charge must see each other's committed debits.
    await tx.$queryRaw`SELECT "id" FROM "Inquiry" WHERE "id" = ${inquiryId} FOR UPDATE`;
    const inquiry = await tx.inquiry.findUnique({ where: { id: inquiryId } });
    if (!inquiry || inquiry.sourceCta !== 'TRIP_REQUEST_WIZARD' ||
        inquiry.organizationId !== order.organizationId || inquiry.userId !== order.userId) {
      return { status: 'unlinked' } as const;
    }
    const existing = await tx.transactionLedger.findUnique({ where: { paymentId: refundId } });
    if (existing?.type === 'DEBIT' && existing.bookingId === order.id && existing.description === description &&
        existing.amount === debit.amount && validAmount) return { status: 'ignored' } as const;
    const booking = await linkedBooking(tx, inquiry);
    const organizationId = inquiry.organizationId;
    const total = (booking?.refundedPaise ?? 0) + amountPaise;
    const id = `refund:${gateway}:${refundId}`;
    if (existing || !booking?.paymentVerified || booking.id !== order.id || booking.paymentId !== paymentId ||
        booking.details.paymentMethod !== gateway || !validAmount || total > captured) {
      await tx.leadActivity.upsert({
        where: { id }, update: { id },
        create: {
          id, inquiryId, organizationId, type: 'PAYMENT_REVIEW', performedBy: gateway,
          title: 'Unmatched refund', description: `Check refund ${refundId} against payment ${paymentId}.`,
          metadata: JSON.stringify(refund),
        },
      });
      return { status: 'unlinked' } as const;
    }
    await tx.transactionLedger.create({ data: debit });
    const closed = ['cancelled', 'refunded'].includes(booking.status);
    const full = total === captured;
    const updated = await tx.booking.update({
      where: { id: booking.id, status: booking.status },
      data: {
        ...(closed && full ? { status: 'refunded' } : {}),
        details: JSON.stringify({ ...booking.details, amountRefunded: total / 100, needsReview: !closed }),
      },
      select: { id: true, userId: true, status: true, itemName: true },
    });
    const activity = {
      type: closed ? 'REFUND_RECEIVED' : 'REFUND_REVIEW',
      title: full ? 'Captured payment refunded' : 'Partial refund received',
      description: `${gateway} refunded ₹${amountPaise / 100} on payment ${paymentId}.` +
        (closed ? '' : ' Check the active booking with the traveller and supplier before proceeding.'),
      metadata: JSON.stringify(refund),
    };
    await tx.leadActivity.upsert({
      where: { id }, update: activity, create: { id, inquiryId, organizationId, performedBy: gateway, ...activity },
    });
    return { status: 'recorded', booking: updated } as const;
  });
}
