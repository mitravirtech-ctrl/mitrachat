import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { TermsModal } from '../../src/components/TermsModal';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import { useAppLock } from '../../src/contexts/AppLockContext';

export default function SettingsScreen() {
  const { user, logout } = useAuth();
  const { colors, mode, setMode } = useTheme();
  const { settings: lockSettings } = useAppLock();
  const [termsOpen, setTermsOpen] = useState(false);
  const isAdmin = user?.role === 'owner' || user?.role === 'admin';

  const handleLogout = () => {
    Alert.alert('Sign out', 'Sign out of MitraChat on this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/(auth)/welcome');
        },
      },
    ]);
  };

  const cycleTheme = () => {
    const next = mode === 'system' ? 'light' : mode === 'light' ? 'dark' : 'system';
    setMode(next);
  };

  const Row = ({
    icon,
    label,
    value,
    onPress,
    danger,
  }: {
    icon: string;
    label: string;
    value?: string;
    onPress: () => void;
    danger?: boolean;
  }) => (
    <TouchableOpacity
      style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
      onPress={onPress}
    >
      <Ionicons name={icon as any} size={22} color={danger ? colors.danger : colors.primary} />
      <Text style={[styles.rowLabel, { color: danger ? colors.danger : colors.text }]}>{label}</Text>
      {value ? <Text style={{ color: colors.textMuted, fontSize: 13, marginRight: 6 }}>{value}</Text> : null}
      <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
    </TouchableOpacity>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }}>
      <TouchableOpacity
        style={[styles.profileCard, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
        onPress={() => router.push('/profile')}
      >
        <Avatar name={user?.displayName || 'User'} uri={user?.avatarUrl} size={60} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: colors.text }]}>{user?.displayName}</Text>
          <Text style={[styles.sub, { color: colors.textSecondary }]}>@{user?.uniqueHandle}</Text>
          <Text style={[styles.sub, { color: colors.textMuted }]}>{user?.email}</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.textMuted} />
      </TouchableOpacity>

      <View style={styles.section}>
        <Row icon="person-outline" label="Edit Profile" onPress={() => router.push('/profile')} />
        <Row icon="mail-outline" label="Invitations" onPress={() => router.push('/invitations')} />
        <Row icon="shield-checkmark-outline" label="Privacy & Security" onPress={() => router.push('/privacy')} />
        <Row icon="folder-open-outline" label="Storage & Data" onPress={() => router.push('/storage-data' as any)} />
        <Row icon="lock-closed-outline" label="App Lock (PIN / Fingerprint)" onPress={() => router.push('/app-lock')} />
        {!lockSettings.hideLockedFolder ? (
          <Row icon="eye-off-outline" label="Locked Chats" onPress={() => router.push('/locked-chats')} />
        ) : null}
        <Row icon="laptop-outline" label="Linked Devices" onPress={() => router.push('/linked-devices' as any)} />
        <Row
          icon="contrast-outline"
          label="Appearance"
          value={mode === 'system' ? 'System' : mode === 'dark' ? 'Dark' : 'Light'}
          onPress={cycleTheme}
        />
        <Row
          icon="text-outline"
          label="Chat Font & Size"
          onPress={() => router.push('/chat-appearance' as any)}
        />
        <Row icon="document-text-outline" label="Terms & Conditions" onPress={() => setTermsOpen(true)} />
        {isAdmin ? (
          <Row icon="people-circle-outline" label="Admin User Management" onPress={() => router.push('/admin')} />
        ) : null}
      </View>

      <View style={styles.section}>
        <Row icon="log-out-outline" label="Sign Out" danger onPress={handleLogout} />
      </View>
      <Text style={[styles.version, { color: colors.textMuted }]}>MitraChat v1.4.5 · Private Messaging</Text>

      <TermsModal visible={termsOpen} onClose={() => setTermsOpen(false)} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    gap: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  name: { fontSize: 19, fontWeight: '800' },
  sub: { fontSize: 13, marginTop: 2 },
  section: { marginTop: 18 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 15,
    gap: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: { flex: 1, fontSize: 15, fontWeight: '600' },
  version: { textAlign: 'center', fontSize: 12, marginVertical: 28 },
});
