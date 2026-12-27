import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { useTheme } from '../../src/contexts/ThemeContext';
import { useSocket } from '../../src/contexts/SocketContext';
import { useAppLock } from '../../src/contexts/AppLockContext';
import { apiRequest } from '../../src/lib/api';
import { ConversationSummary } from '../../src/types';

type FilterTab = 'all' | 'unread' | 'groups';

function formatTime(iso: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: '2-digit' });
}

export default function ChatsScreen() {
  const { colors, isDark } = useTheme();
  const { connected, subscribe } = useSocket();
  const {
    settings: lockSettings,
    authenticateForSensitiveAction,
    matchesSecretCode,
    findConversationByPin,
  } = useAppLock();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [lockedCount, setLockedCount] = useState(0);
  const [queryText, setQueryText] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [refreshing, setRefreshing] = useState(false);

  const handleSearchChange = async (t: string) => {
    setQueryText(t);
    if (t.trim().length >= 3) {
      const matchedConvId = await findConversationByPin(t);
      if (matchedConvId) {
        setQueryText('');
        router.push({ pathname: '/chat/[id]', params: { id: matchedConvId } });
        return;
      }
      if (await matchesSecretCode(t)) {
        setQueryText('');
        router.push('/locked-chats');
        return;
      }
    }
    loadChats(t);
  };

  const loadChats = useCallback(async (search = queryText) => {
    try {
      const params = ['locked=false'];
      if (search.trim()) params.push(`q=${encodeURIComponent(search.trim())}`);
      const res = await apiRequest<{ conversations: ConversationSummary[]; lockedCount?: number }>(
        'GET',
        `/api/conversations?${params.join('&')}`
      );
      setConversations(res.conversations);
      setLockedCount(res.lockedCount ?? 0);
    } catch {
      // handled gracefully
    }
  }, [queryText]);

  const openLockedChats = async () => {
    const ok = await authenticateForSensitiveAction('Unlock Locked Chats');
    if (ok) router.push('/locked-chats');
  };

  const openChatOptions = (item: ConversationSummary) => {
    Alert.alert(item.title, 'Choose an action for this chat:', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Lock & Hide',
        onPress: async () => {
          try {
            await apiRequest('POST', `/api/conversations/${item.id}/lock`, { locked: true });
            loadChats();
          } catch (err) {
            Alert.alert('Error', err instanceof Error ? err.message : 'Unable to lock chat.');
          }
        },
      },
      {
        text: 'Clear Messages',
        onPress: () => {
          Alert.alert('Clear Chat', `Clear all messages in "${item.title}" for you?`, [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Clear',
              style: 'destructive',
              onPress: async () => {
                try {
                  await apiRequest('POST', `/api/conversations/${item.id}/clear`, {});
                  loadChats();
                } catch (err) {
                  Alert.alert('Error', err instanceof Error ? err.message : 'Unable to clear chat.');
                }
              },
            },
          ]);
        },
      },
      {
        text: 'Delete Chat',
        style: 'destructive',
        onPress: () => {
          Alert.alert(
            'Delete Chat',
            `Delete "${item.title}" from your chat list? The other person's copy will not be deleted.`,
            [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Delete',
                style: 'destructive',
                onPress: async () => {
                  try {
                    await apiRequest('DELETE', `/api/conversations/${item.id}`);
                    loadChats();
                  } catch (err) {
                    Alert.alert('Error', err instanceof Error ? err.message : 'Unable to delete chat.');
                  }
                },
              },
            ]
          );
        },
      },
    ]);
  };

  useFocusEffect(
    useCallback(() => {
      loadChats();
    }, [loadChats])
  );

  useEffect(() => {
    const unsub = subscribe((ev) => {
      if (['message:new', 'message:edited', 'message:deleted', 'presence:update'].includes(ev.type)) {
        loadChats();
      }
    });
    return unsub;
  }, [subscribe, loadChats]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadChats();
    setRefreshing(false);
  };

  const displayed = conversations.filter((c) => {
    if (filter === 'unread') return c.unreadCount > 0;
    if (filter === 'groups') return c.type === 'group';
    return true;
  });

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.searchWrap}>
        <View style={[styles.searchBox, { backgroundColor: colors.surfaceAlt }]}>
          <Ionicons name="search" size={19} color={colors.textSecondary} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            value={queryText}
            onChangeText={handleSearchChange}
            placeholder="Ask or search chats..."
            placeholderTextColor={colors.textMuted}
          />
          <View
            style={[
              styles.wsDot,
              { backgroundColor: connected ? colors.online : colors.warning },
            ]}
          />
        </View>
      </View>

      <View style={styles.chipsRow}>
        {(
          [
            ['all', 'All'],
            ['unread', 'Unread'],
            ['groups', 'Groups'],
          ] as Array<[FilterTab, string]>
        ).map(([key, label]) => {
          const active = filter === key;
          return (
            <TouchableOpacity
              key={key}
              onPress={() => setFilter(key)}
              style={[
                styles.chip,
                {
                  backgroundColor: active ? colors.tabPill : colors.surfaceAlt,
                },
              ]}
            >
              <Text
                style={[
                  styles.chipText,
                  {
                    color: active
                      ? isDark
                        ? '#D9FDD3'
                        : '#005C4B'
                      : colors.textSecondary,
                  },
                ]}
              >
                {label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <FlatList
        data={displayed}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} />
        }
        ListHeaderComponent={
          lockedCount > 0 && !lockSettings.hideLockedFolder ? (
            <TouchableOpacity
              style={[styles.lockedRow, { backgroundColor: colors.surface }]}
              onPress={openLockedChats}
            >
              <View style={styles.lockedIcon}>
                <Ionicons name="lock-closed" size={20} color={colors.primary} />
              </View>
              <Text style={[styles.title, { color: colors.text, flex: 1 }]}>Locked chats</Text>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>
                {lockedCount}
              </Text>
            </TouchableOpacity>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="chatbubbles-outline" size={54} color={colors.textMuted} />
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {filter === 'all' ? 'Start chatting privately' : `No ${filter} chats`}
            </Text>
            <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
              Tap the green button below to start a 1:1 chat or create a group.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          const preview = item.lastMessage
            ? item.lastMessage.deleted
              ? '🚫 This message was deleted'
              : item.lastMessage.messageType === 'voice'
              ? '🎤 Voice message'
              : item.lastMessage.messageType === 'image'
              ? '📷 Photo'
              : item.lastMessage.messageType === 'video'
              ? '🎥 Video'
              : item.lastMessage.messageType === 'document'
              ? '📎 Document'
              : item.lastMessage.body
            : item.type === 'group'
            ? `${item.memberCount} members`
            : 'Tap to start chatting';

          return (
            <TouchableOpacity
              style={[styles.row, { backgroundColor: colors.surface }]}
              onPress={() =>
                router.push({
                  pathname: '/chat/[id]',
                  params: { id: item.id, title: item.title, type: item.type },
                })
              }
              onLongPress={() => openChatOptions(item)}
            >
              <Avatar name={item.title} uri={item.avatarUrl} size={52} online={item.peer?.isOnline} />
              <View style={styles.meta}>
                <View style={styles.topLine}>
                  <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
                    {item.title}
                  </Text>
                  <Text
                    style={[
                      styles.time,
                      { color: item.unreadCount > 0 ? colors.badge : colors.textMuted },
                    ]}
                  >
                    {formatTime(item.lastMessageAt)}
                  </Text>
                </View>
                <View style={styles.bottomLine}>
                  <Text style={[styles.preview, { color: colors.textSecondary }]} numberOfLines={1}>
                    {preview}
                  </Text>
                  {item.unreadCount > 0 ? (
                    <View style={[styles.badge, { backgroundColor: colors.badge }]}>
                      <Text style={styles.badgeText}>{item.unreadCount}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </TouchableOpacity>
          );
        }}
      />

      <TouchableOpacity
        style={[styles.fab, { backgroundColor: colors.fab }]}
        onPress={() => router.push('/chat/new')}
      >
        <Ionicons name="chatbubble-ellipses" size={24} color="#FFFFFF" />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchWrap: { paddingHorizontal: 14, paddingTop: 6, paddingBottom: 8 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 24,
    paddingHorizontal: 16,
    height: 44,
    gap: 10,
  },
  searchInput: { flex: 1, fontSize: 15 },
  wsDot: { width: 8, height: 8, borderRadius: 4 },
  chipsRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 14, paddingBottom: 10 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 18 },
  chipText: { fontSize: 13, fontWeight: '600' },
  lockedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 12,
    gap: 14,
  },
  lockedIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 11,
    gap: 13,
  },
  meta: { flex: 1 },
  topLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 3 },
  title: { fontSize: 16.5, fontWeight: '600', flex: 1, marginRight: 8 },
  time: { fontSize: 12, fontWeight: '500' },
  bottomLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  preview: { fontSize: 14, flex: 1, marginRight: 8 },
  badge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  badgeText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  empty: { alignItems: 'center', justifyContent: 'center', paddingTop: 90, paddingHorizontal: 32 },
  emptyTitle: { fontSize: 18, fontWeight: '700', marginTop: 14 },
  emptySub: { fontSize: 14, textAlign: 'center', marginTop: 6, lineHeight: 20 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 58,
    height: 58,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
  },
});
