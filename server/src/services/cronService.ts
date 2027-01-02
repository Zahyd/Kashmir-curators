import cron from 'node-cron';
import prisma, { getCronLockDb } from '../lib/prisma';
import { initialConfirmationKey, markDeliveryUnknown, notificationService, reservationEmailContext } from './notificationService';
import { flagDispatchFailure } from './bookingAutomationService';
import { WhatsAppWorkflowEngine } from './whatsappService';
import { realtimeBus } from '../lib/realtimeBus';
import { expireStaleRateHolds } from '../lib/inventoryExchange';
import { expireDeskHolds } from '../lib/inventoryCommitments';
import { isMarketplaceStay, verifiedStayForEmail } from './marketplace/checkout';
import { runPostTripReviewInviteSweep } from './reviewInviteWorker';

class CronService {
  /**
   * Executes a scheduled job only after acquiring a distributed PostgreSQL advisory lock
   * so multi-instance deployments do not fire duplicate dispatches or purges.
   */
  public async runWithAdvisoryLock(jobName: string, fn: () => Promise<void>): Promise<boolean> {
    const lockKey = `kc-cron:${jobName}`;
    // Transaction pooling can route independent statements to different
    // sessions. PostgreSQL releases this lock on both commit and rollback.
    // If the database is unreachable, let the scheduler log the failure.
    return getCronLockDb().$transaction(async tx => {
      const [row] = await tx.$queryRaw<Array<{ locked: boolean }>>`
        SELECT pg_try_advisory_xact_lock(hashtext(${lockKey})) AS locked
      `;
      if (row?.locked !== true) {
        console.log(`[Cron Service] Skipping '${jobName}': advisory lock unavailable.`);
        return false;
      }
      await fn();
      return true;
    }, { timeout: 15 * 60_000 });
  }

  public async runSweep(
    job: 'all' | 'holds' | 'reminders' | 'hotel-reminders' | 'review-invites' | 'sessions'
  ): Promise<Record<string, boolean>> {
    const tasks: Array<[string, () => Promise<void>]> = [];
    if (job === 'all' || job === 'holds') {
      tasks.push([
        'expire-rate-holds',
        async () => {
          await expireStaleRateHolds();
          await expireDeskHolds();
        },
      ]);
    }
    if (job === 'all' || job === 'reminders') {
      tasks.push(['overdue-reminder-scan', () => this.runOverdueReminderScan()]);
    }
    if (job === 'all' || job === 'hotel-reminders') {
      tasks.push(['hotel-response-reminders', () => this.runHotelResponseReminders()]);
    }
    if (job === 'all' || job === 'review-invites') {
      tasks.push([
        'post-trip-review-invites',
        async () => {
          await runPostTripReviewInviteSweep();
        },
      ]);
    }
    if (job === 'all' || job === 'sessions') {
      tasks.push(['reconcile-stale-sessions', () => this.reconcileStaleSessions()]);
    }
    const results: Record<string, boolean> = {};
    for (const [name, fn] of tasks) {
      results[name] = await this.runWithAdvisoryLock(name, fn);
    }
    return results;
  }

