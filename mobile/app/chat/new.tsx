import React, { useEffect, useState } from 'react';
import { Alert, FlatList, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { useTheme } from '../../src/contexts/ThemeContext';
import { apiRequest } from '../../src/lib/api';
import { ContactItem } from '../../src/types';

export default function NewChatScreen() {
  const { colors } = useTheme();
  const [isGroup, setIsGroup] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    apiRequest<{ contacts: ContactItem[] }>('GET', '/api/users/contacts')
      .then((res) => setContacts(res.contacts))
      .catch(() => {});
  }, []);

  const searchMore = async (q: string) => {
    if (q.trim().length < 2) {
      apiRequest<{ contacts: ContactItem[] }>('GET', '/api/users/contacts')
        .then((res) => setContacts(res.contacts))
        .catch(() => {});
      return;
    }
    apiRequest<{ users: ContactItem[] }>('GET', `/api/users/search?q=${encodeURIComponent(q.trim())}`)
      .then((res) => setContacts(res.users))
      .catch(() => {});
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleStartDirect = async (item: ContactItem) => {
    try {
      const res = await apiRequest<{ conversationId: string }>('POST', '/api/conversations/direct', {
        peerUserId: item.id,
      });
      router.replace({
        pathname: '/chat/[id]',
        params: { id: res.conversationId, title: item.displayName, type: 'direct' },
      });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to start chat.');
    }
  };

  const handleCreateGroup = async () => {
    if (groupTitle.trim().length < 2 || selectedIds.length === 0) {
      return Alert.alert('Missing info', 'Enter a group name and select at least one contact.');
    }
    try {
      const res = await apiRequest<{ conversationId: string }>('POST', '/api/conversations/group', {
        title: groupTitle.trim(),
        memberIds: selectedIds,
      });
      router.replace({
        pathname: '/chat/[id]',
        params: { id: res.conversationId, title: groupTitle.trim(), type: 'group' },
      });
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to create group.');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>Create Group Chat</Text>
        <Switch value={isGroup} onValueChange={setIsGroup} trackColor={{ true: colors.primary }} />
      </View>

      <View style={{ paddingHorizontal: 14, marginBottom: 8 }}>
        <TextInput
          style={[styles.input, { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border }]}
          onChangeText={searchMore}
          placeholder="Search any MitraChat user by name or email..."
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
        />
      </View>

      {isGroup ? (
        <View style={{ paddingHorizontal: 14, marginBottom: 10 }}>
          <TextInput
            style={[styles.input, { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border }]}
            value={groupTitle}
            onChangeText={setGroupTitle}
            placeholder="Group name..."
            placeholderTextColor={colors.textMuted}
          />
        </View>
      ) : null}

      <FlatList
        data={contacts}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          <Text style={{ color: colors.textSecondary, textAlign: 'center', marginTop: 40 }}>
            Add contacts first from the Contacts tab to start a chat.
          </Text>
        }
        renderItem={({ item }) => {
          const picked = selectedIds.includes(item.id);
          return (
            <TouchableOpacity
              style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
              onPress={() => (isGroup ? toggleSelect(item.id) : handleStartDirect(item))}
            >
              <Avatar name={item.displayName} uri={item.avatarUrl} size={46} online={item.isOnline} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>{item.displayName}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 13 }}>@{item.uniqueHandle}</Text>
              </View>
              {isGroup ? (
                <Ionicons
                  name={picked ? 'checkbox' : 'square-outline'}
                  size={24}
                  color={picked ? colors.primary : colors.textMuted}
                />
              ) : null}
            </TouchableOpacity>
          );
        }}
      />

      {isGroup ? (
        <TouchableOpacity style={[styles.createBtn, { backgroundColor: colors.primary }]} onPress={handleCreateGroup}>
          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 16 }}>
            Create Group ({selectedIds.length})
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    margin: 14,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  createBtn: { margin: 16, paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
});
