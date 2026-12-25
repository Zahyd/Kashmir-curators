// CRM and Partner Hub display stay details. Only the reception workflow
// needs response tokens, guest identity documents and private desk notes.
export const reservationSummarySelect = {
  id: true, hotelId: true, bookingReference: true, guestName: true, status: true,
  checkIn: true, checkOut: true, roomType: true, roomsCount: true, adults: true, children: true,
  mealPlan: true, totalAmount: true, hotelDues: true, paymentStatus: true, confirmationStage: true,
  hotelConfirmationNumber: true, createdAt: true, updatedAt: true,
  hotel: { select: { id: true, name: true, location: true } },
} as const;

/**
 * Parses and enforces `PortalAccessKey.propertyScope` ("ALL" or comma-separated hotel IDs)
 * on Hospitality CRS and Hotel Inventory endpoints.
 */
export function parsePermittedHotelIds(propertyScope?: string | null): string[] | null {
  const raw = String(propertyScope || '').trim();
  if (!raw || raw.toUpperCase() === 'ALL') {
    return null; // Unconstrained across tenant properties
  }
  const tokens = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return tokens.length > 0 ? tokens : null;
}

export function canAccessScopedHotel(
  user?: { propertyScope?: string | null } | null,
  hotelId?: string | null
): boolean {
  const allowed = parsePermittedHotelIds(user?.propertyScope);
  if (!allowed) return true;
  if (!hotelId) return false;
  return allowed.includes(String(hotelId).trim());
}

export function resolveScopedHotelWhere(
  baseWhere: Record<string, any>,
  user?: { propertyScope?: string | null } | null,
  requestedHotelId?: string | null,
  hotelField: 'id' | 'hotelId' = 'hotelId'
): { where: Record<string, any>; denied: boolean } {
  const allowed = parsePermittedHotelIds(user?.propertyScope);
  const reqHotel = requestedHotelId && requestedHotelId !== 'ALL' ? String(requestedHotelId).trim() : null;

  if (reqHotel) {
    if (allowed && !allowed.includes(reqHotel)) {
      return {
        where: { ...baseWhere, [hotelField]: '__SCOPE_DENIED__' },
        denied: true,
      };
    }
    return {
      where: { ...baseWhere, [hotelField]: reqHotel },
      denied: false,
    };
  }

  if (allowed) {
    return {
      where: {
        ...baseWhere,
        [hotelField]: allowed.length === 1 ? allowed[0] : { in: allowed },
      },
      denied: false,
    };
  }

  return { where: baseWhere, denied: false };
}

// The main directory and custom-domain storefronts expose the same listing.
export const publicHotelSelect = {
  id: true, name: true, location: true, description: true, address: true, image: true,
  starRating: true, rating: true, reviewCount: true, amenities: true, roomTypes: true,
  isActive: true, pricePerNight: true, taxRatePct: true, cancellationPolicy: true,
} as const;

// Reservation responses need desk contacts, but never the hotel's bank details.
export const reservationHotel = {
  select: {
    id: true, name: true, location: true, image: true, address: true, starRating: true,
    contactName: true, contactEmail: true, contactPhone: true, managerName: true,
    receptionEmail: true, reservationsEmail: true, whatsappNumber: true,
  },
} as const;
