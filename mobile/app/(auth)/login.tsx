import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import { ApiError } from '../../src/lib/api';
import { getApiBaseUrl, setApiBaseUrl } from '../../src/lib/config';
import { promptGoogleIdToken } from '../../src/lib/googleAuth';

export default function LoginScreen() {
  const { login, loginWithGoogle } = useAuth();
  const { colors } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [serverUrl, setServerUrl] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    getApiBaseUrl().then(setServerUrl);
  }, []);

  const handleLogin = async () => {
    setErrorMsg('');
    if (!email.trim() || !password) {
      setErrorMsg('Enter your email and password.');
      return;
    }
    setLoading(true);
    try {
      const user = await login(email, password);
      if (user.accountStatus === 'pending') {
        setErrorMsg('Your account is still waiting for admin approval.');
        return;
      }
      router.replace('/(tabs)/chats');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') {
        router.push({ pathname: '/(auth)/verify-email', params: { email: email.trim() } });
        return;
      }
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setLoading(true);
    try {
      const idToken = await promptGoogleIdToken();
      const result = await loginWithGoogle({ idToken, requestAccess: true });
      if (result.user) {
        router.replace('/(tabs)/chats');
      } else {
        setErrorMsg(result.message || 'Google sign-up request submitted. Ask admin to approve it.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSaveServer = async () => {
    if (!serverUrl.trim().startsWith('http')) {
      Alert.alert('Invalid URL', 'Enter a valid http:// or https:// server URL.');
      return;
    }
    await setApiBaseUrl(serverUrl);
    Alert.alert('Saved', 'Server URL updated.');
    setShowServer(false);
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.heading, { color: colors.text }]}>Welcome back</Text>
        <Text style={[styles.sub, { color: colors.textSecondary }]}>Sign in with your approved MitraChat account.</Text>

        <Text style={[styles.label, { color: colors.textSecondary }]}>Email</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          keyboardType="email-address"
        />

        <Text style={[styles.label, { color: colors.textSecondary }]}>Password</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
          value={password}
          onChangeText={setPassword}
          placeholder="Your password"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
        />

        <TouchableOpacity onPress={() => router.push('/(auth)/forgot-password')} style={styles.linkRight}>
          <Text style={{ color: colors.primary, fontWeight: '600' }}>Forgot password?</Text>
        </TouchableOpacity>

        {errorMsg ? (
          <View style={[styles.banner, { backgroundColor: '#FDECEC', borderColor: colors.danger }]}>
            <Text style={{ color: colors.danger, fontSize: 13, fontWeight: '600' }}>{errorMsg}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          style={[styles.btn, { backgroundColor: colors.primary }]}
          onPress={handleLogin}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color={colors.primaryText} />
          ) : (
            <Text style={[styles.btnText, { color: colors.primaryText }]}>Sign In</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[
            styles.googleBtn,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
          onPress={handleGoogleSignIn}
          disabled={loading}
        >
          <Ionicons name="logo-google" size={18} color={colors.text} />
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>
            Continue with Google
          </Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => router.push('/(auth)/register')} style={styles.bottomLink}>
          <Text style={{ color: colors.textSecondary }}>
            New here? <Text style={{ color: colors.primary, fontWeight: '700' }}>Register with invite code</Text>
          </Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setShowServer(!showServer)} style={{ marginTop: 28, alignItems: 'center' }}>
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>
            {showServer ? 'Hide Server Settings' : 'Server Settings'}
          </Text>
        </TouchableOpacity>

        {showServer ? (
          <View style={[styles.serverBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.label, { color: colors.textSecondary, marginTop: 0 }]}>Backend API URL</Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
              value={serverUrl}
              onChangeText={setServerUrl}
              autoCapitalize="none"
              placeholder="http://192.168.1.10:4000"
              placeholderTextColor={colors.textMuted}
            />
            <TouchableOpacity style={[styles.saveSmall, { backgroundColor: colors.primary }]} onPress={handleSaveServer}>
              <Text style={{ color: colors.primaryText, fontWeight: '700' }}>Save Server URL</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24 },
  heading: { fontSize: 28, fontWeight: '800', marginTop: 12 },
  sub: { fontSize: 14, marginTop: 6, marginBottom: 24 },
  label: { fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15 },
  linkRight: { alignSelf: 'flex-end', marginTop: 12, marginBottom: 20 },
  btn: { paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  btnText: { fontSize: 16, fontWeight: '700' },
  googleBtn: {
    marginTop: 12,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  bottomLink: { marginTop: 22, alignItems: 'center' },
  serverBox: { marginTop: 12, padding: 14, borderRadius: 14, borderWidth: 1 },
  saveSmall: { marginTop: 12, paddingVertical: 11, borderRadius: 10, alignItems: 'center' },
  banner: { marginBottom: 14, padding: 12, borderRadius: 10, borderWidth: 1 },
});
