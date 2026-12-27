import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const API_URL_KEY = 'mitrachat_api_url';

// Default backend URL. Users can override this directly in the app (Login -> Server Settings).
// On web/localhost use http://localhost:4000; on Android emulator use http://10.0.2.2:4000.
export const DEFAULT_API_URL =
  Platform.OS === 'web'
    ? 'https://mitrachat-server.onrender.com'
    : 'https://mitrachat-server.onrender.com';

export const GOOGLE_ANDROID_CLIENT_ID =
  '698883281261-h5r940bnr7gprkfcv2dftse52telu210.apps.googleusercontent.com';

export const GOOGLE_WEB_CLIENT_ID =
  '698883281261-enqr9drlbq17q4e1hj7h8stretea489i.apps.googleusercontent.com';

let cachedApiUrl: string | null = null;

export async function getApiBaseUrl(): Promise<string> {
  if (cachedApiUrl) return cachedApiUrl;
  const saved = await AsyncStorage.getItem(API_URL_KEY).catch(() => null);
  cachedApiUrl = (saved || DEFAULT_API_URL).replace(/\/+$/, '');
  return cachedApiUrl;
}

export async function setApiBaseUrl(url: string): Promise<string> {
  const cleaned = url.trim().replace(/\/+$/, '');
  cachedApiUrl = cleaned;
  await AsyncStorage.setItem(API_URL_KEY, cleaned);
  return cleaned;
}

export function toWebSocketUrl(httpUrl: string, token: string): string {
  const wsBase = httpUrl.replace(/^http/i, 'ws').replace(/\/+$/, '');
  return `${wsBase}/ws?token=${encodeURIComponent(token)}`;
}
