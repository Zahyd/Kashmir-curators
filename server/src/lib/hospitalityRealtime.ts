import { realtimeBus } from './realtimeBus';
import { DEFAULT_TENANT_ID } from './tenant';

export interface HospitalityRealtimeOptions {
  io?: any;
  tenantId?: string | null;
  hotelId?: string | null;
  userIds?: string[];
}

export function publishHospitalityEvent(
  event: string,
  payload: any,
  options: HospitalityRealtimeOptions = {}
) {
  const tenantId =
    options.tenantId !== undefined
      ? options.tenantId
      : payload?.organizationId ?? payload?.booking?.organizationId ?? null;
  const resolvedTenant = tenantId || DEFAULT_TENANT_ID;
  const isDefaultTenant = resolvedTenant === DEFAULT_TENANT_ID;

  const rooms: string[] = [`hospitality-${resolvedTenant}`];
  if (isDefaultTenant) {
    rooms.push('hospitality-room');
  }
  const targetHotelId = options.hotelId || payload?.hotelId || payload?.booking?.hotelId;
  if (targetHotelId && targetHotelId !== 'ALL') {
    rooms.push(`hotel-${targetHotelId}`);
  }

  realtimeBus.publish(event, payload, {
    io: options.io,
    tenantId,
    rooms,
    userIds: options.userIds,
  });
}
