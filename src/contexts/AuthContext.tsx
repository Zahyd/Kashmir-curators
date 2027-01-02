import React, { createContext, useCallback, useContext, useEffect, useRef, useState, ReactNode } from 'react';
import { QueryClientContext } from '@tanstack/react-query';
import { toast } from 'sonner';
import { io, Socket } from 'socket.io-client';

import { API_BASE_URL, SOCKET_URL, DEFAULT_SOCKET_OPTIONS } from '@/lib/api';
import { clearPrimaryAuthToken, getPrimaryAuthToken, setPrimaryAuthToken } from '@/lib/authSession';
import { clearOfflinePassport } from '@/lib/offlinePassport';
import type { ServerPortalAccessContext } from '@/lib/portalRoutingEngine';
import { setSentryUserContext } from '@/lib/sentry';
import type { CustomerBooking as Booking } from '@/modules/customer-profile/types';

const API_URL = API_BASE_URL;

interface Profile {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string;
  image?: string;
  employeeCode?: string;
  organizationId?: string;
  uploadedDocuments?: string;
  portalAccess?: ServerPortalAccessContext | null;
}

interface Inquiry {
  id: string;
  customerName: string;
  email: string;
  phone: string;
  destination: string;
  duration: string;
  travelers: string;
  budget: string;
  accommodation: string;
  status: string;
  assignedTo?: string;
  priority?: string;
  sentiment?: string;
  quoteData?: string;
  proposalUrl?: string;
  createdAt: string;
  updatedAt: string;
}

