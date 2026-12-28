import React, { useState } from 'react';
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
import { useTheme } from '../../src/contexts/ThemeContext';
import { apiRequest } from '../../src/lib/api';
import { TermsModal } from '../../src/components/TermsModal';

export default function RegisterScreen() {
  const { colors } = useTheme();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const handleRegister = async () => {
    setErrorMsg('');
    setSuccessMsg('');
    if (!displayName.trim() || !email.trim() || password.length < 8) {
      setErrorMsg('Enter your name, a valid email, and a password (at least 8 characters).');
      return;
    }
    if (!acceptedTerms) {
      setErrorMsg('Please read and accept the Terms & Conditions to create your account.');
      return;
    }

    setLoading(true);
    try {
      const res = await apiRequest<{
        message: string;
        devVerificationCode?: string;
      }>(
        'POST',
        '/api/auth/register',
        {
          displayName: displayName.trim(),
          email: email.trim(),
          password,
          requestAccess: true,
        },
        { auth: false }
      );

      setSuccessMsg(
        res.devVerificationCode
          ? `${res.message}\nVerification code: ${res.devVerificationCode}`
          : res.message
      );

      if (Platform.OS !== 'web') {
        Alert.alert(
          'Account Created',
          res.devVerificationCode
            ? `${res.message}\n\nVerification code: ${res.devVerificationCode}`
            : res.message
        );
      }

      router.push({
        pathname: '/(auth)/verify-email',
        params: {
          email: email.trim(),
          devCode: res.devVerificationCode || '',
        },
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to register. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.heading, { color: colors.text }]}>Join MitraChat</Text>
        <Text style={[styles.sub, { color: colors.textSecondary }]}>
          Create your account in seconds. No invite code needed!
        </Text>

        <Text style={[styles.label, { color: colors.textSecondary }]}>Display Name</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
          value={displayName}
          onChangeText={setDisplayName}
          placeholder="Your name"
          placeholderTextColor={colors.textMuted}
        />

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

        <Text style={[styles.label, { color: colors.textSecondary }]}>Password (8+ characters)</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
          value={password}
          onChangeText={setPassword}
          placeholder="Create a strong password"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
        />

        <View style={styles.termsRow}>
          <TouchableOpacity
            onPress={() => setAcceptedTerms((v) => !v)}
            style={styles.checkboxHit}
          >
            <Ionicons
              name={acceptedTerms ? 'checkbox' : 'square-outline'}
              size={24}
              color={acceptedTerms ? colors.primary : colors.textMuted}
            />
          </TouchableOpacity>
          <Text style={[styles.termsText, { color: colors.textSecondary }]}>
            I agree to MitraChat&apos;s{' '}
            <Text
              style={{ color: colors.primary, fontWeight: '700', textDecorationLine: 'underline' }}
              onPress={() => setTermsOpen(true)}
            >
              Terms & Conditions
            </Text>
          </Text>
        </View>

        {errorMsg ? (
          <View style={[styles.banner, { backgroundColor: '#FDECEC', borderColor: colors.danger }]}>
            <Text style={{ color: colors.danger, fontSize: 13, fontWeight: '600' }}>{errorMsg}</Text>
          </View>
        ) : null}

        {successMsg ? (
          <View style={[styles.banner, { backgroundColor: colors.primaryLight, borderColor: colors.primary }]}>
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: '600' }}>{successMsg}</Text>
          </View>
        ) : null}

        <TouchableOpacity
          style={[styles.btn, { backgroundColor: colors.primary }]}
          onPress={handleRegister}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color={colors.primaryText} />
          ) : (
            <Text style={[styles.btnText, { color: colors.primaryText }]}>Create Account</Text>
          )}
        </TouchableOpacity>
      </ScrollView>

      <TermsModal
        visible={termsOpen}
        onClose={() => setTermsOpen(false)}
        onAccept={() => {
          setAcceptedTerms(true);
          setErrorMsg('');
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24 },
  heading: { fontSize: 28, fontWeight: '800', marginTop: 8 },
  sub: { fontSize: 14, marginTop: 6, marginBottom: 20, lineHeight: 20 },
  label: { fontSize: 13, fontWeight: '600', marginTop: 12, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 15 },
  btn: { paddingVertical: 15, borderRadius: 14, alignItems: 'center', marginTop: 24 },
  btnText: { fontSize: 16, fontWeight: '700' },
  banner: { marginTop: 14, padding: 12, borderRadius: 10, borderWidth: 1 },
  termsRow: { flexDirection: 'row', alignItems: 'center', marginTop: 16, gap: 8 },
  checkboxHit: { padding: 2 },
  termsText: { flex: 1, fontSize: 13.5, lineHeight: 19 },
});
