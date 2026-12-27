import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/contexts/AuthContext';
import { useTheme } from '../src/contexts/ThemeContext';
import { useAppLock } from '../src/contexts/AppLockContext';
import { apiRequest } from '../src/lib/api';

export default function PrivacyScreen() {
  const { user, refreshUser, logout } = useAuth();
  const { colors } = useTheme();
  const { settings: lockSettings } = useAppLock();
  const [showLastSeen, setShowLastSeen] = useState(Boolean(user?.showLastSeen));
  const [showOnline, setShowOnline] = useState(Boolean(user?.showOnlineStatus));
  const [showReceipts, setShowReceipts] = useState(Boolean(user?.showReadReceipts));
  const [isPrivate, setIsPrivate] = useState(Boolean(user?.isPrivateAccount));
  const [blocked, setBlocked] = useState<any[]>([]);

  useEffect(() => {
    apiRequest<{ blocked: any[] }>('GET', '/api/users/blocked')
      .then((res) => setBlocked(res.blocked))
      .catch(() => {});
  }, []);

  const updateFlag = async (patch: Record<string, boolean>) => {
    await apiRequest('PATCH', '/api/users/me/profile', patch);
    await refreshUser();
  };

  const unblock = async (id: string) => {
    await apiRequest('DELETE', `/api/users/blocked/${id}`);
    setBlocked((prev) => prev.filter((b) => b.id !== id));
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      'Delete Account',
      'This will deactivate and anonymize your account across MitraChat. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiRequest('DELETE', '/api/users/me');
              await logout();
              router.replace('/(auth)/welcome');
            } catch (err) {
              Alert.alert('Cannot delete', err instanceof Error ? err.message : 'Error');
            }
          },
        },
      ]
    );
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, gap: 12 }}>
      <TouchableOpacity
        style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 12 }]}
        onPress={() => router.push('/app-lock')}
      >
        <Ionicons name="lock-closed-outline" size={22} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>App Lock (PIN / Fingerprint)</Text>
          <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
            {lockSettings.enabled ? 'Enabled' : 'Off · Tap to set up'}
          </Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
      </TouchableOpacity>

      {!lockSettings.hideLockedFolder ? (
        <TouchableOpacity
          style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 12 }]}
          onPress={() => router.push('/locked-chats')}
        >
          <Ionicons name="eye-off-outline" size={22} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>Locked / Hidden Chats</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              View or manage chats hidden from main list
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
        </TouchableOpacity>
      ) : null}

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.toggleRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>Private Account</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {isPrivate
                ? 'Private: Only people you chat with or add can find you.'
                : 'Public: Anyone on MitraChat can find your name & message you (like Telegram/Instagram).'}
            </Text>
          </View>
          <Switch
            value={isPrivate}
            onValueChange={(v) => {
              setIsPrivate(v);
              updateFlag({ isPrivateAccount: v });
            }}
            trackColor={{ true: colors.primary }}
          />
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.toggleRow}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Show Online Status</Text>
          <Switch
            value={showOnline}
            onValueChange={(v) => {
              setShowOnline(v);
              updateFlag({ showOnlineStatus: v });
            }}
            trackColor={{ true: colors.primary }}
          />
        </View>
        <View style={styles.toggleRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Show Last Seen</Text>
            <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 2 }}>
              If you turn this off, you won&apos;t see others&apos; Last Seen either (like WhatsApp).
            </Text>
          </View>
          <Switch
            value={showLastSeen}
            onValueChange={(v) => {
              setShowLastSeen(v);
              updateFlag({ showLastSeen: v });
            }}
            trackColor={{ true: colors.primary }}
          />
        </View>
        <View style={styles.toggleRow}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Read Receipts</Text>
          <Switch
            value={showReceipts}
            onValueChange={(v) => {
              setShowReceipts(v);
              updateFlag({ showReadReceipts: v });
            }}
            trackColor={{ true: colors.primary }}
          />
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15, marginBottom: 6 }}>
          Blocked Users ({blocked.length})
        </Text>
        {blocked.length === 0 ? (
          <Text style={{ color: colors.textMuted, fontSize: 13 }}>No blocked users.</Text>
        ) : (
          blocked.map((b) => (
            <View key={b.id} style={styles.toggleRow}>
              <Text style={{ color: colors.text }}>{b.display_name}</Text>
              <TouchableOpacity onPress={() => unblock(b.id)}>
                <Text style={{ color: colors.primary, fontWeight: '700' }}>Unblock</Text>
              </TouchableOpacity>
            </View>
          ))
        )}
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.text, fontWeight: '800', fontSize: 15, marginBottom: 4 }}>
          Encryption & Privacy Model
        </Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
          MitraChat uses invite-only access control, server-side authorization, private Neon Object Storage with signed URLs, and stores messages in your own Neon PostgreSQL database. End-to-end encryption (E2EE) is not enabled in v1.
        </Text>
      </View>

      <TouchableOpacity style={[styles.delBtn, { backgroundColor: colors.danger }]} onPress={handleDeleteAccount}>
        <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>Delete My Account</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 12 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  delBtn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 10 },
});
