import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../src/contexts/ThemeContext';
import { apiRequest } from '../src/lib/api';

interface DeviceSession {
  id: string;
  device_name: string | null;
  platform: string | null;
  created_at: string;
  last_active_at: string;
  expires_at: string;
  is_current: boolean;
}

function formatDateTime(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString([], {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function deviceIcon(platform: string | null): any {
  const p = (platform || '').toLowerCase();
  if (p === 'web') return 'laptop-outline';
  if (p === 'ios') return 'phone-portrait-outline';
  return 'phone-portrait-outline';
}

export default function LinkedDevicesScreen() {
  const { colors } = useTheme();
  const [sessions, setSessions] = useState<DeviceSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const loadSessions = useCallback(async () => {
    try {
      const res = await apiRequest<{ sessions: DeviceSession[] }>('GET', '/api/auth/sessions');
      setSessions(res.sessions);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadSessions();
    }, [loadSessions])
  );

  const revokeSession = async (session: DeviceSession) => {
    const doRevoke = async () => {
      try {
        await apiRequest('DELETE', `/api/auth/sessions/${session.id}`);
        setSessions((prev) => prev.filter((s) => s.id !== session.id));
      } catch (err) {
        if (Platform.OS !== 'web') {
          Alert.alert('Error', err instanceof Error ? err.message : 'Unable to log out device.');
        }
      }
    };

    if (Platform.OS === 'web') {
      await doRevoke();
      return;
    }

    Alert.alert(
      'Log out device',
      `Remove "${session.device_name || 'Device'}" from your MitraChat account?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Log out', style: 'destructive', onPress: doRevoke },
      ]
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.hero, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={[styles.heroIcon, { backgroundColor: colors.primaryLight }]}>
          <Ionicons name="desktop-outline" size={34} color={colors.primary} />
        </View>
        <Text style={[styles.heroTitle, { color: colors.text }]}>Use MitraChat on multiple devices</Text>
        <Text style={[styles.heroSub, { color: colors.textSecondary }]}>
          See every phone or browser signed in to your account and their last active time. You can remotely log out any device.
        </Text>
      </View>

      <Text style={[styles.sectionLabel, { color: colors.textMuted }]}>
        ACTIVE SESSIONS ({sessions.length})
      </Text>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={sessions}
          keyExtractor={(item) => item.id}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true);
                await loadSessions();
                setRefreshing(false);
              }}
              tintColor={colors.primary}
            />
          }
          renderItem={({ item }) => (
            <View
              style={[
                styles.row,
                { backgroundColor: colors.surface, borderBottomColor: colors.border },
              ]}
            >
              <View style={[styles.iconWrap, { backgroundColor: colors.surfaceAlt }]}>
                <Ionicons name={deviceIcon(item.platform)} size={22} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Text style={[styles.deviceName, { color: colors.text }]}>
                    {item.device_name || 'MitraChat Device'}
                  </Text>
                  {item.is_current ? (
                    <View style={[styles.currentBadge, { backgroundColor: colors.primaryLight }]}>
                      <Text style={{ color: colors.primary, fontSize: 10, fontWeight: '700' }}>
                        THIS DEVICE
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2 }}>
                  Last active: {formatDateTime(item.last_active_at)}
                </Text>
                <Text style={{ color: colors.textMuted, fontSize: 11, marginTop: 1 }}>
                  Signed in: {formatDateTime(item.created_at)} · {(item.platform || 'android').toUpperCase()}
                </Text>
              </View>
              {!item.is_current ? (
                <TouchableOpacity
                  style={[styles.logoutBtn, { borderColor: colors.danger }]}
                  onPress={() => revokeSession(item)}
                >
                  <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700' }}>Log out</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hero: { alignItems: 'center', padding: 22, borderBottomWidth: StyleSheet.hairlineWidth, gap: 8 },
  heroIcon: { width: 68, height: 68, borderRadius: 34, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  heroTitle: { fontSize: 18, fontWeight: '800', textAlign: 'center' },
  heroSub: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
  sectionLabel: { fontSize: 12, fontWeight: '700', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconWrap: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  deviceName: { fontSize: 15, fontWeight: '700' },
  currentBadge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  logoutBtn: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
});
