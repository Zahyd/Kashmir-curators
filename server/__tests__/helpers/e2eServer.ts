import http from 'node:http';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import { Server as SocketIOServer } from 'socket.io';

// The harness imports the notification service, which binds its transport on load.
process.env.KC_E2E_MAIL = 'true';
const { resetTestState, inMemoryPrisma }: typeof import('./testHarness') = require('./testHarness');

// Exercise the real payment-link controller with a local, deterministic gateway.
// Only the Playwright browser sees this URL and intercepts it before navigation.
process.env.RAZORPAY_KEY_ID = 'rzp_test_storefront';
process.env.RAZORPAY_KEY_SECRET = 'storefront-test-key';
process.env.RAZORPAY_WEBHOOK_SECRET = 'storefront-test-webhook';
process.env.FRONTEND_URL = `http://127.0.0.1:${process.env.E2E_UI_PORT || '5174'}`;
const testFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (input !== 'https://api.razorpay.com/v1/payment_links') return testFetch(input, init);
  const { amount, currency, notes, callback_url } = JSON.parse(String(init?.body));
  const id = `plink_${notes.quoteId}`;
  const query = new URLSearchParams({
    amount,
    currency,
    inquiryId: notes.inquiryId,
    quoteId: notes.quoteId,
    ...(notes.holdId ? { holdId: notes.holdId } : {}),
    callback: callback_url,
  });
  return Response.json({ id, short_url: `https://rzp.io/test-checkout?${query}` });
};

const { configureSocketServer } = require('../../src/lib/socketSetup');
const { realtimeBus } = require('../../src/lib/realtimeBus');
const { tenantMiddleware } = require('../../src/middleware/tenantMiddleware');
const { requestCorrelationMiddleware } = require('../../src/middleware/requestCorrelation');
const { centralizedErrorHandler } = require('../../src/middleware/errorHandler');
const authRoutes = require('../../src/routes/authRoutes').default;
const agentRoutes = require('../../src/routes/agentRoutes').default;
const bookingRoutes = require('../../src/routes/bookingRoutes').default;
const salesRoutes = require('../../src/routes/salesRoutes').default;
const crmRoutes = require('../../src/routes/crmRoutes').default;
const inquiryRoutes = require('../../src/routes/inquiryRoutes').default;
const paymentRoutes = require('../../src/routes/paymentRoutes').default;
const notificationRoutes = require('../../src/routes/notificationRoutes').default;
const metaLeadRoutes = require('../../src/routes/metaLeadRoutes').default;
const attendanceRoutes = require('../../src/routes/attendanceRoutes').default;
const financeRoutes = require('../../src/routes/financeRoutes').default;
const userRoutes = require('../../src/routes/userRoutes').default;
const hotelRoutes = require('../../src/routes/hotelRoutes').default;
const hotelReservationRoutes = require('../../src/routes/hotelReservationRoutes').default;
const vendorRoutes = require('../../src/routes/vendorRoutes').default;
const organizationRoutes = require('../../src/routes/organizationRoutes').default;
const auditRoutes = require('../../src/routes/auditRoutes').default;
const disruptionRoutes = require('../../src/routes/disruptionRoutes').default;
const aiRoutes = require('../../src/routes/aiRoutes').default;
const siteContentRoutes = require('../../src/routes/siteContentRoutes').default;
const advisoryRoutes = require('../../src/routes/advisoryRoutes').default;
const dashboardRoutes = require('../../src/routes/dashboardRoutes').default;
const cabRoutes = require('../../src/routes/cabRoutes').default;
const driverRoutes = require('../../src/routes/driverRoutes').default;
const portalAccessRoutes = require('../../src/routes/portalAccessRoutes').default;
const packageRoutes = require('../../src/routes/packageRoutes').default;
const weatherRoutes = require('../../src/routes/weatherRoutes').default;
const testimonialRoutes = require('../../src/routes/testimonialRoutes').default;
const faqRoutes = require('../../src/routes/faqRoutes').default;
const flightRoutes = require('../../src/routes/flightRoutes').default;
const walletRoutes = require('../../src/routes/walletRoutes').default;
const marketplaceRoutes = require('../../src/routes/marketplaceRoutes').default;
const travelerRoutes = require('../../src/routes/travelerRoutes').default;
const safetyCardRoutes = require('../../src/routes/safetyCardRoutes').default;
const blogRoutes = require('../../src/routes/blogRoutes').default;
const curatorRoutes = require('../../src/routes/curatorRoutes').default;
const commerceRoutes = require('../../src/routes/commerceRoutes').default;
const phase3Routes = require('../../src/routes/phase3Routes').default;
const { notificationService } = require('../../src/services/notificationService');

const capturedRecoveryCodes = new Map<string, string>();
const receptionEmails = new Map<string, { to: string; url: string }>();
const sendTrackedEmail = notificationService.sendTrackedEmail.bind(notificationService);
notificationService.sendTrackedEmail = async (email: { reservationId: string; to: string; html: string; idempotencyKey?: string }) => {
  const receipt = await sendTrackedEmail(email);
  if (receipt.success && !receipt.alreadySent && email.idempotencyKey?.startsWith('marketplace-confirmation:')) {
    const link = email.html.match(/href="([^"]*\/hospitality\?tab=reception[^"]+)"/);
    if (link) receptionEmails.set(email.reservationId, { to: email.to, url: link[1].replace(/&amp;/g, '&') });
  }
  return receipt;
};
const originalSendCustomerEmail = notificationService.sendCustomerEmail.bind(notificationService);
notificationService.sendCustomerEmail = async (to: string, subject: string, html: string) => {
  const match = String(html || '').match(/\b(\d{6})\b/);
  if (to && match) {
    capturedRecoveryCodes.set(String(to).trim().toLowerCase(), match[1]);
  }
  return originalSendCustomerEmail(to, subject, html);
};

