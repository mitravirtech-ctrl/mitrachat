import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import { Platform } from 'react-native';

export interface MediaTypeFlags {
  photos: boolean;
  videos: boolean;
  documents: boolean;
}

export interface StoragePrefs {
  autoDownloadMobile: MediaTypeFlags;
  autoDownloadWifi: MediaTypeFlags;
  saveToGallery: MediaTypeFlags;
}

export const DEFAULT_STORAGE_PREFS: StoragePrefs = {
  autoDownloadMobile: {
    photos: true,
    videos: false,
    documents: false,
  },
  autoDownloadWifi: {
    photos: true,
    videos: true,
    documents: true,
  },
  saveToGallery: {
    photos: false,
    videos: false,
    documents: false,
  },
};

const STORAGE_PREFS_KEY = 'mitrachat_storage_prefs_v1';

export async function getStoragePrefs(): Promise<StoragePrefs> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_PREFS_KEY);
    if (!raw) return DEFAULT_STORAGE_PREFS;
    const parsed = JSON.parse(raw) as Partial<StoragePrefs>;
    return {
      autoDownloadMobile: {
        ...DEFAULT_STORAGE_PREFS.autoDownloadMobile,
        ...(parsed.autoDownloadMobile ?? {}),
      },
      autoDownloadWifi: {
        ...DEFAULT_STORAGE_PREFS.autoDownloadWifi,
        ...(parsed.autoDownloadWifi ?? {}),
      },
      saveToGallery: {
        ...DEFAULT_STORAGE_PREFS.saveToGallery,
        ...(parsed.saveToGallery ?? {}),
      },
    };
  } catch {
    return DEFAULT_STORAGE_PREFS;
  }
}

export async function saveStoragePrefs(prefs: StoragePrefs): Promise<void> {
  await AsyncStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(prefs));
}

export async function getMitraCacheSizeMB(): Promise<number> {
  if (Platform.OS === 'web' || !FileSystem.cacheDirectory) return 0;
  try {
    const dir = FileSystem.cacheDirectory;
    const files = await FileSystem.readDirectoryAsync(dir);
    let totalBytes = 0;
    for (const f of files) {
      const info = await FileSystem.getInfoAsync(`${dir}${f}`).catch(() => null);
      if (info && info.exists && 'size' in info && typeof info.size === 'number') {
        totalBytes += info.size;
      }
    }
    return +(totalBytes / (1024 * 1024)).toFixed(2);
  } catch {
    return 0;
  }
}

export async function clearMitraMediaCache(): Promise<void> {
  if (Platform.OS === 'web' || !FileSystem.cacheDirectory) return;
  try {
    const dir = FileSystem.cacheDirectory;
    const files = await FileSystem.readDirectoryAsync(dir);
    for (const f of files) {
      await FileSystem.deleteAsync(`${dir}${f}`, { idempotent: true }).catch(() => {});
    }
  } catch {
    // ignore cleanup failures
  }
}
