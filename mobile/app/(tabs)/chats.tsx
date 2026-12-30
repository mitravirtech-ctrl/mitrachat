import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { useTheme } from '../../src/contexts/ThemeContext';
import { useSocket } from '../../src/contexts/SocketContext';
import { useAppLock } from '../../src/contexts/AppLockContext';
import { apiRequest } from '../../src/lib/api';
import { ConversationSummary } from '../../src/types';

type FilterTab = 'all' | 'unread' | 'groups';
const CACHED_CHATS_KEY = 'mitrachat_cached_conversations';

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
    setChatPin,
  } = useAppLock();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [lockedCount, setLockedCount] = useState(0);
  const [queryText, setQueryText] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [hideTarget, setHideTarget] = useState<ConversationSummary | null>(null);
  const [hideCode, setHideCode] = useState('');
  const [hideError, setHideError] = useState('');
  const [starredOpen, setStarredOpen] = useState(false);
  const [starredItems, setStarredItems] = useState<
    Array<{ id: string; conversation_id: string; body: string; sender_name: string; created_at: string; conversation_title?: string | null }>
  >([]);

  const openSavedMessages = async () => {
    try {
      const res = await apiRequest<{ conversationId: string; title: string }>('POST', '/api/conversations/saved', {});
      router.push({ pathname: '/chat/[id]', params: { id: res.conversationId, title: 'Saved Messages', type: 'group' } });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to open Saved Messages.');
    }
  };

  const openStarredMessages = async () => {
    setStarredOpen(true);
    try {
      const res = await apiRequest<{ results: typeof starredItems }>('GET', '/api/messages/starred');
      setStarredItems(res.results);
    } catch {
      setStarredItems([]);
    }
  };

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

  useEffect(() => {
    AsyncStorage.getItem(CACHED_CHATS_KEY)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as ConversationSummary[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          setConversations(parsed);
          setInitialLoading(false);
        }
      })
      .catch(() => {});
  }, []);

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
      if (!search.trim()) {
        AsyncStorage.setItem(CACHED_CHATS_KEY, JSON.stringify(res.conversations)).catch(() => {});
      }
    } catch {
      // handled gracefully
    } finally {
      setInitialLoading(false);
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
        onPress: () => {
          setHideCode('');
          setHideError('');
          setHideTarget(item);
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

  const confirmHideWithCode = async (useCode: boolean) => {
    if (!hideTarget) return;
    const cleaned = hideCode.trim();
    if (useCode && cleaned.length < 3) {
      setHideError('Enter at least 3 characters (PIN or secret word).');
      return;
    }
    const target = hideTarget;
    try {
      if (useCode && cleaned) {
        await setChatPin(target.id, cleaned);
      }
      await apiRequest('POST', `/api/conversations/${target.id}/lock`, { locked: true });
      setHideTarget(null);
      setHideCode('');
      setHideError('');
      // Remove immediately from visible list (0ms feel!)
      setConversations((prev) => prev.filter((c) => c.id !== target.id));
      setLockedCount((c) => c + 1);
      loadChats();
      Alert.alert(
        'Chat Hidden',
        useCode
          ? `"${target.title}" is hidden! Type your secret code in the Chats search bar to open it.`
          : `"${target.title}" is now hidden in Locked Chats.`
      );
    } catch (err) {
      setHideError(err instanceof Error ? err.message : 'Unable to lock chat.');
    }
  };

  useFocusEffect(
    useCallback(() => {
      loadChats();
    }, [loadChats])
  );

  useEffect(() => {
    const unsub = subscribe((ev) => {
      if (ev.type === 'presence:update' && ev.userId) {
        // Update online status in-place without refetching the whole chat list
        setConversations((prev) =>
          prev.map((c) =>
            c.peer && c.peer.id === ev.userId
              ? {
                  ...c,
                  peer: {
                    ...c.peer,
                    isOnline: Boolean(ev.isOnline),
                    lastSeenAt: ev.lastSeenAt ?? c.peer.lastSeenAt,
                  },
                }
              : c
          )
        );
        return;
      }
      if (ev.type === 'message:new' && ev.message && ev.conversationId) {
        // Update preview & move chat to top INSTANTLY (0ms) before server refresh
        setConversations((prev) => {
          const idx = prev.findIndex((c) => c.id === ev.conversationId);
          if (idx === -1) return prev;
          const updated: ConversationSummary = {
            ...prev[idx],
            lastMessageAt: ev.message.createdAt || new Date().toISOString(),
            lastMessage: {
              id: ev.message.id,
              body: ev.message.body || '',
              messageType: ev.message.messageType || 'text',
              senderId: ev.message.senderId,
              deleted: Boolean(ev.message.deleted),
            },
            unreadCount: prev[idx].unreadCount + 1,
          };
          return [updated, ...prev.filter((c) => c.id !== ev.conversationId)];
        });
        loadChats();
      } else if (['message:edited', 'message:deleted', 'message:unsent'].includes(ev.type)) {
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
        <TouchableOpacity
          onPress={openSavedMessages}
          style={[styles.chip, { backgroundColor: colors.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 4 }]}
        >
          <Ionicons name="bookmark" size={13} color={colors.primary} />
          <Text style={[styles.chipText, { color: colors.textSecondary }]}>Saved</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={openStarredMessages}
          style={[styles.chip, { backgroundColor: colors.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 4 }]}
        >
          <Ionicons name="star" size={13} color="#F59E0B" />
          <Text style={[styles.chipText, { color: colors.textSecondary }]}>Starred</Text>
        </TouchableOpacity>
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
          initialLoading ? (
            <View style={styles.empty}>
              <ActivityIndicator size="large" color={colors.primary} />
              <Text style={[styles.emptyTitle, { color: colors.text, fontSize: 16 }]}>
                Loading chats...
              </Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                Waking up server if idle, please wait a moment.
              </Text>
            </View>
          ) : (
            <View style={styles.empty}>
              <Ionicons name="chatbubbles-outline" size={54} color={colors.textMuted} />
              <Text style={[styles.emptyTitle, { color: colors.text }]}>
                {filter === 'all' ? 'Start chatting privately' : `No ${filter} chats`}
              </Text>
              <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
                Tap the green button below to start a 1:1 chat or create a group.
              </Text>
            </View>
          )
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

      {/* Instant Secret Code Modal when Locking / Hiding a chat */}
      <Modal
        visible={Boolean(hideTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setHideTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.hideCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="lock-closed" size={22} color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', flex: 1 }}>
                Hide &quot;{hideTarget?.title}&quot;
              </Text>
              <TouchableOpacity onPress={() => setHideTarget(null)}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: colors.textSecondary, fontSize: 13, lineHeight: 19 }}>
              Set a unique secret code/password for this chat (e.g. 7788 or a word). Type it in the search bar anytime to open this chat directly.
            </Text>
            <TextInput
              style={[
                styles.hideInput,
                {
                  borderColor: hideError ? colors.danger : colors.border,
                  backgroundColor: colors.inputBg,
                  color: colors.text,
                },
              ]}
              value={hideCode}
              onChangeText={(t) => {
                setHideCode(t);
                setHideError('');
              }}
              placeholder="Enter secret code (min 3 chars)"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              autoCapitalize="none"
              autoFocus
            />
            {hideError ? (
              <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '600' }}>{hideError}</Text>
            ) : null}
            <TouchableOpacity
              style={[styles.hidePrimaryBtn, { backgroundColor: colors.primary }]}
              onPress={() => confirmHideWithCode(true)}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700' }}>
                Set Code & Hide Chat
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.hideSecondaryBtn, { borderColor: colors.border }]}
              onPress={() => confirmHideWithCode(false)}
            >
              <Text style={{ color: colors.textSecondary, fontSize: 13, fontWeight: '600' }}>
                Hide without new code
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Starred Messages Modal */}
      <Modal
        visible={starredOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setStarredOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setStarredOpen(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[styles.hideCard, { backgroundColor: colors.surface, borderColor: colors.border, maxHeight: '72%' }]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Ionicons name="star" size={20} color="#F59E0B" />
              <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', flex: 1 }}>
                Starred Messages
              </Text>
              <TouchableOpacity onPress={() => setStarredOpen(false)}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={starredItems}
              keyExtractor={(s) => s.id}
              ListEmptyComponent={
                <Text style={{ color: colors.textMuted, textAlign: 'center', paddingVertical: 22, fontSize: 13.5 }}>
                  No starred messages yet. Long-press any message in chat to Star it!
                </Text>
              }
              renderItem={({ item: s }) => (
                <TouchableOpacity
                  style={{ paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }}
                  onPress={() => {
                    setStarredOpen(false);
                    router.push({ pathname: '/chat/[id]', params: { id: s.conversation_id, title: s.conversation_title || 'Chat' } });
                  }}
                >
                  <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
                    {s.sender_name || 'Message'}
                  </Text>
                  <Text style={{ color: colors.text, fontSize: 14, marginTop: 2 }} numberOfLines={2}>
                    {s.body}
                  </Text>
                </TouchableOpacity>
              )}
            />
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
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
  chip: { paddingHorizontal: 16, paddingVertical: 7, borderRadius: 18 },
  chipText: { fontSize: 13, fontWeight: '600', paddingRight: 2 },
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
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  hideCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  hideInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  hidePrimaryBtn: {
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  hideSecondaryBtn: {
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
});