async function seedBaselineData() {
  resetTestState();
  capturedRecoveryCodes.clear();
  receptionEmails.clear();

  await inMemoryPrisma.organization.create({
    data: {
      id: 'kc-primary-dmc',
      name: 'Kashmir Curators Core Operating System',
      slug: 'kashmir-curators',
      type: 'DMC_PLATFORM',
      status: 'ACTIVE',
      tier: 'ENTERPRISE',
      isMarketplaceVerified: true,
    }
  });

  await inMemoryPrisma.organization.create({
    data: {
      id: 'org-e2e-operator',
      name: 'Alpine Kashmir Travels',
      slug: 'alpine-kashmir-travels',
      type: 'AGENCY',
      city: 'Srinagar',
      status: 'ACTIVE',
      tier: 'PRO_DMC',
      isMarketplaceVerified: true,
      settings: JSON.stringify({
        branding: {
          agencyName: 'Alpine Kashmir Travels',
          tagline: 'J&K Department of Tourism Registered Expedition & Houseboat Operator',
          operatingSince: '2011',
          licenseNumber: 'JK-DOT-2011-044',
        },
      }),
    },
  });

  await Promise.all([
    inMemoryPrisma.user.create({
      data: {
        id: 'u-admin-001',
        name: 'Director 001',
        email: 'admin001@thekashmircurators.com',
        role: 'admin',
        employeeCode: 'ADMIN001',
        isOnline: true,
        leadCapacity: 10,
        organizationId: 'kc-primary-dmc'
      }
    }),
    inMemoryPrisma.user.create({
      data: {
        id: 'u-sales-001',
        name: 'Executive 001',
        email: 'sales001@thekashmircurators.com',
        role: 'sales',
        employeeCode: 'SALES001',
        isOnline: true,
        leadCapacity: 8,
        organizationId: 'kc-primary-dmc'
      }
    }),
    inMemoryPrisma.user.create({
      data: {
        id: 'u-sales-002',
        name: 'Executive 002',
        email: 'sales002@thekashmircurators.com',
        role: 'sales',
        employeeCode: 'SALES002',
        isOnline: true,
        leadCapacity: 8,
        organizationId: 'kc-primary-dmc'
      }
    }),
    inMemoryPrisma.user.create({
      data: {
        id: 'u-ops-001',
        name: 'Ops Manager 001',
        email: 'ops001@thekashmircurators.com',
        role: 'operations',
        employeeCode: 'OPS001',
        isOnline: true,
        leadCapacity: 10,
        organizationId: 'kc-primary-dmc'
      }
    }),
    inMemoryPrisma.user.create({
      data: {
        id: 'u-fin-001',
        name: 'Finance Director 001',
        email: 'fin001@thekashmircurators.com',
        role: 'finance',
        employeeCode: 'FIN001',
        isOnline: true,
        leadCapacity: 5,
        organizationId: 'kc-primary-dmc'
      }
    })
  ]);

  await inMemoryPrisma.hotel.create({
    data: {
      id: 'h-houseboat-1',
      name: 'Nigeen Royal Cedar Houseboat',
      location: 'Srinagar',
      category: 'Luxury Houseboat',
      starRating: 5,
      pricePerNight: 12000,
      rating: 4.9,
      amenities: JSON.stringify(['Bukhari Wood Heating', 'Shikara Crossing Included']),
      roomTypes: JSON.stringify(['Royal Cedar Suite', 'Heritage Lake Deck']),
      image: 'https://images.unsplash.com/photo-1566837493203-d2d46e01a5d6?auto=format&fit=crop&q=80&w=800',
      description: 'Heritage cedar houseboat overlooking Nigeen Lake.',
      contactName: 'Ghulam Nabi Dar',
      contactPhone: '+919906112233',
      contactEmail: 'nigeencedar@kashmirhotels.test',
      receptionEmail: 'reception@nigeencedar.test',
      reservationsEmail: 'reservations@nigeencedar.test',
      whatsappNumber: '+919906112233',
      managerName: 'Ghulam Nabi Dar',
      bankName: 'Jammu & Kashmir Bank',
      bankAccountName: 'Nigeen Royal Cedar Houseboat Pvt Ltd',
      bankAccountNumber: '0011010100045123',
      bankIfsc: 'JAKA0SRINAG',
      paymentTerms: 'Weekly Friday NEFT',
      commissionStructure: '15% B2B Partner Commission',
      isActive: true
    }
  });

  const driverPasswordHash = await bcrypt.hash('DriverPass123!', 10);
  await inMemoryPrisma.user.create({
    data: {
      id: 'u-driver-001',
      name: 'Imran Bashir Mir',
      email: 'driver001@kashmircabs.test',
      password: driverPasswordHash,
      role: 'driver',
      employeeCode: 'DRV-E2E-001',
      phone: '+919906778801',
      isOnline: true
    }
  });

  await inMemoryPrisma.driverProfile.create({
    data: {
      id: 'dp-driver-001',
      userId: 'u-driver-001',
      licenseNumber: 'JK01-2021-889911',
      vehicleRegNo: 'JK01C-4099',
      status: 'AVAILABLE',
      approvalStatus: 'APPROVED',
      rating: 4.92,
      tripsCompleted: 148,
      earnings: 24500,
      availableBalance: 8400,
      acceptanceRate: 97,
      offersReceived: 32,
      offersAccepted: 31,
      onlineMinutesToday: 185,
      psvBadgeNumber: 'PSV-SXR-882',
      unionName: 'All Kashmir Taxi Federation (AKTF)',
      unionBadgeNumber: 'AKTF-SXR-9012',
      upiId: 'imran.mir@okaxis',
      activeVehicleId: 'cab-e2e-innova',
      currentLat: 34.0837,
      currentLng: 74.7973,
      currentSector: 'Srinagar Dal Lake / SXR Hub',
      lastPingAt: new Date()
    }
  });

  await inMemoryPrisma.cab.create({
    data: {
      id: 'cab-e2e-innova',
      name: 'Toyota Innova Crysta',
      type: 'SUV_SNOW_CHAINS',
      capacity: 6,
      luggageCapacity: 5,
      pricePerKm: 22,
      basePrice: 2800,
      image: 'https://images.unsplash.com/photo-1549317661-bd32c8ce0db2?auto=format&fit=crop&q=80&w=600',
      features: JSON.stringify(['Snow Chains Equipped', '4x4 Winter Drivetrain', 'Police Verified Chauffeur']),
      isActive: true,
      plateNumber: 'JK01C-4099',
      snowChains: true,
      fourWheelDrive: true,
      skiRack: true,
      multiDayAvailable: true,
      ownership: 'DRIVER_PARTNER',
      verificationStatus: 'APPROVED',
      unionName: 'All Kashmir Taxi Federation (AKTF)',
      unionBadgeNumber: 'AKTF-SXR-9012',
      unionVerified: true,
      touristPermitNo: 'JK-TD-9941',
      commercialRcNumber: 'JK01C-RC-4099',
      rcVerified: true,
      permitVerified: true,
      insuranceValid: true,
      driverProfileId: 'dp-driver-001',
      rateCard: JSON.stringify({
        airportTransfer: 1850,
        railwayTransfer: 1650,
        gulmargTransfer: 3950,
        pahalgamTransfer: 4200,
        sonamargTransfer: 4100,
        doodhpathriTransfer: 2800,
        localSightseeing: 2500,
        snowChainSurcharge: 650,
        snowChainActive: true,
        heaterSurcharge: 300,
        heaterActive: false,
        nightSurcharge: 500
      })
    }
  });

  await inMemoryPrisma.portalAccessKey.create({
    data: {
      id: 'pak-e2e-drv-001',
      portalType: 'DRIVER',
      accessKey: 'KC-DRV-E2E001',
      assignedName: 'Imran Bashir Mir',
      assignedContact: '+919906778801',
      designation: 'Senior Snow-Chain Pilot',
      propertyScope: 'ALL',
      userId: 'u-driver-001',
      status: 'ACTIVE'
    }
  });

  await inMemoryPrisma.user.create({
    data: {
      id: 'u-driver-pending',
      name: 'Tariq Ahmad Shah',
      email: 'pendingdriver@kashmircabs.test',
      password: driverPasswordHash,
      role: 'driver',
      employeeCode: 'DRV-E2E-PENDING',
      phone: '+919906778899',
      isOnline: false
    }
  });

  await inMemoryPrisma.driverProfile.create({
    data: {
      id: 'dp-driver-pending',
      userId: 'u-driver-pending',
      licenseNumber: 'JK01-2024-112233',
      vehicleRegNo: 'JK04B-7711',
      status: 'OFFLINE',
      approvalStatus: 'PENDING_APPROVAL',
      unionName: 'Tangmarg Alpine Taxi Union',
      unionBadgeNumber: 'TATU-445',
      psvBadgeNumber: 'PSV-TGM-118'
    }
  });

  const touristPasswordHash = await bcrypt.hash('TouristPass123!', 10);
  await inMemoryPrisma.user.create({
    data: {
      id: 'u-tourist-001',
      name: 'Aarav Mehta',
      email: 'tourist001@kashmircabs.test',
      password: touristPasswordHash,
      role: 'user',
      phone: '+919811002233'
    }
  });

  const agentOrg = await inMemoryPrisma.organization.create({
    data: {
      id: 'org-zahid-travels',
      name: 'Zahid Travels',
      slug: 'zahid-travels',
      type: 'AGENCY',
      status: 'ACTIVE',
      tier: 'PROFESSIONAL',
      email: 'agent001@zahidtravels.test',
      phone: '+919906000001'
    }
  });

  const agentPasswordHash = await bcrypt.hash('AgentPass123!', 10);
  await inMemoryPrisma.user.create({
    data: {
      id: 'u-agent-001',
      name: 'Zahid',
      email: 'agent001@zahidtravels.test',
      password: agentPasswordHash,
      role: 'agent',
      phone: '+919906000001',
      organizationId: agentOrg.id,
      isOnline: true
    }
  });

  await inMemoryPrisma.agentProfile.create({
    data: {
      id: 'ap-agent-001',
      userId: 'u-agent-001',
      organizationId: agentOrg.id,
      companyName: 'Zahid Travels',
      licenseNumber: 'JK-TRC-8647',
      agentCode: 'AGT-PARTNER-8647',
      commissionPct: 12.0,
      status: 'APPROVED',
      plan: 'PRO_DMC',
      billingCycle: 'MONTHLY'
    }
  });

  // --- Vendor Partner Hub E2E Fixtures (Verified, Pending, Rejected) ---
  const vendorPasswordHash = await bcrypt.hash('VendorPass123!', 10);
  await Promise.all([
    inMemoryPrisma.user.create({
      data: {
        id: 'u-vendor-001',
        name: 'Ghulam Nabi Dar',
        email: 'vendor001@kashmirhotels.test',
        password: vendorPasswordHash,
        role: 'supplier',
        phone: '+919906112233',
      },
    }),
    inMemoryPrisma.user.create({
      data: {
        id: 'u-vendor-pending',
        name: 'Tariq Ahmad Magray',
        email: 'pendingvendor@kashmircabs.test',
        password: await bcrypt.hash('PendingPass123!', 10),
        role: 'user',
        phone: '+919419044556',
      },
    }),
    inMemoryPrisma.user.create({
      data: {
        id: 'u-vendor-rejected',
        name: 'Sanaulla Bhat',
        email: 'rejectedvendor@kashmir.test',
        password: await bcrypt.hash('RejectedPass123!', 10),
        role: 'user',
        phone: '+919419077889',
      },
    }),
  ]);

  await Promise.all([
    inMemoryPrisma.supplier.create({
      data: {
        id: 'sup-vendor-001',
        companyName: 'Nigeen Royal Cedar Houseboat',
        contactPerson: 'Ghulam Nabi Dar',
        email: 'vendor001@kashmirhotels.test',
        phone: '+919906112233',
        type: 'HOTEL',
        location: 'Srinagar',
        verificationStatus: 'VERIFIED',
        categoryDetails: JSON.stringify({ accommodationType: 'Luxury Resort', unitCount: 16 }),
        userId: 'u-vendor-001',
      },
    }),
    inMemoryPrisma.supplier.create({
      data: {
        id: 'sup-vendor-pending',
        companyName: 'Gulmarg Alpine Fleet',
        contactPerson: 'Tariq Ahmad Magray',
        email: 'pendingvendor@kashmircabs.test',
        phone: '+919419044556',
        type: 'CAB',
        location: 'Gulmarg',
        verificationStatus: 'PENDING',
        categoryDetails: JSON.stringify({ vehicleType: 'Toyota Innova Crysta', seatingCapacity: 6 }),
        userId: 'u-vendor-pending',
      },
    }),
    inMemoryPrisma.supplier.create({
      data: {
        id: 'sup-vendor-rejected',
        companyName: 'Pahalgam Cedar Homestay',
        contactPerson: 'Sanaulla Bhat',
        email: 'rejectedvendor@kashmir.test',
        phone: '+919419077889',
        type: 'HOMESTAY',
        location: 'Pahalgam',
        verificationStatus: 'REJECTED',
        remarks: 'Upload updated tourism registration number.',
        categoryDetails: JSON.stringify({ accommodationType: 'Timber Cottage', unitCount: 5 }),
        userId: 'u-vendor-rejected',
      },
    }),
  ]);

  await inMemoryPrisma.inquiry.create({
    data: {
      id: 'e2e-agent-lead-1',
      leadId: 'KC-AGT-201',
      agentId: 'u-agent-001',
      organizationId: agentOrg.id,
      customerName: 'Faisal Lone',
      phone: '+919900112299',
      email: 'faisal.lone@example.com',
      destination: 'Kashmir',
      duration: '5 Days',
      adultsCount: 2,
      childrenCount: 0,
      travelers: '2 Adults',
      budget: '₹75,000',
      netPrice: 75000,
      priority: 'HIGH',
      leadStage: 'CLAIMED',
      status: 'Pending Curation',
      assignedTo: 'agent001@zahidtravels.test'
    }
  });

  await inMemoryPrisma.inquiry.create({
    data: {
      id: 'e2e-lead-unclaimed',
      leadId: 'KC-E2E-101',
      customerName: 'Zoya Khan',
      phone: '+919900112201',
      email: 'zoya.khan@example.com',
      destination: 'Gulmarg & Dal Lake',
      duration: '5N / 6D',
      adultsCount: 2,
      childrenCount: 0,
      travelers: '2 Adults',
      budget: '₹95,000',
      netPrice: 95000,
      priority: 'HIGH',
      leadStage: 'NEW_LEAD',
      status: 'New',
      assignedTo: null,
      organizationId: 'kc-primary-dmc'
    }
  });

  await inMemoryPrisma.inquiry.create({
    data: {
      id: 'e2e-lead-claimed',
      leadId: 'KC-E2E-102',
      customerName: 'Rohan Kapoor',
      phone: '+919900112202',
      email: 'rohan.kapoor@example.com',
      destination: 'Pahalgam Valley',
      duration: '6 Days',
      adultsCount: 4,
      childrenCount: 0,
      travelers: '4 Adults',
      budget: '₹1,25,000',
      netPrice: 125000,
      priority: 'HIGH',
      leadStage: 'CLAIMED',
      status: 'Pending Curation',
      assignedTo: 'SALES001',
      organizationId: 'kc-primary-dmc'
    }
  });

  await inMemoryPrisma.inquiry.create({
    data: {
      id: 'e2e-lead-meta',
      leadId: 'KC-E2E-103',
      customerName: 'Amina Al-Fayed',
      phone: '+971501234567',
      email: 'amina@example.ae',
      destination: 'Srinagar Heritage & Sonamarg',
      duration: '7 Days',
      adultsCount: 2,
      childrenCount: 0,
      travelers: '2 Adults',
      budget: '₹1,85,000',
      netPrice: 185000,
      priority: 'HIGH',
      leadStage: 'QUOTE_SENT',
      status: 'Ready for Review',
      sourceCta: 'META_INSTAGRAM_AD',
      assignedTo: 'SALES001',
      organizationId: 'kc-primary-dmc'
    }
  });

  await inMemoryPrisma.notification.create({
    data: {
      id: 'e2e-notif-1',
      title: 'Priority E2E Inquiry',
      message: 'Zoya Khan awaiting immediate Gulmarg callback',
      type: 'inquiry',
      priority: 'high',
      link: '/sales/portal?tab=live-leads&inquiryId=e2e-lead-unclaimed',
      read: false
    }
  });

  // --- Hospitality Portal E2E Fixtures ---
  const now = new Date();
  const dayMs = 24 * 60 * 60 * 1000;
  const yesterday = new Date(now.getTime() - dayMs);
  const in1Day = new Date(now.getTime() + dayMs);
  const in2Days = new Date(now.getTime() + 2 * dayMs);
  const in3Days = new Date(now.getTime() + 3 * dayMs);
  const in4Days = new Date(now.getTime() + 4 * dayMs);
  const in5Days = new Date(now.getTime() + 5 * dayMs);
  const in7Days = new Date(now.getTime() + 7 * dayMs);
  const todayCheckIn = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 14, 0, 0);
  const todayLate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 0);
  const todayKolkata = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  await Promise.all([
    inMemoryPrisma.portalAccessKey.create({
      data: {
        id: 'pak-e2e-hosp-alpha',
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-ALPHA1',
        assignedName: 'Reservation Desk Officer',
        assignedContact: 'operations@kashmircurators.com',
        designation: 'Senior Reservation Officer',
        propertyScope: 'ALL',
        status: 'ACTIVE'
      }
    }),
    inMemoryPrisma.portalAccessKey.create({
      data: {
        id: 'pak-e2e-hosp-001',
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-E2E001',
        assignedName: 'Amina Hospitality Desk',
        assignedContact: '+919906554433',
        designation: 'Front Desk Coordinator',
        propertyScope: 'ALL',
        status: 'ACTIVE'
      }
    }),
    inMemoryPrisma.portalAccessKey.create({
      data: {
        id: 'pak-e2e-hosp-revoked',
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-REVOKED',
        assignedName: 'Revoked Desk Officer',
        assignedContact: 'revoked@kashmirhotels.test',
        designation: 'Former Coordinator',
        propertyScope: 'ALL',
        status: 'REVOKED'
      }
    }),
    inMemoryPrisma.portalAccessKey.create({
      data: {
        id: 'pak-e2e-hosp-expired',
        portalType: 'HOSPITALITY',
        accessKey: 'KC-HOSP-EXPIRED',
        assignedName: 'Expired Desk Officer',
        assignedContact: 'expired@kashmirhotels.test',
        designation: 'Temp Coordinator',
        propertyScope: 'ALL',
        status: 'ACTIVE',
        expiresAt: yesterday
      }
    })
  ]);

  await inMemoryPrisma.hotel.create({
    data: {
      id: 'h-hotel-gulmarg-1',
      name: 'Khyber Alpine Heritage Resort',
      location: 'Gulmarg',
      category: '5-Star Ski Resort',
      starRating: 5,
      pricePerNight: 18500,
      rating: 4.8,
      amenities: JSON.stringify(['Central Heating', 'Gondola Slopeside', '24/7 Power Backup', 'Wazwan Restaurant']),
      roomTypes: JSON.stringify(['Alpine Luxury Room', 'Pinewood Premier Suite']),
      image: 'https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?auto=format&fit=crop&q=80&w=800',
      description: 'Ski-in alpine resort overlooking Gulmarg peaks.',
      contactName: 'Tariq Bhat',
      contactPhone: '+919906445566',
      contactEmail: 'frontdesk@khyberalpine.test',
      receptionEmail: 'frontdesk@khyberalpine.test',
      reservationsEmail: 'reservations@khyberalpine.test',
      whatsappNumber: '+919906445566',
      managerName: 'Tariq Bhat',
      bankName: 'Jammu & Kashmir Bank',
      bankAccountName: 'Khyber Alpine Heritage LLP',
      bankAccountNumber: '0022010100099881',
      bankIfsc: 'JAKA0GULMAR',
      paymentTerms: 'Weekly Friday NEFT',
      commissionStructure: '18% B2B Partner Commission',
      isActive: true,
      organizationId: 'kc-primary-dmc'
    }
  });

  await Promise.all([
    inMemoryPrisma.roomCategory.create({
      data: {
        id: 'rc-nigeen-suite',
        hotelId: 'h-houseboat-1',
        name: 'Royal Cedar Suite',
        basePrice: 12000,
        capacity: 2,
        maxOccupancy: 3,
        amenities: JSON.stringify(['Bukhari Wood Heating', 'Lake Balcony', 'King Bed'])
      }
    }),
    inMemoryPrisma.roomCategory.create({
      data: {
        id: 'rc-nigeen-deck',
        hotelId: 'h-houseboat-1',
        name: 'Heritage Lake Deck',
        basePrice: 15500,
        capacity: 3,
        maxOccupancy: 4,
        amenities: JSON.stringify(['Private Shikara Deck', 'Electric Warmer', 'Butler Service'])
      }
    }),
    inMemoryPrisma.roomCategory.create({
      data: {
        id: 'rc-khyber-alpine',
        hotelId: 'h-hotel-gulmarg-1',
        name: 'Alpine Luxury Room',
        basePrice: 18500,
        capacity: 2,
        maxOccupancy: 3,
        amenities: JSON.stringify(['Central Heating', 'Gondola View', 'Heated Bathroom'])
      }
    }),
    inMemoryPrisma.roomCategory.create({
      data: {
        id: 'rc-khyber-suite',
        hotelId: 'h-hotel-gulmarg-1',
        name: 'Pinewood Premier Suite',
        basePrice: 26000,
        capacity: 4,
        maxOccupancy: 5,
        amenities: JSON.stringify(['Panoramic Meadow View', 'Private Fireplace', 'Executive Lounge'])
      }
    })
  ]);

  await Promise.all([
    inMemoryPrisma.hotelRoom.create({
      data: {
        id: 'rm-hb-101',
        hotelId: 'h-houseboat-1',
        categoryId: 'rc-nigeen-suite',
        roomNumber: '101',
        floor: 'Main Deck',
        status: 'AVAILABLE',
        operationalStatus: 'AVAILABLE_CLEAN',
        housekeeping: 'CLEAN',
        bukhariActive: true,
        electricWarmerActive: true
      }
    }),
    inMemoryPrisma.hotelRoom.create({
      data: {
        id: 'rm-hb-102',
        hotelId: 'h-houseboat-1',
        categoryId: 'rc-nigeen-deck',
        roomNumber: '102',
        floor: 'Upper Deck',
        status: 'OCCUPIED',
        operationalStatus: 'OCCUPIED',
        housekeeping: 'CLEAN',
        bukhariActive: true,
        electricWarmerActive: false,
        currentReservationId: 'res-hosp-checkedin'
      }
    }),
    inMemoryPrisma.hotelRoom.create({
      data: {
        id: 'rm-hb-103',
        hotelId: 'h-houseboat-1',
        categoryId: 'rc-nigeen-suite',
        roomNumber: '103',
        floor: 'Main Deck',
        status: 'AVAILABLE',
        operationalStatus: 'AVAILABLE_DIRTY',
        housekeeping: 'DIRTY',
        bukhariActive: false,
        electricWarmerActive: false,
        assignedHousekeeper: 'Bilal Ahmad',
        housekeepingPriority: 'HIGH'
      }
    }),
    inMemoryPrisma.hotelRoom.create({
      data: {
        id: 'rm-kh-201',
        hotelId: 'h-hotel-gulmarg-1',
        categoryId: 'rc-khyber-alpine',
        roomNumber: '201',
        floor: '2nd Floor',
        status: 'AVAILABLE',
        operationalStatus: 'AVAILABLE_CLEAN',
        housekeeping: 'INSPECTED',
        bukhariActive: true,
        electricWarmerActive: true
      }
    }),
    inMemoryPrisma.hotelRoom.create({
      data: {
        id: 'rm-kh-202',
        hotelId: 'h-hotel-gulmarg-1',
        categoryId: 'rc-khyber-suite',
        roomNumber: '202',
        floor: '2nd Floor',
        status: 'MAINTENANCE',
        operationalStatus: 'UNDER_MAINTENANCE',
        housekeeping: 'CLEAN',
        bukhariActive: false,
        electricWarmerActive: false,
        maintenanceNotes: 'Hydronic radiator valve calibration'
      }
    }),
    inMemoryPrisma.hotelRoom.create({
      data: {
        id: 'rm-kh-203',
        hotelId: 'h-hotel-gulmarg-1',
        categoryId: 'rc-khyber-alpine',
        roomNumber: '203',
        floor: '2nd Floor',
        status: 'AVAILABLE',
        operationalStatus: 'AVAILABLE_CLEAN',
        housekeeping: 'INSPECTED',
        bukhariActive: true,
        electricWarmerActive: true
      }
    }),
    inMemoryPrisma.hotelRoom.create({
      data: {
        id: 'rm-kh-204',
        hotelId: 'h-hotel-gulmarg-1',
        categoryId: 'rc-khyber-suite',
        roomNumber: '204',
        floor: '3rd Floor',
        status: 'AVAILABLE',
        operationalStatus: 'AVAILABLE_CLEAN',
        housekeeping: 'CLEAN',
        bukhariActive: true,
        electricWarmerActive: true
      }
    })
  ]);

  await Promise.all([
    inMemoryPrisma.seasonalRate.create({
      data: {
        id: 'sr-winter-peak',
        categoryId: 'rc-khyber-alpine',
        seasonName: 'Winter Ski Peak',
        startDate: new Date(now.getFullYear(), 0, 1),
        endDate: new Date(now.getFullYear() + 1, 2, 31),
        multiplier: 1.35,
        flatRate: 24975
      }
    }),
    inMemoryPrisma.seasonalRate.create({
      data: {
        id: 'sr-tulip-spring',
        categoryId: 'rc-nigeen-suite',
        seasonName: 'Tulip & Spring Bloom',
        startDate: new Date(now.getFullYear(), 2, 15),
        endDate: new Date(now.getFullYear() + 1, 5, 30),
        multiplier: 1.25,
        flatRate: 15000
      }
    })
  ]);

  await Promise.all([
    inMemoryPrisma.hotelReservation.create({
      data: {
        id: 'res-hosp-pending',
        hotelId: 'h-houseboat-1',
        organizationId: 'kc-primary-dmc',
        bookingReference: 'KC-HOSP-1001',
        guestName: 'Meera Deshmukh',
        guestEmail: 'meera.deshmukh@example.com',
        guestPhone: '+919820112233',
        checkIn: in1Day,
        checkOut: in4Days,
        roomType: 'Royal Cedar Suite',
        roomsCount: 1,
        mealPlan: 'MAP',
        adults: 2,
        children: 0,
        status: 'Pending',
        confirmationStage: 'PENDING_RESPONSE',
        lifecycleStatus: 'SENT_TO_HOTEL',
        paymentStatus: 'Unpaid',
        contractRate: 10000,
        totalAmount: 36000,
        hotelDues: 30000,
        profitMargin: 6000,
        commissionRate: 16.67,
        secureToken: 'e2e-hosp-token-pending',
        tokenExpiresAt: in7Days,
        confirmationDeadline: in2Days,
        clarificationRequest: 'Please confirm early Shikara pickup at 11:00 AM and Bukhari heating readiness.',
        assignedEmployeeName: 'Ops Manager 001',
        assignedEmployeeCode: 'OPS001',
        destination: 'Srinagar',
        bookingSource: 'B2B_PORTAL'
      }
    }),
    inMemoryPrisma.hotelReservation.create({
      data: {
        id: 'res-hosp-confirmed',
        hotelId: 'h-houseboat-1',
        organizationId: 'kc-primary-dmc',
        bookingReference: 'KC-HOSP-1002',
        guestName: 'Vikramaditya Singh',
        guestEmail: 'vikram.singh@example.com',
        guestPhone: '+919811223344',
        checkIn: todayCheckIn,
        checkOut: in3Days,
        roomType: 'Royal Cedar Suite',
        roomsCount: 1,
        mealPlan: 'CP',
        adults: 2,
        children: 1,
        status: 'Confirmed',
        confirmationStage: 'HOTEL_CONFIRMED',
        lifecycleStatus: 'HOTEL_CONFIRMED',
        paymentStatus: 'Partially Paid',
        hotelConfirmationNumber: 'CRS-NRCH-8812',
        confirmedRoomType: 'Royal Cedar Suite',
        confirmedRoomsCount: 1,
        confirmedTariff: 10000,
        confirmedMealPlan: 'CP',
        contractRate: 10000,
        totalAmount: 36000,
        hotelDues: 30000,
        profitMargin: 6000,
        commissionRate: 16.67,
        secureToken: 'e2e-hosp-token-confirmed',
        tokenExpiresAt: in7Days,
        guestVoucherDispatched: false,
        assignedEmployeeName: 'Ops Manager 001',
        assignedEmployeeCode: 'OPS001',
        destination: 'Srinagar',
        bookingSource: 'B2B_PORTAL'
      }
    }),
    inMemoryPrisma.hotelReservation.create({
      data: {
        id: 'res-hosp-checkedin',
        hotelId: 'h-houseboat-1',
        organizationId: 'kc-primary-dmc',
        bookingReference: 'KC-HOSP-1003',
        guestName: 'Ananya Chatterjee',
        guestEmail: 'ananya.chatterjee@example.com',
        guestPhone: '+919830445566',
        checkIn: yesterday,
        checkOut: todayLate,
        roomType: 'Heritage Lake Deck',
        roomsCount: 1,
        mealPlan: 'MAP',
        adults: 2,
        children: 0,
        status: 'Checked-In',
        confirmationStage: 'HOTEL_CONFIRMED',
        lifecycleStatus: 'GUEST_CHECKED_IN',
        paymentStatus: 'Paid',
        hotelConfirmationNumber: 'CRS-NRCH-8801',
        assignedRoomId: 'rm-hb-102',
        assignedRoomNumber: '102',
        guestIdType: 'Aadhaar',
        guestIdNumber: 'XXXX-XXXX-4412',
        guestIdVerified: true,
        checkInTime: yesterday,
        contractRate: 13000,
        totalAmount: 31000,
        hotelDues: 26000,
        profitMargin: 5000,
        commissionRate: 16.13,
        secureToken: 'e2e-hosp-token-checkedin',
        tokenExpiresAt: in7Days,
        guestVoucherDispatched: true,
        assignedEmployeeName: 'Ops Manager 001',
        assignedEmployeeCode: 'OPS001',
        destination: 'Srinagar',
        bookingSource: 'CONCIERGE'
      }
    }),
    inMemoryPrisma.hotelReservation.create({
      data: {
        id: 'res-hosp-alt',
        hotelId: 'h-hotel-gulmarg-1',
        organizationId: 'kc-primary-dmc',
        bookingReference: 'KC-HOSP-1004',
        guestName: 'Kabir Malhotra',
        guestEmail: 'kabir.malhotra@example.com',
        guestPhone: '+919871556677',
        checkIn: in2Days,
        checkOut: in5Days,
        roomType: 'Alpine Luxury Room',
        roomsCount: 1,
        mealPlan: 'MAP',
        adults: 2,
        children: 0,
        status: 'Sent',
        confirmationStage: 'ALTERNATIVE_OFFERED',
        lifecycleStatus: 'ALTERNATIVE_OFFERED',
        paymentStatus: 'Unpaid',
        alternativeRoomType: 'Pinewood Premier Suite',
        alternativeTariff: 21000,
        alternativeDates: 'Same requested dates',
        alternativeNotes: 'Alpine Luxury sold out for ski weekend; Pinewood Suite offered at partner rate.',
        contractRate: 16000,
        totalAmount: 58000,
        hotelDues: 48000,
        profitMargin: 10000,
        commissionRate: 17.24,
        secureToken: 'e2e-hosp-token-alt',
        tokenExpiresAt: in7Days,
        assignedEmployeeName: 'Ops Manager 001',
        assignedEmployeeCode: 'OPS001',
        destination: 'Gulmarg',
        bookingSource: 'B2B_PORTAL'
      }
    })
  ]);

  await Promise.all([
    inMemoryPrisma.vendorSettlement.create({
      data: {
        id: 'set-e2e-1',
        hotelId: 'h-houseboat-1',
        amount: 20000,
        commissionDues: 3000,
        netPaid: 17000,
        payoutDate: yesterday,
        status: 'COMPLETED',
        transactionRef: 'NEFT-E2E-774101',
        bankAccountName: 'Nigeen Royal Cedar Houseboat Pvt Ltd',
        bankAccountNumber: '0011010100045123',
        ifscCode: 'JAKA0SRINAG',
        notes: 'Weekly houseboat settlement batch',
        bookingIds: JSON.stringify(['res-hosp-checkedin'])
      }
    }),
    inMemoryPrisma.vendorSettlement.create({
      data: {
        id: 'set-e2e-2',
        hotelId: 'h-hotel-gulmarg-1',
        amount: 15000,
        commissionDues: 2700,
        netPaid: 12300,
        payoutDate: now,
        status: 'PENDING',
        transactionRef: 'NEFT-E2E-PEND01',
        bankAccountName: 'Khyber Alpine Heritage LLP',
        bankAccountNumber: '0022010100099881',
        ifscCode: 'JAKA0GULMAR',
        notes: 'Pending Gulmarg ski advance settlement'
      }
    })
  ]);

  await Promise.all([
    inMemoryPrisma.employeeAttendance.create({
      data: {
        id: 'att-e2e-ops',
        employeeCode: 'OPS001',
        employeeName: 'Ops Manager 001',
        role: 'operations',
        date: todayKolkata,
        firstLoginAt: new Date(now.getTime() - 145 * 60000),
        totalWorkMinutes: 145,
        totalBreakMinutes: 10,
        status: 'PRESENT',
        shiftName: 'General Operations (09:00 - 18:00)'
      }
    }),
    inMemoryPrisma.employeeAttendance.create({
      data: {
        id: 'att-e2e-admin',
        employeeCode: 'ADMIN001',
        employeeName: 'Director 001',
        role: 'admin',
        date: todayKolkata,
        firstLoginAt: new Date(now.getTime() - 180 * 60000),
        totalWorkMinutes: 180,
        totalBreakMinutes: 0,
        status: 'PRESENT',
        shiftName: 'Executive Desk (09:00 - 18:00)'
      }
    }),
    inMemoryPrisma.employeeSession.create({
      data: {
        id: 'sess-e2e-ops',
        employeeCode: 'OPS001',
        employeeName: 'Ops Manager 001',
        role: 'operations',
        portalType: 'HOSPITALITY',
        loginAt: new Date(now.getTime() - 145 * 60000),
        lastActivityAt: now,
        isActive: true,
        isOnBreak: false,
        breakMinutes: 0,
        assignedDesk: 'Central Reservations'
      }
    })
  ]);

  await Promise.all([
    inMemoryPrisma.housekeepingTask.create({
      data: {
        id: 'hk-e2e-1',
        hotelId: 'h-houseboat-1',
        roomNumber: '103',
        taskType: 'TURNOVER',
        priority: 'HIGH',
        status: 'DIRTY',
        assignedTo: 'Bilal Ahmad',
        notes: 'Full cedar floor polish and fresh winter linens',
        linenChanged: false
      }
    }),
    inMemoryPrisma.maintenanceRequest.create({
      data: {
        id: 'maint-e2e-1',
        hotelId: 'h-hotel-gulmarg-1',
        roomNumber: '202',
        task: 'Hydronic radiator valve calibration',
        priority: 'HIGH',
        status: 'IN_PROGRESS',
        cost: 2500,
        loggedBy: 'Ops Manager 001'
      }
    }),
    inMemoryPrisma.winterOpsLog.create({
      data: {
        id: 'winter-e2e-1',
        hotelId: 'h-houseboat-1',
        bukhariStatus: 'OPERATIONAL',
        firewoodStockDays: 9,
        generatorStatus: 'STANDBY',
        generatorFuelPct: 92,
        gridPowerStatus: 'LIVE',
        boilerHotWater: 'ACTIVE',
        snowRoadClearance: 'CLEAR',
        shikaraGhatStatus: 'OPEN',
        notes: 'Nigeen ghat ice-free and heated decks active',
        updatedBy: 'Ghulam Nabi Dar'
      }
    }),
    inMemoryPrisma.winterOpsLog.create({
      data: {
        id: 'winter-e2e-2',
        hotelId: 'h-hotel-gulmarg-1',
        bukhariStatus: 'OPERATIONAL',
        firewoodStockDays: 6,
        generatorStatus: 'RUNNING',
        generatorFuelPct: 78,
        gridPowerStatus: 'FLUCTUATING',
        boilerHotWater: 'ACTIVE',
        snowRoadClearance: 'CHAINS_REQUIRED',
        shikaraGhatStatus: 'N/A',
        notes: 'Tangmarg-Gulmarg corridor requires 4x4 snow chains',
        updatedBy: 'Tariq Bhat'
      }
    }),
    inMemoryPrisma.emailDispatchRecord.create({
      data: {
        id: 'edr-e2e-1',
        reservationId: 'res-hosp-pending',
        emailType: 'CONFIRMATION_REQUEST',
        recipientEmail: 'reception@nigeencedar.test',
        recipientName: 'Ghulam Nabi Dar',
        subject: 'Confirmation Request: KC-HOSP-1001 (Meera Deshmukh)',
        status: 'SENT',
        provider: 'SIMULATION',
        attempts: 1
      }
    }),
    inMemoryPrisma.package.create({
      data: {
        id: 'pkg-e2e-1',
        name: 'Royal Dal Sanctuary & Gulmarg Alpine 5N',
        destination: 'Srinagar • Gulmarg',
        duration: '5 Nights / 6 Days',
        price: 32500,
        originalPrice: 38000,
        rating: 4.97,
        reviewCount: 42,
        image: 'https://images.unsplash.com/photo-1597074866923-dc0589150358?w=1200',
        highlights: JSON.stringify(['Nigeen Cedar Suite', '4x4 Snow Chauffeur', 'Gondola Phase 2']),
        inclusions: JSON.stringify(['Heated luxury houseboat', 'Private 4x4 Innova Crysta', 'Daily breakfast & Wazwan dinner']),
        exclusions: JSON.stringify(['Personal airfare', 'Gondola ticket fees']),
        itinerary: JSON.stringify([
          { day: 1, title: 'Srinagar Airport Meet & Nigeen Houseboat Check-in', description: 'Private sunset Shikara glide.' },
          { day: 2, title: 'Gulmarg Snow Slopes & Gondola Phase 2', description: 'Guided alpine excursion with heated 4x4 standby.' }
        ]),
        bestSeason: 'Dec – May',
        difficulty: 'Relaxed',
        organizationId: 'org-e2e-operator',
        visibilityScope: 'MARKETPLACE_SHARED',
        moderationStatus: 'VERIFIED',
        isActive: true,
        isFeatured: true
      }
    }),
    inMemoryPrisma.vendorListing.create({
      data: {
        id: 'exp-e2e-shikara',
        vendorId: 'u-ops-001',
        organizationId: 'org-e2e-operator',
        title: 'Sunrise Nigeen Wooden Shikara & Kahwa Trail',
        category: 'ACTIVITY',
        location: 'Srinagar',
        description: 'Early morning lotus backwater shikara excursion with saffron kahwa.',
        basePrice: 1850,
        images: JSON.stringify(['https://images.unsplash.com/photo-1597074866923-dc0589150358?w=800']),
        amenitiesOrFeatures: JSON.stringify(['Certified Boatman', 'Kashmiri Kahwa']),
        verificationStatus: 'VERIFIED',
        visibilityScope: 'MARKETPLACE_SHARED',
        rating: 0,
        reviewCount: 0,
        isActive: true,
      },
    }),
    inMemoryPrisma.package.create({
      data: {
        id: 'pkg-e2e-2',
        name: 'Pahalgam Lidder & Doodhpathri Pine Escape',
        destination: 'Pahalgam • Doodhpathri',
        duration: '4 Nights / 5 Days',
        price: 27900,
        originalPrice: 32000,
        rating: 4.92,
        reviewCount: 28,
        image: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?w=900',
        highlights: JSON.stringify(['Aru & Betaab', 'Lidder Cottages', 'Shaliganga Meadows']),
        inclusions: JSON.stringify(['4-Star riverside lodge', 'Private SUV', 'MAP dining']),
        exclusions: JSON.stringify(['Pony rides']),
        itinerary: JSON.stringify([
          { day: 1, title: 'Srinagar to Pahalgam via Pampore Saffron Route', description: 'Check-in along Lidder River.' }
        ]),
        bestSeason: 'Mar – Nov',
        difficulty: 'Easy',
        isActive: true,
        isFeatured: true
      }
    }),
    inMemoryPrisma.travelAdvisory.create({
      data: {
        id: 'adv-e2e-1',
        location: 'NH44 Srinagar Expressway',
        status: 'Open',
        severity: 'NORMAL',
        category: 'ROAD_HIGHWAY',
        message: 'Two-way tourist corridor flowing clear across Jawahar Tunnel and Qazigund.',
        isVerified: true,
        emergencyModeActive: false
      }
    }),
    inMemoryPrisma.travelAdvisory.create({
      data: {
        id: 'adv-e2e-2',
        location: 'Tangmarg – Gulmarg Pass',
        status: 'Caution',
        severity: 'WARNING',
        category: 'WEATHER_SNOW',
        message: 'Anti-skid 4x4 snow chains enforced beyond Tangmarg checkpost.',
        isVerified: true,
        emergencyModeActive: false
      }
    }),
    inMemoryPrisma.testimonial.create({
      data: {
        id: 'test-e2e-1',
        name: 'Kabir & Meera Singhania',
        location: 'Mumbai',
        avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=300',
        rating: 5,
        content: 'Seamless Gulmarg 4x4 dispatch and real-time ground concierge coordination from arrival to departure.',
        packageName: 'Royal Dal Sanctuary & Gulmarg Alpine 5N',
        isActive: true
      }
    }),
    inMemoryPrisma.agencyApplication.create({
      data: {
        id: 'app-e2e-1',
        applicationRef: 'KCB2B-2026-E2E',
        agencyName: 'Himalayan Horizon Travels',
        authorizedPerson: 'Zoya Farooq',
        email: 'desk@himalayanhorizon.test',
        phone: '+919876500112',
        location: 'New Delhi, India',
        businessCategory: 'TOUR_OPERATOR',
        status: 'DOCUMENTS_VERIFIED',
        selectedPlan: 'PRO_DMC',
        billingCycle: 'ANNUAL'
      }
    })
  ]);
}

