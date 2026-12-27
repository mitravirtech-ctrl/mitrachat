import React, { useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useTheme } from '../../src/contexts/ThemeContext';
import { apiRequest } from '../../src/lib/api';

export default function VerifyEmailScreen() {
  const params = useLocalSearchParams<{ email?: string; devCode?: string }>();
  const { colors } = useTheme();
  const [email, setEmail] = useState(params.email ?? '');
  const [code, setCode] = useState(params.devCode ?? '');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState(
    params.devCode
      ? `Dev mode: Verification code auto-filled (${params.devCode}). Tap Verify Email.`
      : ''
  );

  const handleVerify = async () => {
    setErrorMsg('');
    setInfoMsg('');
    if (!email.trim() || code.trim().length !== 6) {
      setErrorMsg('Enter your email and the 6-digit verification code.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>(
        'POST',
        '/api/auth/verify-email',
        { email: email.trim(), code: code.trim() },
        { auth: false }
      );
      setInfoMsg(res.message);
      if (Platform.OS !== 'web') Alert.alert('Verified!', res.message);
      router.replace('/(auth)/login');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setErrorMsg('');
    setInfoMsg('');
    if (!email.trim()) {
      setErrorMsg('Please enter your email address first.');
      return;
    }
    try {
      const res = await apiRequest<{ message: string; devVerificationCode?: string }>(
        'POST',
        '/api/auth/resend-verification',
        { email: email.trim() },
        { auth: false }
      );
      if (res.devVerificationCode) setCode(res.devVerificationCode);
      setInfoMsg(
        res.devVerificationCode ? `${res.message} Dev code: ${res.devVerificationCode}` : res.message
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not resend code.');
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: colors.background }]}>
      <Text style={[styles.heading, { color: colors.text }]}>Verify your email</Text>
      <Text style={[styles.sub, { color: colors.textSecondary }]}>
        Enter the 6-digit code sent to your email address.
      </Text>

      <Text style={[styles.label, { color: colors.textSecondary }]}>Email</Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>6-Digit Code</Text>
      <TextInput
        style={[
          styles.input,
          { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border, letterSpacing: 6, fontSize: 20, textAlign: 'center' },
        ]}
        value={code}
        onChangeText={setCode}
        keyboardType="number-pad"
        maxLength={6}
        placeholder="000000"
        placeholderTextColor={colors.textMuted}
      />

      {errorMsg ? (
        <View style={[styles.banner, { backgroundColor: '#FDECEC', borderColor: colors.danger }]}>
          <Text style={{ color: colors.danger, fontSize: 13, fontWeight: '600' }}>{errorMsg}</Text>
        </View>
      ) : null}

      {infoMsg ? (
        <View style={[styles.banner, { backgroundColor: colors.primaryLight, borderColor: colors.primary }]}>
          <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>{infoMsg}</Text>
        </View>
      ) : null}

      <TouchableOpacity
        style={[styles.btn, { backgroundColor: colors.primary }]}
        onPress={handleVerify}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color={colors.primaryText} />
        ) : (
          <Text style={[styles.btnText, { color: colors.primaryText }]}>Verify Email</Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity onPress={handleResend} style={{ marginTop: 18, alignItems: 'center' }}>
        <Text style={{ color: colors.primary, fontWeight: '600' }}>Resend verification code</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24 },
  heading: { fontSize: 28, fontWeight: '800', marginTop: 12 },
  sub: { fontSize: 14, marginTop: 6, marginBottom: 20 },
  label: { fontSize: 13, fontWeight: '600', marginTop: 12, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15 },
  btn: { paddingVertical: 15, borderRadius: 14, alignItems: 'center', marginTop: 24 },
  btnText: { fontSize: 16, fontWeight: '700' },
  banner: { marginTop: 14, padding: 12, borderRadius: 10, borderWidth: 1 },
});
