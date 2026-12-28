import AsyncStorage from '@react-native-async-storage/async-storage';

export interface ChatWallpaper {
  type: 'default' | 'color' | 'image';
  value: string; // hex color or local image URI / data URI
}

const KEY_PREFIX = 'mitrachat_wallpaper_';
const GLOBAL_KEY = 'mitrachat_wallpaper_global';

export const WALLPAPER_COLORS = [
  '#EFEAE2', // Classic WhatsApp beige
  '#DCF8C6', // Soft green
  '#E3F2FD', // Sky blue
  '#FCE4EC', // Soft rose
  '#EDE7F6', // Soft lavender
  '#FFF8E1', // Warm cream
  '#1F2C34', // Dark slate
  '#0B141A', // WhatsApp dark
];

export async function getChatWallpaper(conversationId: string): Promise<ChatWallpaper> {
  try {
    const raw = await AsyncStorage.getItem(`${KEY_PREFIX}${conversationId}`);
    if (raw) return JSON.parse(raw) as ChatWallpaper;
    const globalRaw = await AsyncStorage.getItem(GLOBAL_KEY);
    if (globalRaw) return JSON.parse(globalRaw) as ChatWallpaper;
  } catch {
    // ignore
  }
  return { type: 'default', value: '' };
}

export async function setChatWallpaper(
  conversationId: string,
  wallpaper: ChatWallpaper
): Promise<void> {
  if (wallpaper.type === 'default') {
    await AsyncStorage.removeItem(`${KEY_PREFIX}${conversationId}`);
    return;
  }
  await AsyncStorage.setItem(`${KEY_PREFIX}${conversationId}`, JSON.stringify(wallpaper));
}

export async function setGlobalWallpaper(wallpaper: ChatWallpaper): Promise<void> {
  // Remove per-chat overrides so all chats use the same global wallpaper immediately
  const keys = await AsyncStorage.getAllKeys().catch(() => []);
  const perChatKeys = keys.filter((k) => k.startsWith(KEY_PREFIX) && k !== GLOBAL_KEY);
  if (perChatKeys.length > 0) {
    await AsyncStorage.multiRemove(perChatKeys).catch(() => {});
  }
  if (wallpaper.type === 'default') {
    await AsyncStorage.removeItem(GLOBAL_KEY);
    return;
  }
  await AsyncStorage.setItem(GLOBAL_KEY, JSON.stringify(wallpaper));
}
