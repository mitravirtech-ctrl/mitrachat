import { Audio } from 'expo-av';
import { Platform } from 'react-native';

const SEND_ASSET = require('../../assets/sounds/msg_send.wav');
const IN_CHAT_ASSET = require('../../assets/sounds/msg_in_chat.wav');
const NOTIFY_ASSET = require('../../assets/sounds/msg_notify.wav');

async function playAsset(asset: number, volume = 0.85) {
  if (Platform.OS === 'web') return;
  try {
    await Audio.setAudioModeAsync({
      playsInSilentModeIOS: false,
      staysActiveInBackground: false,
      shouldDuckAndroid: true,
    });
    const { sound } = await Audio.Sound.createAsync(asset, {
      shouldPlay: true,
      volume,
    });
    sound.setOnPlaybackStatusUpdate((status) => {
      if (status.isLoaded && status.didJustFinish) {
        sound.unloadAsync().catch(() => {});
      }
    });
  } catch {
    // Never break messaging if audio device is busy
  }
}

/** Soft subtle pop when YOU send a message inside a chat */
export function playSendSound() {
  playAsset(SEND_ASSET, 0.55);
}

/** Short warm WhatsApp-style bubble pop when a message arrives in the OPEN chat */
export function playInChatReceiveSound() {
  playAsset(IN_CHAT_ASSET, 0.85);
}

/** Pleasant dual-tone chime when a message arrives OUTSIDE the open chat */
export function playNotificationChime() {
  playAsset(NOTIFY_ASSET, 0.95);
}
