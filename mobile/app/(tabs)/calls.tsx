import React, { useCallback, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import { apiRequest } from '../../src/lib/api';
import { CallRecord } from '../../src/types';

function formatDuration(sec: number) {
  if (!sec) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function CallsScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadCalls = useCallback(async () => {
    try {
      const res = await apiRequest<{ calls: CallRecord[] }>('GET', '/api/calls/history');
      setCalls(res.calls);
    } catch {
      // ignore
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadCalls();
    }, [loadCalls])
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await loadCalls();
    setRefreshing(false);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={calls}
        keyExtractor={(item) => item.id}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="call-outline" size={48} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>No call history</Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              Audio and video calls you make or receive will appear here.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const isOutgoing = item.caller_id === user?.id;
          const peerName = isOutgoing ? item.callee_name || 'Unknown' : item.caller_name || 'Unknown';
          const peerId = isOutgoing ? item.callee_id : item.caller_id;
          const missed = item.status === 'missed' || item.status === 'rejected';
          return (
            <View style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
              <Avatar name={peerName} size={46} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: missed && !isOutgoing ? colors.danger : colors.text }]}>
                  {peerName}
                </Text>
                <View style={styles.subRow}>
                  <Ionicons
                    name={isOutgoing ? 'arrow-up-outline' : 'arrow-down-outline'}
                    size={14}
                    color={missed ? colors.danger : colors.success}
                  />
                  <Text style={[styles.subText, { color: colors.textSecondary }]}>
                    {item.call_type === 'video' ? 'Video' : 'Audio'} · {item.status}
                    {item.duration_seconds > 0 ? ` · ${formatDuration(item.duration_seconds)}` : ''}
                  </Text>
                </View>
              </View>
              {peerId ? (
                <TouchableOpacity
                  onPress={() =>
                    router.push({
                      pathname: item.call_type === 'video' ? '/call/video' : '/call/audio',
                      params: { calleeId: peerId, peerName },
                    })
                  }
                >
                  <Ionicons
                    name={item.call_type === 'video' ? 'videocam-outline' : 'call-outline'}
                    size={24}
                    color={colors.primary}
                  />
                </TouchableOpacity>
              ) : null}
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  name: { fontSize: 16, fontWeight: '700' },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  subText: { fontSize: 13 },
  empty: { alignItems: 'center', paddingTop: 90, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginTop: 14 },
  emptySub: { fontSize: 14, textAlign: 'center', marginTop: 6 },
});
