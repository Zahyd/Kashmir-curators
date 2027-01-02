import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import prisma from '../lib/prisma';
import { releaseHotelInventory, inventoryConflict, InventoryConflictError } from '../lib/inventoryExchange';
import { canAccessScopedHotel } from '../lib/propertyScope';
import { notificationService } from '../services/notificationService';
import { googleSheetsService } from '../services/googleSheetsService';
import { PricingService } from '../services/pricingService';
import { CRMService } from '../services/crmService';
import { bookingAutomationService } from '../services/bookingAutomationService';
import { LeadScoringService } from '../services/leadScoringService';
import { emailQueueService } from '../services/emailQueueService';
import { withStrictTenantScope, resolveWriteTenantId, canAccessTenantRecord } from '../lib/tenant';
import { realtimeBus } from '../lib/realtimeBus';
import { broadcastSalesEvent } from '../routes/salesRoutes';
import { storefrontUrl } from '../lib/storefrontUrl';
import { WhatsAppWorkflowEngine } from '../services/whatsappService';
import {
  buildCustomerWhatsAppSummary,
  mergePreservingInternalCosts,
  parseQuoteDataEnvelope,
  resolveItineraryCapabilities,
  sanitizeQuoteDataForPublic,
  type WhatsAppShareMode,
} from '../lib/itinerarySchema';
import { advanceInr, canFulfilRequest, canPayProposal, guardQuotedTerms, hasAcceptedQuote, hasPaymentReview, linkedBooking, MarketplaceBookingConflict } from '../services/marketplace/checkout';


export const getInquiries = async (req: any, res: Response) => {
  try {
    const p = prisma as any;
    const {
      assignedTo,
      status,
      stage,
      stageGroup,
      priority,
      search,
      unclaimedOnly,
      paginated,
      page,
      limit
    } = req.query;
    const where: any = {};
    if (assignedTo && assignedTo !== 'ALL') where.assignedTo = assignedTo as string;
    if (status && status !== 'ALL') where.status = status as string;
    if (stage && stage !== 'ALL') {
      where.leadStage = String(stage).toUpperCase();
    } else if (String(stageGroup || '').toUpperCase() === 'ACTIVE') {
      where.leadStage = {
        in: ['NEW_LEAD', 'CLAIMED', 'FOLLOW_UP', 'QUOTE_SENT', 'QUOTED', 'NEGOTIATION', 'PAYMENT_PENDING']
      };
    }
    if (priority && priority !== 'ALL') where.priority = String(priority);

    if (String(unclaimedOnly || '').toLowerCase() === 'true') {
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { assignedTo: null },
            { assignedTo: '' },
            { assignedTo: 'Unassigned' }
          ]
        }
      ];
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { customerName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
            { phone: { contains: q } },
            { destination: { contains: q, mode: 'insensitive' } },
            { leadId: { contains: q, mode: 'insensitive' } }
          ]
        }
      ];
    }

    const scopedWhere = withStrictTenantScope(where, req.tenantId);

    if (String(paginated || '').toLowerCase() === 'true') {
      const parsedPage = Math.max(1, parseInt(String(page || '1'), 10) || 1);
      const parsedLimit = Math.min(100, Math.max(1, parseInt(String(limit || '25'), 10) || 25));
      const [total, items] = await Promise.all([
        p.inquiry.count({ where: scopedWhere }),
        p.inquiry.findMany({
          where: scopedWhere,
          orderBy: { createdAt: 'desc' },
          skip: (parsedPage - 1) * parsedLimit,
          take: parsedLimit
        })
      ]);
      return res.json({
        items,
        total,
        page: parsedPage,
        limit: parsedLimit,
        totalPages: Math.max(1, Math.ceil(total / parsedLimit))
      });
    }

    const inquiries = await p.inquiry.findMany({
      where: scopedWhere,
      orderBy: { createdAt: 'desc' }
    });
    res.json(inquiries);
  } catch (error) {
    console.error('Inquiry fetch error:', (error as any).message);
    // Return empty array so the frontend doesn't crash
    res.json([]);
  }
};

export const createInquiry = async (req: Request, res: Response) => {
  const { customerName, email, phone, destination, duration, travelers, budget, accommodation, userId, agentId, flightDetails, sourceCta } = req.body;
  
  try {
    const p = prisma as any;
    const reqUser = (req as any).user;
    const resolvedAgentId = agentId || (reqUser?.role === 'agent' ? reqUser.id : null);
    const leadId = await LeadScoringService.generateLeadId();
    const scoreResult = LeadScoringService.calculateScore({
      destination: destination || 'Kashmir',
      budgetRange: budget,
      preferredAccommodation: accommodation,
      sourceCta: sourceCta || 'DIRECT_INQUIRY',
      profileCompleteness: 40
    });

    const inquiry = await p.inquiry.create({
      data: {
        leadId,
        userId: userId || null,
        agentId: resolvedAgentId || null,
        customerName: customerName || 'Valued Guest',
        email: email || `${leadId.toLowerCase()}@guest.kashmirconnect.com`,
        phone: phone || 'Not Provided',
        destination: destination || 'Kashmir',
        duration: duration || '6 Days',
        travelers: travelers ? String(travelers) : '2',
        budget: budget || 'Flexible',
        accommodation: accommodation || 'Premium Hotel',
        flightDetails: flightDetails || null,
        status: 'New',
        leadStage: 'NEW_LEAD',
        leadScore: scoreResult.totalScore,
        leadCategory: scoreResult.category,
        sentiment: scoreResult.sentiment,
        priority: scoreResult.priority,
        sourceCta: sourceCta || 'DIRECT_INQUIRY',
        scoringBreakdown: JSON.stringify(scoreResult.scoringBreakdown),
        profileCompleteness: 40,
        organizationId: resolveWriteTenantId(req)
      }
    });

    // Trigger automatic automation (Email + Socket)
    await notificationService.triggerInquiryReceived((req as any).io, inquiry);

    // Sync to Google Sheets (fail-safe and non-blocking in background)
    googleSheetsService.appendLeadToSheet(inquiry);

    // Auto-assign lead to active online sales agents using Round-Robin Routing
    let finalInquiry = inquiry;
    try {
      const assignedAgent = await CRMService.assignLeadRoundRobin(inquiry.id);
      if (assignedAgent) {
        finalInquiry = await p.inquiry.findUnique({ where: { id: inquiry.id } }) || inquiry;
      }
    } catch (routeErr: any) {
      console.error('[crmService] Round-Robin assignment failure:', routeErr.message);
    }

    const inquiryTenantId = finalInquiry.organizationId || resolveWriteTenantId(req) || null;
    if ((req as any).io) {
      (req as any).io.emit('new-live-curation', {
        id: finalInquiry.id,
        leadId: finalInquiry.leadId,
        message: `A traveler just requested a custom itinerary`,
        details: `${finalInquiry.destination} • Score: ${finalInquiry.leadScore}/100`,
        createdAt: new Date().toISOString()
      });
    }
    const inquiryTargetUserIds = [finalInquiry.agentId, finalInquiry.userId]
      .filter((v): v is string => Boolean(v && typeof v === 'string'));
    realtimeBus.publish('NEW_INQUIRY', finalInquiry, {
      io: (req as any).io,
      tenantId: inquiryTenantId,
      userIds: inquiryTargetUserIds.length > 0 ? inquiryTargetUserIds : undefined
    });
    realtimeBus.publish(
      'new-system-event',
      {
        type: 'LEAD_CAPTURED',
        leadId: finalInquiry.leadId,
        inquiry: finalInquiry,
        message: `New Lead: ${finalInquiry.leadId} (${finalInquiry.customerName}) [${finalInquiry.leadCategory}]`
      },
      {
        io: (req as any).io,
        tenantId: inquiryTenantId,
        userIds: inquiryTargetUserIds.length > 0 ? inquiryTargetUserIds : undefined
      }
    );

    res.status(201).json(finalInquiry);
  } catch (error) {
    console.error('Inquiry submission error:', error);
    res.status(500).json({ error: 'Failed to submit inquiry' });
  }
};

