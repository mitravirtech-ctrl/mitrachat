import '../src/lib/livekitSetup';
import '../src/lib/notifications';
import React, { useEffect, useState } from 'react';
import { Platform, Text, TextInput } from 'react-native';
import { Stack } from 'expo-router';

// Fix Android custom system font clipping (OnePlus/Oppo/Realme/Vivo) by forcing bundled static Roboto TTF
if (Platform.OS === 'android') {
  const TextAny = Text as any;
  const TextInputAny = TextInput as any;
  TextAny.defaultProps = TextAny.defaultProps || {};
  TextAny.defaultProps.allowFontScaling = false;
  TextAny.defaultProps.style = [{ fontFamily: 'Roboto-Regular' }, TextAny.defaultProps.style];
  TextInputAny.defaultProps = TextInputAny.defaultProps || {};
  TextInputAny.defaultProps.allowFontScaling = false;
  TextInputAny.defaultProps.style = [{ fontFamily: 'Roboto-Regular' }, TextInputAny.defaultProps.style];
}
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Ionicons } from '@expo/vector-icons';
import { ThemeProvider, useTheme } from '../src/contexts/ThemeContext';
import { AuthProvider } from '../src/contexts/AuthContext';
import { SocketProvider } from '../src/contexts/SocketContext';
import { AppLockProvider } from '../src/contexts/AppLockContext';
import { AppLockGate } from '../src/components/AppLockGate';

function RootStack() {
  const { colors, isDark } = useTheme();
  return (
    <>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: colors.surface },
          headerTintColor: colors.text,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: colors.background },
          headerShadowVisible: false,
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="chat/[id]" options={{ headerShown: true, title: 'Chat' }} />
        <Stack.Screen name="chat/new" options={{ headerShown: true, title: 'New Chat' }} />
        <Stack.Screen name="chat/info/[id]" options={{ headerShown: true, title: 'Chat Info' }} />
        <Stack.Screen name="call/audio" options={{ headerShown: false }} />
        <Stack.Screen name="call/video" options={{ headerShown: false }} />
        <Stack.Screen name="call/incoming" options={{ headerShown: false }} />
        <Stack.Screen name="profile" options={{ headerShown: true, title: 'Profile' }} />
        <Stack.Screen name="invitations" options={{ headerShown: true, title: 'Invitations' }} />
        <Stack.Screen name="privacy" options={{ headerShown: true, title: 'Privacy & Security' }} />
        <Stack.Screen name="storage-data" options={{ headerShown: true, title: 'Storage & Data' }} />
        <Stack.Screen name="chat-appearance" options={{ headerShown: true, title: 'Chat Font & Size' }} />
        <Stack.Screen name="app-lock" options={{ headerShown: true, title: 'App Lock' }} />
        <Stack.Screen name="locked-chats" options={{ headerShown: true, title: 'Locked Chats' }} />
        <Stack.Screen name="linked-devices" options={{ headerShown: true, title: 'Linked Devices' }} />
        <Stack.Screen name="admin" options={{ headerShown: true, title: 'Admin Management' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
    'Roboto-Regular': require('../assets/fonts/Roboto-Regular.ttf'),
    'Roboto-Bold': require('../assets/fonts/Roboto-Bold.ttf'),
  });
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setTimedOut(true), 2000);
    return () => clearTimeout(t);
  }, []);

  // Never block the app indefinitely on font loading
  if (!fontsLoaded && !fontError && !timedOut) {
    return null;
  }

  return (
    <ThemeProvider>
      <AppLockProvider>
        <AuthProvider>
          <SocketProvider>
            <AppLockGate>
              <RootStack />
            </AppLockGate>
          </SocketProvider>
        </AuthProvider>
      </AppLockProvider>
    </ThemeProvider>
  );
}
