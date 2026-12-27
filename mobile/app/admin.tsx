import React, { useCallback, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTheme } from '../src/contexts/ThemeContext';
import { apiRequest } from '../src/lib/api';

export default function AdminScreen() {
  const { colors } = useTheme();
  const [stats, setStats] = useState<any>(null);
  const [users, setUsers] = useState<any[]>([]);
  const [allowRequests, setAllowRequests] = useState(true);
  const [allowGoogle, setAllowGoogle] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [ov, us, cfg] = await Promise.all([
        apiRequest<{ stats: any }>('GET', '/api/admin/overview'),
        apiRequest<{ users: any[] }>('GET', '/api/admin/users'),
        apiRequest<{ allowRegistrationRequests: boolean; allowGoogleSignup: boolean }>(
          'GET',
          '/api/admin/settings'
        ),
      ]);
      setStats(ov.stats);
      setUsers(us.users);
      setAllowRequests(cfg.allowRegistrationRequests);
      setAllowGoogle(cfg.allowGoogleSignup);
    } catch (err) {
      Alert.alert('Admin error', err instanceof Error ? err.message : 'Unable to load admin panel.');
    }
  }, []);

  const toggleSetting = async (patch: {
    allowRegistrationRequests?: boolean;
    allowGoogleSignup?: boolean;
  }) => {
    if (patch.allowRegistrationRequests !== undefined) setAllowRequests(patch.allowRegistrationRequests);
    if (patch.allowGoogleSignup !== undefined) setAllowGoogle(patch.allowGoogleSignup);
    try {
      const updated = await apiRequest<{ allowRegistrationRequests: boolean; allowGoogleSignup: boolean }>(
        'PATCH',
        '/api/admin/settings',
        patch
      );
      setAllowRequests(updated.allowRegistrationRequests);
      setAllowGoogle(updated.allowGoogleSignup);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to update setting.');
      load();
    }
  };

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const action = async (method: 'POST' | 'DELETE', path: string) => {
    try {
      await apiRequest(method, path);
      await load();
    } catch (err) {
      Alert.alert('Action failed', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {stats ? (
        <View style={styles.statsGrid}>
          {[
            ['Active', stats.active_users],
            ['Pending', stats.pending_users],
            ['Messages', stats.total_messages],
            ['Invites', stats.active_invitations],
          ].map(([label, val]) => (
            <View key={label} style={[styles.statBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Text style={{ color: colors.primary, fontSize: 22, fontWeight: '800' }}>{val}</Text>
              <Text style={{ color: colors.textMuted, fontSize: 12 }}>{label}</Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={[styles.toggleCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>
              Allow Access Requests
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              ON = anyone can request approval · OFF = invite code only
            </Text>
          </View>
          <Switch
            value={allowRequests}
            onValueChange={(v) => toggleSetting({ allowRegistrationRequests: v })}
            trackColor={{ true: colors.primary }}
          />
        </View>
        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />
        <View style={styles.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 14 }}>
              Allow Google Sign-Up Requests
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              ON/OFF new user sign-ups via Google button
            </Text>
          </View>
          <Switch
            value={allowGoogle}
            onValueChange={(v) => toggleSetting({ allowGoogleSignup: v })}
            trackColor={{ true: colors.primary }}
          />
        </View>
      </View>

      <FlatList
        data={users}
        keyExtractor={(u) => u.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        contentContainerStyle={{ padding: 14, gap: 10 }}
        renderItem={({ item }) => (
          <View style={[styles.userCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>
                {item.display_name || item.email} ({item.role})
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 12 }}>{item.email}</Text>
              <Text style={{ color: item.account_status === 'pending' ? colors.warning : colors.textMuted, fontSize: 12, marginTop: 2 }}>
                Status: {item.account_status} · Verified: {item.email_verified ? 'Yes' : 'No'}
              </Text>
            </View>
            {item.role !== 'owner' ? (
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {item.account_status !== 'active' ? (
                  <TouchableOpacity
                    style={[styles.smallBtn, { backgroundColor: colors.success }]}
                    onPress={() => action('POST', `/api/admin/users/${item.id}/approve`)}
                  >
                    <Text style={styles.smallBtnText}>Approve</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={[styles.smallBtn, { backgroundColor: colors.warning }]}
                    onPress={() => action('POST', `/api/admin/users/${item.id}/deactivate`)}
                  >
                    <Text style={styles.smallBtnText}>Disable</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.smallBtn, { backgroundColor: colors.danger }]}
                  onPress={() =>
                    Alert.alert('Remove user', `Permanently remove ${item.email}?`, [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Remove', style: 'destructive', onPress: () => action('DELETE', `/api/admin/users/${item.id}`) },
                    ])
                  }
                >
                  <Text style={styles.smallBtnText}>Remove</Text>
                </TouchableOpacity>
              </View>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  statsGrid: { flexDirection: 'row', padding: 14, gap: 8 },
  statBox: { flex: 1, padding: 12, borderRadius: 12, borderWidth: 1, alignItems: 'center' },
  toggleCard: { marginHorizontal: 14, marginBottom: 4, padding: 12, borderRadius: 12, borderWidth: 1, gap: 10 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  userCard: { flexDirection: 'row', alignItems: 'center', padding: 14, borderRadius: 12, borderWidth: 1, gap: 8 },
  smallBtn: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  smallBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
});