/**
 * Step 1 of Progressive Profiling: Quick Frictionless Lead Capture
 * Instantly registers lead with unique leadId, assigns score, and auto-routes to agent.
 */
export const captureQuickLead = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const { 
      customerName, 
      phone, 
      email, 
      intentQuery, 
      destination, 
      travelStartDate, 
      travelMonth,
      sourceCta,
      notes
    } = req.body;

    if (!phone && !email) {
      return res.status(400).json({ error: 'Phone number or email is required to capture lead.' });
    }

    const leadId = await LeadScoringService.generateLeadId();
    const scoreResult = LeadScoringService.calculateScore({
      intentQuery: intentQuery || destination || 'Bespoke Kashmir Tour',
      destination: destination || 'Kashmir Valley',
      travelStartDate: travelStartDate ? new Date(travelStartDate) : null,
      travelMonth,
      sourceCta: sourceCta || 'PLAN_MY_TRIP',
      profileCompleteness: 35
    });

    const inquiry = await p.inquiry.create({
      data: {
        leadId,
        customerName: customerName || 'Valued Traveler',
        phone: phone || 'Not Provided',
        email: email || `${leadId.toLowerCase()}@guest.kashmirconnect.com`,
        destination: destination || 'Kashmir Valley',
        duration: '5 Nights',
        travelers: '2 Adults',
        budget: 'Flexible',
        accommodation: 'Premium Hotel',
        leadStage: 'NEW_LEAD',
        status: 'New',
        leadScore: scoreResult.totalScore,
        leadCategory: scoreResult.category,
        sentiment: scoreResult.sentiment,
        priority: scoreResult.priority,
        intentQuery: intentQuery || null,
        sourceCta: sourceCta || 'PLAN_MY_TRIP',
        travelStartDate: travelStartDate ? new Date(travelStartDate) : null,
        scoringBreakdown: JSON.stringify(scoreResult.scoringBreakdown),
        profileCompleteness: 35,
        notes: notes || null,
        organizationId: resolveWriteTenantId(req)
      }
    });

    let finalInquiry = inquiry;
    try {
      const assignedAgent = await CRMService.assignLeadRoundRobin(inquiry.id);
      if (assignedAgent) {
        finalInquiry = await p.inquiry.findUnique({ where: { id: inquiry.id } }) || inquiry;
      }
    } catch (routeErr: any) {
      console.error('[crmService] Round-Robin assignment error:', routeErr.message);
    }

    try {
      await notificationService.triggerInquiryReceived((req as any).io, finalInquiry);
      googleSheetsService.appendLeadToSheet(finalInquiry);
    } catch (notifErr: any) {
      console.warn('Non-blocking notification/sheet error:', notifErr.message);
    }

    const quickTenantId = finalInquiry.organizationId || resolveWriteTenantId(req) || null;
    if ((req as any).io) {
      (req as any).io.emit('new-live-curation', {
        id: finalInquiry.id,
        leadId: finalInquiry.leadId,
        message: `A traveler just planned an itinerary`,
        details: `${finalInquiry.destination} • Score: ${finalInquiry.leadScore}/100`,
        createdAt: new Date().toISOString()
      });
    }
    realtimeBus.publish('NEW_INQUIRY', finalInquiry, { io: (req as any).io, tenantId: quickTenantId });
    realtimeBus.publish(
      'new-system-event',
      {
        type: 'NEW_LEAD_CAPTURED',
        leadId: finalInquiry.leadId,
        inquiry: finalInquiry,
        message: `New Lead: ${finalInquiry.leadId} (${finalInquiry.customerName}) [${finalInquiry.leadCategory}]`
      },
      { io: (req as any).io, tenantId: quickTenantId }
    );

    // Schedule an automated AI remarketing follow-up nudge if the lead drops off
    try {
      await emailQueueService.enqueueSearchNudge({
        customerName: finalInquiry.customerName,
        customerPhone: finalInquiry.phone && finalInquiry.phone !== 'Not Provided' ? finalInquiry.phone : undefined,
        customerEmail: finalInquiry.email,
        destination: finalInquiry.destination,
        searchedEntity: finalInquiry.intentQuery || finalInquiry.destination,
        checkIn: finalInquiry.travelStartDate || undefined,
        delaySeconds: 1800, // 30 minutes
        io: (req as any).io
      });
    } catch (nudgeErr: any) {
      console.warn('Failed to enqueue abandoned lead nudge:', nudgeErr.message);
    }

    res.status(201).json({
      success: true,
      leadId: finalInquiry.leadId,
      inquiryId: finalInquiry.id,
      lead: finalInquiry
    });
  } catch (error: any) {
    console.error('Quick lead capture error:', error);
    res.status(500).json({ error: 'Failed to capture trip inquiry' });
  }
};

/**
 * Step 2 & 3 of Progressive Profiling: Conversational Lead Enrichment
 * Updates preferences conversationally and recalculates lead score in real time.
 */
