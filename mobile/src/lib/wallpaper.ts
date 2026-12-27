import AsyncStorage from '@react-native-async-storage/async-storage';

export interface ChatWallpaper {
  type: 'default' | 'color' | 'image';
  value: string; // hex color or local image URI / data URI
}

const KEY_PREFIX = 'mitrachat_wallpaper_';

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
