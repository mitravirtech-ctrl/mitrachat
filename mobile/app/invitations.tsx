import React, { useCallback, useState } from 'react';
import { Alert, FlatList, Share, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../src/contexts/ThemeContext';
import { apiRequest } from '../src/lib/api';
import { InvitationItem } from '../src/types';

export default function InvitationsScreen() {
  const { colors } = useTheme();
  const [invites, setInvites] = useState<InvitationItem[]>([]);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');

  const loadInvites = useCallback(async () => {
    try {
      const res = await apiRequest<{ invitations: InvitationItem[] }>('GET', '/api/invitations');
      setInvites(res.invitations);
    } catch {
      // ignore
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadInvites();
    }, [loadInvites])
  );

  const createInvite = async () => {
    try {
      const res = await apiRequest<{ invitation: InvitationItem }>('POST', '/api/invitations', {
        email: email.trim() || undefined,
        note: note.trim() || undefined,
        maxUses: 1,
        expiresInDays: 7,
      });
      setEmail('');
      setNote('');
      await loadInvites();
      await Clipboard.setStringAsync(res.invitation.code);
      Alert.alert('Invite Created & Copied!', `Code: ${res.invitation.code}\nShare this privately with your friend.`);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to create invitation.');
    }
  };

  const revokeInvite = async (id: string) => {
    await apiRequest('DELETE', `/api/invitations/${id}`).catch(() => {});
    loadInvites();
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.text }]}>Create Private Invite</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
          value={email}
          onChangeText={setEmail}
          placeholder="Optional: lock invite to email"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          keyboardType="email-address"
        />
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
          value={note}
          onChangeText={setNote}
          placeholder="Optional note (e.g. Family)"
          placeholderTextColor={colors.textMuted}
        />
        <TouchableOpacity style={[styles.btn, { backgroundColor: colors.primary }]} onPress={createInvite}>
          <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Generate Invite Code</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={invites}
        keyExtractor={(i) => i.id}
        contentContainerStyle={{ padding: 14, gap: 10 }}
        renderItem={({ item }) => (
          <View style={[styles.inviteRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800', letterSpacing: 1 }}>
                {item.code}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2 }}>
                Status: {item.status} · Used {item.uses_count}/{item.max_uses}
                {item.email ? ` · ${item.email}` : ''}
              </Text>
            </View>
            <TouchableOpacity
              onPress={() => Share.share({ message: `Join me on MitraChat! Invitation code: ${item.code}` })}
              style={{ padding: 6 }}
            >
              <Ionicons name="share-outline" size={20} color={colors.primary} />
            </TouchableOpacity>
            {item.status === 'active' ? (
              <TouchableOpacity onPress={() => revokeInvite(item.id)} style={{ padding: 6 }}>
                <Ionicons name="close-circle-outline" size={20} color={colors.danger} />
              </TouchableOpacity>
            ) : null}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  card: { margin: 14, padding: 16, borderRadius: 14, borderWidth: 1, gap: 10 },
  cardTitle: { fontSize: 16, fontWeight: '800' },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  btn: { paddingVertical: 13, borderRadius: 12, alignItems: 'center', marginTop: 4 },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    gap: 8,
  },
});
