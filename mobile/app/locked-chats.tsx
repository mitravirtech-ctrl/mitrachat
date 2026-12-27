import React, { useCallback, useState } from 'react';
import { Alert, FlatList, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../src/components/Avatar';
import { useTheme } from '../src/contexts/ThemeContext';
import { apiRequest } from '../src/lib/api';
import { ConversationSummary } from '../src/types';

export default function LockedChatsScreen() {
  const { colors } = useTheme();
  const [chats, setChats] = useState<ConversationSummary[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const loadLocked = useCallback(async () => {
    try {
      const res = await apiRequest<{ conversations: ConversationSummary[] }>(
        'GET',
        '/api/conversations?locked=true'
      );
      setChats(res.conversations);
    } catch {
      // ignore
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadLocked();
    }, [loadLocked])
  );

  const unlockChat = async (item: ConversationSummary) => {
    Alert.alert('Unhide Chat', `Move "${item.title}" back to your main Chats list?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Unhide',
        onPress: async () => {
          await apiRequest('POST', `/api/conversations/${item.id}/lock`, { locked: false });
          loadLocked();
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.infoBanner, { backgroundColor: colors.primaryLight }]}>
        <Ionicons name="lock-closed" size={18} color={colors.primary} />
        <Text style={{ color: colors.primary, fontSize: 13, flex: 1, lineHeight: 18 }}>
          These chats are hidden from your main list. Long-press any chat to unhide it.
        </Text>
      </View>

      <FlatList
        data={chats}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadLocked();
              setRefreshing(false);
            }}
          />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="lock-open-outline" size={48} color={colors.textMuted} />
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700', marginTop: 12 }}>
              No locked chats
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13, textAlign: 'center', marginTop: 6 }}>
              Long-press any chat on the main screen or use Chat Info to hide & lock it.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
            onPress={() =>
              router.push({
                pathname: '/chat/[id]',
                params: { id: item.id, title: item.title, type: item.type },
              })
            }
            onLongPress={() => unlockChat(item)}
          >
            <Avatar name={item.title} uri={item.avatarUrl} size={48} online={item.peer?.isOnline} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>{item.title}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2 }} numberOfLines={1}>
                {item.lastMessage?.body || 'Hidden conversation'}
              </Text>
            </View>
            <TouchableOpacity onPress={() => unlockChat(item)} style={{ padding: 6 }}>
              <Ionicons name="lock-open-outline" size={20} color={colors.primary} />
            </TouchableOpacity>
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  infoBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, margin: 14, padding: 12, borderRadius: 12 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  empty: { alignItems: 'center', paddingTop: 90, paddingHorizontal: 32 },
});