  /**
   * Initializes all background worker tasks.
   */
  public initialize() {
    console.log('[Cron Service] Starting automated background workers...');
    
    // 1. Follow-up Alert Job (Runs daily at 10:00 AM)
    // Sends Email and WhatsApp alerts to inquiries stuck in "Pending" for 30 days.
    cron.schedule('0 10 * * *', async () => {
      console.log('[Cron Service] Executing 30-Day Follow-Up Alert Job...');
      try {
        await this.runWithAdvisoryLock('follow-up-alerts', () => this.runFollowUpAlerts());
      } catch (error) {
        console.error('[Cron Service] Follow-Up Job Failed:', error);
      }
    });

    // 2. Hourly Overdue Reminder Scanner
    cron.schedule('0 * * * *', async () => {
      try {
        await this.runWithAdvisoryLock('overdue-reminder-scan', () => this.runOverdueReminderScan());
      } catch (error) {
        console.error('[Cron Service] Overdue Reminder Scan Failed:', error);
      }
    });

    // 3. Quotation Expiry Alert Job (Runs daily at 09:00 AM)
    cron.schedule('0 9 * * *', async () => {
      try {
        await this.runWithAdvisoryLock('quotation-expiry-alerts', () => this.runQuotationExpiryAlerts());
      } catch (error) {
        console.error('[Cron Service] Quotation Expiry Job Failed:', error);
      }
    });

    // 4. Data Retention Purge Job (Runs daily at Midnight)
    cron.schedule('0 0 * * *', async () => {
      console.log('[Cron Service] Executing 35-Day Retention Purge Job...');
      try {
        await this.runWithAdvisoryLock('retention-purge', () => this.runRetentionPurge());
      } catch (error) {
        console.error('[Cron Service] Retention Purge Failed:', error);
      }
    });

    // 5. Hourly Hotel Reservation Response Reminder & Expiration Scanner
    cron.schedule('30 * * * *', async () => {
      try {
        await this.runWithAdvisoryLock('hotel-response-reminders', () => this.runHotelResponseReminders());
      } catch (error) {
        console.error('[Cron Service] Hotel Response Reminder Scan Failed:', error);
      }
    });

    // 6. Every 15 minutes: Reconcile Stale Employee Active Sessions
    cron.schedule('*/15 * * * *', async () => {
      try {
        await this.runWithAdvisoryLock('reconcile-stale-sessions', () => this.reconcileStaleSessions());
      } catch (error) {
        console.error('[Cron Service] Session Reconciliation Failed:', error);
      }
    });

    cron.schedule('0 3 * * *', async () => {
      await this.runWithAdvisoryLock('purge-inventory-events',async ()=>{
        await prisma.inventoryChange.deleteMany({where:{createdAt:{lt:new Date(Date.now()-7*86400000)}}});
      }).catch(error=>console.error('[Cron Service] Inventory event retention failed:',error));
    });
    // Writers also release elapsed holds under the resource lock.
    cron.schedule('* * * * *', async () => {
      try {
        await this.runWithAdvisoryLock('expire-rate-holds', async () => {
          const released = await expireStaleRateHolds();
          await expireDeskHolds();
          if (released > 0) {
            console.log(`[Cron Service] Expired ${released} stale rate hold(s).`);
          }
        });
      } catch (error) {
        console.error('[Cron Service] Rate Hold Expiry Sweep Failed:', error);
      }
    });

    // 8. Hourly advisory-locked post-trip verified review invitations
    cron.schedule('15 * * * *', async () => {
      try {
        await this.runWithAdvisoryLock('post-trip-review-invites', async () => {
          const summary = await runPostTripReviewInviteSweep();
          if (summary.invited > 0 || summary.emailed > 0) {
            console.log(
              `[Cron Service] Post-trip review invites: invited=${summary.invited}, emailed=${summary.emailed}, skipped=${summary.skipped}`
            );
          }
        });
      } catch (error) {
        console.error('[Cron Service] Post-Trip Review Invite Sweep Failed:', error);
      }
    });
  }

  // A worker can stop after the provider accepts a message and before the
  // receipt is saved. Retrying automatically could email the guest twice.
  private async reviewInterruptedDeliveries(cutoff: Date) {
    const stale = await prisma.emailDispatchRecord.findMany({
      where: { status: 'RETRYING', lastAttemptAt: { lt: cutoff }, idempotencyKey: { startsWith: 'marketplace-' } },
      select: { id: true, attempts: true },
    });
    for (const message of stale) {
      await markDeliveryUnknown(message.id, message.attempts, undefined, cutoff);
    }
  }

