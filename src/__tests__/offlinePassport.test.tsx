import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import {
  clearOfflinePassport,
  loadOfflinePassport,
  saveOfflinePassport,
} from '@/lib/offlinePassport';
import { OfflinePassportBanner } from '@/components/common/OfflinePassportBanner';
import type { CustomerBooking } from '@/modules/customer-profile/types';

vi.mock('@/contexts/AuthContext', () => ({
  useAuth: () => ({ user: { id: 'user-a', name: 'Guest A', email: 'a@test.local', role: 'user' } }),
}));

const sampleBooking: CustomerBooking = {
  id: 'bkg-12345678',
  type: 'hotel',
  itemName: 'Dal View Houseboat',
  bookingDate: '2027-03-10T00:00:00.000Z',
  status: 'confirmed',
  totalAmount: 14500,
  createdAt: '2027-01-02T00:00:00.000Z',
  details: { destination: 'Srinagar' },
};

describe('Offline Travel Passport PWA', () => {
  beforeEach(async () => {
    await clearOfflinePassport();
  });

  it('scopes cached offline passport strictly by userId and clears on logout', async () => {
    await saveOfflinePassport('user-a', [sampleBooking]);

    const mine = await loadOfflinePassport('user-a');
    expect(mine?.bookings).toHaveLength(1);
    expect(mine?.bookings[0].itemName).toBe('Dal View Houseboat');

    // Different user on shared device cannot read user-a's cached vouchers
    const other = await loadOfflinePassport('user-b');
    expect(other).toBeNull();

    await clearOfflinePassport();
    expect(await loadOfflinePassport('user-a')).toBeNull();
  });

  it('renders honest offline state when signal drops with and without cached trips', async () => {
    const { rerender } = render(
      <OfflinePassportBanner bookings={[]} isOffline={true} onRefresh={() => {}} />
    );
    await waitFor(() =>
      expect(screen.getByText(/no saved Travel Passport found/i)).toBeTruthy()
    );

    await saveOfflinePassport('user-a', [sampleBooking]);
    rerender(<OfflinePassportBanner bookings={[sampleBooking]} isOffline={true} onRefresh={() => {}} />);
    await waitFor(() => expect(screen.getByText(/showing 1 saved trip/i)).toBeTruthy());
  });
});
