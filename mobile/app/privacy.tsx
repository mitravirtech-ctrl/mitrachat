import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../src/components/Avatar';
import { useAuth } from '../src/contexts/AuthContext';
import { useTheme } from '../src/contexts/ThemeContext';
import { useAppLock } from '../src/contexts/AppLockContext';
import { apiRequest } from '../src/lib/api';
import { ContactItem } from '../src/types';

type LastSeenVisibility = 'everyone' | 'contacts' | 'except' | 'nobody';
type StatusVisibility = 'contacts' | 'except' | 'only';
type PickerTarget = 'lastSeenExcept' | 'statusExcept' | 'statusOnly' | null;

export default function PrivacyScreen() {
  const { user, refreshUser, logout } = useAuth();
  const { colors } = useTheme();
  const { settings: lockSettings } = useAppLock();

  const [lastSeenVis, setLastSeenVis] = useState<LastSeenVisibility>(
    user?.showLastSeen === false ? 'nobody' : 'everyone'
  );
  const [lastSeenExceptIds, setLastSeenExceptIds] = useState<string[]>([]);
  const [statusVis, setStatusVis] = useState<StatusVisibility>('contacts');
  const [statusExceptIds, setStatusExceptIds] = useState<string[]>([]);
  const [statusOnlyIds, setStatusOnlyIds] = useState<string[]>([]);

  const [showOnline, setShowOnline] = useState(Boolean(user?.showOnlineStatus));
  const [showReceipts, setShowReceipts] = useState(Boolean(user?.showReadReceipts));
  const [isPrivate, setIsPrivate] = useState(Boolean(user?.isPrivateAccount));
  const [blocked, setBlocked] = useState<any[]>([]);

  const [pickerTarget, setPickerTarget] = useState<PickerTarget>(null);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerUsers, setPickerUsers] = useState<ContactItem[]>([]);
  const [pickerSelected, setPickerSelected] = useState<string[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [savingPicker, setSavingPicker] = useState(false);

  useEffect(() => {
    apiRequest<{
      showOnlineStatus: boolean;
      showReadReceipts: boolean;
      isPrivateAccount: boolean;
      lastSeenVisibility: LastSeenVisibility;
      lastSeenExceptIds: string[];
      statusVisibility: StatusVisibility;
      statusExceptIds: string[];
      statusOnlyIds: string[];
    }>('GET', '/api/users/me/privacy')
      .then((res) => {
        setShowOnline(Boolean(res.showOnlineStatus));
        setShowReceipts(Boolean(res.showReadReceipts));
        setIsPrivate(Boolean(res.isPrivateAccount));
        setLastSeenVis(res.lastSeenVisibility || 'everyone');
        setLastSeenExceptIds(Array.isArray(res.lastSeenExceptIds) ? res.lastSeenExceptIds : []);
        setStatusVis(res.statusVisibility || 'contacts');
        setStatusExceptIds(Array.isArray(res.statusExceptIds) ? res.statusExceptIds : []);
        setStatusOnlyIds(Array.isArray(res.statusOnlyIds) ? res.statusOnlyIds : []);
      })
      .catch(() => {});

    apiRequest<{ blocked: any[] }>('GET', '/api/users/blocked')
      .then((res) => setBlocked(res.blocked))
      .catch(() => {});
  }, []);

  const updatePrivacy = async (patch: Record<string, unknown>) => {
    try {
      await apiRequest('PATCH', '/api/users/me/privacy', patch);
      await refreshUser();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to save privacy setting.');
    }
  };

  const loadPickerUsers = async (q = '') => {
    setPickerLoading(true);
    try {
      const path =
        q.trim().length >= 2
          ? `/api/users/search?q=${encodeURIComponent(q.trim())}`
          : '/api/users/discover';
      const res = await apiRequest<{ users: ContactItem[] }>('GET', path);
      setPickerUsers(res.users);
    } catch {
      // ignore
    } finally {
      setPickerLoading(false);
    }
  };

  const openUserPicker = (target: PickerTarget) => {
    if (!target) return;
    setPickerTarget(target);
    setPickerQuery('');
    if (target === 'lastSeenExcept') setPickerSelected([...lastSeenExceptIds]);
    else if (target === 'statusExcept') setPickerSelected([...statusExceptIds]);
    else setPickerSelected([...statusOnlyIds]);
    loadPickerUsers('');
  };

  const togglePickerUser = (id: string) => {
    setPickerSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const savePickerSelection = async () => {
    if (!pickerTarget) return;
    setSavingPicker(true);
    try {
      if (pickerTarget === 'lastSeenExcept') {
        setLastSeenVis('except');
        setLastSeenExceptIds(pickerSelected);
        await updatePrivacy({ lastSeenVisibility: 'except', lastSeenExceptIds: pickerSelected });
      } else if (pickerTarget === 'statusExcept') {
        setStatusVis('except');
        setStatusExceptIds(pickerSelected);
        await updatePrivacy({ statusVisibility: 'except', statusExceptIds: pickerSelected });
      } else {
        setStatusVis('only');
        setStatusOnlyIds(pickerSelected);
        await updatePrivacy({ statusVisibility: 'only', statusOnlyIds: pickerSelected });
      }
      setPickerTarget(null);
    } finally {
      setSavingPicker(false);
    }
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

  const pickerTitle =
    pickerTarget === 'lastSeenExcept'
      ? 'Hide Last Seen From...'
      : pickerTarget === 'statusExcept'
      ? 'Hide Status From...'
      : 'Share Status Only With...';

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 36 }}
    >
      <TouchableOpacity
        style={[
          styles.card,
          { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 12 },
        ]}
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
          style={[
            styles.card,
            { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', gap: 12 },
          ]}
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

      {/* WhatsApp-style Status Privacy */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="disc-outline" size={20} color={colors.primary} />
          <Text style={{ color: colors.text, fontSize: 15.5, fontWeight: '800' }}>Status Privacy</Text>
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          Who can see my status updates
        </Text>

        {(
          [
            {
              key: 'contacts' as StatusVisibility,
              label: 'My contacts',
              sub: 'Share with all your contacts & chat peers',
            },
            {
              key: 'except' as StatusVisibility,
              label: 'My contacts except...',
              sub:
                statusExceptIds.length > 0
                  ? `${statusExceptIds.length} excluded · Tap to edit`
                  : 'Hide status from selected people',
            },
            {
              key: 'only' as StatusVisibility,
              label: 'Only share with...',
              sub:
                statusOnlyIds.length > 0
                  ? `${statusOnlyIds.length} selected · Tap to edit`
                  : 'Only selected people can see your status',
            },
          ] as const
        ).map((opt) => {
          const active = statusVis === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={styles.radioRow}
              onPress={() => {
                if (opt.key === 'except') {
                  openUserPicker('statusExcept');
                } else if (opt.key === 'only') {
                  openUserPicker('statusOnly');
                } else {
                  setStatusVis('contacts');
                  updatePrivacy({ statusVisibility: 'contacts' });
                }
              }}
            >
              <Ionicons
                name={active ? 'radio-button-on' : 'radio-button-off'}
                size={21}
                color={active ? colors.primary : colors.textMuted}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '600' }}>{opt.label}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>{opt.sub}</Text>
              </View>
              {opt.key !== 'contacts' ? (
                <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
              ) : null}
            </TouchableOpacity>
          );
        })}
      </View>

      {/* WhatsApp-style Last Seen & Online Privacy */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="time-outline" size={20} color={colors.primary} />
          <Text style={{ color: colors.text, fontSize: 15.5, fontWeight: '800' }}>Last Seen & Online</Text>
        </View>
        <Text style={{ color: colors.textMuted, fontSize: 12 }}>
          Who can see my Last Seen (if you choose Nobody, you won&apos;t see others&apos; either)
        </Text>

        {(
          [
            { key: 'everyone' as LastSeenVisibility, label: 'Everyone', sub: 'Visible to everyone in your chats' },
            { key: 'contacts' as LastSeenVisibility, label: 'My contacts', sub: 'Only people in your contacts list' },
            {
              key: 'except' as LastSeenVisibility,
              label: 'My contacts except...',
              sub:
                lastSeenExceptIds.length > 0
                  ? `${lastSeenExceptIds.length} excluded · Tap to edit`
                  : 'Hide Last Seen from selected people',
            },
            { key: 'nobody' as LastSeenVisibility, label: 'Nobody', sub: 'Hide Last Seen from everyone' },
          ] as const
        ).map((opt) => {
          const active = lastSeenVis === opt.key;
          return (
            <TouchableOpacity
              key={opt.key}
              style={styles.radioRow}
              onPress={() => {
                if (opt.key === 'except') {
                  openUserPicker('lastSeenExcept');
                } else {
                  setLastSeenVis(opt.key);
                  updatePrivacy({ lastSeenVisibility: opt.key });
                }
              }}
            >
              <Ionicons
                name={active ? 'radio-button-on' : 'radio-button-off'}
                size={21}
                color={active ? colors.primary : colors.textMuted}
              />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '600' }}>{opt.label}</Text>
                <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>{opt.sub}</Text>
              </View>
              {opt.key === 'except' ? (
                <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
              ) : null}
            </TouchableOpacity>
          );
        })}

        <View style={[styles.toggleRow, { marginTop: 6, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Show Online Status</Text>
          <Switch
            value={showOnline}
            onValueChange={(v) => {
              setShowOnline(v);
              updatePrivacy({ showOnlineStatus: v });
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
              updatePrivacy({ showReadReceipts: v });
            }}
            trackColor={{ true: colors.primary }}
          />
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.toggleRow}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>Private Account</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {isPrivate
                ? 'Private: Only people you chat with or add can find you.'
                : 'Public: Anyone on MitraChat can find your name & message you.'}
            </Text>
          </View>
          <Switch
            value={isPrivate}
            onValueChange={(v) => {
              setIsPrivate(v);
              updatePrivacy({ isPrivateAccount: v });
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

      {/* Multi-select User Picker Modal for Status & Last Seen Privacy */}
      <Modal
        visible={Boolean(pickerTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => !savingPicker && setPickerTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', flex: 1 }}>
                {pickerTitle}
              </Text>
              <TouchableOpacity onPress={() => setPickerTarget(null)} disabled={savingPicker}>
                <Ionicons name="close" size={24} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              {pickerSelected.length} selected
            </Text>
            <TextInput
              style={[
                styles.searchInput,
                { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBg },
              ]}
              value={pickerQuery}
              onChangeText={(q) => {
                setPickerQuery(q);
                loadPickerUsers(q);
              }}
              placeholder="Search users..."
              placeholderTextColor={colors.textMuted}
            />
            {pickerLoading ? (
              <ActivityIndicator size="small" color={colors.primary} style={{ marginVertical: 20 }} />
            ) : (
              <FlatList
                data={pickerUsers}
                keyExtractor={(item) => item.id}
                style={{ maxHeight: 320 }}
                ListEmptyComponent={
                  <Text style={{ color: colors.textMuted, textAlign: 'center', paddingVertical: 18 }}>
                    No users found.
                  </Text>
                }
                renderItem={({ item }) => {
                  const checked = pickerSelected.includes(item.id);
                  return (
                    <TouchableOpacity
                      style={styles.userRow}
                      onPress={() => togglePickerUser(item.id)}
                    >
                      <Avatar name={item.displayName} uri={item.avatarUrl} size={40} />
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '600' }}>
                          {item.displayName}
                        </Text>
                        <Text style={{ color: colors.textMuted, fontSize: 12 }}>@{item.uniqueHandle}</Text>
                      </View>
                      <Ionicons
                        name={checked ? 'checkmark-circle' : 'ellipse-outline'}
                        size={24}
                        color={checked ? colors.primary : colors.textMuted}
                      />
                    </TouchableOpacity>
                  );
                }}
              />
            )}
            <TouchableOpacity
              style={[styles.saveBtn, { backgroundColor: colors.primary }]}
              onPress={savePickerSelection}
              disabled={savingPicker}
            >
              {savingPicker ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700' }}>
                  Save ({pickerSelected.length})
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 10 },
  toggleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  radioRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 6 },
  delBtn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 10 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    padding: 18,
    gap: 10,
  },
  searchInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 14.5,
  },
  userRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 8,
  },
  saveBtn: {
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 4,
  },
});
