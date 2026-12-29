import React from 'react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AvailabilityBadge, HoldCountdown } from '@/components/inventory/AvailabilityBadge';
import {
  InventoryCalendarGrid,
  QuickUpdatePanel,
  computeFreeUnits,
  computeOccupancyPct,
  deriveCellStatus,
  getIstTodayIso,
  getIstTomorrowIso,
  type InventoryAllotmentRecord,
  type InventoryResourceRow,
} from '@/modules/inventory';

afterEach(() => {
  vi.useRealTimers();
});

const sampleResource: InventoryResourceRow = {
  rowKey: 'HOTEL:h1:DELUXE',
  entityType: 'HOTEL',
  itemId: 'h1',
  roomCategory: 'Deluxe',
  title: 'Deluxe Pine Suite',
  subtitle: 'Walnut Heritage · Gulmarg',
  defaultTotalUnits: 5,
  defaultRate: 12000,
};

const sampleResource2: InventoryResourceRow = {
  rowKey: 'HOTEL:h1:SUITE',
  entityType: 'HOTEL',
  itemId: 'h1',
  roomCategory: 'Suite',
  title: 'Royal Ridge Suite',
  subtitle: 'Walnut Heritage · Gulmarg',
  defaultTotalUnits: 2,
  defaultRate: 22000,
};

describe('Inventory helpers', () => {
  it('computes free units, occupancy percentage, and honest cell status', () => {
    const base: InventoryAllotmentRecord = {
      id: 'a1',
      resourceKey: 'HOTEL:h1:DELUXE',
      entityType: 'HOTEL',
      hotelId: 'h1',
      roomCategoryName: 'Deluxe',
      allotmentDate: '2026-12-30T00:00:00.000Z',
      totalUnits: 6,
      bookedUnits: 2,
      heldUnits: 1,
      netRate: 11000,
      isBlocked: false,
    };

    expect(computeFreeUnits(base)).toBe(3);
    expect(computeOccupancyPct(base)).toBe(50);
    expect(deriveCellStatus(base)).toBe('AVAILABLE');

    expect(deriveCellStatus({ ...base, bookedUnits: 5, heldUnits: 0 })).toBe('LIMITED');
    expect(deriveCellStatus({ ...base, bookedUnits: 6, heldUnits: 0 })).toBe('SOLD_OUT');
    expect(deriveCellStatus({ ...base, bookedUnits: 4, heldUnits: 2 })).toBe('HELD');
    expect(deriveCellStatus({ ...base, isBlocked: true })).toBe('BLOCKED');
    expect(deriveCellStatus(null)).toBe('UNKNOWN');
  });
});

describe('AvailabilityBadge & HoldCountdown', () => {
  it('renders honest sold-out, limited, available, and supplier confirmation states', () => {
    const { rerender } = render(
      <AvailabilityBadge status="SOLD_OUT" availableUnits={0} hasSelectedDates />
    );
    expect(screen.getByText('Sold out for selected dates')).toBeInTheDocument();

    rerender(
      <AvailabilityBadge
        status="LIMITED"
        availableUnits={2}
        hasSelectedDates
        updatedAt="2026-12-29T10:00:00.000Z"
      />
    );
    expect(screen.getByText('2 units remaining')).toBeInTheDocument();
    expect(screen.getByText(/Checked/i)).toBeInTheDocument();

    rerender(<AvailabilityBadge status="ON_REQUEST" availableUnits={null} hasSelectedDates={false} />);
    expect(screen.getByText('Supplier confirmation required')).toBeInTheDocument();
  });

  it('counts down from server expiresAt and triggers onExpire when elapsed', () => {
    vi.useFakeTimers();
    const now = new Date('2026-12-29T10:00:00.000Z');
    vi.setSystemTime(now);
    const onExpire = vi.fn();

    const { rerender } = render(
      <HoldCountdown expiresAt="2026-12-29T10:02:05.000Z" onExpire={onExpire} />
    );
    expect(screen.getByText(/02:05/)).toBeInTheDocument();

    rerender(<HoldCountdown expiresAt={null} onExpire={onExpire} />);
    expect(screen.queryByRole('timer')).not.toBeInTheDocument();

    rerender(<HoldCountdown expiresAt="2026-12-29T09:59:59.000Z" onExpire={onExpire} />);
    expect(screen.getByText('Hold expired')).toBeInTheDocument();
    expect(onExpire).toHaveBeenCalledTimes(1);
  });
});

