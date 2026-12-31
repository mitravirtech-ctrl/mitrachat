import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest } from '../lib/api';
import { clearToken, getToken, saveToken } from '../lib/storage';
import { registerForPushNotificationsAsync } from '../lib/notifications';
import { UserProfile } from '../types';

const CACHED_USER_KEY = 'mitrachat_cached_user';

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<UserProfile>;
  loginWithGoogle: (params: {
    idToken: string;
    inviteCode?: string;
    requestAccess?: boolean;
  }) => Promise<{ user?: UserProfile; message?: string; pending?: boolean }>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  token: null,
  loading: true,
  login: async () => {
    throw new Error('AuthProvider missing');
  },
  loginWithGoogle: async () => {
    throw new Error('AuthProvider missing');
  },
  logout: async () => {},
  refreshUser: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    const stored = await getToken();
    if (!stored) {
      await AsyncStorage.removeItem(CACHED_USER_KEY).catch(() => {});
      setUser(null);
      setToken(null);
      return;
    }
    try {
      const res = await apiRequest<{ user: UserProfile }>('GET', '/api/auth/me');
      setUser(res.user);
      setToken(stored);
      await AsyncStorage.setItem(CACHED_USER_KEY, JSON.stringify(res.user)).catch(() => {});
    } catch (err: any) {
      // Only log out on explicit 401/403; keep cached session alive if server is waking up/offline
      if (err?.status === 401 || err?.status === 403) {
        await clearToken();
        await AsyncStorage.removeItem(CACHED_USER_KEY).catch(() => {});
        setUser(null);
        setToken(null);
      }
    }
  }, []);

  useEffect(() => {
    (async () => {
      const [stored, cachedRaw] = await Promise.all([
        getToken(),
        AsyncStorage.getItem(CACHED_USER_KEY).catch(() => null),
      ]);
      if (stored && cachedRaw) {
        try {
          setToken(stored);
          setUser(JSON.parse(cachedRaw) as UserProfile);
          setLoading(false); // Open app INSTANTLY (0.2s) instead of waiting for Render wake-up!
          refreshUser().catch(() => {});
          registerForPushNotificationsAsync().catch(() => {});
          return;
        } catch {
          // fall through to normal refresh
        }
      }
      await refreshUser();
      registerForPushNotificationsAsync().catch(() => {});
      setLoading(false);
    })();
  }, [refreshUser]);

  const login = async (email: string, password: string): Promise<UserProfile> => {
    const res = await apiRequest<{ accessToken: string; user: UserProfile }>(
      'POST',
      '/api/auth/login',
      { email: email.trim(), password, deviceName: 'MitraChat Android', platform: 'android' },
      { auth: false }
    );
    await saveToken(res.accessToken);
    await AsyncStorage.setItem(CACHED_USER_KEY, JSON.stringify(res.user)).catch(() => {});
    setToken(res.accessToken);
    setUser(res.user);
    registerForPushNotificationsAsync().catch(() => {});
    return res.user;
  };

  const loginWithGoogle = async (params: {
    idToken: string;
    inviteCode?: string;
    requestAccess?: boolean;
  }) => {
    const res = await apiRequest<{
      accessToken?: string;
      user?: UserProfile;
      message?: string;
      accountStatus?: string;
    }>(
      'POST',
      '/api/auth/google',
      {
        idToken: params.idToken,
        inviteCode: params.inviteCode,
        requestAccess: params.requestAccess,
        deviceName: 'MitraChat Android',
        platform: 'android',
      },
      { auth: false }
    );

    if (res.accessToken && res.user) {
      await saveToken(res.accessToken);
      await AsyncStorage.setItem(CACHED_USER_KEY, JSON.stringify(res.user)).catch(() => {});
      setToken(res.accessToken);
      setUser(res.user);
      registerForPushNotificationsAsync().catch(() => {});
      return { user: res.user };
    }
    return { pending: true, message: res.message || 'Request submitted for admin approval.' };
  };

  const logout = async () => {
    try {
      await apiRequest('POST', '/api/auth/logout');
    } catch {
      // Ignore network errors on logout
    }
    await clearToken();
    await AsyncStorage.removeItem(CACHED_USER_KEY).catch(() => {});
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, token, loading, login, loginWithGoogle, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
