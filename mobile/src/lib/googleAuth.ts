import { Platform } from 'react-native';
import { GOOGLE_WEB_CLIENT_ID } from './config';

let configured = false;

export async function promptGoogleIdToken(): Promise<string> {
  if (Platform.OS === 'web') {
    throw new Error('Native Google Sign-In is available in the Android app.');
  }

  // Lazy-require native module so web/unsupported environments never crash on import
  const { GoogleSignin } = require('@react-native-google-signin/google-signin');

  if (!configured) {
    GoogleSignin.configure({
      webClientId: GOOGLE_WEB_CLIENT_ID,
      offlineAccess: false,
      scopes: ['profile', 'email'],
    });
    configured = true;
  }

  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const signInResult = await GoogleSignin.signIn();
  const idToken = signInResult?.data?.idToken ?? signInResult?.idToken;
  if (!idToken) {
    throw new Error('Google did not return an ID token. Please try again.');
  }
  return idToken;
}