interface AuthContextType {
  user: Profile | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isAdmin: boolean;
  isSales: boolean;
  isOperations: boolean;
  isFinance: boolean;
  isAgent: boolean;
  isSupplier: boolean;
  isDriver: boolean;
  bookings: Booking[];
  inquiries: Inquiry[];
  portalAccess: ServerPortalAccessContext | null;
  login: (email: string, password: string) => Promise<{
    success: boolean;
    error?: string;
    user?: Profile;
    portalAccess?: ServerPortalAccessContext | null;
  }>;
  loginWithGoogleRealtime: (params: { credentialToken?: string; accessToken?: string }) => Promise<{ success: boolean; error?: string }>;
  signup: (name: string, email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  addBooking: (booking: any) => Promise<void>;
  cancelBooking: (bookingId: string) => Promise<void>;
  refreshBookings: () => Promise<void>;
  refreshInquiries: () => Promise<void>;
  refreshUserProfile: () => Promise<void>;
  sendSupportRequest: (message: string) => void;
  updateProfile: (profileData: { name?: string; phone?: string; uploadedDocuments?: string }) => Promise<{ success: boolean; error?: string }>;
  updateInquiry: (inquiryId: string, inquiryData: { feedback?: string }) => Promise<{ success: boolean; error?: string }>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [portalAccess, setPortalAccess] = useState<ServerPortalAccessContext | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [socket, setSocket] = useState<Socket | null>(null);
  const queryClient = useContext(QueryClientContext);
  const profileInFlightRef = useRef<{ token: string; promise: Promise<void> } | null>(null);
  const lastProfileFetchRef = useRef<{ token: string; at: number } | null>(null);
  const userRef = useRef<Profile | null>(null);
  userRef.current = user;
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;

  const logout = useCallback(() => {
    const activeToken = tokenRef.current || getPrimaryAuthToken();
    if (activeToken) {
      fetch(`${API_URL}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${activeToken}` },
      }).catch(() => {});
    }
    profileInFlightRef.current = null;
    lastProfileFetchRef.current = null;
    setSentryUserContext(null);
    setUser(null);
    setToken(null);
    setPortalAccess(null);
    setBookings([]);
    setInquiries([]);
    queryClient?.clear();
    void clearOfflinePassport();
    clearPrimaryAuthToken();
  }, [queryClient]);

  const fetchBookings = useCallback(async (authToken: string) => {
    try {
      const response = await fetch(`${API_URL}/bookings/my`, {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (response.ok) {
        const data = await response.json();
        setBookings(data);
      }
    } catch (error) {
      console.error('Failed to fetch bookings', error);
    }
  }, []);

  const fetchInquiries = useCallback(async (authToken: string, roleOverride?: string, emailOverride?: string) => {
    try {
      const effectiveRole = String(roleOverride || userRef.current?.role || '').toLowerCase();
      if (effectiveRole === 'agent') {
        const res = await fetch(`${API_URL}/crm/leads`, {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (res.ok) {
          const data = await res.json().catch(() => []);
          setInquiries(Array.isArray(data) ? data : []);
        }
        return;
      }
      if (!['admin', 'operations', 'sales', 'marketing'].includes(effectiveRole)) {
        return;
      }
      const response = await fetch(`${API_URL}/inquiries`, {
        headers: { 'Authorization': `Bearer ${authToken}` }
      });
      if (response.ok) {
        const data = await response.json().catch(() => []);
        const userEmail = String(emailOverride || userRef.current?.email || '').toLowerCase();
        if (Array.isArray(data) && userEmail) {
          setInquiries(data.filter((i: Inquiry) => String(i.email || '').toLowerCase() === userEmail));
        }
      }
    } catch (error) {
      console.error('Failed to fetch inquiries', error);
    }
  }, []);

  const fetchUserProfile = useCallback(async (authToken: string, options?: { force?: boolean }) => {
    const cleanToken = authToken.trim();
    if (!cleanToken) {
      setIsLoading(false);
      return;
    }

    // Single-flight: share concurrent /auth/me calls for the same token
    if (profileInFlightRef.current && profileInFlightRef.current.token === cleanToken) {
      return profileInFlightRef.current.promise;
    }

    // Cooldown: prevent background refresh storms after socket bursts or 401 cascades
    const last = lastProfileFetchRef.current;
    if (!options?.force && last && last.token === cleanToken && Date.now() - last.at < 3000) {
      return;
    }

    const run = async () => {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 10_000);
      try {
        lastProfileFetchRef.current = { token: cleanToken, at: Date.now() };
        const response = await fetch(`${API_URL}/auth/me`, {
          headers: { 'Authorization': `Bearer ${cleanToken}` },
          signal: controller.signal,
        });
        if (response.ok) {
          const userData = await response.json();
          const prevUser = userRef.current;
          if (
            prevUser &&
            (prevUser.id !== userData?.id ||
              prevUser.role !== userData?.role ||
              prevUser.organizationId !== userData?.organizationId)
          ) {
            queryClient?.clear();
          }
          setToken(cleanToken);
          setUser(userData);
          setSentryUserContext({ id: userData?.id, role: userData?.role });
          setPortalAccess(userData?.portalAccess || null);
          void fetchBookings(cleanToken);
          void fetchInquiries(cleanToken, userData?.role, userData?.email);
        } else if (response.status === 401 || response.status === 404) {
          logout();
        } else if (response.status === 403) {
          const body = await response.json().catch(() => ({} as { code?: string }));
          if (body?.code === 'PORTAL_KEY_REVOKED' || body?.code === 'ACCOUNT_REVOKED') {
            logout();
          } else {
            console.warn('[AuthContext] /auth/me returned 403 authorization denial; retaining current state without refresh loop.');
          }
        }
      } catch (error) {
        if ((error as { name?: string })?.name !== 'AbortError') {
          console.error('Failed to fetch profile', error);
        }
      } finally {
        window.clearTimeout(timeoutId);
        if (profileInFlightRef.current?.token === cleanToken) {
          profileInFlightRef.current = null;
        }
        setIsLoading(false);
      }
    };

    const promise = run();
    profileInFlightRef.current = { token: cleanToken, promise };
    return promise;
  }, [fetchBookings, fetchInquiries, logout, queryClient]);

  const refreshUserProfile = useCallback(async () => {
    const activeToken = tokenRef.current || getPrimaryAuthToken();
    if (activeToken) {
      await fetchUserProfile(activeToken, { force: false });
    }
  }, [fetchUserProfile]);

  const refreshBookings = useCallback(async () => {
    const currentToken = tokenRef.current || getPrimaryAuthToken();
    if (currentToken) await fetchBookings(currentToken);
  }, [fetchBookings]);

  const refreshInquiries = useCallback(async () => {
    const currentToken = tokenRef.current || getPrimaryAuthToken();
    if (currentToken) await fetchInquiries(currentToken);
  }, [fetchInquiries]);

  // Initialize authenticated socket when user/token changes & keep permissions synced in real time
  useEffect(() => {
    const activeToken = token || getPrimaryAuthToken();

    if (user && activeToken) {
      const newSocket = io(SOCKET_URL, {
        ...DEFAULT_SOCKET_OPTIONS,
        auth: { token: activeToken },
      });
      setSocket(newSocket);

      newSocket.on('connect', () => {
        newSocket.emit('join-user', user.id);
      });

      newSocket.on('booking-updated', (data) => {
        void refreshBookings();
        const label = data?.booking?.itemName || data?.message || (data?.type === 'cab' ? 'Cab transfer' : 'Reservation');
        const nextStatus = data?.booking?.status || data?.status;
        toast.info(`Booking updated: ${label}`, {
          ...(nextStatus ? { description: `Status changed to ${nextStatus}` } : {}),
          icon: '🚀'
        });
      });

      newSocket.on('new-system-event', (data) => {
        if (data.booking?.entityType === 'inquiry' &&
            (data.booking.userId ? data.booking.userId === user.id : data.booking.email === user.email)) {
          void fetchInquiries(activeToken);
          toast.success(`Proposal Status Update`, {
            description: data.message,
            icon: '✨'
          });
        }
      });

      const handlePermissionSyncEvent = (payload?: { reason?: string; status?: string; approvalStatus?: string }) => {
        void fetchUserProfile(activeToken, { force: true });
        const statusWord = String(payload?.status || payload?.approvalStatus || '').toUpperCase();
        if (statusWord === 'APPROVED' || statusWord === 'VERIFIED') {
          toast.success('Partner access activated', {
            description: 'Your operational permissions have been refreshed automatically.',
          });
        } else if (['REJECTED', 'SUSPENDED', 'REVOKED'].includes(statusWord)) {
          toast.warning('Partner access status changed', {
            description: `Updated status: ${statusWord.replace(/_/g, ' ')}.`,
          });
        }
      };

      newSocket.on('permissions-updated', handlePermissionSyncEvent);
      newSocket.on('partner-status-updated', handlePermissionSyncEvent);
      newSocket.on('driver-kyc-reviewed', handlePermissionSyncEvent);
      newSocket.on('agent-workspace-updated', (payload: { section?: string; status?: string }) => {
        if (payload?.section === 'verification' || payload?.section === 'subscription') {
          handlePermissionSyncEvent(payload);
        }
      });

      const handleBeforeUnload = () => {
        newSocket.disconnect();
      };
      window.addEventListener('beforeunload', handleBeforeUnload);

      return () => {
        window.removeEventListener('beforeunload', handleBeforeUnload);
        newSocket.disconnect();
        setSocket(null);
      };
    } else if (!user && socket) {
      socket.disconnect();
      setSocket(null);
    }
  }, [user?.id, token, fetchBookings, fetchInquiries, fetchUserProfile, refreshBookings]);

  useEffect(() => {
    const savedToken = getPrimaryAuthToken();
    if (savedToken) {
      setToken(savedToken);
      void fetchUserProfile(savedToken, { force: true });
    } else {
      setIsLoading(false);
    }
  }, [fetchUserProfile]);

  // Cross-tab session synchronization (sign-out & account switch propagation)
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === 'auth_token' || event.key === 'token') {
        if (!event.newValue) {
          profileInFlightRef.current = null;
          lastProfileFetchRef.current = null;
          setSentryUserContext(null);
          setUser(null);
          setToken(null);
          setPortalAccess(null);
          setBookings([]);
          setInquiries([]);
          queryClient?.clear();
          void clearOfflinePassport();
        } else if (event.newValue !== tokenRef.current) {
          setToken(event.newValue);
          queryClient?.clear();
          void clearOfflinePassport();
          void fetchUserProfile(event.newValue, { force: true });
        }
      }
    };
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, [fetchUserProfile, queryClient]);

  const login = async (email: string, password: string) => {
    try {
      const response = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      
      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setUser(data.user);
        setSentryUserContext({ id: data.user?.id, role: data.user?.role });
        setToken(data.token);
        setPortalAccess(data.portalAccess || data.user?.portalAccess || null);
        setPrimaryAuthToken(data.token);
        fetchBookings(data.token);
        fetchInquiries(data.token, data.user?.role, data.user?.email);
        return {
          success: true,
          user: data.user,
          portalAccess: data.portalAccess || data.user?.portalAccess || null,
        };
      } else {
        return { success: false, error: data.error || 'Unable to sign in. Please verify your email and password.' };
      }
    } catch {
      return { success: false, error: 'Unable to reach the server. Please check your connection and try again.' };
    }
  };

  const loginWithGoogleRealtime = async (params: { credentialToken?: string; accessToken?: string }) => {
    try {
      const response = await fetch(`${API_URL}/auth/google-realtime`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setUser(data.user);
        setSentryUserContext({ id: data.user?.id, role: data.user?.role });
        setToken(data.token);
        setPortalAccess(data.portalAccess || data.user?.portalAccess || null);
        setPrimaryAuthToken(data.token);
        fetchBookings(data.token);
        fetchInquiries(data.token, data.user?.role, data.user?.email);
        return {
          success: true,
          user: data.user,
          portalAccess: data.portalAccess || data.user?.portalAccess || null,
        };
      } else {
        return { success: false, error: data.error || 'Google sign-in failed. Please try email and password.' };
      }
    } catch {
      return { success: false, error: 'Unable to reach the server. Please check your connection and try again.' };
    }
  };

  const signup = async (name: string, email: string, password: string) => {
    try {
      const response = await fetch(`${API_URL}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password })
      });

      const data = await response.json().catch(() => ({}));
      if (response.ok) {
        setUser(data.user);
        setSentryUserContext({ id: data.user?.id, role: data.user?.role });
        setToken(data.token);
        setPortalAccess(data.portalAccess || data.user?.portalAccess || null);
        setPrimaryAuthToken(data.token);
        return { success: true };
      } else {
        return { success: false, error: data.error || 'Unable to create your account right now.' };
      }
    } catch {
      return { success: false, error: 'Unable to reach the server. Please check your connection and try again.' };
    }
  };

  const addBooking = async (booking: any) => {
    if (!token) throw new Error('Please sign in to make a booking.');
      const response = await fetch(`${API_URL}/bookings`, {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          type: booking.booking_type,
          itemName: booking.item_name,
          bookingDate: booking.booking_date,
          totalAmount: booking.total_amount,
          hotelId: booking.hotelId,
          packageId: booking.packageId,
          cabId: booking.cabId,
          details: booking.details
        })
      });
      
      if (!response.ok) throw new Error('Failed to save booking');
      void fetchBookings(token);
  };

  const cancelBooking = async (bookingId: string) => {
    if (!token) throw new Error('Sign in again to cancel your booking.');
    const response = await fetch(`${API_URL}/bookings/${bookingId}`, {
        method: 'PATCH',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ status: 'cancelled' })
      });
      
    if (!response.ok) {
      const result = await response.json().catch(() => null);
      throw new Error(result?.error || 'Failed to cancel booking');
    }
    await fetchBookings(token);
  };

  const sendSupportRequest = (message: string) => {
    if (socket && user) {
      socket.emit('new-system-event', {
        type: 'SUPPORT',
        message: `Concierge Request from ${user.name}: ${message}`,
        booking: { customerName: user.name, email: user.email, entityType: 'support' }
      });
    }
  };

  const updateProfile = async (profileData: { name?: string; phone?: string; uploadedDocuments?: string }) => {
    if (!token) return { success: false, error: 'No token' };
    try {
      const response = await fetch(`${API_URL}/auth/profile`, {
        method: 'PUT',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(profileData)
      });
      const data = await response.json();
      if (response.ok) {
        setUser(data.user);
        return { success: true };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      return { success: false, error: 'Network error' };
    }
  };

  const updateInquiry = async (inquiryId: string, inquiryData: { feedback?: string }) => {
    if (!token) return { success: false, error: 'No token' };
    try {
      const response = await fetch(`${API_URL}/traveler/inquiries/${encodeURIComponent(inquiryId)}/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(inquiryData)
      });
      const data = await response.json();
      if (response.ok) {
        fetchInquiries(token);
        return { success: true };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      return { success: false, error: 'Network error' };
    }
  };

  return (
    <AuthContext.Provider value={{
      user,
      token,
      isAuthenticated: !!user,
      isLoading,
      isAdmin: user?.role === 'admin',
      isSales: user?.role === 'sales',
      isOperations: user?.role === 'operations',
      isFinance: user?.role === 'finance',
      isAgent: Boolean(portalAccess?.portals?.agent?.allowed && user?.role === 'agent') || (!portalAccess && user?.role === 'agent'),
      isSupplier: Boolean(portalAccess?.portals?.vendor?.allowed && user?.role === 'supplier') || (!portalAccess && user?.role === 'supplier'),
      isDriver: Boolean(portalAccess?.portals?.driver?.allowed && user?.role === 'driver') || (!portalAccess && user?.role === 'driver'),
      bookings,
      inquiries,
      portalAccess,
      login,
      loginWithGoogleRealtime,
      signup,
      logout,
      addBooking,
      cancelBooking,
      refreshBookings,
      refreshInquiries,
      refreshUserProfile,
      sendSupportRequest,
      updateProfile,
      updateInquiry,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
