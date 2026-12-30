import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import {
  addIstDaysIso,
  calculateStayNights,
  formatExpiryRelative,
  isDateRangeOverlapping,
  isValidStayRange,
  toIstDateKey,
} from '@/modules/hospitality/utils/istDate';
import {
  buildPriorityQueue,
  computeEffectiveTariffRate,
  evaluateRoomEligibility,
  findTariffOverlaps,
  getEmailStatusMeta,
  maskAccountNumber,
} from '@/modules/hospitality/utils/hospitalityFormatters';
import { GuestArrivalReadinessPanel } from '@/modules/hospitality/components/winter/GuestArrivalReadinessPanel';
import { MaskedBankValue } from '@/modules/hospitality/components/shared/OperationalPrimitives';
import { OperationalPriorityQueue } from '@/modules/hospitality/components/dashboard/OperationalPriorityQueue';
import { MultiStepBookingModal } from '@/modules/hospitality/components/reservations/MultiStepBookingModal';
import { ReservationCalendarBoard } from '@/modules/hospitality/components/reservations/ReservationCalendarBoard';
import { SeasonalTariffManager } from '@/modules/hospitality/components/SeasonalTariffManager';
import type {
  HotelRecord,
  HotelRoomRecord,
  ReservationRecord,
  SeasonalTariffRecord,
  WinterOpsLogRecord,
} from '@/modules/hospitality/types/hospitality';

afterEach(() => {
  vi.restoreAllMocks();
});

const hotelsFixture: HotelRecord[] = [
  {
    id: 'h1',
    name: 'Nigeen Royal Cedar',
    location: 'Srinagar',
    starRating: 5,
    pricePerNight: 12000,
    taxRatePct: 12,
  },
  {
    id: 'h2',
    name: 'Khyber Alpine Resort',
    location: 'Gulmarg',
    starRating: 5,
    pricePerNight: 22000,
    taxRatePct: 18,
  },
];

const baseRoom: HotelRoomRecord = {
  id: 'rm1',
  hotelId: 'h1',
  categoryId: 'cat1',
  roomNumber: '101',
  floor: '1st Floor',
  status: 'AVAILABLE',
  operationalStatus: 'AVAILABLE_CLEAN',
  housekeeping: 'CLEAN',
  category: { id: 'cat1', name: 'Royal Cedar Suite', basePrice: 12000 },
  hotel: { id: 'h1', name: 'Nigeen Royal Cedar' },
};

const baseReservation: ReservationRecord = {
  id: 'res1',
  hotelId: 'h1',
  guestName: 'Meera Deshmukh',
  checkIn: '2027-01-10',
  checkOut: '2027-01-12',
  roomType: 'Royal Cedar Suite',
  roomsCount: 1,
  adults: 2,
  children: 0,
  mealPlan: 'MAP',
  status: 'Confirmed',
  confirmationStage: 'HOTEL_CONFIRMED',
  paymentStatus: 'Paid',
  contractRate: 12000,
  totalAmount: 28000,
  hotelDues: 24000,
  createdAt: '2026-12-30T08:00:00.000Z',
  hotel: { id: 'h1', name: 'Nigeen Royal Cedar', location: 'Srinagar' },
};

