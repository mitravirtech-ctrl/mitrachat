import { registerGlobals } from '@livekit/react-native';

let initialized = false;

export function ensureLiveKitGlobals() {
  if (initialized) return;
  try {
    registerGlobals();
    initialized = true;
  } catch (err) {
    console.warn('LiveKit registerGlobals warning:', err);
  }
}

// Register immediately when module loads on native (Android/iOS)
ensureLiveKitGlobals();