export const enrichLeadProfile = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const {
      adultsCount,
      childrenCount,
      arrivalCity,
      nightsCount,
      budgetRange,
      preferredAccommodation,
      transportPreference,
      placesVisited,
      travelStyle,
      wantOffbeat,
      interests,
      destination
    } = req.body;

    const existing = await p.inquiry.findFirst({
      where: {
        OR: [
          { id: id },
          { leadId: id }
        ]
      }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Lead profile not found' });
    }

    if (existing.sourceCta === 'TRIP_REQUEST_WIZARD') {
      return res.status(409).json({ error: 'Submit changes through a new trip request.' });
    }
    const terminalStages = new Set(['CONFIRMED', 'PAYMENT_RECEIVED', 'LOST', 'ARCHIVED']);
    if (
      terminalStages.has(String(existing.leadStage || '').toUpperCase()) &&
      !(req as any).user
    ) {
      return res.status(403).json({ error: 'Confirmed or closed lead profiles require authentication to modify.' });
    }

    const mergedInput = {
      travelStartDate: existing.travelStartDate,
      budgetRange: budgetRange || existing.budgetRange,
      preferredAccommodation: preferredAccommodation || existing.preferredAccommodation,
      adultsCount: adultsCount !== undefined ? Number(adultsCount) : existing.adultsCount,
      childrenCount: childrenCount !== undefined ? Number(childrenCount) : existing.childrenCount,
      arrivalCity: arrivalCity || existing.arrivalCity,
      transportPreference: transportPreference || existing.transportPreference,
      placesVisited: placesVisited || existing.placesVisited,
      travelStyle: travelStyle || existing.travelStyle,
      wantOffbeat: wantOffbeat || existing.wantOffbeat,
      intentQuery: existing.intentQuery,
      sourceCta: existing.sourceCta,
      profileCompleteness: 100,
      destination: destination || existing.destination,
      interests: interests || existing.flightDetails
    };

    const newScore = LeadScoringService.calculateScore(mergedInput);

    const updated = await p.inquiry.update({
      where: { id: existing.id },
      data: {
        adultsCount: mergedInput.adultsCount,
        childrenCount: mergedInput.childrenCount,
        travelers: `${mergedInput.adultsCount} Adults${mergedInput.childrenCount ? `, ${mergedInput.childrenCount} Kids` : ''}`,
        arrivalCity: mergedInput.arrivalCity,
        nightsCount: nightsCount ? Number(nightsCount) : existing.nightsCount,
        duration: nightsCount ? `${nightsCount} Nights` : existing.duration,
        budgetRange: mergedInput.budgetRange,
        budget: mergedInput.budgetRange || existing.budget,
        preferredAccommodation: mergedInput.preferredAccommodation,
        accommodation: mergedInput.preferredAccommodation || existing.accommodation,
        transportPreference: mergedInput.transportPreference,
        placesVisited: mergedInput.placesVisited,
        travelStyle: mergedInput.travelStyle,
        wantOffbeat: mergedInput.wantOffbeat,
        destination: mergedInput.destination,
        leadCategory: newScore.category,
        leadScore: newScore.totalScore,
        sentiment: newScore.sentiment,
        priority: newScore.priority,
        scoringBreakdown: JSON.stringify(newScore.scoringBreakdown),
        profileCompleteness: 100
      }
    });

    const enrichedTenantId = updated.organizationId || resolveWriteTenantId(req) || null;
    realtimeBus.publish('LEAD_UPDATED', updated, { io: (req as any).io, tenantId: enrichedTenantId });
    realtimeBus.publish(
      'new-system-event',
      {
        type: 'LEAD_ENRICHED',
        leadId: updated.leadId,
        inquiry: updated,
        message: `Lead ${updated.leadId} enriched! New Score: ${updated.leadScore}/100 (${updated.sentiment})`
      },
      { io: (req as any).io, tenantId: enrichedTenantId }
    );

    res.json({
      success: true,
      lead: updated
    });
  } catch (error: any) {
    console.error('Lead enrichment error:', error);
    res.status(500).json({ error: 'Failed to enrich lead profile' });
  }
};

/**
 * Direct Instant Callback Request (Hot Lead)
 */
export const requestInstantCallback = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const { customerName, phone, email, preferredTime, intentQuery, notes } = req.body;

    if (!phone) {
      return res.status(400).json({ error: 'Phone number is required for an instant callback.' });
    }

    const leadId = await LeadScoringService.generateLeadId();
    const scoreResult = LeadScoringService.calculateScore({
      intentQuery: intentQuery || 'Requested Instant Callback',
      sourceCta: 'CALLBACK_MODAL',
      profileCompleteness: 50
    });

    const callbackTenantId = resolveWriteTenantId(req);
    const inquiry = await p.inquiry.create({
      data: {
        leadId,
        customerName: customerName || 'VIP Callback Requester',
        phone,
        email: email || `${leadId.toLowerCase()}@callback.kashmirconnect.com`,
        destination: 'Kashmir Consultation',
        duration: 'Flexible',
        travelers: '2',
        budget: 'Flexible',
        accommodation: 'Preferred on Call',
        status: 'New',
        leadStage: 'NEW_LEAD',
        leadCategory: 'DIRECT_CALLBACK',
        leadScore: Math.max(88, scoreResult.totalScore),
        sentiment: 'Hot',
        priority: 'High',
        sourceCta: 'CALLBACK_MODAL',
        intentQuery: intentQuery || 'Immediate phone consultation requested',
        notes: `Preferred Callback Window: ${preferredTime || 'As soon as possible'}. ${notes ? `Client Note: ${notes}` : ''}`,
        scoringBreakdown: JSON.stringify(scoreResult.scoringBreakdown),
        profileCompleteness: 60,
        organizationId: callbackTenantId
      }
    });

    let finalInquiry = inquiry;
    try {
      const assignedAgent = await CRMService.assignLeadRoundRobin(inquiry.id);
      if (assignedAgent) {
        finalInquiry = await p.inquiry.findUnique({ where: { id: inquiry.id } }) || inquiry;
      }
    } catch (routeErr: any) {
      console.error('[crmService] Round-Robin assignment error:', routeErr.message);
    }

    const cbTenant = finalInquiry.organizationId || callbackTenantId || null;
    if ((req as any).io) {
      (req as any).io.emit('new-live-curation', {
        id: finalInquiry.id,
        leadId: finalInquiry.leadId,
        message: `VIP Guest requested immediate consultation callback`,
        details: `Dial window: ${preferredTime || 'Immediate'}`,
        createdAt: new Date().toISOString()
      });
    }
    realtimeBus.publish('NEW_INQUIRY', finalInquiry, { io: (req as any).io, tenantId: cbTenant });
    realtimeBus.publish(
      'new-system-event',
      {
        type: 'URGENT_CALLBACK',
        leadId: finalInquiry.leadId,
        inquiry: finalInquiry,
        message: `🔥 URGENT CALLBACK: ${finalInquiry.customerName} (${finalInquiry.phone}) requested a call!`
      },
      { io: (req as any).io, tenantId: cbTenant }
    );

    res.status(201).json({
      success: true,
      leadId: finalInquiry.leadId,
      lead: finalInquiry,
      message: 'Callback request dispatched! An expert curator will connect with you.'
    });
  } catch (error: any) {
    console.error('Instant callback error:', error);
    res.status(500).json({ error: 'Failed to register callback request' });
  }
};