describe('Asia/Kolkata date utilities', () => {
  it('converts UTC late-night timestamps to the correct IST calendar date', () => {
    // 2026-12-30T20:00:00Z is 2026-12-31 01:30 IST
    expect(toIstDateKey('2026-12-30T20:00:00.000Z')).toBe('2026-12-31');
    expect(addIstDaysIso('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('computes stay nights accurately and rejects invalid ranges', () => {
    expect(calculateStayNights('2027-01-10', '2027-01-13')).toBe(3);
    expect(calculateStayNights('2027-01-10', '2027-01-10')).toBe(0);
    expect(calculateStayNights('2027-01-12', '2027-01-10')).toBe(0);
    expect(isValidStayRange('2027-01-10', '2027-01-11')).toBe(true);
    expect(isValidStayRange('2027-01-10', '2027-01-10')).toBe(false);
    expect(isDateRangeOverlapping('2027-01-10', '2027-01-15', '2027-01-15', '2027-01-20', true)).toBe(true);
    expect(isDateRangeOverlapping('2027-01-10', '2027-01-15', '2027-01-15', '2027-01-20', false)).toBe(false);
  });

  it('formats hold expiry relative labels honestly', () => {
    const now = Date.parse('2026-12-30T10:00:00.000Z');
    expect(formatExpiryRelative('2026-12-30T09:50:00.000Z', now)?.expired).toBe(true);
    expect(formatExpiryRelative('2026-12-30T10:10:00.000Z', now)).toEqual({
      label: '10m left',
      expired: false,
      urgent: true,
    });
  });
});

describe('Hospitality formatters & rules', () => {
  it('masks bank account numbers and supports reveal/hide toggle', () => {
    expect(maskAccountNumber('50200044112233')).toBe('•••••••• 2233');
    expect(maskAccountNumber('1234')).toBe('••••');

    render(<MaskedBankValue value="50200044112233" label="bank account" />);
    expect(screen.getByText('•••••••• 2233')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Reveal bank account/i }));
    expect(screen.getByText('50200044112233')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Hide bank account/i }));
    expect(screen.getByText('•••••••• 2233')).toBeInTheDocument();
  });

  it('blocks dirty, maintenance, occupied, and wrong-category marketplace rooms', () => {
    expect(evaluateRoomEligibility(baseRoom, baseReservation, true).eligible).toBe(true);
    expect(evaluateRoomEligibility({ ...baseRoom, housekeeping: 'DIRTY' }, baseReservation, true).eligible).toBe(false);
    expect(evaluateRoomEligibility({ ...baseRoom, status: 'MAINTENANCE' }, baseReservation, false).eligible).toBe(false);
    expect(evaluateRoomEligibility({ ...baseRoom, currentReservationId: 'other-res' }, baseReservation, false).eligible).toBe(false);

    const mktStay: ReservationRecord = { ...baseReservation, idempotencyKey: 'marketplace:abc123' };
    expect(
      evaluateRoomEligibility(
        { ...baseRoom, category: { name: 'Standard Room', basePrice: 6000 } },
        mktStay,
        false
      ).eligible
    ).toBe(false);
  });

  it('distinguishes simulated, failed, interrupted, queued, and sent emails honestly', () => {
    expect(getEmailStatusMeta({ status: 'SENT', provider: 'SIMULATION' }).label).toBe('Simulated');
    expect(getEmailStatusMeta({ status: 'DELIVERY_UNKNOWN', provider: 'SMTP' }).label).toBe('Interrupted');
    expect(getEmailStatusMeta({ status: 'QUEUED', provider: 'RESEND' }).label).toBe('Queued');
    expect(getEmailStatusMeta({ status: 'FAILED', provider: 'SMTP' }).label).toBe('Failed');
    expect(getEmailStatusMeta({ status: 'SENT', provider: 'RESEND' }).label).toBe('Sent');
  });

  it('builds priority queue from real records and sorts critical items first', () => {
    const now = Date.parse('2026-12-30T10:00:00.000Z');
    const items = buildPriorityQueue({
      nowMs: now,
      reservations: [
        {
          ...baseReservation,
          id: 'r-overdue',
          status: 'Pending',
          confirmationDeadline: '2026-12-30T08:00:00.000Z',
        },
        {
          ...baseReservation,
          id: 'r-clarify',
          status: 'Pending',
          clarificationRequest: 'Early check-in requested?',
          clarificationResponse: null,
        },
        {
          ...baseReservation,
          id: 'r-hold',
          status: 'Hold',
          holdUntil: '2026-12-30T12:00:00.000Z',
        },
        {
          ...baseReservation,
          id: 'r-fail',
          emailDispatches: [
            {
              id: 'em1',
              attempts: 1,
              emailType: 'GUEST_VOUCHER',
              recipientEmail: 'g@test.com',
              status: 'FAILED',
              createdAt: '2026-12-30T09:00:00.000Z',
            },
          ],
        },
      ],
      rooms: [{ ...baseRoom, id: 'rm-dirty', roomNumber: '103', housekeeping: 'DIRTY' }],
      maintenance: [
        {
          id: 'm1',
          hotelId: 'h1',
          roomNumber: '202',
          task: 'Boiler leak',
          priority: 'HIGH',
          status: 'PENDING',
          cost: 2000,
        },
      ],
    });

    expect(items.some((i) => i.category === 'OVERDUE_CONFIRMATION')).toBe(true);
    expect(items.some((i) => i.category === 'CLARIFICATION')).toBe(true);
    expect(items.some((i) => i.category === 'EXPIRING_HOLD')).toBe(true);
    expect(items.some((i) => i.category === 'FAILED_DISPATCH')).toBe(true);
    expect(items.some((i) => i.category === 'HOUSEKEEPING_DELAY')).toBe(true);
    expect(items.some((i) => i.category === 'MAINTENANCE_BLOCK')).toBe(true);
    expect(items[0].severity).toBe('critical');

    const onAction = vi.fn();
    render(<OperationalPriorityQueue items={items} onAction={onAction} />);
    fireEvent.click(screen.getAllByRole('button', { name: /Follow up|Inspect hold|Inspect logs/i })[0]);
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it('detects inclusive seasonal tariff overlaps and computes effective rates', () => {
    const existing: SeasonalTariffRecord[] = [
      {
        id: 't1',
        categoryId: 'cat1',
        seasonName: 'Winter Ski Peak',
        startDate: '2027-01-01',
        endDate: '2027-01-15',
        multiplier: 1.5,
      },
    ];
    expect(
      findTariffOverlaps(
        { categoryId: 'cat1', startDate: '2027-01-15', endDate: '2027-01-20' },
        existing
      )
    ).toHaveLength(1);
    expect(
      findTariffOverlaps(
        { categoryId: 'cat2', startDate: '2027-01-05', endDate: '2027-01-10' },
        existing
      )
    ).toHaveLength(0);
    expect(computeEffectiveTariffRate(10000, 1.35, null)).toBe(13500);
    expect(computeEffectiveTariffRate(10000, 1.35, 11999)).toBe(11999);
  });
});

