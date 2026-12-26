import { describe, expect, it } from 'vitest';
import {
  computeJourneyCountdown,
  extractBookingDestination,
  getGreetingByHour,
  parseProfileVault,
  resolveProfileTab,
  selectPrimaryJourney,
} from '@/modules/customer-profile/journeyEngine';
import type { CustomerBooking } from '@/modules/customer-profile/types';

function makeBooking(overrides: Partial<CustomerBooking>): CustomerBooking {
  return {
    id: overrides.id || 'bk-1',
    type: overrides.type || 'package',
    itemName: overrides.itemName || 'Kashmir Stay',
    bookingDate: overrides.bookingDate || '2026-12-30T10:00:00.000Z',
    status: overrides.status || 'confirmed',
    totalAmount: overrides.totalAmount ?? 50000,
    details: overrides.details || {},
    createdAt: overrides.createdAt || '2026-12-01T10:00:00.000Z',
    paymentUnderReview: overrides.paymentUnderReview,
  };
}

describe('Traveler Destination Commerce OS — journeyEngine', () => {
  const now = new Date('2026-12-26T09:00:00.000Z');

  it('resolves canonical and legacy profile tab aliases cleanly', () => {
    expect(resolveProfileTab(null)).toBe('home');
    expect(resolveProfileTab('overview')).toBe('home');
    expect(resolveProfileTab('proposals')).toBe('quotes');
    expect(resolveProfileTab('itineraries')).toBe('quotes');
    expect(resolveProfileTab('clearance')).toBe('updates');
    expect(resolveProfileTab('loyalty')).toBe('rewards');
    expect(resolveProfileTab('ai-companion')).toBe('support');
    expect(resolveProfileTab('settings')).toBe('account');
    expect(resolveProfileTab('trips')).toBe('trips');
    expect(resolveProfileTab('unknown-tab')).toBe('home');
  });

  it('returns new_traveler when no bookings or inquiries exist', () => {
    const result = selectPrimaryJourney([], [], now);
    expect(result.customerState).toBe('new_traveler');
    expect(result.primaryBooking).toBeNull();
    expect(result.primaryReason).toBe('none');
  });

  it('returns trip_planning when quotes or pending bookings exist without confirmed trip', () => {
    const pending = makeBooking({ id: 'bk-pending', status: 'pending', bookingDate: '2026-12-29T10:00:00.000Z' });
    const result = selectPrimaryJourney([pending], [], now);
    expect(result.customerState).toBe('trip_planning');
    expect(result.primaryBooking?.id).toBe('bk-pending');
    expect(result.primaryReason).toBe('action_required');
  });

  it('prioritizes in-progress confirmed journey over upcoming, pending, and completed', () => {
    const inProgress = makeBooking({
      id: 'bk-now',
      itemName: 'Dal Lake Houseboat',
      bookingDate: '2026-12-25T10:00:00.000Z',
      details: { checkIn: '2026-12-25T10:00:00.000Z', checkOut: '2026-12-28T10:00:00.000Z' },
    });
    const upcoming = makeBooking({
      id: 'bk-future',
      itemName: 'Gulmarg Ski Chalet',
      bookingDate: '2027-01-10T10:00:00.000Z',
    });
    const pending = makeBooking({ id: 'bk-pend', status: 'pending', bookingDate: '2026-12-27T10:00:00.000Z' });
    const done = makeBooking({ id: 'bk-done', status: 'completed', bookingDate: '2026-11-01T10:00:00.000Z' });
    const cancelled = makeBooking({ id: 'bk-cancel', status: 'cancelled', bookingDate: '2026-12-26T10:00:00.000Z' });

    const result = selectPrimaryJourney([done, cancelled, pending, upcoming, inProgress], [], now);
    expect(result.customerState).toBe('active_journey');
    expect(result.primaryBooking?.id).toBe('bk-now');
    expect(result.primaryReason).toBe('in_progress');
    expect(result.countdown?.isInProgress).toBe(true);
    expect(result.cancelledBookings).toHaveLength(1);
    expect(result.completedBookings).toHaveLength(1);
  });

  it('selects chronologically nearest upcoming confirmed booking when none in progress', () => {
    const later = makeBooking({ id: 'bk-later', bookingDate: '2027-01-20T10:00:00.000Z' });
    const sooner = makeBooking({ id: 'bk-soon', bookingDate: '2026-12-29T10:00:00.000Z' });

    const result = selectPrimaryJourney([later, sooner], [], now);
    expect(result.customerState).toBe('active_journey');
    expect(result.primaryBooking?.id).toBe('bk-soon');
    expect(result.primaryReason).toBe('upcoming_confirmed');
    expect(result.countdown?.daysRemaining).toBe(3);
    expect(result.countdown?.label).toBe('In 3 days');
  });

  it('returns completed_journey when only completed bookings exist', () => {
    const done = makeBooking({ id: 'bk-past', status: 'completed', bookingDate: '2026-10-12T10:00:00.000Z' });
    const result = selectPrimaryJourney([done], [], now);
    expect(result.customerState).toBe('completed_journey');
    expect(result.primaryBooking?.id).toBe('bk-past');
    expect(result.primaryReason).toBe('completed');
  });

  it('returns null countdown when marketplace booking lacks confirmed travel dates', () => {
    const bk = makeBooking({
      details: { quoteId: 'q-123' },
    });
    expect(computeJourneyCountdown(bk, now)).toBeNull();
  });

  it('parses legacy array, object, and corrupted vault payloads safely', () => {
    const arrParsed = parseProfileVault(JSON.stringify([{ id: '1', name: 'ID', url: '/a', type: 'Passport', uploadedAt: 'today' }]));
    expect(arrParsed.docs).toHaveLength(1);
    expect(arrParsed.preferences.preferredPace).toBe('balanced');

    const objParsed = parseProfileVault(JSON.stringify({ docs: [], preferences: { preferredPace: 'relaxed' } }));
    expect(objParsed.preferences.preferredPace).toBe('relaxed');

    const badParsed = parseProfileVault('{not-json');
    expect(badParsed.docs).toEqual([]);
  });

  it('extracts destinations and IST time-aware greetings', () => {
    expect(extractBookingDestination(makeBooking({ itemName: 'Alpine Escape in Gulmarg' }))).toBe('Gulmarg');
    expect(getGreetingByHour('Aarav Mehta', new Date('2026-12-26T04:00:00.000Z'))).toBe('Good morning, Aarav');
    expect(getGreetingByHour('Aarav Mehta', new Date('2026-12-26T09:00:00.000Z'))).toBe('Good afternoon, Aarav');
    expect(getGreetingByHour('Aarav Mehta', new Date('2026-12-26T15:00:00.000Z'))).toBe('Good evening, Aarav');
  });
});