export const getDynamicQuote = async (req: Request, res: Response) => {
  const { destination, durationDays, travelers, hotelTier, hasCab, cabType } = req.body;
  
  try {
    const quote = PricingService.calculateQuote({
      destination: destination || 'Kashmir',
      durationDays: Number(durationDays) || 6,
      travelers: Number(travelers) || 2,
      hotelTier: hotelTier || 'STANDARD',
      hasCab: hasCab === undefined ? true : !!hasCab,
      cabType: cabType || 'SUV_COMFORT'
    });
    
    res.json(quote);
  } catch (error: any) {
    console.error('[PricingEngine] Failed to compute dynamic quote:', error.message);
    res.status(500).json({ error: 'Failed to calculate custom travel quote' });
  }
};

export const updateInquiry = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const { 
      status, 
      assignedTo, 
      priority, 
      sentiment, 
      quoteData, 
      proposalUrl,
      flightDetails,
      feedback,
      customerName,
      email,
      phone,
      destination,
      duration,
      travelers,
      budget,
      accommodation,
      netPrice,
      adultsCount,
      childrenCount,
      arrivalCity,
      transportPreference,
      notes,
      leadStage
    } = req.body;

    const existing = await p.inquiry.findUnique({
      where: { id: req.params.id }
    });
    if (!existing) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }
    if (!canAccessTenantRecord(req as any, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant inquiry update denied' });
    }

    // Handle lead stage transitions through the automation engine
    if (leadStage !== undefined) {
      const transitioned = await bookingAutomationService.handleStageTransition(req.params.id as string, String(leadStage), (req as any).io);
      return res.json(transitioned);
    }

    const data: any = {};
    if (existing.sourceCta === 'TRIP_REQUEST_WIZARD' && status !== undefined && status !== existing.status) {
      return res.status(409).json({ error: 'Use the trip stage to update the booking status.' });
    }
    if (status !== undefined) data.status = String(status);
    if (assignedTo !== undefined) data.assignedTo = assignedTo ? String(assignedTo) : null;
    if (priority !== undefined) data.priority = priority ? String(priority) : null;
    if (sentiment !== undefined) data.sentiment = sentiment ? String(sentiment) : null;
    if (quoteData !== undefined) {
      if (quoteData === null || quoteData === '') {
        data.quoteData = null;
      } else {
        const parsedEnv = parseQuoteDataEnvelope(quoteData);
        if (!parsedEnv) {
          return res.status(400).json({ error: 'Invalid quoteData JSON format. Provide a day array or v2 itinerary object.' });
        }
        const caps = resolveItineraryCapabilities((req as any).user?.role);
        const finalEnv = caps.canEditInternalCosts
          ? parsedEnv
          : mergePreservingInternalCosts(existing.quoteData, parsedEnv);
        data.quoteData = JSON.stringify(finalEnv);
      }
    }
    if (proposalUrl !== undefined) data.proposalUrl = proposalUrl ? String(proposalUrl) : null;
    if (flightDetails !== undefined) data.flightDetails = flightDetails ? String(flightDetails) : null;
    if (feedback !== undefined) data.feedback = feedback ? String(feedback) : null;
    
    // Also allow updating basic info if needed
    if (customerName !== undefined) data.customerName = String(customerName);
    if (email !== undefined) data.email = String(email);
    if (phone !== undefined) data.phone = String(phone);
    if (destination !== undefined) data.destination = String(destination);
    if (duration !== undefined) data.duration = String(duration);
    if (travelers !== undefined) data.travelers = String(travelers);
    const requestCaps = resolveItineraryCapabilities((req as any).user?.role);
    if (budget !== undefined && requestCaps.canEditInternalCosts) data.budget = String(budget);
    if (accommodation !== undefined) data.accommodation = String(accommodation);
    const resolvedPrice = netPrice !== undefined ? netPrice : (req.body.customPrice !== undefined ? req.body.customPrice : req.body.estimatedBudget);
    if (resolvedPrice !== undefined && !isNaN(Number(resolvedPrice)) && Number(resolvedPrice) >= 0 && requestCaps.canEditInternalCosts) {
      data.netPrice = Number(resolvedPrice);
    }
    if (req.body.travelStartDate !== undefined) {
      if (!req.body.travelStartDate) data.travelStartDate = null;
      else {
        const parsedStart = new Date(String(req.body.travelStartDate));
        if (!Number.isNaN(parsedStart.getTime())) data.travelStartDate = parsedStart;
      }
    }
    if (req.body.travelEndDate !== undefined) {
      if (!req.body.travelEndDate) data.travelEndDate = null;
      else {
        const parsedEnd = new Date(String(req.body.travelEndDate));
        if (!Number.isNaN(parsedEnd.getTime())) data.travelEndDate = parsedEnd;
      }
    }
    if (adultsCount !== undefined && !isNaN(Number(adultsCount))) data.adultsCount = Number(adultsCount);
    if (childrenCount !== undefined && !isNaN(Number(childrenCount))) data.childrenCount = Number(childrenCount);
    if (arrivalCity !== undefined) data.arrivalCity = arrivalCity ? String(arrivalCity) : null;
    if (transportPreference !== undefined) data.transportPreference = transportPreference ? String(transportPreference) : null;
    if (notes !== undefined) data.notes = notes ? String(notes) : null;

    await guardQuotedTerms(prisma, existing, data);
    const inquiry = await p.inquiry.update({
      where: { id: req.params.id, ...(existing.sourceCta === 'TRIP_REQUEST_WIZARD' ? { updatedAt: existing.updatedAt } : {}) },
      data
    });

    const activity = await p.leadActivity.create({
      data: {
        inquiryId: inquiry.id,
        type: 'PROFILE_UPDATED',
        title: 'Lead profile updated',
        description: `Updated by ${(req as any).user?.name || (req as any).user?.employeeCode || 'Staff'}`,
        performedBy: (req as any).user?.employeeCode || (req as any).user?.name || 'System'
      }
    }).catch(() => null);

    const tenantId = inquiry.organizationId || (req as any).tenantId || null;
    realtimeBus.publish('LEAD_UPDATED', { leadId: inquiry.id, lead: inquiry, organizationId: tenantId }, {
      io: (req as any).io,
      tenantId
    });
    if (activity) {
      realtimeBus.publish('ACTIVITY_LOGGED', { ...activity, inquiry }, { io: (req as any).io, tenantId });
    }
    realtimeBus.publish('new-system-event', {
      type: 'UPDATE',
      message: `Inquiry ${inquiry.customerName || inquiry.id} updated by ${(req as any).user?.name || 'System'}`,
      booking: { ...inquiry, entityType: 'inquiry' },
      timestamp: new Date().toISOString()
    }, { io: (req as any).io, tenantId });

    res.json(inquiry);
  } catch (error: any) {
    if (error instanceof MarketplaceBookingConflict) return res.status(409).json({ error: error.message });
    if (error?.code === 'P2025' || error?.message?.includes('P2025') || (error?.message && error.message.includes('Record to update not found'))) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }
    console.error('Inquiry update error:', (error as any).message);
    res.status(500).json({ error: 'Failed to update inquiry' });
  }
};

