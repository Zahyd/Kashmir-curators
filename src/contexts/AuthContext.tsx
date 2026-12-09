import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import { toast } from 'sonner';
import { io, Socket } from 'socket.io-client';

import { API_BASE_URL, SOCKET_URL, DEFAULT_SOCKET_OPTIONS } from '@/lib/api';
import { neonAuth } from '@/lib/neonAuth';
import type { ServerPortalAccessContext } from '@/lib/portalRoutingEngine';
import { setSentryUserContext } from '@/lib/sentry';

const API_URL = API_BASE_URL;

interface Booking {
  id: string;
  type: 'package' | 'hotel' | 'cab';
  itemName: string;
  bookingDate: string;
  status: 'confirmed' | 'pending' | 'cancelled' | 'completed';
  totalAmount: number;
  details: Record<string, any>;
  createdAt: string;
}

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

  // Initialize authenticated socket when user/token changes & keep permissions synced in real time
  useEffect(() => {
    const activeToken = token || (() => {
      try {
        return localStorage.getItem('auth_token');
      } catch {
        return null;
      }
    })();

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
        refreshBookings();
        toast.info(`Booking updated: ${data.booking.itemName}`, {
          description: `Status changed to ${data.booking.status}`,
          icon: '🚀'
        });
      });

      newSocket.on('new-system-event', (data) => {
        if (data.booking?.entityType === 'inquiry' && data.booking.email === user.email) {
          fetchInquiries(activeToken);
          toast.success(`Proposal Status Update`, {
            description: data.message,
            icon: '✨'
          });
        }
      });

      const handlePermissionSyncEvent = (payload?: { reason?: string; status?: string; approvalStatus?: string }) => {
        void fetchUserProfile(activeToken);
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
  }, [user?.id, token]);

  useEffect(() => {
    const savedToken = localStorage.getItem('auth_token');
    if (savedToken) {
      setToken(savedToken);
      fetchUserProfile(savedToken);
    } else {
      setIsLoading(false);
    }
  }, []);

  const fetchUserProfile = async (authToken: string) => {
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(`${API_URL}/auth/me`, {
        headers: { 'Authorization': `Bearer ${authToken}` },
        signal: controller.signal,
      });
      if (response.ok) {
        const userData = await response.json();
        setToken(authToken);
        setUser(userData);
        setSentryUserContext({ id: userData?.id, role: userData?.role });
        setPortalAccess(userData?.portalAccess || null);
        fetchBookings(authToken);
        fetchInquiries(authToken, userData?.role);
      } else if (response.status === 401 || response.status === 403 || response.status === 404) {
        logout();
      }
    } catch (error) {
      if ((error as { name?: string })?.name !== 'AbortError') {
        console.error('Failed to fetch profile', error);
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsLoading(false);
    }
  };

  const refreshUserProfile = async () => {
    const activeToken = token || localStorage.getItem('auth_token');
    if (activeToken) {
      await fetchUserProfile(activeToken);
    }
  };

  const fetchBookings = async (authToken: string) => {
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
  };

  const login = async (email: string, password: string) => {
    try {
      const response = await fetch(`${API_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      
      const data = await response.json();
      if (response.ok) {
        setUser(data.user);
        setSentryUserContext({ id: data.user?.id, role: data.user?.role });
        setToken(data.token);
        setPortalAccess(data.portalAccess || data.user?.portalAccess || null);
        localStorage.setItem('auth_token', data.token);
        fetchBookings(data.token);
        fetchInquiries(data.token, data.user?.role);
        return {
          success: true,
          user: data.user,
          portalAccess: data.portalAccess || data.user?.portalAccess || null,
        };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      return { success: false, error: 'Network error' };
    }
  };

  const loginWithGoogleRealtime = async (params: { credentialToken?: string; accessToken?: string }) => {
    try {
      const response = await fetch(`${API_URL}/auth/google-realtime`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      
      const data = await response.json();
      if (response.ok) {
        setUser(data.user);
        setSentryUserContext({ id: data.user?.id, role: data.user?.role });
        setToken(data.token);
        setPortalAccess(data.portalAccess || data.user?.portalAccess || null);
        localStorage.setItem('auth_token', data.token);
        fetchBookings(data.token);
        fetchInquiries(data.token, data.user?.role);
        return {
          success: true,
          user: data.user,
          portalAccess: data.portalAccess || data.user?.portalAccess || null,
        };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      return { success: false, error: 'Network error' };
    }
  };

  const signup = async (name: string, email: string, password: string) => {
    try {
      // 1. Direct registration with Neon Hosted Better Auth
      neonAuth.signUp({ email, password, name }).catch(neonErr => {
        console.warn('Neon Better Auth direct registration notice:', neonErr);
      });

      // 2. Primary CRM profile & session generation
      const response = await fetch(`${API_URL}/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password })
      });
      
      const data = await response.json();
      if (response.ok) {
        setUser(data.user);
        setSentryUserContext({ id: data.user?.id, role: data.user?.role });
        setToken(data.token);
        localStorage.setItem('auth_token', data.token);
        return { success: true };
      } else {
        return { success: false, error: data.error };
      }
    } catch (error) {
      return { success: false, error: 'Network error' };
    }
  };

  const logout = () => {
    neonAuth.signOut().catch(() => {});
    setSentryUserContext(null);
    setUser(null);
    setToken(null);
    setPortalAccess(null);
    setBookings([]);
    setInquiries([]);
    localStorage.removeItem('auth_token');
  };

  const addBooking = async (booking: any) => {
    if (!token) return;
    try {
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
          details: booking.details
        })
      });
      
      if (response.ok) {
        fetchBookings(token);
      } else {
        toast.error('Failed to save booking');
      }
    } catch (error) {
      toast.error('Network error saving booking');
    }
  };

  const cancelBooking = async (bookingId: string) => {
    if (!token) return;
    try {
      const response = await fetch(`${API_URL}/bookings/${bookingId}`, {
        method: 'PATCH',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ status: 'cancelled' })
      });
      
      if (response.ok) {
        fetchBookings(token);
      } else {
        toast.error('Failed to cancel booking');
      }
    } catch (error) {
      toast.error('Network error cancelling booking');
    }
  };

  const refreshBookings = async () => {
    const currentToken = token || localStorage.getItem('auth_token');
    if (currentToken) fetchBookings(currentToken);
  };

  const fetchInquiries = async (authToken: string, roleOverride?: string) => {
    try {
      const effectiveRole = String(roleOverride || user?.role || '').toLowerCase();
      if (effectiveRole === 'agent') {
        const res = await fetch(`${API_URL}/crm/leads`, {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (res.ok) {
          const data = await res.json();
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
        const data = await response.json();
        const userEmail = user?.email || (await fetch(`${API_URL}/auth/me`, { headers: { 'Authorization': `Bearer ${authToken}` } }).then(r => r.json())).email;
        setInquiries(data.filter((i: any) => i.email === userEmail));
      }
    } catch (error) {
      console.error('Failed to fetch inquiries', error);
    }
  };

  const refreshInquiries = async () => {
    const currentToken = token || localStorage.getItem('auth_token');
    if (currentToken) fetchInquiries(currentToken);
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
      const response = await fetch(`${API_URL}/inquiries/${inquiryId}`, {
        method: 'PUT',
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
