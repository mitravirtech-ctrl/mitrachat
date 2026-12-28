import React, { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import { Avatar } from '../../../src/components/Avatar';
import { useAuth } from '../../../src/contexts/AuthContext';
import { useTheme } from '../../../src/contexts/ThemeContext';
import { useAppLock } from '../../../src/contexts/AppLockContext';
import { apiRequest } from '../../../src/lib/api';
import { ChatWallpaper, WALLPAPER_COLORS, getChatWallpaper, setChatWallpaper, setGlobalWallpaper } from '../../../src/lib/wallpaper';

export default function ChatInfoScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user } = useAuth();
  const { colors } = useTheme();
  const { hasChatPin, setChatPin, removeChatPin, setPickerActive } = useAppLock();
  const [info, setInfo] = useState<any>(null);
  const [members, setMembers] = useState<any[]>([]);
  const [isLocked, setIsLocked] = useState(false);
  const [customPin, setCustomPin] = useState('');
  const [pinSavedMsg, setPinSavedMsg] = useState('');
  const [customName, setCustomName] = useState('');
  const [nameSavedMsg, setNameSavedMsg] = useState('');
  const [wpMsg, setWpMsg] = useState('');
  const [currentWp, setCurrentWp] = useState<ChatWallpaper>({ type: 'default', value: '' });
  const [showSecretLock, setShowSecretLock] = useState(false);
  const chatHasPassword = hasChatPin(id);
  const peerMember = info?.type === 'direct' ? members.find((m) => m.id !== user?.id) : null;

  useEffect(() => {
    getChatWallpaper(id).then(setCurrentWp);
  }, [id]);

  const pickWallpaperColor = async (hex: string) => {
    const wp: ChatWallpaper = { type: 'color', value: hex };
    setCurrentWp(wp);
    await setChatWallpaper(id, wp);
    setWpMsg('Color set for this chat! Tap "Apply to All" to use everywhere.');
  };

  const pickWallpaperPhoto = async () => {
    setWpMsg('');
    setPickerActive(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        const msg = 'Allow photo access to set a chat wallpaper.';
        setWpMsg(msg);
        Alert.alert('Permission needed', msg);
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });
      if (res.canceled || !res.assets[0]) return;

      // Resize & store as permanent base64 data URI so Android cache clearing never breaks the wallpaper
      const compressed = await ImageManipulator.manipulateAsync(
        res.assets[0].uri,
        [{ resize: { width: 720 } }],
        {
          compress: 0.65,
          format: ImageManipulator.SaveFormat.JPEG,
          base64: true,
        }
      );
      if (!compressed.base64) {
        throw new Error('Could not read selected photo.');
      }

      const wp: ChatWallpaper = {
        type: 'image',
        value: `data:image/jpeg;base64,${compressed.base64}`,
      };
      setCurrentWp(wp);
      await setChatWallpaper(id, wp);
      setWpMsg('Wallpaper photo set! Tap "Apply to All" to use everywhere.');
      Alert.alert('Saved', 'Chat wallpaper updated! Go back to the chat to see it.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save wallpaper photo.';
      setWpMsg(msg);
      Alert.alert('Error', msg);
    } finally {
      setPickerActive(false);
    }
  };

  const applyWallpaperToAll = async () => {
    await setGlobalWallpaper(currentWp);
    setWpMsg('Applied to ALL chats!');
    Alert.alert('Done', 'This background is now applied to all your chats!');
  };

  const resetWallpaper = async () => {
    const def: ChatWallpaper = { type: 'default', value: '' };
    setCurrentWp(def);
    await setChatWallpaper(id, def);
    setWpMsg('Chat wallpaper reset to default.');
  };

  const handleSaveNickname = async () => {
    if (!peerMember) return;
    const cleaned = customName.trim();
    if (!cleaned) {
      setNameSavedMsg('Enter a custom name first.');
      return;
    }
    try {
      await apiRequest('POST', '/api/users/contacts', {
        contactUserId: peerMember.id,
        nickname: cleaned,
      });
      setMembers((prev) =>
        prev.map((m) => (m.id === peerMember.id ? { ...m, displayName: cleaned, nickname: cleaned } : m))
      );
      setCustomName('');
      setNameSavedMsg(`Saved as "${cleaned}" (only visible on your account!).`);
    } catch (err) {
      setNameSavedMsg(err instanceof Error ? err.message : 'Unable to save nickname.');
    }
  };

  const handleSaveChatPin = async () => {
    const cleaned = customPin.trim();
    if (cleaned.length < 3) {
      setPinSavedMsg('Password must be at least 3 characters (PIN or word).');
      return;
    }
    await setChatPin(id, cleaned);
    if (!isLocked) {
      setIsLocked(true);
      await apiRequest('POST', `/api/conversations/${id}/lock`, { locked: true }).catch(() => {});
    }
    setCustomPin('');
    setPinSavedMsg('Unique password saved & chat hidden! Type it in Chats search to open directly.');
  };

  const handleRemoveChatPin = async () => {
    await removeChatPin(id);
    setPinSavedMsg('Unique password removed for this chat.');
  };

  useEffect(() => {
    apiRequest('GET', `/api/conversations/${id}`)
      .then((res) => {
        setInfo(res.conversation);
        setMembers(res.members);
        setIsLocked(Boolean(res.conversation?.is_locked));
      })
      .catch(() => {});
  }, [id]);

  const toggleChatLock = async (next: boolean) => {
    setIsLocked(next);
    try {
      await apiRequest('POST', `/api/conversations/${id}/lock`, { locked: next });
      Alert.alert(
        next ? 'Chat Locked & Hidden' : 'Chat Unlocked',
        next
          ? 'This chat is now hidden inside Locked Chats.'
          : 'This chat is back in your main Chats list.'
      );
    } catch (err) {
      setIsLocked(!next);
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to update chat lock.');
    }
  };

  const blockUser = async (targetId: string, name: string) => {
    Alert.alert('Block user', `Block ${name}? They will no longer be able to message or call you.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Block',
        style: 'destructive',
        onPress: async () => {
          await apiRequest('POST', '/api/users/blocked', { blockedUserId: targetId });
          Alert.alert('Blocked', `${name} has been blocked.`);
        },
      },
    ]);
  };

  const handleClearChat = () => {
    Alert.alert('Clear Chat', 'Delete all messages in this chat for you?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear Chat',
        style: 'destructive',
        onPress: async () => {
          try {
            await apiRequest('POST', `/api/conversations/${id}/clear`, {});
            Alert.alert('Cleared', 'All messages cleared for you.');
            router.back();
          } catch (err) {
            Alert.alert('Error', err instanceof Error ? err.message : 'Unable to clear chat.');
          }
        },
      },
    ]);
  };

  const handleDeleteChat = () => {
    Alert.alert(
      'Delete Chat',
      'Delete this entire chat from your list? The other person will keep their copy.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Chat',
          style: 'destructive',
          onPress: async () => {
            try {
              await apiRequest('DELETE', `/api/conversations/${id}`);
              router.replace('/(tabs)/chats');
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Unable to delete chat.');
            }
          },
        },
      ]
    );
  };

  const leaveGroup = async () => {
    await apiRequest('DELETE', `/api/conversations/${id}/members/${user?.id}`);
    router.replace('/(tabs)/chats');
  };

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={{ paddingBottom: 40 }}
    >
      <TouchableOpacity
        activeOpacity={0.9}
        onLongPress={() => setShowSecretLock((v) => !v)}
        style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}
      >
        <Avatar name={info?.title || 'Chat'} size={68} />
        <Text style={[styles.title, { color: colors.text }]}>{info?.title || 'Direct Chat'}</Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13 }}>
          {info?.type === 'group' ? `${members.length} members` : 'Private 1:1 conversation'}
        </Text>
      </TouchableOpacity>

      <View style={[styles.lockCard, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'column', alignItems: 'stretch' }]}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>
          Chat Background (Wallpaper)
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {WALLPAPER_COLORS.map((hex) => (
            <TouchableOpacity
              key={hex}
              onPress={() => pickWallpaperColor(hex)}
              style={{
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: hex,
                borderWidth: 1.5,
                borderColor: colors.border,
              }}
            />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <TouchableOpacity
            style={{ flex: 1, backgroundColor: colors.primary, paddingVertical: 9, borderRadius: 10, alignItems: 'center' }}
            onPress={pickWallpaperPhoto}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>Choose Photo</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: colors.primary, alignItems: 'center' }}
            onPress={applyWallpaperToAll}
          >
            <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13 }}>Apply to All</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}
            onPress={resetWallpaper}
          >
            <Text style={{ color: colors.textSecondary, fontWeight: '600', fontSize: 13 }}>Reset</Text>
          </TouchableOpacity>
        </View>
        {wpMsg ? <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>{wpMsg}</Text> : null}
      </View>

      {peerMember ? (
        <View style={[styles.lockCard, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'column', alignItems: 'stretch' }]}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>
            Rename Contact (Only for you)
          </Text>
          <Text style={{ color: colors.textMuted, fontSize: 12 }}>
            Set a custom name for this person like Telegram — their real name won&apos;t change for anyone else.
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <TextInput
              style={{
                flex: 1,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.inputBg,
                color: colors.text,
                borderRadius: 10,
                paddingHorizontal: 12,
                paddingVertical: 9,
                fontSize: 14,
              }}
              value={customName}
              onChangeText={(t) => {
                setCustomName(t);
                setNameSavedMsg('');
              }}
              placeholder={peerMember.displayName || 'Enter nickname'}
              placeholderTextColor={colors.textMuted}
            />
            <TouchableOpacity
              style={{ backgroundColor: colors.primary, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 }}
              onPress={handleSaveNickname}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>Save</Text>
            </TouchableOpacity>
          </View>
          {nameSavedMsg ? (
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>{nameSavedMsg}</Text>
          ) : null}
        </View>
      ) : null}

      {showSecretLock ? (
      <View style={[styles.lockCard, { backgroundColor: colors.surface, borderColor: colors.border, flexDirection: 'column', alignItems: 'stretch' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Ionicons name={isLocked ? 'lock-closed' : 'lock-open-outline'} size={22} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>Lock / Hide Chat</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              Hide this chat from the main list
            </Text>
          </View>
          <Switch value={isLocked} onValueChange={toggleChatLock} trackColor={{ true: colors.primary }} />
        </View>

        <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: 4 }} />
        <Text style={{ color: colors.text, fontSize: 13, fontWeight: '700' }}>
          {chatHasPassword ? 'Change This Chat\'s Password' : 'Set Unique Password for This Chat'}
        </Text>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <TextInput
            style={{
              flex: 1,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.inputBg,
              color: colors.text,
              borderRadius: 10,
              paddingHorizontal: 12,
              paddingVertical: 9,
              fontSize: 14,
            }}
            value={customPin}
            onChangeText={(t) => {
              setCustomPin(t);
              setPinSavedMsg('');
            }}
            placeholder="e.g. 1234 or secret word"
            placeholderTextColor={colors.textMuted}
            secureTextEntry
            autoCapitalize="none"
          />
          <TouchableOpacity
            style={{ backgroundColor: colors.primary, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10 }}
            onPress={handleSaveChatPin}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>Save</Text>
          </TouchableOpacity>
        </View>
        {chatHasPassword ? (
          <TouchableOpacity onPress={handleRemoveChatPin}>
            <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '600' }}>
              Remove this chat&apos;s unique password
            </Text>
          </TouchableOpacity>
        ) : null}
        {pinSavedMsg ? (
          <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>{pinSavedMsg}</Text>
        ) : null}
      </View>
      ) : null}

      <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>MEMBERS</Text>
      {members.map((item) => (
        <View key={item.id} style={[styles.row, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <Avatar name={item.displayName} uri={item.avatarUrl} size={42} online={item.isOnline} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>
              {item.displayName} {item.id === user?.id ? '(You)' : ''}
            </Text>
            <Text style={{ color: colors.textMuted, fontSize: 12 }}>
              @{item.uniqueHandle} · {item.role}
            </Text>
          </View>
          {item.id !== user?.id ? (
            <TouchableOpacity onPress={() => blockUser(item.id, item.displayName)}>
              <Ionicons name="ban-outline" size={20} color={colors.danger} />
            </TouchableOpacity>
          ) : null}
        </View>
      ))}

      <View style={{ marginHorizontal: 14, marginTop: 18, gap: 10 }}>
        {peerMember ? (
          <TouchableOpacity
            style={[styles.leaveBtn, { margin: 0, borderWidth: 1, borderColor: colors.danger, backgroundColor: 'transparent' }]}
            onPress={() => blockUser(peerMember.id, peerMember.displayName)}
          >
            <Text style={{ color: colors.danger, fontWeight: '700', fontSize: 15 }}>
              Block {peerMember.displayName}
            </Text>
          </TouchableOpacity>
        ) : null}

        <TouchableOpacity
          style={[styles.leaveBtn, { margin: 0, borderWidth: 1, borderColor: colors.danger, backgroundColor: 'transparent' }]}
          onPress={handleClearChat}
        >
          <Text style={{ color: colors.danger, fontWeight: '700', fontSize: 15 }}>Clear Chat Messages</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.leaveBtn, { margin: 0, backgroundColor: colors.danger }]}
          onPress={handleDeleteChat}
        >
          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>Delete Entire Chat</Text>
        </TouchableOpacity>
      </View>

      {info?.type === 'group' ? (
        <TouchableOpacity style={[styles.leaveBtn, { backgroundColor: colors.danger }]} onPress={leaveGroup}>
          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>Leave Group</Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { alignItems: 'center', paddingVertical: 24, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  title: { fontSize: 22, fontWeight: '800', marginTop: 4 },
  sectionTitle: { fontSize: 12, fontWeight: '700', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  leaveBtn: { margin: 16, paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  lockCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 14,
    marginTop: 14,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
});