export const sendProposal = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const existing = await p.inquiry.findUnique({ where: { id: req.params.id } });
    if (!existing) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }
    if (!canAccessTenantRecord(req as any, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant proposal dispatch denied' });
    }
    
    if (existing.sourceCta === 'TRIP_REQUEST_WIZARD' && await hasAcceptedQuote(prisma, existing.id)) {
      return res.status(409).json({ error: 'The traveller has already accepted a quote for this request.' });
    }
    // 1. Update the status in DB
    const inquiry = await p.inquiry.update({
      where: { id: req.params.id, updatedAt: existing.updatedAt },
      data: { status: 'Quote Sent' }
    });

    // 2. Trigger the manual automation (Email + Socket)
    await notificationService.triggerSendProposal(req.io, inquiry);

    res.json({ success: true, inquiry });
  } catch (error) {
    console.error('Send proposal error:', (error as any).message);
    res.status(500).json({ error: 'Failed to send proposal' });
  }
};

const PREVIEW_BOT_UA =
  /whatsapp|facebookexternalhit|twitterbot|linkedinbot|slackbot|telegrambot|discordbot|googlebot|bingbot|crawler|spider|curl\/|preview/i;
const QUOTE_VIEW_DEDUPE_MS = 5 * 60_000;

function isInternalViewer(req: Request, inquiry: { organizationId?: string | null; agentId?: string | null; assignedTo?: string | null }): boolean {
  if (String(req.query.preview || '') === '1') return true;
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return false;
  const token = authHeader.slice(7).trim();
  if (!token) return false;
  const secrets = [process.env.JWT_SECRET, process.env.BETTER_AUTH_SECRET].filter(Boolean) as string[];
  for (const secret of secrets) {
    try {
      const payload = jwt.verify(token, secret) as { id?: string; role?: string; email?: string; organizationId?: string };
      const role = String(payload?.role || '').toLowerCase();
      if (['admin', 'director', 'operations', 'sales', 'marketing'].includes(role)) return true;
      if (role === 'agent') {
        if (payload.id && inquiry.agentId && payload.id === inquiry.agentId) return true;
        if (payload.organizationId && inquiry.organizationId && payload.organizationId === inquiry.organizationId) return true;
        if (payload.email && inquiry.assignedTo && payload.email.toLowerCase() === inquiry.assignedTo.toLowerCase()) return true;
      }
      return false;
    } catch {
      continue;
    }
  }
  return false;
}

async function recordQuoteOpenTelemetry(
  req: Request,
  inquiry: {
    id: string;
    customerName: string;
    organizationId?: string | null;
    agentId?: string | null;
    assignedTo?: string | null;
    quoteFirstViewedAt?: Date | null;
    quoteLastViewedAt?: Date | null;
    quoteViewCount?: number | null;
  }
) {
  try {
    const ua = String(req.headers['user-agent'] || '');
    if (PREVIEW_BOT_UA.test(ua)) return;
    if (isInternalViewer(req, inquiry)) return;
    const now = new Date();
    const last = inquiry.quoteLastViewedAt ? new Date(inquiry.quoteLastViewedAt) : null;
    if (inquiry.quoteFirstViewedAt && last && now.getTime() - last.getTime() < QUOTE_VIEW_DEDUPE_MS) {
      return;
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.inquiry.updateMany({
        where: { id: inquiry.id, quoteFirstViewedAt: null },
        data: { quoteFirstViewedAt: now },
      });
      await tx.inquiry.update({
        where: { id: inquiry.id },
        data: {
          quoteLastViewedAt: now,
          quoteViewCount: { increment: 1 },
        },
      });
      return tx.inquiry.findUnique({
        where: { id: inquiry.id },
        select: { quoteFirstViewedAt: true, quoteLastViewedAt: true, quoteViewCount: true },
      });
    });

    if (!updated) return;
    const payload = {
      inquiryId: inquiry.id,
      customerName: inquiry.customerName,
      assignedTo: inquiry.assignedTo || null,
      organizationId: inquiry.organizationId || null,
      quoteFirstViewedAt: updated.quoteFirstViewedAt?.toISOString() || now.toISOString(),
      quoteLastViewedAt: updated.quoteLastViewedAt?.toISOString() || now.toISOString(),
      quoteViewCount: updated.quoteViewCount,
    };
    realtimeBus.publish('quote-viewed', payload, {
      tenantId: inquiry.organizationId || null,
      userIds: inquiry.agentId ? [inquiry.agentId] : undefined,
    });
    broadcastSalesEvent('QUOTE_VIEWED', payload);
  } catch (err: any) {
    console.warn('[QuoteTelemetry] Skipped recording quote view:', err?.message || err);
  }
}

