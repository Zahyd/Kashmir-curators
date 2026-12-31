import React, { useEffect, useRef } from 'react';
import { WifiOff } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useOnlineStatus } from '@/modules/customer-profile/hooks/useTravelerDashboard';

/**
 * Displays a restrained connectivity notice when the browser loses network access
 * and refreshes stale server-backed queries automatically once connectivity returns.
 */
export const OfflineStatusBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  const queryClient = useQueryClient();
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false;
      void queryClient.invalidateQueries({ refetchType: 'active' });
    }
  }, [isOnline, queryClient]);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-[#3A280A] text-[#FAF9F6] border-b border-[#C99A54]/40 px-4 py-2 text-xs flex items-center justify-center gap-2 z-[70]"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#E4B169] shrink-0" aria-hidden="true" />
      <span>
        You are currently offline. Cached screens remain visible; live data will refresh automatically when you reconnect.
      </span>
    </div>
  );
};

export default OfflineStatusBanner;
