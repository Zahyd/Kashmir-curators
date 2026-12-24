import { Response } from 'express';
import { AuthRequest } from '../middleware/authMiddleware';
import prisma from '../lib/prisma';
import { withStrictTenantScope } from '../lib/tenant';
import { isRefundEntry } from '../lib/paymentLedger';

export const getFinanceTransactions = async (req: AuthRequest, res: Response) => {
  try {
    const bookings = await prisma.booking.findMany({
      where: withStrictTenantScope({}, req.tenantId),
      orderBy: { createdAt: 'desc' }
    });
    res.json(bookings);
  } catch (error) {
    console.error('getFinanceTransactions error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const getFinanceOverview = async (req: AuthRequest, res: Response) => {
  try {
    const [bookings, inquiries, hotelReservations] = await Promise.all([
      prisma.booking.findMany({
        where: withStrictTenantScope({ status: { notIn: ['cancelled', 'refunded'] } }, req.tenantId),
        select: { id: true, totalAmount: true }
      }),
      prisma.inquiry.findMany({
        where: withStrictTenantScope({ leadStage: { notIn: ['CANCELLED', 'LOST'] } }, req.tenantId),
        select: { id: true }
      }),
      prisma.hotelReservation.findMany({
        where: withStrictTenantScope({ status: { notIn: ['Cancelled', 'Rejected'] } }, req.tenantId),
        select: { totalAmount: true }
      })
    ]);

    const totalRevenue = bookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0);
    const refIds = Array.from(new Set([
      ...bookings.map((b) => b.id),
      ...inquiries.map((i: any) => i.id)
    ]));

    const entries = refIds.length > 0
      ? await prisma.transactionLedger.findMany({
          where: { bookingId: { in: refIds } },
          select: { type: true, amount: true, description: true }
        })
      : [];

    const advancePaid = entries.reduce((sum, entry) => {
      const paise = Math.round(entry.amount * 100);
      if (isRefundEntry(entry)) return sum - paise;
      return entry.type === 'CREDIT' && !/^pending/i.test(entry.description || '') ? sum + paise : sum;
    }, 0) / 100;
    const balanceDues = Math.max(0, Math.round((totalRevenue - advancePaid) * 100) / 100);
    const hotelCost = hotelReservations.reduce((sum, r) => sum + (r.totalAmount || 0), 0);

    res.json({
      totalRevenue,
      advancePaid,
      balanceDues,
      hotelCost,
      netProfit: totalRevenue - hotelCost
    });
  } catch (error) {
    console.error('getFinanceOverview error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
