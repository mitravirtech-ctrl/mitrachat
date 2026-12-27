import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const TOKEN_KEY = 'mitrachat_access_token';
const THEME_KEY = 'mitrachat_theme_mode';

export async function saveToken(token: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    return;
  }
  await SecureStore.setItemAsync(TOKEN_KEY, token);
}

export async function getToken(): Promise<string | null> {
  if (Platform.OS === 'web') {
    return AsyncStorage.getItem(TOKEN_KEY);
  }
  return SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
}

export async function clearToken(): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(TOKEN_KEY);
    return;
  }
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
}

export async function saveThemeMode(mode: 'light' | 'dark' | 'system'): Promise<void> {
  await AsyncStorage.setItem(THEME_KEY, mode);
}

export async function getThemeMode(): Promise<'light' | 'dark' | 'system'> {
  const v = await AsyncStorage.getItem(THEME_KEY).catch(() => null);
  if (v === 'light' || v === 'dark' || v === 'system') return v;
  return 'system';
}
