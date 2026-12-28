import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, AppStateStatus, Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Crypto from 'expo-crypto';

const SETTINGS_KEY = 'mitrachat_applock_settings';
const PIN_HASH_KEY = 'mitrachat_applock_pin_hash';
const SECRET_CODE_HASH_KEY = 'mitrachat_secret_code_hash';
const CHAT_PINS_KEY = 'mitrachat_per_chat_pin_hashes';

export interface AppLockSettings {
  enabled: boolean;
  biometricEnabled: boolean;
  autoLockSeconds: number; // 0 = immediately, 60 = 1m, 300 = 5m, 1800 = 30m
  hideLockedFolder: boolean; // WhatsApp stealth: hide "Locked chats" row unless secret code is typed in search
}

const DEFAULT_SETTINGS: AppLockSettings = {
  enabled: false,
  biometricEnabled: true,
  autoLockSeconds: 0,
  hideLockedFolder: true,
};

async function secureGet(key: string): Promise<string | null> {
  if (Platform.OS === 'web') return AsyncStorage.getItem(key);
  return SecureStore.getItemAsync(key).catch(() => null);
}

async function secureSet(key: string, val: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(key, val);
    return;
  }
  await SecureStore.setItemAsync(key, val);
}

async function secureDel(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(key);
    return;
  }
  await SecureStore.deleteItemAsync(key).catch(() => {});
}

async function hashPin(pin: string): Promise<string> {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `mitrachat-pin-v1:${pin}`);
}

async function hashSecretCode(code: string): Promise<string> {
  return Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    `mitrachat-secret-v1:${code.trim().toLowerCase()}`
  );
}

interface AppLockContextValue {
  settings: AppLockSettings;
  hasPin: boolean;
  hasSecretCode: boolean;
  biometricAvailable: boolean;
  isLocked: boolean;
  ready: boolean;
  setPin: (pin: string) => Promise<void>;
  setSecretCode: (code: string) => Promise<void>;
  matchesSecretCode: (input: string) => Promise<boolean>;
  setChatPin: (conversationId: string, pin: string) => Promise<void>;
  removeChatPin: (conversationId: string) => Promise<void>;
  hasChatPin: (conversationId: string) => boolean;
  verifyChatPin: (conversationId: string, pin: string) => Promise<boolean>;
  findConversationByPin: (input: string) => Promise<string | null>;
  verifyPin: (pin: string) => Promise<boolean>;
  unlockWithPin: (pin: string) => Promise<boolean>;
  unlockWithBiometrics: (promptMessage?: string) => Promise<boolean>;
  authenticateForSensitiveAction: (reason?: string) => Promise<boolean>;
  updateSettings: (patch: Partial<AppLockSettings>) => Promise<void>;
  disableAppLock: () => Promise<void>;
  lockNow: () => void;
  setPickerActive: (active: boolean) => void;
}

const AppLockContext = createContext<AppLockContextValue>({
  settings: DEFAULT_SETTINGS,
  hasPin: false,
  hasSecretCode: false,
  biometricAvailable: false,
  isLocked: false,
  ready: false,
  setPin: async () => {},
  setSecretCode: async () => {},
  matchesSecretCode: async () => false,
  setChatPin: async () => {},
  removeChatPin: async () => {},
  hasChatPin: () => false,
  verifyChatPin: async () => false,
  findConversationByPin: async () => null,
  verifyPin: async () => false,
  unlockWithPin: async () => false,
  unlockWithBiometrics: async () => false,
  authenticateForSensitiveAction: async () => true,
  updateSettings: async () => {},
  disableAppLock: async () => {},
  lockNow: () => {},
  setPickerActive: () => {},
});

