import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import { useTheme } from '../../src/contexts/ThemeContext';
import { apiRequest } from '../../src/lib/api';

export default function ForgotPasswordScreen() {
  const { colors } = useTheme();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const handleRequest = async () => {
    if (!email.trim()) return Alert.alert('Enter email', 'Please enter your email address.');
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string; devResetCode?: string }>(
        'POST',
        '/api/auth/forgot-password',
        { email: email.trim() },
        { auth: false }
      );
      Alert.alert(
        'Reset code sent',
        res.devResetCode ? `${res.message}\nDev reset code: ${res.devResetCode}` : res.message
      );
      setStep('reset');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to send reset code.');
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    if (code.trim().length !== 6 || newPassword.length < 8) {
      return Alert.alert('Check fields', 'Enter the 6-digit code and a new password (8+ characters).');
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ message: string }>(
        'POST',
        '/api/auth/reset-password',
        { email: email.trim(), code: code.trim(), newPassword },
        { auth: false }
      );
      Alert.alert('Success', res.message);
      router.replace('/(auth)/login');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: colors.background }]}>
      <Text style={[styles.heading, { color: colors.text }]}>
        {step === 'request' ? 'Forgot password?' : 'Set new password'}
      </Text>
      <Text style={[styles.sub, { color: colors.textSecondary }]}>
        {step === 'request'
          ? 'We will send a 6-digit reset code to your email.'
          : 'Enter the 6-digit code and choose a new password.'}
      </Text>

      <Text style={[styles.label, { color: colors.textSecondary }]}>Email</Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        keyboardType="email-address"
        editable={step === 'request'}
      />

      {step === 'reset' ? (
        <>
          <Text style={[styles.label, { color: colors.textSecondary }]}>Reset Code</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
            value={code}
            onChangeText={setCode}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="6-digit code"
            placeholderTextColor={colors.textMuted}
          />
          <Text style={[styles.label, { color: colors.textSecondary }]}>New Password</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            placeholder="At least 8 characters"
            placeholderTextColor={colors.textMuted}
          />
        </>
      ) : null}

      <TouchableOpacity
        style={[styles.btn, { backgroundColor: colors.primary }]}
        onPress={step === 'request' ? handleRequest : handleReset}
        disabled={loading}
      >
        {loading ? (
          <ActivityIndicator color={colors.primaryText} />
        ) : (
          <Text style={[styles.btnText, { color: colors.primaryText }]}>
            {step === 'request' ? 'Send Reset Code' : 'Reset Password'}
          </Text>
        )}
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
});