export const getPublicInquiryItinerary = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;
    const inquiry = await p.inquiry.findUnique({
      where: { id },
      select: {
        id: true,
        userId:true,
        sourceCta:true,
        intentQuery:true,
        adultsCount:true,
        childrenCount:true,
        travelStartDate:true,
        travelEndDate:true,
        customerName: true,
        destination: true,
        duration: true,
        travelers: true,
        quoteData: true,
        proposalUrl: true,
        status: true,
        leadStage: true,
        netPrice: true,
        organizationId: true,
        agentId: true,
        assignedTo: true,
        quoteFirstViewedAt: true,
        quoteLastViewedAt: true,
        quoteViewCount: true,
        createdAt: true,
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            logo: true,
            phone: true,
            email: true,
            domain: true,
            domainVerifiedAt: true,
            settings: true,
          },
        },
      }
    });

    if (!inquiry) {
      return res.status(404).json({ error: 'Itinerary not found' });
    }

    let parsedBranding: Record<string, any> | null = null;
    if (inquiry.organization?.settings) {
      try {
        const parsed =
          typeof inquiry.organization.settings === 'string'
            ? JSON.parse(inquiry.organization.settings)
            : inquiry.organization.settings;
        if (parsed?.branding && typeof parsed.branding === 'object') {
          parsedBranding = parsed.branding;
        }
      } catch {
        parsedBranding = null;
      }
    }

    const organizationBranding = inquiry.organization
      ? {
          companyName: parsedBranding?.agencyName || inquiry.organization.name,
          logoUrl: parsedBranding?.logoUrl || inquiry.organization.logo || undefined,
          primaryColor: parsedBranding?.primaryColor || undefined,
          phone: parsedBranding?.phone || inquiry.organization.phone || undefined,
          email: inquiry.organization.email || undefined,
          slug: inquiry.organization.slug || undefined,
        }
      : null;

    const {
      organization: _orgSecretFree,
      userId,
      sourceCta,
      intentQuery,
      adultsCount,
      childrenCount,
      agentId: _agentId,
      assignedTo: _assignedTo,
      quoteFirstViewedAt: _firstViewed,
      quoteLastViewedAt: _lastViewed,
      quoteViewCount: _viewCount,
      quoteData: rawQuoteData,
      ...safeInquiry
    } = inquiry;
    // Record honest customer open telemetry (skips link-preview bots, staff previews & 5-min duplicate refreshes).
    // Never leaks telemetry back in the public tourist payload.
    await recordQuoteOpenTelemetry(req, {
      id: inquiry.id,
      customerName: inquiry.customerName,
      organizationId: inquiry.organizationId,
      agentId: _agentId,
      assignedTo: _assignedTo,
      quoteFirstViewedAt: _firstViewed,
      quoteLastViewedAt: _lastViewed,
      quoteViewCount: _viewCount,
    });
    const publicItinerary = sanitizeQuoteDataForPublic(rawQuoteData);
    const quoteData = JSON.stringify(publicItinerary);
    const marketplace = sourceCta === 'TRIP_REQUEST_WIZARD';
    const quote = marketplace && inquiry.organizationId ? await prisma.inquiryQuote.findFirst({
      where:{inquiryId:inquiry.id,organizationId:inquiry.organizationId,status:'ACCEPTED'},
      select:{id:true,currency:true,title:true,priceInr:true,summary:true,inclusionsJson:true,cancellationPolicy:true,validUntil:true},
    }) : null;
    const { id: _quoteId, currency, ...quoteTerms } = quote || {};
    // Only return a booking state, never a private booking or ledger record.
    let bookingStatus: string | null = null;
    let bookingNeedsReview = false;
    let paymentUnderReview = false;
    if (marketplace) {
      const booking = quote ? await linkedBooking(prisma, inquiry, quote) : null;
      if (booking?.paymentVerified) {
        bookingStatus = booking.status;
        bookingNeedsReview = booking.status === 'pending' && booking.details.needsReview === true;
        paymentUnderReview = !['cancelled', 'refunded'].includes(booking.status) &&
          (booking.refundedPaise > 0 || await hasPaymentReview(prisma, inquiry.id));
      } else {
        paymentUnderReview = !!booking || await hasPaymentReview(prisma, inquiry.id);
      }
    } else if (userId && ['PAYMENT_RECEIVED','CONFIRMED','COMPLETED','CANCELLED'].includes(inquiry.leadStage)) {
      const booking = await p.booking.findFirst({
        where:{userId,organizationId:inquiry.organizationId,details:{contains:`"inquiryId":"${inquiry.id}"`}},
        select:{status:true,details:true},orderBy:{createdAt:'desc'},
      });
      try {
        if (booking && JSON.parse(booking.details)?.inquiryId === inquiry.id) bookingStatus = booking.status;
      } catch { /* Legacy unstructured notes cannot establish confirmation. */ }
    }
    const total = Number(inquiry.netPrice);
    res.setHeader('Cache-Control','private, no-store');
    res.json({
      ...safeInquiry,
      quoteData,
      publicItinerary,
      bookingStatus,
      bookingNeedsReview,
      paymentUnderReview,
      acceptedQuote: quote ? quoteTerms : null,
      canPay: canPayProposal(inquiry) && (!marketplace ||
        (!!userId && !bookingStatus && !paymentUnderReview && currency === 'INR' && Number(quote?.priceInr) === total &&
          (!quote?.validUntil || quote.validUntil > new Date()) && await canFulfilRequest(inquiry))),
      depositInr:advanceInr(total),
      ...(organizationBranding ? { organizationBranding } : {}),
    });
  } catch (error: any) {
    console.error('Fetch public itinerary error:', error.message);
    res.status(500).json({ error: 'Failed to fetch itinerary' });
  }
};

/**
 * GET /api/inquiries/:id/itinerary
 * Authenticated endpoint returning normalized v2 itinerary envelope + caller RBAC capabilities.
 */
