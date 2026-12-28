import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

export type ChatFontStyleId =
  | 'default'
  | 'serif'
  | 'monospace'
  | 'sans-light'
  | 'sans-medium'
  | 'cursive';

export interface ChatTypography {
  fontSize: number; // 12 - 24
  fontStyle: ChatFontStyleId;
}

export const DEFAULT_TYPOGRAPHY: ChatTypography = {
  fontSize: 15,
  fontStyle: 'default',
};

export interface FontStyleOption {
  id: ChatFontStyleId;
  label: string;
  sample: string;
}

export const FONT_STYLE_OPTIONS: FontStyleOption[] = [
  { id: 'default', label: 'Default', sample: 'Clean & modern chat text' },
  { id: 'serif', label: 'Classic Serif', sample: 'Elegant newspaper style' },
  { id: 'monospace', label: 'Typewriter', sample: 'Fixed-width code style' },
  { id: 'sans-light', label: 'Slim Light', sample: 'Thin & airy look' },
  { id: 'sans-medium', label: 'Bold Medium', sample: 'Strong & clear text' },
  { id: 'cursive', label: 'Handwriting', sample: 'Stylish cursive script' },
];

export const FONT_SIZE_PRESETS = [
  { label: 'Small', value: 13 },
  { label: 'Normal', value: 15 },
  { label: 'Large', value: 18 },
  { label: 'XL', value: 21 },
];

const KEY = 'mitrachat_chat_typography_v1';

export function resolveFontFamily(styleId: ChatFontStyleId): string | undefined {
  switch (styleId) {
    case 'serif':
      return Platform.OS === 'ios' ? 'Georgia' : 'serif';
    case 'monospace':
      return Platform.OS === 'ios' ? 'Courier' : 'monospace';
    case 'sans-light':
      return Platform.OS === 'ios' ? 'HelveticaNeue-Light' : 'sans-serif-light';
    case 'sans-medium':
      return Platform.OS === 'ios' ? 'HelveticaNeue-Medium' : 'sans-serif-medium';
    case 'cursive':
      return Platform.OS === 'ios' ? 'Zapfino' : 'cursive';
    default:
      return undefined;
  }
}

export async function getChatTypography(): Promise<ChatTypography> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULT_TYPOGRAPHY;
    const parsed = JSON.parse(raw) as Partial<ChatTypography>;
    const size =
      typeof parsed.fontSize === 'number'
        ? Math.min(24, Math.max(12, Math.round(parsed.fontSize)))
        : DEFAULT_TYPOGRAPHY.fontSize;
    const valid = FONT_STYLE_OPTIONS.some((o) => o.id === parsed.fontStyle);
    return {
      fontSize: size,
      fontStyle: valid ? (parsed.fontStyle as ChatFontStyleId) : 'default',
    };
  } catch {
    return DEFAULT_TYPOGRAPHY;
  }
}

export async function saveChatTypography(typo: ChatTypography): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(typo));
}