  private async runHotelResponseReminders() {
    const now = new Date();
    const p = prisma as any;
    const cutoff = new Date(now.getTime() - 10 * 60_000);
    await this.reviewInterruptedDeliveries(cutoff);

    // Find reservations pending hotel response where confirmation deadline passed or token expires soon
    const pendingReservations = await p.hotelReservation.findMany({
      where: {
        confirmationStage: 'PENDING_RESPONSE',
        status: { notIn: ['Cancelled', 'Rejected', 'Confirmed'] },
        OR: [
          { receptionEmail: { not: null } },
          { idempotencyKey: { startsWith: 'marketplace:' } },
        ],
      },
      include: { 
        hotel: true,
        emailDispatches: {
          where: { emailType: 'REMINDER' }
        }
      }
    });

    const { aiAgentService } = await import('./aiAgentService');

    for (const res of pendingReservations) {
      const marketplace = isMarketplaceStay(res);
      const reminderCount = (res.emailDispatches?.length || 0) + 1;

      try {
        if (marketplace) {
          if (res.status === 'Pending' && res.createdAt < cutoff) {
            // Recover a committed receipt without contacting the provider again.
            const receipt = await prisma.emailDispatchRecord.findUnique({
              where: { idempotencyKey: initialConfirmationKey(res) },
            });
            if (receipt?.messageId && receipt.reservationId === res.id && receipt.emailType === 'CONFIRMATION_REQUEST' &&
                receipt.recipientEmail === (res.receptionEmail || res.hotel?.contactEmail) &&
                ['SENT', 'DELIVERED'].includes(receipt.status) && ['GMAIL_SMTP', 'RESEND'].includes(receipt.provider) &&
                await verifiedStayForEmail(res)) {
              await prisma.hotelReservation.updateMany({
                where: { id: res.id, updatedAt: res.updatedAt, status: 'Pending' },
                data: { status: 'Sent', lifecycleStatus: 'PENDING_HOTEL_RESPONSE' },
              });
              continue;
            }
            await flagDispatchFailure(res.id);
          }
          if (res.status !== 'Sent' || !(res.receptionEmail || res.hotel?.contactEmail) ||
              (res.confirmationDeadline && res.confirmationDeadline > now) || !await verifiedStayForEmail(res)) continue;
        }
        if (!marketplace && (res.status !== 'Sent' || (res.confirmationDeadline && res.confirmationDeadline > now) ||
            (res.tokenExpiresAt && res.tokenExpiresAt <= now))) continue;
        if (reminderCount > 4) continue;
        const { subject, html, urgencyLevel } = await aiAgentService.generateSmartFollowUp({
          reservation: res,
          attemptCount: reminderCount
        });

        const recipient = res.receptionEmail || res.hotel?.contactEmail || 'operations@kashmircurators.com';

        const delivery = await notificationService.sendTrackedEmail({
          ...reservationEmailContext(res),
          idempotencyKey: marketplace ? `marketplace-reminder:${res.id}:${reminderCount}` : undefined,
          emailType: 'REMINDER',
          to: recipient,
          recipientName: res.hotel?.name || 'Hotel Reception',
          subject,
          html
        });
        if (!delivery.success || delivery.alreadySent || delivery.provider === 'SIMULATION') continue;

        await p.aiAgentActionLog.create({
          data: {
            reservationId: res.id,
            organizationId: res.organizationId,
            actionType: 'SMART_FOLLOWUP_DISPATCHED',
            title: `AI Smart Reminder #${reminderCount} (${urgencyLevel})`,
            description: `Autonomous cron follow-up sent to ${recipient} for ${res.guestName}.`,
            confidence: 0.99,
            triggeredBy: 'CRON_SCHEDULER'
          }
        });

        const activeIo = realtimeBus.getIo();
        realtimeBus.publish(
          'new-system-event',
          {
            type: 'RESPONSE_REMINDER',
            message: `Hotel response reminder #${reminderCount} sent`,
            booking: { id: res.id, entityType: 'reservation', organizationId: res.organizationId || res.hotel?.organizationId || null }
          },
          {
            io: activeIo,
            tenantId: res.organizationId || res.hotel?.organizationId || null,
          }
        );
      } catch (err: any) {
        console.warn(`[CronService] Failed AI follow-up for reservation ${res.id}:`, err.message);
      }
    }
  }

  private async reconcileStaleSessions() {
    const p = prisma as any;
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);

