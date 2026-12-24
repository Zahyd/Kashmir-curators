import prisma from '../lib/prisma';
import { realtimeBus } from '../lib/realtimeBus';
import { buildTenantNotificationUserId } from '../lib/tenant';
import { broadcastDriverEvent } from '../lib/driverRealtime';
import { bookingAutomationService } from './bookingAutomationService';
import { guardQuotedTerms, syncMarketplaceBooking } from './marketplace/checkout';

export const VALID_PIPELINE_STAGES = new Set([
  'NEW_LEAD',
  'CLAIMED',
  'FOLLOW_UP',
  'QUOTE_SENT',
  'QUOTED',
  'NEGOTIATION',
  'PAYMENT_PENDING',
  'PAYMENT_RECEIVED',
  'CONFIRMED',
  'COMPLETED',
  'LOST',
  'CANCELLED',
]);

export function normalizePipelineStage(rawStage: string): string {
  const upper = String(rawStage || '').trim().toUpperCase();
  if (upper === 'QUOTED') return 'QUOTE_SENT';
  return upper;
}

export function mapPipelineStageToLegacyStatus(stage: string, fallbackStatus = 'Pending Curation'): string {
  switch (stage) {
    case 'NEW_LEAD':
      return 'New';
    case 'CLAIMED':
    case 'FOLLOW_UP':
      return 'Pending Curation';
    case 'QUOTE_SENT':
    case 'NEGOTIATION':
    case 'PAYMENT_PENDING':
      return 'Ready for Review';
    case 'PAYMENT_RECEIVED':
    case 'CONFIRMED':
    case 'COMPLETED':
      return 'Booked';
    case 'LOST':
    case 'CANCELLED':
      return 'Lost';
    default:
      return fallbackStatus;
  }
}

export class InvalidPipelineStageError extends Error {
  statusCode = 400;
  constructor(stage: string) {
    super(`Invalid pipeline stage '${stage}'`);
    this.name = 'InvalidPipelineStageError';
  }
}

function collectTargetUserIds(lead: any): string[] | undefined {
  const unique = new Set<string>();
  for (const id of [lead?.agentId, lead?.userId]) {
    if (id && typeof id === 'string') unique.add(id);
  }
  return unique.size > 0 ? Array.from(unique) : undefined;
}

function parseOptionalFlightDetails(rawFlightDetails?: string | null): Record<string, any> | null {
  if (!rawFlightDetails) return null;
  try {
    const parsed = typeof rawFlightDetails === 'string' ? JSON.parse(rawFlightDetails) : rawFlightDetails;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // Not structured JSON flight metadata
  }
  return null;
}

