import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { apiRequest } from './api';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export async function registerForPushNotificationsAsync(): Promise<string | null> {
  try {
    if (Platform.OS === 'web' || !Device.isDevice) {
      return null;
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('messages', {
        name: 'Messages',
        importance: Notifications.AndroidImportance.HIGH,
        sound: 'default',
        vibrationPattern: [0, 250, 150, 250],
      });
      await Notifications.setNotificationChannelAsync('calls', {
        name: 'Calls',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
        vibrationPattern: [0, 700, 1000],
      });
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return null;

    let token: string | null = null;
    if (Platform.OS === 'android') {
      // Use native Firebase Cloud Messaging (FCM) token directly — works when app is killed!
      const deviceRes = await Notifications.getDevicePushTokenAsync();
      token = typeof deviceRes.data === 'string' ? deviceRes.data : null;
    } else {
      const expoRes = await Notifications.getExpoPushTokenAsync().catch(() => null);
      token = expoRes?.data ?? null;
    }

    if (token) {
      await apiRequest('POST', '/api/notifications/token', {
        expoPushToken: token,
        platform: Platform.OS === 'ios' ? 'ios' : 'android',
        deviceName: Device.modelName || 'Android Device',
      });
    }
    return token;
  } catch (err) {
    console.warn('[notifications] Registration failed:', err);
    return null;
  }
}