async function start() {
  const port = Number(process.env.E2E_API_PORT || 5099);
  const app = express();
  app.use(cors({
    origin: true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'x-tenant-id', 'x-organization-id', 'x-portal-key']
  }));
  app.use((req, _res, next) => {
    if (req.url.startsWith('/api/api/')) {
      req.url = req.url.replace('/api/api/', '/api/');
    }
    next();
  });
  app.use(express.json({ limit: '10mb', verify: (req: any, _res, buf) => { req.rawBody = buf; } }));
  app.use(requestCorrelationMiddleware);
  app.use(tenantMiddleware);

  const server = http.createServer(app);
  const ioServer = new SocketIOServer(server, {
    pingInterval: 10000,
    pingTimeout: 5000,
    cors: {
      origin: true,
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS']
    }
  });
  configureSocketServer(ioServer);
  realtimeBus.setIo(ioServer);
  app.set('io', ioServer);

  app.use((req: any, _res, next) => {
    req.io = ioServer;
    next();
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/agents', agentRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/sales', salesRoutes);
  app.use('/api/crm', crmRoutes);
  app.use('/api/inquiries', inquiryRoutes);
  app.use('/api/payments', paymentRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/webhooks/meta-leads', metaLeadRoutes);
  app.use('/api/sales/meta-leads', metaLeadRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/finance', financeRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/hotels', hotelRoutes);
  app.use('/api/hospitality', hotelReservationRoutes);
  app.use('/api/vendors', vendorRoutes);
  app.use('/api/organizations', organizationRoutes);
  app.use('/api/audit-logs', auditRoutes);
  app.use('/api/disruptions', disruptionRoutes);
  app.use('/api/ai', aiRoutes);
  app.use('/api/cabs', cabRoutes);
  app.use('/api/driver', driverRoutes);
  app.use('/api/portal-keys', portalAccessRoutes);
  app.use('/api/site-content', siteContentRoutes);
  app.use('/api/advisories', advisoryRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/packages', packageRoutes);
  app.use('/api/weather', weatherRoutes);
  app.use('/api/testimonials', testimonialRoutes);
  app.use('/api/faqs', faqRoutes);
  app.use('/api/flights', flightRoutes);
  app.use('/api/wallets', walletRoutes);
  app.use('/api/wallet', walletRoutes);
  app.get('/api/marketplace/community/impact', (req, res) => {
    const raw = typeof req.query.regions === 'string' ? req.query.regions : '';
    const requested = raw.split(',').map((s) => s.trim()).filter(Boolean);
    res.json({
      regions: requested.map((region) => ({
        region,
        verifiedBusinesses: 0,
        activeListings: 0,
        completedExperiences: 0,
        supplierEarningsInr: null,
      })),
      totals: {
        verifiedBusinesses: 0,
        activeListings: 0,
        completedExperiences: 0,
        supplierEarningsInr: null,
      },
      computedAt: new Date().toISOString(),
    });
  });
  app.use('/api/marketplace', marketplaceRoutes);
  app.use('/api/traveler', travelerRoutes);
  app.use('/api/safety-card', safetyCardRoutes);
  app.use('/api/content', blogRoutes);
  app.use('/api/curators', curatorRoutes);
  app.use('/api/commerce', commerceRoutes);
  app.use('/api/platform', phase3Routes);

  app.get('/health-check', (_req, res) => {
    res.json({ status: 'ok', mode: 'e2e-in-memory' });
  });

  app.post('/api/e2e/reset', async (_req, res) => {
    await seedBaselineData();
    res.json({ ok: true });
  });

  app.get('/api/e2e/reception-email/:id', (req, res) => {
    const email = receptionEmails.get(req.params.id);
    if (!email) return res.status(404).json({ error: 'No supplier email captured' });
    return res.json(email);
  });

  app.get('/api/e2e/recovery-code', (req, res) => {
    const email = String(req.query.email || '').trim().toLowerCase();
    const code = capturedRecoveryCodes.get(email);
    if (!code) {
      return res.status(404).json({ error: 'No recovery code captured for that email' });
    }
    return res.json({ email, code });
  });

  app.use('/api', (req, res) => {
    res.status(404).json({
      error: 'API endpoint not found',
      method: req.method,
      path: req.originalUrl || req.url
    });
  });

  app.use(centralizedErrorHandler);

  await seedBaselineData();

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shuttingDown = false;
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceExit = setTimeout(() => process.exit(0), 1500);
    forceExit.unref();
    ioServer.close(() => {
      server.close(() => process.exit(0));
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
  process.on('SIGBREAK', shutdown);

  server.listen(port, '127.0.0.1', () => {
    console.log(`[E2E Server] Listening on http://127.0.0.1:${port}`);
  });
}

start().catch((err) => {
  console.error('[E2E Server] Fatal startup error:', err);
  process.exit(1);
});