export async function transitionLeadStage(params: {
  inquiry: any;
  rawStage?: string | null;
  notes?: string | null;
  priority?: string | null;
  assignedTo?: string | null;
  budget?: string | number | null;
  netPrice?: number | string | null;
  destination?: string | null;
  duration?: string | null;
  sentiment?: string | null;
  performer: string;
  actorUserId: string;
  requestTenantId?: string | null;
  io?: any;
}) {
  const existing = params.inquiry;
  const hasStage = params.rawStage !== undefined && params.rawStage !== null && String(params.rawStage).trim() !== '';
  let normalizedStage: string | undefined;

  if (hasStage) {
    const upperRaw = String(params.rawStage).trim().toUpperCase();
    if (!VALID_PIPELINE_STAGES.has(upperRaw)) {
      throw new InvalidPipelineStageError(String(params.rawStage));
    }
    normalizedStage = normalizePipelineStage(upperRaw);
  }

  const nextStatus = normalizedStage
    ? mapPipelineStageToLegacyStatus(normalizedStage, existing.status)
    : existing.status;

  const previousStage = existing.leadStage;
  const p = prisma as any;

  const updateData: any = {
    lastContactedAt: new Date(),
  };
  if (normalizedStage !== undefined) {
    updateData.leadStage = normalizedStage;
    updateData.status = existing.sourceCta === 'TRIP_REQUEST_WIZARD' && normalizedStage === 'PAYMENT_RECEIVED'
      ? 'Pending Curation' : nextStatus;
  }
  if (params.priority !== undefined && params.priority !== null) {
    updateData.priority = String(params.priority);
  }
  if (params.assignedTo !== undefined && params.assignedTo !== null) {
    updateData.assignedTo = String(params.assignedTo);
  }
  if (params.budget !== undefined && params.budget !== null) {
    updateData.budget = String(params.budget);
  }
  if (params.netPrice !== undefined && params.netPrice !== null && !isNaN(Number(params.netPrice))) {
    updateData.netPrice = Number(params.netPrice);
  }
  if (params.destination !== undefined && params.destination !== null) {
    updateData.destination = String(params.destination);
  }
  if (params.duration !== undefined && params.duration !== null) {
    updateData.duration = String(params.duration);
  }
  if (params.sentiment !== undefined && params.sentiment !== null) {
    updateData.sentiment = String(params.sentiment);
  }

  const [updated, activity, notification] = await p.$transaction(async (tx: any) => {
    await guardQuotedTerms(tx, existing, updateData);
    const updatedLead = await tx.inquiry.update({
      where: { id: existing.id, ...(existing.sourceCta === 'TRIP_REQUEST_WIZARD' ? { updatedAt: existing.updatedAt } : {}) },
      data: updateData,
    });
    if (normalizedStage) await syncMarketplaceBooking(tx, updatedLead);

    const act = await tx.leadActivity.create({
      data: {
        inquiryId: existing.id,
        organizationId: updatedLead.organizationId || null,
        type: 'STAGE_CHANGE',
        title: `Stage changed to ${(normalizedStage || updatedLead.leadStage || 'Updated').replace(/_/g, ' ')}`,
        description:
          params.notes ||
          `Lead transitioned from ${previousStage} to ${normalizedStage || updatedLead.leadStage} by ${params.performer}`,
        performedBy: params.performer,
        metadata: JSON.stringify({
          previousStage,
          newStage: normalizedStage || updatedLead.leadStage,
          updatedAt: new Date().toISOString(),
        }),
      },
    });

    await tx.auditLog
      .create({
        data: {
          userId: params.actorUserId || params.performer,
          organizationId: updatedLead.organizationId || null,
          action: 'UPDATE_LEAD_STAGE',
          details: JSON.stringify({
            inquiryId: existing.id,
            oldStage: previousStage,
            newStage: normalizedStage || updatedLead.leadStage,
            oldStatus: existing.status,
            newStatus: updatedLead.status,
          }),
        },
      })
      .catch(() => null);

    let notif = null;
    if (normalizedStage && ['CONFIRMED', 'PAYMENT_PENDING', 'LOST'].includes(normalizedStage)) {
      notif = await tx.notification
        .create({
          data: {
            userId: buildTenantNotificationUserId(updatedLead.organizationId || params.requestTenantId || null),
            organizationId: updatedLead.organizationId || null,
            title: normalizedStage === 'CONFIRMED' ? 'Booking Confirmed' : `Stage: ${normalizedStage.replace(/_/g, ' ')}`,
            message: `${updatedLead.customerName} (${updatedLead.destination}) moved to ${normalizedStage.replace(/_/g, ' ')} by ${params.performer}`,
            type: normalizedStage === 'CONFIRMED' ? 'booking' : 'inquiry',
            priority: normalizedStage === 'CONFIRMED' ? 'high' : 'medium',
            link: `/sales/portal?tab=active-pipeline&inquiryId=${existing.id}`,
            read: false,
          },
        })
        .catch(() => null);
    }

    return [updatedLead, act, notif];
  });

  if (normalizedStage === 'CONFIRMED' && updated.sourceCta !== 'TRIP_REQUEST_WIZARD') {
    try {
      await bookingAutomationService.triggerAutoSupplierDispatch(updated, params.io);
    } catch (autoErr: any) {
      console.warn('[LeadPipelineService] Auto-supplier dispatch notice:', autoErr?.message || autoErr);
    }

    const parsedFlight = parseOptionalFlightDetails(updated.flightDetails);
    const fare = Number(updated.netPrice || 0) > 0 ? Math.round(Number(updated.netPrice) * 0.15) : 2850;
    const dispatchTenantId = updated.organizationId || params.requestTenantId || undefined;

    const offerPayload = {
      type: 'NEW_DISPATCH_OFFER',
      tenantId: dispatchTenantId,
      trip: {
        id: `trip-deal-${String(existing.id).slice(0, 8)}`,
        passengerName: updated.customerName,
        passengerPhone: updated.phone,
        travelerCount: updated.adultsCount || 2,
        luggageCount: 3,
        pickupLocation: updated.arrivalCity || 'Srinagar Airport (SXR)',
        dropLocation: updated.destination || 'Kashmir Circuit',
        distanceKm: 52,
        estimatedDuration: '1 hr 30 min',
        fareAmount: fare,
        ...(parsedFlight ? { arrivalTelemetry: parsedFlight } : {}),
        stage: 'PENDING_DISPATCH',
      },
    };

    if (params.io) {
      if (!dispatchTenantId || dispatchTenantId === 'kc-primary-dmc') {
        params.io.to('driver-room').emit('driver-trip-dispatched', offerPayload);
      } else {
        params.io.to(`driver-tenant-${dispatchTenantId}`).emit('driver-trip-dispatched', offerPayload);
      }
    }
    broadcastDriverEvent('NEW_DISPATCH_OFFER', offerPayload, { tenantId: dispatchTenantId });
  }

  const tenantId = updated.organizationId || params.requestTenantId || null;
  const targetUserIds = collectTargetUserIds(updated);
  const resolvedStage = normalizedStage || updated.leadStage;

  realtimeBus.publish(
    'LEAD_STAGE_UPDATED',
    {
      leadId: existing.id,
      stage: resolvedStage,
      newStage: resolvedStage,
      previousStage,
      performer: params.performer,
      lead: updated,
    },
    { io: params.io, tenantId, userIds: targetUserIds }
  );

  realtimeBus.publish(
    'lead-updated',
    {
      inquiryId: existing.id,
      customerName: updated.customerName,
      newStage: resolvedStage,
      updatedLead: updated,
      organizationId: tenantId,
    },
    { io: params.io, tenantId, userIds: targetUserIds }
  );

  realtimeBus.publish(
    'STAGE_UPDATED',
    {
      leadId: existing.id,
      stage: resolvedStage,
      newStage: resolvedStage,
      previousStage,
      performer: params.performer,
      lead: updated,
    },
    { io: params.io, tenantId, userIds: targetUserIds }
  );

  realtimeBus.publish(
    'ACTIVITY_LOGGED',
    { ...activity, inquiry: updated },
    { io: params.io, tenantId, userIds: targetUserIds }
  );

  if (normalizedStage === 'CONFIRMED') {
    realtimeBus.publish(
      'BOOKING_STATUS_UPDATED',
      { inquiryId: existing.id, status: 'Booked', leadStage: 'CONFIRMED', lead: updated },
      { io: params.io, tenantId, userIds: targetUserIds }
    );
  }

  realtimeBus.publish(
    'new-system-event',
    {
      type: 'LEAD_STAGE_UPDATED',
      inquiry: updated,
      booking: { ...updated, entityType: 'inquiry' },
      notification,
      message: `${updated.customerName} transitioned to ${String(resolvedStage).replace(/_/g, ' ')}`,
      timestamp: new Date().toISOString(),
    },
    { io: params.io, tenantId, userIds: targetUserIds }
  );

  return { updated, activity, notification };
}