describe('GuestArrivalReadinessPanel honesty', () => {
  it('marks unpersisted winter telemetry fields as Not reported and displays disclaimer', () => {
    const log: WinterOpsLogRecord = {
      id: 'w1',
      hotelId: 'h1',
      bukhariStatus: 'OPERATIONAL',
      firewoodStockDays: 4,
      generatorStatus: 'STANDBY',
      generatorFuelPct: 80,
      gridPowerStatus: 'LIVE',
      boilerHotWater: 'ACTIVE',
      snowRoadClearance: 'CHAINS_REQUIRED',
      shikaraGhatStatus: 'OPEN',
      createdAt: '2026-12-30T07:00:00.000Z',
      updatedBy: 'Duty Officer',
    };

    render(
      <GuestArrivalReadinessPanel
        latestLog={log}
        rooms={[baseRoom, { ...baseRoom, id: 'rm2', roomNumber: '102', housekeeping: 'DIRTY' }]}
        propertyName="Nigeen Royal Cedar"
      />
    );

    expect(screen.getByText('Bukhari Heating')).toBeInTheDocument();
    expect(screen.getByText('Frozen-Pipe Alerts')).toBeInTheDocument();
    expect(screen.getByText('Heating Fuel Level')).toBeInTheDocument();
    expect(screen.getAllByText('Not reported').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/do not guarantee/i)).toBeInTheDocument();
  });
});

describe('MultiStepBookingModal explicit property selection', () => {
  it('does not silently preselect the first hotel when All Properties is active', async () => {
    render(
      <MultiStepBookingModal
        open
        onOpenChange={vi.fn()}
        hotels={hotelsFixture}
        initialHotelId="ALL"
        onCreated={vi.fn()}
      />
    );

    expect(screen.getByText(/All Properties/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Next Step/i }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/Explicitly select a hotel/i);
    });
  });
});

describe('ReservationCalendarBoard', () => {
  it('distinguishes physical room occupancy from allotment availability and renders unassigned stays', () => {
    render(
      <ReservationCalendarBoard
        rooms={[baseRoom]}
        reservations={[
          { ...baseReservation, id: 'r-unassigned', assignedRoomNumber: null, guestName: 'Unassigned Guest' },
        ]}
        onSelectReservation={vi.fn()}
        onOpenInventoryCalendar={vi.fn()}
      />
    );

    expect(screen.getByText(/Physical Room Tape Chart/i)).toBeInTheDocument();
    expect(screen.getByText(/Unassigned Guest/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Inventory Calendar/i })).toBeInTheDocument();
  });
});

describe('SeasonalTariffManager RBAC', () => {
  it('hides mutation actions for operations role while allowing visibility', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((url: string) => {
        if (url.includes('/tariffs')) {
          return Promise.resolve({
            ok: true,
            status: 200,
            text: () =>
              Promise.resolve(
                JSON.stringify([
                  {
                    id: 'sr1',
                    categoryId: 'cat1',
                    seasonName: 'Tulip & Spring Bloom',
                    startDate: '2027-03-15',
                    endDate: '2027-04-30',
                    multiplier: 1.3,
                    category: { id: 'cat1', name: 'Royal Cedar Suite', basePrice: 12000 },
                  },
                ])
              ),
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          text: () =>
            Promise.resolve(
              JSON.stringify([
                { id: 'cat1', hotelId: 'h1', name: 'Royal Cedar Suite', basePrice: 12000, capacity: 2, maxOccupancy: 3 },
              ])
            ),
        });
      })
    );

    render(<SeasonalTariffManager selectedHotelId="ALL" hotels={hotelsFixture} activeRole="operations" />);

    await waitFor(() => {
      expect(screen.getByText('Tulip & Spring Bloom')).toBeInTheDocument();
    });

    expect(screen.queryByRole('button', { name: /Add Seasonal Tariff/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Save Tariff/i })).toBeNull();
    vi.unstubAllGlobals();
  });
});