    // If an employee session had no heartbeat pulse in 30 minutes, mark as inactive
    await p.employeeSession.updateMany({
      where: {
        isActive: true,
        lastActivityAt: { lt: thirtyMinutesAgo }
      },
      data: {
        isActive: false,
        logoutAt: new Date()
      }
    });
  }

  private async runOverdueReminderScan() {
    const now = new Date();
    const overdueReminders = await prisma.followUpReminder.findMany({
      where: {
        status: 'PENDING',
        dueDate: { lt: now }
      },
      include: { inquiry: true }
    });

    if (overdueReminders.length === 0) return;

    for (const rem of overdueReminders) {
      await prisma.followUpReminder.update({
        where: { id: rem.id },
        data: { status: 'OVERDUE' }
      });

      realtimeBus.publish(
        'reminder-overdue',
        {
          reminderId: rem.id,
          title: rem.title,
          customerName: rem.inquiry?.customerName,
          assignedTo: rem.assignedTo
        },
        { io: realtimeBus.getIo(), tenantId: (rem.inquiry as any)?.organizationId || null }
      );
    }
  }

  private async runQuotationExpiryAlerts() {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const expiredQuotes = await prisma.inquiry.findMany({
      where: {
        leadStage: 'QUOTE_SENT',
        updatedAt: { lt: sevenDaysAgo }
      }
    });

    for (const inq of expiredQuotes) {
      // Transition to FOLLOW_UP
      const moved = await prisma.inquiry.updateMany({
        where: { id: inq.id, leadStage: 'QUOTE_SENT', updatedAt: inq.updatedAt },
        data: { leadStage: 'FOLLOW_UP' }
      });
      if (!moved.count) continue;

      await prisma.leadActivity.create({
        data: {
          inquiryId: inq.id,
          type: 'QUOTE_EXPIRY_ALERT',
          title: 'Quotation Expiry Warning',
          description: 'Quotation sent over 7 days ago without customer payment. Moved back to Follow-Up queue.',
          performedBy: 'AUTOMATION_ENGINE'
        }
      });

      if (inq.phone) {
        const text = `Hi ${inq.customerName}, warm greetings from Kashvoya! ❄️\n\nYour customized quotation for ${inq.destination} was prepared a week ago. Due to peak demand, our discounted wholesale rates expire in 48 hours.\n\nWould you like us to re-confirm availability or adjust the itinerary for you?`;
        await WhatsAppWorkflowEngine.executeWhatsAppSenderNode(inq.phone, text);
      }
    }
  }

  private async runFollowUpAlerts() {
    const thresholdDate = new Date();
    thresholdDate.setDate(thresholdDate.getDate() - 30);
    
    const startOfDay = new Date(thresholdDate.setHours(0, 0, 0, 0));
    const endOfDay = new Date(thresholdDate.setHours(23, 59, 59, 999));

    const pendingInquiries = await prisma.inquiry.findMany({
      where: {
        status: { in: ['Pending', 'New'] },
        updatedAt: {
          gte: startOfDay,
          lte: endOfDay,
        }
      }
    });

    if (pendingInquiries.length === 0) return;

    for (const inquiry of pendingInquiries) {
      const { customerName, email, phone, destination } = inquiry;
      
      const emailSubject = `Important update regarding your trip to ${destination}`;
      const messageBody = `Hi ${customerName},\n\nWe noticed your inquiry for ${destination} is still pending. Our bespoke packages are in high demand and prices may change soon.\n\nAre you still planning your luxury trip with Kashvoya? Please reply to this message to confirm, or let us know if you need any adjustments to your itinerary.\n\nWarm regards,\nKashvoya Team`;
      
      if (email && email.includes('@')) {
        await notificationService.sendCustomerEmail(email, emailSubject, `<p>${messageBody.replace(/\n/g, '<br/>')}</p>`);
      }

      if (phone) {
        await WhatsAppWorkflowEngine.executeWhatsAppSenderNode(phone, messageBody);
      }
    }
  }

  private async runRetentionPurge() {
    const purgeDate = new Date();
    purgeDate.setDate(purgeDate.getDate() - 35);

    const result = await prisma.inquiry.deleteMany({
      where: {
        status: { in: ['Pending', 'New', 'Lost'] },
        quotes: { none: { status: 'ACCEPTED' } },
        activities: { none: { type: 'PAYMENT_REVIEW' } },
        hotelReservations: { none: {} },
        updatedAt: {
          lt: purgeDate
        }
      }
    });

    console.log(`[Cron Service] Retention Purge: Deleted ${result.count} stale inquiries older than 35 days.`);
  }
}

export const cronService = new CronService();
