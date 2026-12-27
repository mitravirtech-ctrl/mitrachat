import React from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../src/contexts/ThemeContext';

export default function WelcomeScreen() {
  const { colors } = useTheme();
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.hero}>
        <View style={[styles.badge, { backgroundColor: colors.primaryLight }]}>
          <Ionicons name="shield-checkmark" size={52} color={colors.primary} />
        </View>
        <Text style={[styles.title, { color: colors.text }]}>MitraChat</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          A private, invite-only space for real-time messaging, voice notes, media sharing, and calls.
        </Text>

        <View style={styles.features}>
          {[
            ['lock-closed-outline', 'Invite-only & admin approved access'],
            ['chatbubbles-outline', 'Private 1:1 and group messaging'],
            ['call-outline', 'Audio & video calls with LiveKit'],
            ['cloud-done-outline', 'Persisted in your own Neon database'],
          ].map(([icon, label]) => (
            <View key={label} style={styles.featureRow}>
              <Ionicons name={icon as any} size={20} color={colors.primary} />
              <Text style={[styles.featureText, { color: colors.textSecondary }]}>{label}</Text>
            </View>
          ))}
        </View>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity
          style={[styles.primaryBtn, { backgroundColor: colors.primary }]}
          onPress={() => router.push('/(auth)/login')}
        >
          <Text style={[styles.primaryBtnText, { color: colors.primaryText }]}>Sign In</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.secondaryBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
          onPress={() => router.push('/(auth)/register')}
        >
          <Text style={[styles.secondaryBtnText, { color: colors.text }]}>Have an Invite Code? Join</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'space-between', padding: 24 },
  hero: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  badge: { width: 104, height: 104, borderRadius: 52, alignItems: 'center', justifyContent: 'center', marginBottom: 20 },
  title: { fontSize: 34, fontWeight: '800', marginBottom: 10 },
  subtitle: { fontSize: 15, textAlign: 'center', lineHeight: 22, paddingHorizontal: 10, marginBottom: 28 },
  features: { alignSelf: 'stretch', gap: 12, paddingHorizontal: 8 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  featureText: { fontSize: 14, flex: 1 },
  actions: { gap: 12, paddingBottom: 12 },
  primaryBtn: { paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  primaryBtnText: { fontSize: 16, fontWeight: '700' },
  secondaryBtn: { paddingVertical: 15, borderRadius: 14, alignItems: 'center', borderWidth: 1 },
  secondaryBtnText: { fontSize: 15, fontWeight: '600' },
});