export const getInquiryItinerary = async (req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store');
    const inquiry = await (prisma as any).inquiry.findUnique({
      where: { id: req.params.id },
      include: {
        organization: {
          select: { id: true, name: true, slug: true, logo: true, phone: true, email: true, settings: true },
        },
      },
    });
    if (!inquiry) return res.status(404).json({ error: 'Inquiry not found' });
    if (!canAccessTenantRecord(req as any, inquiry.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant itinerary access denied' });
    }

    const capabilities = resolveItineraryCapabilities((req as any).user?.role);
    const envelope = capabilities.canViewInternalCosts
      ? parseQuoteDataEnvelope(inquiry.quoteData)
      : sanitizeQuoteDataForPublic(inquiry.quoteData);

    const safeEnvelope =
      envelope || {
        version: 2 as const,
        title: inquiry.destination ? `${inquiry.destination} Curated Itinerary` : 'Custom Kashmir Itinerary',
        summary: '',
        currency: 'INR',
        inclusions: [],
        exclusions: [],
        cancellationPolicy: '',
        days: [],
      };

    res.json({
      inquiryId: inquiry.id,
      leadId: inquiry.leadId || null,
      customerName: inquiry.customerName,
      phone: inquiry.phone,
      email: inquiry.email,
      destination: inquiry.destination,
      duration: inquiry.duration,
      travelers: inquiry.travelers,
      netPrice: Number(inquiry.netPrice || 0),
      status: inquiry.status,
      leadStage: inquiry.leadStage,
      travelStartDate: inquiry.travelStartDate,
      travelEndDate: inquiry.travelEndDate,
      quoteFirstViewedAt: inquiry.quoteFirstViewedAt || null,
      quoteLastViewedAt: inquiry.quoteLastViewedAt || null,
      quoteViewCount: Number(inquiry.quoteViewCount || 0),
      itinerary: safeEnvelope,
      capabilities,
    });
  } catch (error: any) {
    console.error('getInquiryItinerary error:', error.message);
    res.status(500).json({ error: 'Failed to load itinerary' });
  }
};

/**
 * POST /api/inquiries/:id/share-whatsapp
 * Builds strictly customer-safe WhatsApp proposal text, attempts delivery,
 * logs WhatsAppMessage + LeadActivity in CRM, and returns manual wa.me fallback link.
 */
export const shareInquiryItineraryWhatsApp = async (req: Request, res: Response) => {
  try {
    const authUser = (req as any).user;
    const capabilities = resolveItineraryCapabilities(authUser?.role);
    if (!capabilities.canShareWhatsApp) {
      return res.status(403).json({ error: 'Forbidden: Your role cannot share itineraries via WhatsApp.' });
    }

    const inquiry = await (prisma as any).inquiry.findUnique({
      where: { id: req.params.id },
      include: {
        organization: { select: { id: true, name: true, phone: true, settings: true } },
      },
    });
    if (!inquiry) return res.status(404).json({ error: 'Inquiry not found' });
    if (!canAccessTenantRecord(req as any, inquiry.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant WhatsApp share denied' });
    }

    const rawPhone = typeof req.body?.phone === 'string' && req.body.phone.trim() ? req.body.phone.trim() : String(inquiry.phone || '').trim();
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      return res.status(400).json({ error: 'Valid recipient WhatsApp phone number (7–15 digits) is required.' });
    }
    const normalizedPhone = digits.length === 10 ? `91${digits}` : digits;

    const rawMode = String(req.body?.mode || 'FULL_SUMMARY').toUpperCase();
    const mode: WhatsAppShareMode =
      rawMode === 'QUICK_LINK' || rawMode === 'PAYMENT_REMINDER' ? rawMode : 'FULL_SUMMARY';
    const customNote = typeof req.body?.customNote === 'string' ? req.body.customNote.trim().slice(0, 500) : undefined;

    let agencyName = 'Kashvoya';
    if (inquiry.organization?.settings) {
      try {
        const parsed =
          typeof inquiry.organization.settings === 'string'
            ? JSON.parse(inquiry.organization.settings)
            : inquiry.organization.settings;
        if (parsed?.branding?.agencyName) agencyName = String(parsed.branding.agencyName).trim();
        else if (inquiry.organization?.name) agencyName = String(inquiry.organization.name).trim();
      } catch {
        if (inquiry.organization?.name) agencyName = String(inquiry.organization.name).trim();
      }
    } else if (inquiry.organization?.name) {
      agencyName = String(inquiry.organization.name).trim();
    }

    const shareUrl = storefrontUrl(`/itinerary/${encodeURIComponent(inquiry.id)}`).href;
    const publicItinerary = sanitizeQuoteDataForPublic(inquiry.quoteData);
    const totalSellingInr = Number(inquiry.netPrice || 0);
    const depositInr = totalSellingInr > 0 ? advanceInr(totalSellingInr) : null;

    const messageText = buildCustomerWhatsAppSummary({
      customerName: String(inquiry.customerName || 'Traveler'),
      destination: String(inquiry.destination || 'Kashmir'),
      duration: String(inquiry.duration || `${Math.max(1, publicItinerary.days.length)} Days`),
      travelers: String(inquiry.travelers || '2 Guests'),
      sellingPriceInr: totalSellingInr,
      depositInr,
      publicItinerary,
      shareUrl,
      agencyName,
      mode,
      customNote,
    });

    const delivered = await WhatsAppWorkflowEngine.executeWhatsAppSenderNode(normalizedPhone, messageText).catch(() => false);
    const actorName = authUser?.name || authUser?.email || authUser?.employeeCode || 'Sales Specialist';
    const actorId = authUser?.id || null;
    const recordStatus = delivered ? 'SENT' : 'PENDING';

    const [savedMessage] = await prisma.$transaction([
      prisma.whatsAppMessage.create({
        data: {
          customerPhone: `+${normalizedPhone}`,
          direction: 'OUTBOUND',
          content: messageText,
          inquiryId: inquiry.id,
          organizationId: inquiry.organizationId || null,
          senderId: actorId,
          senderName: actorName,
          status: recordStatus,
        },
      }),
      prisma.leadActivity.create({
        data: {
          inquiryId: inquiry.id,
          organizationId: inquiry.organizationId || null,
          type: 'WHATSAPP_SENT',
          title: delivered
            ? `Itinerary shared via WhatsApp (${mode})`
            : `Itinerary WhatsApp handoff prepared (${mode})`,
          description: `Shared with +${normalizedPhone} by ${actorName}. Link: ${shareUrl}`,
          performedBy: actorName,
        },
      }),
      prisma.inquiry.update({
        where: { id: inquiry.id },
        data: { lastContactedAt: new Date() },
      }),
    ]);

    const tenantId = inquiry.organizationId || (req as any).tenantId || null;
    realtimeBus.publish('whatsapp-message-sent', savedMessage, {
      io: realtimeBus.getIo((req as any).io),
      tenantId,
    });

    const manualFallbackUrl = `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(messageText)}`;
    res.status(200).json({
      success: true,
      delivered: Boolean(delivered),
      status: recordStatus,
      shareUrl,
      manualFallbackUrl,
      messageText,
      whatsappMessage: savedMessage,
    });
  } catch (error: any) {
    console.error('shareInquiryItineraryWhatsApp error:', error.message);
    res.status(500).json({ error: 'Failed to prepare WhatsApp itinerary share.' });
  }
};

