import React, { useCallback, useState } from 'react';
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
import { apiRequest } from '../../src/lib/api';
import { ContactItem } from '../../src/types';

export default function ContactsScreen() {
  const { colors } = useTheme();
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [searchResults, setSearchResults] = useState<ContactItem[]>([]);
  const [q, setQ] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const loadContacts = useCallback(async () => {
    try {
      const res = await apiRequest<{ contacts: ContactItem[] }>('GET', '/api/users/contacts');
      setContacts(res.contacts);
    } catch {
      // ignore
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadContacts();
    }, [loadContacts])
  );

  const handleSearch = async (text: string) => {
    setQ(text);
    if (text.trim().length < 2) {
      setSearchResults([]);
      return;
    }
    try {
      const res = await apiRequest<{ users: ContactItem[] }>(
        'GET',
        `/api/users/search?q=${encodeURIComponent(text.trim())}`
      );
      setSearchResults(res.users);
    } catch {
      // ignore
    }
  };

  const startDirectChat = async (userId: string, name: string) => {
    try {
      const res = await apiRequest<{ conversationId: string }>('POST', '/api/conversations/direct', {
        peerUserId: userId,
      });
      router.push({ pathname: '/chat/[id]', params: { id: res.conversationId, title: name, type: 'direct' } });
    } catch (err) {
      Alert.alert('Cannot open chat', err instanceof Error ? err.message : 'Error');
    }
  };

  const addContact = async (userId: string) => {
    try {
      await apiRequest('POST', '/api/users/contacts', { contactUserId: userId });
      await loadContacts();
      Alert.alert('Saved', 'Added to your private contacts.');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to add contact.');
    }
  };

  const listData = q.trim().length >= 2 ? searchResults : contacts;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.searchWrap}>
        <View style={[styles.searchBox, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={[styles.searchInput, { color: colors.text }]}
            value={q}
            onChangeText={handleSearch}
            placeholder="Search approved users by name, @handle or email"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
          />
        </View>
      </View>

      <TouchableOpacity
        style={[styles.inviteBanner, { backgroundColor: colors.primaryLight }]}
        onPress={() => router.push('/invitations')}
      >
        <Ionicons name="mail-outline" size={20} color={colors.primary} />
        <Text style={{ color: colors.primary, fontWeight: '700', flex: 1 }}>Invite someone to MitraChat</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.primary} />
      </TouchableOpacity>

      <FlatList
        data={listData}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadContacts();
              setRefreshing(false);
            }}
          />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Text style={{ color: colors.textSecondary }}>
              {q.trim().length >= 2 ? 'No approved users matched your search.' : 'No contacts saved yet.'}
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
            onPress={() => startDirectChat(item.id, item.displayName)}
          >
            <Avatar name={item.displayName} uri={item.avatarUrl} size={46} online={item.isOnline} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.name, { color: colors.text }]}>{item.nickname || item.displayName}</Text>
              <Text style={[styles.handle, { color: colors.textMuted }]}>@{item.uniqueHandle}</Text>
            </View>
            {q.trim().length >= 2 && !item.isContact ? (
              <TouchableOpacity
                style={[styles.addBtn, { backgroundColor: colors.primaryLight }]}
                onPress={() => addContact(item.id)}
              >
                <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12 }}>Add</Text>
              </TouchableOpacity>
            ) : (
              <Ionicons name="chatbubble-outline" size={20} color={colors.primary} />
            )}
          </TouchableOpacity>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  searchWrap: { padding: 14, paddingBottom: 8 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    gap: 8,
  },
  searchInput: { flex: 1, fontSize: 14 },
  inviteBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 14,
    marginBottom: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  name: { fontSize: 16, fontWeight: '700' },
  handle: { fontSize: 13, marginTop: 2 },
  addBtn: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  empty: { alignItems: 'center', paddingTop: 60 },
});