export function AppLockProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<AppLockSettings>(DEFAULT_SETTINGS);
  const [pinHash, setPinHash] = useState<string | null>(null);
  const [secretCodeHash, setSecretCodeHash] = useState<string | null>(null);
  const [chatPinHashes, setChatPinHashes] = useState<Record<string, string>>({});
  const [biometricAvailable, setBiometricAvailable] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [ready, setReady] = useState(false);
  const backgroundedAtRef = useRef<number | null>(null);
  const pickerActiveRef = useRef(false);
  const suppressUntilRef = useRef<number>(0);

  const setPickerActive = useCallback((active: boolean) => {
    pickerActiveRef.current = active;
    if (!active) {
      // Keep auto-lock suppressed for 8s after returning from Gallery/Camera/Documents/Call dialogs
      suppressUntilRef.current = Date.now() + 8000;
      backgroundedAtRef.current = null;
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [rawSettings, storedHash, storedSecret, rawChatPins, hasHw, enrolled] = await Promise.all([
          AsyncStorage.getItem(SETTINGS_KEY),
          secureGet(PIN_HASH_KEY),
          secureGet(SECRET_CODE_HASH_KEY),
          secureGet(CHAT_PINS_KEY),
          Platform.OS === 'web' ? Promise.resolve(false) : LocalAuthentication.hasHardwareAsync().catch(() => false),
          Platform.OS === 'web' ? Promise.resolve(false) : LocalAuthentication.isEnrolledAsync().catch(() => false),
        ]);

        const parsed: AppLockSettings = rawSettings
          ? { ...DEFAULT_SETTINGS, ...JSON.parse(rawSettings) }
          : DEFAULT_SETTINGS;

        setSettings(parsed);
        setPinHash(storedHash);
        setSecretCodeHash(storedSecret);
        if (rawChatPins) {
          try {
            setChatPinHashes(JSON.parse(rawChatPins));
          } catch {
            setChatPinHashes({});
          }
        }
        setBiometricAvailable(Boolean(hasHw && enrolled));
        if (parsed.enabled && storedHash) {
          setIsLocked(true);
        }
      } finally {
        setReady(true);
      }
    })();
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      if (!settings.enabled || !pinHash) return;

      // Never trigger App Lock while Gallery, Camera, Document Picker, or Google popup is open
      if (pickerActiveRef.current || Date.now() < suppressUntilRef.current) {
        backgroundedAtRef.current = null;
        return;
      }

      if (nextState === 'background') {
        backgroundedAtRef.current = Date.now();
      } else if (nextState === 'active' && backgroundedAtRef.current !== null) {
        const elapsedSec = (Date.now() - backgroundedAtRef.current) / 1000;
        backgroundedAtRef.current = null;
        // Require at least 1.5s truly in background so quick permission popups never lock the app
        const minThreshold = Math.max(1.5, settings.autoLockSeconds);
        if (elapsedSec >= minThreshold) {
          setIsLocked(true);
        }
      }
    });
    return () => sub.remove();
  }, [settings.enabled, settings.autoLockSeconds, pinHash]);

  const setPin = useCallback(async (pin: string) => {
    const digest = await hashPin(pin);
    await secureSet(PIN_HASH_KEY, digest);
    setPinHash(digest);
    const next: AppLockSettings = { ...settings, enabled: true };
    setSettings(next);
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  }, [settings]);

  const setSecretCode = useCallback(async (code: string) => {
    const cleaned = code.trim();
    if (!cleaned) {
      await secureDel(SECRET_CODE_HASH_KEY);
      setSecretCodeHash(null);
      return;
    }
    const digest = await hashSecretCode(cleaned);
    await secureSet(SECRET_CODE_HASH_KEY, digest);
    setSecretCodeHash(digest);
  }, []);

  const matchesSecretCode = useCallback(async (input: string) => {
    const cleaned = input.trim();
    if (!cleaned) return false;
    if (secretCodeHash) {
      const digest = await hashSecretCode(cleaned);
      if (digest === secretCodeHash) return true;
    }
    // Fallback: if no separate secret code set, allow the App Lock PIN in the search bar
    if (!secretCodeHash && pinHash && /^\d{4}$/.test(cleaned)) {
      const pinDigest = await hashPin(cleaned);
      if (pinDigest === pinHash) return true;
    }
    return false;
  }, [secretCodeHash, pinHash]);

  const setChatPin = useCallback(async (conversationId: string, pin: string) => {
    const cleaned = pin.trim();
    if (!cleaned) return;
    const digest = await hashSecretCode(`${conversationId}:${cleaned}`);
    const next = { ...chatPinHashes, [conversationId]: digest };
    setChatPinHashes(next);
    await secureSet(CHAT_PINS_KEY, JSON.stringify(next));
  }, [chatPinHashes]);

  const removeChatPin = useCallback(async (conversationId: string) => {
    const next = { ...chatPinHashes };
    delete next[conversationId];
    setChatPinHashes(next);
    await secureSet(CHAT_PINS_KEY, JSON.stringify(next));
  }, [chatPinHashes]);

  const hasChatPin = useCallback((conversationId: string) => {
    return Boolean(chatPinHashes[conversationId]);
  }, [chatPinHashes]);

  const verifyChatPin = useCallback(async (conversationId: string, pin: string) => {
    const stored = chatPinHashes[conversationId];
    if (!stored) return true;
    const digest = await hashSecretCode(`${conversationId}:${pin.trim()}`);
    return digest === stored;
  }, [chatPinHashes]);

  const findConversationByPin = useCallback(async (input: string) => {
    const cleaned = input.trim();
    if (cleaned.length < 3) return null;
    for (const [convId, stored] of Object.entries(chatPinHashes)) {
      const digest = await hashSecretCode(`${convId}:${cleaned}`);
      if (digest === stored) return convId;
    }
    return null;
  }, [chatPinHashes]);

  const verifyPin = useCallback(async (pin: string) => {
    if (!pinHash) return false;
    const digest = await hashPin(pin);
    return digest === pinHash;
  }, [pinHash]);

  const unlockWithPin = useCallback(async (pin: string) => {
    const ok = await verifyPin(pin);
    if (ok) setIsLocked(false);
    return ok;
  }, [verifyPin]);

  const unlockWithBiometrics = useCallback(async (promptMessage = 'Unlock MitraChat') => {
    if (Platform.OS === 'web') return false;
    try {
      const res = await LocalAuthentication.authenticateAsync({
        promptMessage,
        cancelLabel: 'Use PIN',
        disableDeviceFallback: true,
      });
      if (res.success) {
        setIsLocked(false);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  const authenticateForSensitiveAction = useCallback(async (reason = 'Unlock Locked Chats') => {
    if (Platform.OS === 'web') return true;
    try {
      if (biometricAvailable) {
        const res = await LocalAuthentication.authenticateAsync({
          promptMessage: reason,
          cancelLabel: 'Cancel',
          disableDeviceFallback: false,
        });
        return res.success;
      }
      return true;
    } catch {
      return false;
    }
  }, [biometricAvailable]);

  const updateSettings = useCallback(async (patch: Partial<AppLockSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  }, [settings]);

  const disableAppLock = useCallback(async () => {
    const next: AppLockSettings = { ...DEFAULT_SETTINGS, enabled: false };
    setSettings(next);
    setPinHash(null);
    setIsLocked(false);
    await secureDel(PIN_HASH_KEY);
    await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  }, []);

  const lockNow = useCallback(() => {
    if (settings.enabled && pinHash) setIsLocked(true);
  }, [settings.enabled, pinHash]);

  return (
    <AppLockContext.Provider
      value={{
        settings,
        hasPin: Boolean(pinHash),
        hasSecretCode: Boolean(secretCodeHash),
        biometricAvailable,
        isLocked,
        ready,
        setPin,
        setSecretCode,
        matchesSecretCode,
        setChatPin,
        removeChatPin,
        hasChatPin,
        verifyChatPin,
        findConversationByPin,
        verifyPin,
        unlockWithPin,
        unlockWithBiometrics,
        authenticateForSensitiveAction,
        updateSettings,
        disableAppLock,
        lockNow,
        setPickerActive,
      }}
    >
      {children}
    </AppLockContext.Provider>
  );
}

export function useAppLock() {
  return useContext(AppLockContext);
}
