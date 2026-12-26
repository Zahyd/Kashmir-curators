import { Response } from 'express';
import { AuthRequest } from '../middleware/authMiddleware';
import prisma from '../lib/prisma';
import { withStrictTenantScope } from '../lib/tenant';
import { isRefundEntry } from '../lib/paymentLedger';

export const getFinanceTransactions = async (req: AuthRequest, res: Response) => {
  try {
    const limitRaw = req.query.limit ? parseInt(String(req.query.limit), 10) : 200;
    const offsetRaw = req.query.offset ? parseInt(String(req.query.offset), 10) : 0;
    const take = Math.min(500, Math.max(1, Number.isFinite(limitRaw) ? limitRaw : 200));
    const skip = Math.max(0, Number.isFinite(offsetRaw) ? offsetRaw : 0);
    const bookings = await prisma.booking.findMany({
      where: withStrictTenantScope({}, req.tenantId),
      orderBy: { createdAt: 'desc' },
      take,
      skip,
    });
    res.json(bookings);
  } catch (error) {
    console.error('getFinanceTransactions error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};

export const getFinanceOverview = async (req: AuthRequest, res: Response) => {
  try {
    const [bookings, hotelReservations] = await Promise.all([
      prisma.booking.findMany({
        where: withStrictTenantScope({ status: { notIn: ['cancelled', 'refunded'] } }, req.tenantId),
        select: { id: true, totalAmount: true }
      }),
      prisma.hotelReservation.findMany({
        where: withStrictTenantScope({ status: { notIn: ['Cancelled', 'Rejected'] } }, req.tenantId),
        select: { hotelDues: true, contractRate: true, totalAmount: true }
      })
    ]);

    const totalRevenue = bookings.reduce((sum, b) => sum + (b.totalAmount || 0), 0);
    const refIds = Array.from(new Set(bookings.map((b) => b.id)));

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
    const hotelCost = hotelReservations.reduce(
      (sum, r) => sum + Number(r.hotelDues ?? r.contractRate ?? 0),
      0
    );

    res.json({
      totalRevenue,
      advancePaid,
      balanceDues,
      hotelCost,
      netProfit: Math.round((totalRevenue - hotelCost) * 100) / 100
    });
  } catch (error) {
    console.error('getFinanceOverview error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
};