describe('InventoryCalendarGrid', () => {
  it('supports keyboard navigation across gridcells and opens cell editor on Enter', () => {
    const today = getIstTodayIso();
    const onEditCell = vi.fn();
    const allotments: InventoryAllotmentRecord[] = [
      {
        id: 'a1',
        resourceKey: 'HOTEL:h1:DELUXE',
        entityType: 'HOTEL',
        hotelId: 'h1',
        roomCategoryName: 'Deluxe',
        allotmentDate: `${today}T00:00:00.000Z`,
        totalUnits: 5,
        bookedUnits: 1,
        heldUnits: 1,
        netRate: 10500,
        isBlocked: false,
      },
      {
        id: 'a2',
        resourceKey: 'HOTEL:h1:SUITE',
        entityType: 'HOTEL',
        hotelId: 'h1',
        roomCategoryName: 'Suite',
        allotmentDate: `${today}T00:00:00.000Z`,
        totalUnits: 2,
        bookedUnits: 0,
        heldUnits: 0,
        netRate: 21000,
        isBlocked: true,
      },
    ];

    render(
      <InventoryCalendarGrid
        resources={[sampleResource, sampleResource2]}
        allotments={allotments}
        startDate={today}
        dayCount={7}
        onStartDateChange={vi.fn()}
        onDayCountChange={vi.fn()}
        onEditCell={onEditCell}
      />
    );

    const grid = screen.getByRole('grid', { name: /Availability and capacity matrix/i });
    expect(grid).toBeInTheDocument();

    const firstCell = screen.getByRole('button', { name: new RegExp(`Deluxe Pine Suite, ${today}, 3 of 5 free`, 'i') });
    firstCell.focus();
    fireEvent.keyDown(firstCell, { key: 'Enter' });
    expect(onEditCell).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(firstCell, { key: 'ArrowDown' });
    const belowCell = screen.getByRole('button', { name: new RegExp(`Royal Ridge Suite, ${today}, blocked`, 'i') });
    expect(document.activeElement).toBe(belowCell);
  });

  it('shows skeleton while loading and conflict alert when conflictMessage is set', () => {
    const today = getIstTodayIso();
    const { rerender } = render(
      <InventoryCalendarGrid
        resources={[sampleResource]}
        allotments={[]}
        startDate={today}
        dayCount={7}
        onStartDateChange={vi.fn()}
        onDayCountChange={vi.fn()}
        isLoading
      />
    );
    expect(screen.getByRole('status', { name: /Loading availability calendar/i })).toBeInTheDocument();

    rerender(
      <InventoryCalendarGrid
        resources={[sampleResource]}
        allotments={[]}
        startDate={today}
        dayCount={7}
        onStartDateChange={vi.fn()}
        onDayCountChange={vi.fn()}
        conflictMessage="Another operator changed units first."
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/Another operator changed units first/i);
  });
});

describe('QuickUpdatePanel', () => {
  it('increments today units and surfaces 409 conflict inline', async () => {
    const today = getIstTodayIso();
    const tomorrow = getIstTomorrowIso();
    const onSave = vi.fn().mockRejectedValueOnce(
      Object.assign(new Error('Capacity conflict: 3 rooms already booked'), { status: 409, isConflict: true })
    );

    render(
      <QuickUpdatePanel
        resources={[sampleResource]}
        allotments={[
          {
            id: 'a-today',
            resourceKey: 'HOTEL:h1:DELUXE',
            entityType: 'HOTEL',
            hotelId: 'h1',
            roomCategoryName: 'Deluxe',
            allotmentDate: `${today}T00:00:00.000Z`,
            totalUnits: 4,
            bookedUnits: 3,
            heldUnits: 0,
            netRate: 12000,
            isBlocked: false,
          },
          {
            id: 'a-tmr',
            resourceKey: 'HOTEL:h1:DELUXE',
            entityType: 'HOTEL',
            hotelId: 'h1',
            roomCategoryName: 'Deluxe',
            allotmentDate: `${tomorrow}T00:00:00.000Z`,
            totalUnits: 4,
            bookedUnits: 0,
            heldUnits: 0,
            netRate: 12000,
            isBlocked: false,
          },
        ]}
        onSave={onSave}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Increase total units for Deluxe Pine Suite on Today/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save Today/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: 'HOTEL',
          itemId: 'h1',
          roomCategory: 'Deluxe',
          startDate: today,
          endDate: today,
          totalUnits: 5,
          isBlocked: false,
        })
      );
      expect(screen.getByRole('alert')).toHaveTextContent(/Capacity conflict/i);
    });
  });
});