export const deleteInquiry = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const { id } = req.params;

    const existing = await p.inquiry.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Inquiry not found' });
    }
    if (!canAccessTenantRecord(req as any, existing.organizationId)) {
      return res.status(403).json({ error: 'Forbidden: Cross-tenant inquiry deletion denied' });
    }
    if (existing.sourceCta === 'TRIP_REQUEST_WIZARD' &&
        (await hasAcceptedQuote(prisma, existing.id) || await hasPaymentReview(prisma, existing.id))) {
      return res.status(409).json({ error: 'Retain this inquiry for its accepted quote and payment history.' });
    }

    await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Inquiry" WHERE id=${existing.id} FOR UPDATE`;
      const stays = await tx.hotelReservation.findMany({where:{inquiryId:existing.id},orderBy:{hotelId:'asc'}});
      for (const stay of stays) {
        if (!canAccessTenantRecord(req as any,stay.organizationId) || !canAccessScopedHotel((req as any).user,stay.hotelId) ||
            stay.idempotencyKey?.startsWith('marketplace:') || ['Checked-In','Checked-Out'].includes(stay.status)) {
          throw new InventoryConflictError('Review the linked reservations before deleting this inquiry.');
        }
        await tx.hotelReservation.delete({where:{id:stay.id,updatedAt:stay.updatedAt,status:stay.status}});
        if (!['Cancelled','Rejected'].includes(stay.status)) await releaseHotelInventory(tx,stay);
      }
      await tx.inquiry.delete({where:{id:existing.id,updatedAt:existing.updatedAt}});
    });

    const tenantId = existing.organizationId || (req as any).tenantId || null;
    realtimeBus.publish('LEAD_DELETED', { id, organizationId: tenantId }, { io: (req as any).io, tenantId });
    realtimeBus.publish('new-system-event', {
      type: 'DELETE',
      message: `Inquiry ${existing.customerName || id} permanently deleted from database`,
      booking: { id, entityType: 'inquiry' },
      timestamp: new Date().toISOString()
    }, { io: (req as any).io, tenantId });

    res.json({ success: true, message: 'Inquiry permanently deleted' });
  } catch (error: any) {
    if (error instanceof InventoryConflictError) return res.status(409).json(inventoryConflict(error));
    if (error?.code === 'P2025') return res.status(409).json({ error: 'The inquiry changed. Refresh before deleting.' });
    console.error('Delete inquiry error:', error.message);
    res.status(500).json({ error: 'Failed to delete inquiry' });
  }
};

/**
 * Track customer search and optionally enqueue an automated AI remarketing nudge
 */
export const trackCustomerSearchIntent = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const {
      customerName,
      customerPhone,
      customerEmail,
      searchType = 'HOTEL',
      destination,
      checkIn,
      checkOut,
      guestsCount = 2,
      roomsCount = 1,
      budgetTier,
      searchedEntity,
      metadata,
      delaySeconds = 1800 // 30 mins
    } = req.body;

    const userId = (req as any).user?.id || null;

    const searchIntent = await p.customerSearchIntent.create({
      data: {
        userId,
        customerName: customerName || null,
        customerPhone: customerPhone || null,
        customerEmail: customerEmail || null,
        searchType,
        destination: destination || null,
        checkIn: checkIn ? new Date(checkIn) : null,
        checkOut: checkOut ? new Date(checkOut) : null,
        guestsCount: Number(guestsCount) || 2,
        roomsCount: Number(roomsCount) || 1,
        budgetTier: budgetTier || null,
        searchedEntity: searchedEntity || null,
        metadata: metadata ? JSON.stringify(metadata) : null,
        status: (customerPhone || customerEmail) ? 'NUDGE_ENQUEUED' : 'SEARCHED'
      }
    });

    // If contact is provided, schedule automated AI remarketing follow-up
    let jobResult: any = null;
    if (customerPhone || customerEmail) {
      jobResult = await emailQueueService.enqueueSearchNudge({
        searchIntentId: searchIntent.id,
        customerName,
        customerPhone,
        customerEmail,
        searchType,
        searchedEntity,
        destination,
        checkIn,
        checkOut,
        budgetTier,
        guestsCount,
        delaySeconds: Number(delaySeconds) || 1800,
        io: (req as any).io
      });
    }

    res.status(201).json({
      success: true,
      searchIntentId: searchIntent.id,
      enqueued: Boolean(jobResult?.enqueued),
      message: 'Search intent logged. AI nudge scheduled if customer abandons.'
    });
  } catch (error: any) {
    console.error('Track search intent error:', error.message);
    res.status(500).json({ error: 'Failed to track search intent' });
  }
};

/**
 * Fetch recent search intents for operations visibility
 */
export const getCustomerSearchIntents = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const { status, limit = 50 } = req.query;
    const where: any = {};
    if (status) where.status = String(status);

    const intents = await p.customerSearchIntent.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: Number(limit) || 50,
      include: { inquiry: true }
    });

    res.json(intents);
  } catch (error: any) {
    console.error('Fetch search intents error:', error.message);
    res.status(500).json({ error: 'Failed to fetch search intents' });
  }
};

/**
 * Manually trigger direct search nudge for a specific logged search intent
 */
export const triggerDirectSearchNudge = async (req: Request, res: Response) => {
  try {
    const p = prisma as any;
    const id = String(req.params.id);

    const intent = await p.customerSearchIntent.findUnique({
      where: { id }
    });

    if (!intent) {
      return res.status(404).json({ error: 'Search intent record not found' });
    }

    const result = await emailQueueService.processCustomerSearchNudge({
      searchIntentId: intent.id,
      customerName: intent.customerName,
      customerPhone: intent.customerPhone,
      customerEmail: intent.customerEmail,
      searchType: intent.searchType,
      searchedEntity: intent.searchedEntity,
      destination: intent.destination,
      checkIn: intent.checkIn,
      checkOut: intent.checkOut,
      budgetTier: intent.budgetTier,
      guestsCount: intent.guestsCount,
      io: (req as any).io
    });

    res.json({
      success: true,
      message: 'Direct AI Customer Nudge dispatched successfully!',
      result
    });
  } catch (error: any) {
    console.error('Direct search nudge error:', error.message);
    res.status(500).json({ error: 'Failed to trigger customer nudge' });
  }
};
