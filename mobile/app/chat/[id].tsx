import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  ImageBackground,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as DocumentPicker from 'expo-document-picker';
import { Audio } from 'expo-av';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import { useSocket } from '../../src/contexts/SocketContext';
import { useAppLock } from '../../src/contexts/AppLockContext';
import { apiRequest, uploadFileToPresignedUrl } from '../../src/lib/api';
import { ChatWallpaper, getChatWallpaper } from '../../src/lib/wallpaper';
import {
  AnimatedEmojiBubble,
  isSingleOrFewEmojiMessage,
} from '../../src/components/AnimatedEmojiBubble';
import {
  ChatTypography,
  DEFAULT_TYPOGRAPHY,
  getChatTypography,
  resolveFontFamily,
} from '../../src/lib/chatTypography';
import { ChatMessage } from '../../src/types';

const QUICK_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

export default function ChatRoomScreen() {
  const { id: conversationId, title, type } = useLocalSearchParams<{
    id: string;
    title?: string;
    type?: string;
  }>();
  const navigation = useNavigation();
  const { user } = useAuth();
  const { colors } = useTheme();
  const { subscribe, sendTyping } = useSocket();
  const { hasChatPin, verifyChatPin, setPickerActive } = useAppLock();
  const requiresChatPin = hasChatPin(conversationId);
  const [chatUnlocked, setChatUnlocked] = useState(!requiresChatPin);
  const [chatPinInput, setChatPinInput] = useState('');
  const [chatPinError, setChatPinError] = useState('');

  useEffect(() => {
    setChatUnlocked(!hasChatPin(conversationId));
  }, [conversationId, hasChatPin]);

  const handleUnlockThisChat = async () => {
    const ok = await verifyChatPin(conversationId, chatPinInput);
    if (ok) {
      setChatUnlocked(true);
      setChatPinInput('');
      setChatPinError('');
    } else {
      setChatPinError('Wrong password for this chat.');
    }
  };

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [wallpaper, setWallpaper] = useState<ChatWallpaper>({ type: 'default', value: '' });
  const [typo, setTypo] = useState<ChatTypography>(DEFAULT_TYPOGRAPHY);

  useFocusEffect(
    useCallback(() => {
      getChatWallpaper(conversationId).then(setWallpaper);
      getChatTypography().then(setTypo);
    }, [conversationId])
  );
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [selectedMsg, setSelectedMsg] = useState<ChatMessage | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);
  const [peerId, setPeerId] = useState<string | null>(null);
  const [peerOnline, setPeerOnline] = useState(false);
  const [peerLastSeen, setPeerLastSeen] = useState<string | null>(null);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const soundRef = useRef<Audio.Sound | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadConversationMeta = useCallback(async () => {
    try {
      const res = await apiRequest<{
        members: Array<{ id: string; displayName: string; isOnline?: boolean; lastSeenAt?: string | null }>;
      }>('GET', `/api/conversations/${conversationId}`);
      const other = res.members.find((m) => m.id !== user?.id);
      if (other && type !== 'group') {
        setPeerId(other.id);
        setPeerOnline(Boolean(other.isOnline));
        setPeerLastSeen(other.lastSeenAt ?? null);
      }
    } catch {
      // ignore
    }
  }, [conversationId, user?.id, type]);

  const loadMessages = useCallback(async () => {
    try {
      const res = await apiRequest<{ messages: ChatMessage[] }>(
        'GET',
        `/api/messages/conversation/${conversationId}?limit=50`
      );
      setMessages(res.messages);
      await apiRequest('POST', `/api/conversations/${conversationId}/read`, {}).catch(() => {});
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to load messages.');
    } finally {
      setLoading(false);
    }
  }, [conversationId]);

  const formatLastSeen = (iso: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    const now = new Date();
    const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (d.toDateString() === now.toDateString()) return `last seen today at ${time}`;
    const y = new Date(now);
    y.setDate(now.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return `last seen yesterday at ${time}`;
    return `last seen ${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} at ${time}`;
  };

  useLayoutEffect(() => {
    const subtitle = peerTyping
      ? 'typing...'
      : peerOnline
      ? 'online'
      : peerLastSeen
      ? formatLastSeen(peerLastSeen)
      : type === 'group'
      ? 'tap for group info'
      : '';

    navigation.setOptions({
      headerTitle: () => (
        <TouchableOpacity
          onPress={() => router.push({ pathname: '/chat/info/[id]', params: { id: conversationId } })}
        >
          <Text style={{ color: colors.text, fontSize: 17, fontWeight: '700' }} numberOfLines={1}>
            {title || 'Chat'}
          </Text>
          {subtitle ? (
            <Text
              style={{
                color: peerTyping || peerOnline ? colors.primary : colors.textMuted,
                fontSize: 12,
                fontWeight: peerTyping || peerOnline ? '600' : '400',
              }}
              numberOfLines={1}
            >
              {subtitle}
            </Text>
          ) : null}
        </TouchableOpacity>
      ),
      headerRight: () => (
        <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
          {peerId ? (
            <>
              <TouchableOpacity
                onPress={() =>
                  router.push({
                    pathname: '/call/audio',
                    params: { calleeId: peerId, peerName: title || 'Call', conversationId },
                  })
                }
              >
                <Ionicons name="call-outline" size={22} color={colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() =>
                  router.push({
                    pathname: '/call/video',
                    params: { calleeId: peerId, peerName: title || 'Video Call', conversationId },
                  })
                }
              >
                <Ionicons name="videocam-outline" size={24} color={colors.primary} />
              </TouchableOpacity>
            </>
          ) : null}
          <TouchableOpacity onPress={() => router.push({ pathname: '/chat/info/[id]', params: { id: conversationId } })}>
            <Ionicons name="information-circle-outline" size={23} color={colors.text} />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, title, type, peerId, peerOnline, peerLastSeen, peerTyping, conversationId, colors]);

  useEffect(() => {
    loadConversationMeta();
    loadMessages();
    return () => {
      soundRef.current?.unloadAsync().catch(() => {});
    };
  }, [loadConversationMeta, loadMessages]);

  useEffect(() => {
    const unsub = subscribe((ev) => {
      if (ev.type === 'presence:update' && ev.userId && ev.userId === peerId) {
        setPeerOnline(Boolean(ev.isOnline));
        if (ev.lastSeenAt) setPeerLastSeen(ev.lastSeenAt);
        return;
      }
      if (ev.conversationId !== conversationId) return;
      if (ev.type === 'message:new' && ev.message) {
        setMessages((prev) => {
          const incoming = ev.message as ChatMessage;
          const idx = prev.findIndex(
            (m) =>
              m.id === incoming.id ||
              (incoming.clientMessageId && m.clientMessageId === incoming.clientMessageId)
          );
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = incoming;
            return next;
          }
          return [...prev, incoming];
        });
        if (ev.message.senderId !== user?.id) {
          apiRequest('POST', `/api/conversations/${conversationId}/read`, {}).catch(() => {});
        }
      } else if (ev.type === 'message:edited') {
        setMessages((prev) =>
          prev.map((m) => (m.id === ev.messageId ? { ...m, body: ev.body, editedAt: ev.editedAt } : m))
        );
      } else if (ev.type === 'message:deleted') {
        setMessages((prev) =>
          prev.map((m) => (m.id === ev.messageId ? { ...m, deleted: true, body: '', attachments: [] } : m))
        );
      } else if (ev.type === 'message:delivered') {
        setMessages((prev) =>
          prev.map((m) =>
            m.senderId === user?.id && m.status === 'sent' ? { ...m, status: 'delivered' } : m
          )
        );
      } else if (ev.type === 'message:read') {
        setMessages((prev) =>
          prev.map((m) => (m.senderId === user?.id ? { ...m, status: 'read' } : m))
        );
      } else if (ev.type === 'message:reaction') {
        loadMessages();
      } else if (ev.type === 'typing' && ev.userId !== user?.id) {
        setPeerTyping(Boolean(ev.isTyping));
      }
    });
    return unsub;
  }, [subscribe, conversationId, user?.id, peerId, loadMessages]);

  const handleTextChange = (val: string) => {
    setText(val);
    sendTyping(conversationId, val.length > 0);
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => sendTyping(conversationId, false), 2000);
  };

  const handleSend = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;

    // Clear input immediately (0ms feel like WhatsApp & Telegram!)
    setText('');
    sendTyping(conversationId, false);

    if (editingMsg) {
      const targetId = editingMsg.id;
      const oldBody = editingMsg.body;
      setEditingMsg(null);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === targetId ? { ...m, body: trimmed, editedAt: new Date().toISOString() } : m
        )
      );
      try {
        await apiRequest('PATCH', `/api/messages/${targetId}`, { body: trimmed });
      } catch (err) {
        setMessages((prev) =>
          prev.map((m) => (m.id === targetId ? { ...m, body: oldBody } : m))
        );
        Alert.alert('Edit failed', err instanceof Error ? err.message : 'Unable to edit message.');
      }
      return;
    }

    const clientMessageId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const activeReply = replyTo;
    setReplyTo(null);

    const optimistic: ChatMessage = {
      id: clientMessageId,
      conversationId,
      senderId: user?.id || 'me',
      senderName: user?.displayName || 'You',
      recipientId: peerId,
      clientMessageId,
      messageType: 'text',
      body: trimmed,
      deleted: false,
      replyToMessageId: activeReply?.id ?? null,
      replyPreview: activeReply
        ? { body: activeReply.body, senderName: activeReply.senderName }
        : null,
      forwardedFromMessageId: null,
      editedAt: null,
      createdAt: new Date().toISOString(),
      attachments: [],
      reactions: [],
      status: 'sent',
    };

    // Show message bubble IMMEDIATELY without waiting for network/database!
    setMessages((prev) => [...prev, optimistic]);
    requestAnimationFrame(() => listRef.current?.scrollToEnd({ animated: true }));

    try {
      const res = await apiRequest<{ message: ChatMessage }>(
        'POST',
        `/api/messages/conversation/${conversationId}`,
        {
          clientMessageId,
          messageType: 'text',
          body: trimmed,
          replyToMessageId: activeReply?.id ?? null,
        }
      );
      setMessages((prev) => {
        const alreadyReal = prev.some((m) => m.id === res.message.id);
        if (alreadyReal) {
          return prev.filter((m) => m.id !== clientMessageId);
        }
        return prev.map((m) =>
          m.id === clientMessageId || m.clientMessageId === clientMessageId ? res.message : m
        );
      });
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== clientMessageId));
      setText(trimmed);
      Alert.alert('Send failed', err instanceof Error ? err.message : 'Unable to send message.');
    }
  };

  const uploadAndSendMedia = async (params: {
    uri: string;
    fileName: string;
    mimeType: string;
    fileSizeBytes: number;
    messageType: 'image' | 'video' | 'document' | 'voice';
    durationMs?: number;
  }) => {
    setSending(true);
    try {
      const signed = await apiRequest<{ uploadUrl: string; objectKey: string }>(
        'POST',
        '/api/media/upload-url',
        {
          conversationId,
          fileName: params.fileName,
          contentType: params.mimeType,
          fileSizeBytes: Math.max(1, params.fileSizeBytes),
        }
      );

      await uploadFileToPresignedUrl(signed.uploadUrl, params.uri, params.mimeType);

      const res = await apiRequest<{ message: ChatMessage }>(
        'POST',
        `/api/messages/conversation/${conversationId}`,
        {
          messageType: params.messageType,
          body: '',
          attachment: {
            objectKey: signed.objectKey,
            fileName: params.fileName,
            mimeType: params.mimeType,
            fileSizeBytes: Math.max(1, params.fileSizeBytes),
            durationMs: params.durationMs,
          },
        }
      );
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
    } catch (err) {
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Could not share file.');
    } finally {
      setSending(false);
    }
  };

  const pickImage = async () => {
    setPickerActive(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Allow photo library access to share images.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: false,
        quality: 0.85,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const isVideo = asset.type === 'video';

      if (!isVideo) {
        // Resize to 960px JPEG & send directly via server (fixes "Network request failed" on Android!)
        setSending(true);
        try {
          const compressed = await ImageManipulator.manipulateAsync(
            asset.uri,
            [{ resize: { width: 960 } }],
            {
              compress: 0.72,
              format: ImageManipulator.SaveFormat.JPEG,
              base64: true,
            }
          );
          if (!compressed.base64) {
            throw new Error('Could not process selected photo.');
          }
          const res = await apiRequest<{ message: ChatMessage }>(
            'POST',
            `/api/messages/conversation/${conversationId}/photo`,
            {
              base64: compressed.base64,
              contentType: 'image/jpeg',
              fileName: (asset.fileName || 'photo.jpg').replace(/\.[^.]+$/, '') + '.jpg',
            }
          );
          setMessages((prev) =>
            prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
          );
        } catch (err) {
          Alert.alert('Upload failed', err instanceof Error ? err.message : 'Could not send photo.');
        } finally {
          setSending(false);
        }
        return;
      }

      await uploadAndSendMedia({
        uri: asset.uri,
        fileName: asset.fileName || 'video.mp4',
        mimeType: asset.mimeType || 'video/mp4',
        fileSizeBytes: asset.fileSize || 100000,
        messageType: 'video',
      });
    } finally {
      setPickerActive(false);
    }
  };

  const pickDocument = async () => {
    setPickerActive(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (res.canceled || !res.assets[0]) return;
      const doc = res.assets[0];
      await uploadAndSendMedia({
        uri: doc.uri,
        fileName: doc.name,
        mimeType: doc.mimeType || 'application/pdf',
        fileSizeBytes: doc.size || 50000,
        messageType: 'document',
      });
    } finally {
      setPickerActive(false);
    }
  };

  const toggleRecording = async () => {
    try {
      if (recording) {
        await recording.stopAndUnloadAsync();
        const uri = recording.getURI();
        const status = await recording.getStatusAsync();
        setRecording(null);
        if (uri) {
          await uploadAndSendMedia({
            uri,
            fileName: `voice-${Date.now()}.m4a`,
            mimeType: 'audio/m4a',
            fileSizeBytes: 50000,
            messageType: 'voice',
            durationMs: 'durationMillis' in status ? status.durationMillis : undefined,
          });
        }
      } else {
        const perm = await Audio.requestPermissionsAsync();
        if (!perm.granted) return Alert.alert('Permission needed', 'Allow microphone access to record voice messages.');
        await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
        const { recording: rec } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
        setRecording(rec);
      }
    } catch (err) {
      setRecording(null);
      Alert.alert('Voice error', err instanceof Error ? err.message : 'Recording failed.');
    }
  };

  const playAudio = async (id: string, url: string) => {
    try {
      if (soundRef.current) {
        await soundRef.current.unloadAsync();
        soundRef.current = null;
      }
      if (playingId === id) {
        setPlayingId(null);
        return;
      }
      const { sound } = await Audio.Sound.createAsync({ uri: url }, { shouldPlay: true });
      soundRef.current = sound;
      setPlayingId(id);
      sound.setOnPlaybackStatusUpdate((st) => {
        if (st.isLoaded && st.didJustFinish) setPlayingId(null);
      });
    } catch {
      setPlayingId(null);
    }
  };

  const handleReact = async (messageId: string, emoji: string) => {
    setSelectedMsg(null);
    try {
      await apiRequest('POST', `/api/messages/${messageId}/reactions`, { emoji });
      await loadMessages();
    } catch {
      // ignore
    }
  };

  const handleDeleteForEveryone = async (messageId: string) => {
    setSelectedMsg(null);
    try {
      await apiRequest('DELETE', `/api/messages/${messageId}`);
      setMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, deleted: true, body: '', attachments: [] } : m))
      );
    } catch (err) {
      Alert.alert('Delete failed', err instanceof Error ? err.message : 'Unable to delete.');
    }
  };

  const handleDeleteForMe = async (messageId: string) => {
    setSelectedMsg(null);
    try {
      await apiRequest('POST', `/api/messages/${messageId}/delete-for-me`, {});
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    } catch (err) {
      Alert.alert('Delete failed', err instanceof Error ? err.message : 'Unable to delete message.');
    }
  };

  if (!chatUnlocked) {
    return (
      <View style={[styles.container, styles.center, { backgroundColor: colors.background, padding: 28, gap: 14 }]}>
        <View style={{ width: 76, height: 76, borderRadius: 38, backgroundColor: colors.primaryLight, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="lock-closed" size={34} color={colors.primary} />
        </View>
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800' }}>Chat Locked</Text>
        <Text style={{ color: colors.textSecondary, fontSize: 13, textAlign: 'center' }}>
          Enter the unique password for {title || 'this chat'} to view messages.
        </Text>
        <TextInput
          style={{
            width: '100%',
            borderWidth: 1,
            borderColor: chatPinError ? colors.danger : colors.border,
            backgroundColor: colors.surface,
            color: colors.text,
            borderRadius: 12,
            paddingHorizontal: 14,
            paddingVertical: 13,
            fontSize: 16,
            textAlign: 'center',
          }}
          value={chatPinInput}
          onChangeText={(t) => {
            setChatPinInput(t);
            setChatPinError('');
          }}
          placeholder="Enter chat password"
          placeholderTextColor={colors.textMuted}
          secureTextEntry
          autoCapitalize="none"
        />
        {chatPinError ? (
          <Text style={{ color: colors.danger, fontSize: 13, fontWeight: '600' }}>{chatPinError}</Text>
        ) : null}
        <TouchableOpacity
          style={{ width: '100%', backgroundColor: colors.primary, paddingVertical: 14, borderRadius: 12, alignItems: 'center' }}
          onPress={handleUnlockThisChat}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700' }}>Unlock Chat</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const bgColor = wallpaper.type === 'color' ? wallpaper.value : colors.chatWallpaper;

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: bgColor }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={90}
    >
      {wallpaper.type === 'image' && wallpaper.value ? (
        <ImageBackground
          source={{ uri: wallpaper.value }}
          style={StyleSheet.absoluteFillObject}
          resizeMode="cover"
        />
      ) : null}
      {peerTyping ? (
        <View style={[styles.typingBanner, { backgroundColor: colors.primaryLight }]}>
          <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>Typing...</Text>
        </View>
      ) : null}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          ref={listRef}
          data={messages}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 12, paddingBottom: 20 }}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
          renderItem={({ item }) => {
            if (item.messageType === 'system') {
              return (
                <View style={styles.sysWrap}>
                  <Text style={[styles.sysText, { color: colors.textMuted, backgroundColor: colors.surfaceAlt }]}>
                    {item.body}
                  </Text>
                </View>
              );
            }
            const isMine = item.senderId === user?.id;
            const bubbleBg = isMine ? colors.bubbleOutgoing : colors.bubbleIncoming;
            const textColor = isMine ? colors.bubbleOutgoingText : colors.bubbleIncomingText;
            const att = item.attachments[0];
            const isAnimatedEmoji =
              !item.deleted &&
              !att &&
              !item.replyPreview &&
              item.messageType === 'text' &&
              isSingleOrFewEmojiMessage(item.body);

            return (
              <TouchableOpacity
                activeOpacity={0.85}
                onLongPress={() => !item.deleted && setSelectedMsg(item)}
                style={[styles.msgRow, isMine ? { justifyContent: 'flex-end' } : { justifyContent: 'flex-start' }]}
              >
                <View
                  style={[
                    styles.bubble,
                    isAnimatedEmoji
                      ? { backgroundColor: 'transparent', elevation: 0, shadowOpacity: 0, paddingHorizontal: 4, paddingVertical: 2 }
                      : { backgroundColor: bubbleBg },
                  ]}
                >
                  {!isMine && type === 'group' ? (
                    <Text style={{ color: colors.accent, fontSize: 12, fontWeight: '700', marginBottom: 2 }}>
                      {item.senderName}
                    </Text>
                  ) : null}

                  {item.replyPreview ? (
                    <View style={[styles.replyBox, { borderLeftColor: isMine ? '#FFFFFF' : colors.primary }]}>
                      <Text style={{ color: textColor, fontSize: 11, fontWeight: '700', opacity: 0.9 }}>
                        {item.replyPreview.senderName}
                      </Text>
                      <Text style={{ color: textColor, fontSize: 12, opacity: 0.75 }} numberOfLines={1}>
                        {item.replyPreview.body}
                      </Text>
                    </View>
                  ) : null}

                  {item.deleted ? (
                    <Text style={{ color: textColor, fontStyle: 'italic', opacity: 0.7 }}>
                      This message was deleted
                    </Text>
                  ) : isAnimatedEmoji ? (
                    <AnimatedEmojiBubble text={item.body} />
                  ) : (
                    <>
                      {att && item.messageType === 'image' && att.url ? (
                        <Image source={{ uri: att.url }} style={styles.msgImage} resizeMode="cover" />
                      ) : null}
                      {att && item.messageType === 'voice' && att.url ? (
                        <TouchableOpacity style={styles.mediaBtn} onPress={() => playAudio(item.id, att.url!)}>
                          <Ionicons
                            name={playingId === item.id ? 'pause-circle' : 'play-circle'}
                            size={30}
                            color={textColor}
                          />
                          <Text style={{ color: textColor, fontSize: 13 }}>
                            {playingId === item.id ? 'Playing voice note...' : 'Voice message'}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {att && (item.messageType === 'document' || item.messageType === 'video') && att.url ? (
                        <TouchableOpacity style={styles.mediaBtn} onPress={() => Linking.openURL(att.url!)}>
                          <Ionicons
                            name={item.messageType === 'video' ? 'videocam' : 'document-text'}
                            size={24}
                            color={textColor}
                          />
                          <Text style={{ color: textColor, fontSize: 13, flexShrink: 1 }} numberOfLines={1}>
                            {att.fileName}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {item.body ? (
                        <Text
                          style={[
                            styles.msgText,
                            {
                              color: textColor,
                              fontSize: typo.fontSize,
                              lineHeight: Math.round(typo.fontSize * 1.38),
                              fontFamily: resolveFontFamily(typo.fontStyle),
                            },
                          ]}
                        >
                          {item.body}
                        </Text>
                      ) : null}
                    </>
                  )}

                  <View style={styles.metaRow}>
                    {item.editedAt && !item.deleted ? (
                      <Text style={{ color: textColor, fontSize: 10, opacity: 0.65, marginRight: 4 }}>edited</Text>
                    ) : null}
                    <Text style={{ color: textColor, fontSize: 10, opacity: 0.7 }}>
                      {new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                    {isMine ? (
                      <Ionicons
                        name={item.status === 'sent' ? 'checkmark' : 'checkmark-done'}
                        size={15}
                        color={item.status === 'read' ? colors.tickRead : textColor}
                        style={{ marginLeft: 4 }}
                      />
                    ) : null}
                  </View>

                  {item.reactions.length > 0 ? (
                    <View style={[styles.reactionsRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                      {item.reactions.map((rx) => (
                        <Text key={rx.emoji} style={{ fontSize: 12, color: colors.text }}>
                          {rx.emoji} {rx.count > 1 ? rx.count : ''}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          }}
        />
      )}

      {(replyTo || editingMsg) ? (
        <View style={[styles.composeBanner, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
              {editingMsg ? 'Editing message' : `Replying to ${replyTo?.senderName}`}
            </Text>
            <Text style={{ color: colors.textSecondary, fontSize: 13 }} numberOfLines={1}>
              {editingMsg ? editingMsg.body : replyTo?.body}
            </Text>
          </View>
          <TouchableOpacity
            onPress={() => {
              setReplyTo(null);
              setEditingMsg(null);
              setText('');
            }}
          >
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}

      <View style={styles.inputBar}>
        <View style={[styles.inputPill, { backgroundColor: colors.surface }]}>
          <TouchableOpacity onPress={pickImage} style={styles.pillIcon} disabled={sending}>
            <Ionicons name="image-outline" size={22} color={colors.textSecondary} />
          </TouchableOpacity>
          <TextInput
            style={[styles.input, { color: colors.text }]}
            value={text}
            onChangeText={handleTextChange}
            placeholder="Message"
            placeholderTextColor={colors.textMuted}
            multiline
          />
          <TouchableOpacity onPress={pickDocument} style={styles.pillIcon} disabled={sending}>
            <Ionicons name="attach-outline" size={23} color={colors.textSecondary} />
          </TouchableOpacity>
        </View>
        {text.trim().length > 0 ? (
          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: colors.primary }]}
            onPress={handleSend}
            disabled={sending}
          >
            <Ionicons name="send" size={19} color="#FFFFFF" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: recording ? colors.danger : colors.primary }]}
            onPress={toggleRecording}
            disabled={sending}
          >
            <Ionicons name={recording ? 'stop' : 'mic'} size={22} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      </View>

      <Modal visible={Boolean(selectedMsg)} transparent animationType="fade" onRequestClose={() => setSelectedMsg(null)}>
        <TouchableOpacity style={styles.modalBackdrop} activeOpacity={1} onPress={() => setSelectedMsg(null)}>
          <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
            <View style={styles.emojiBar}>
              {QUICK_EMOJIS.map((em) => (
                <TouchableOpacity key={em} onPress={() => selectedMsg && handleReact(selectedMsg.id, em)}>
                  <Text style={{ fontSize: 26 }}>{em}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                if (selectedMsg) setReplyTo(selectedMsg);
                setSelectedMsg(null);
              }}
            >
              <Ionicons name="arrow-undo-outline" size={20} color={colors.text} />
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Reply</Text>
            </TouchableOpacity>
            {selectedMsg?.senderId === user?.id && selectedMsg?.messageType === 'text' ? (
              <TouchableOpacity
                style={styles.sheetItem}
                onPress={() => {
                  setEditingMsg(selectedMsg);
                  setText(selectedMsg.body);
                  setSelectedMsg(null);
                }}
              >
                <Ionicons name="create-outline" size={20} color={colors.text} />
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Edit</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.sheetItem} onPress={() => selectedMsg && handleDeleteForMe(selectedMsg.id)}>
              <Ionicons name="trash-outline" size={20} color={colors.danger} />
              <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '600' }}>Delete for me</Text>
            </TouchableOpacity>
            {selectedMsg?.senderId === user?.id ? (
              <TouchableOpacity
                style={styles.sheetItem}
                onPress={() => selectedMsg && handleDeleteForEveryone(selectedMsg.id)}
              >
                <Ionicons name="trash" size={20} color={colors.danger} />
                <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '700' }}>Delete for everyone</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  typingBanner: { paddingVertical: 4, paddingHorizontal: 14 },
  sysWrap: { alignItems: 'center', marginVertical: 8 },
  sysText: { fontSize: 12, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 10 },
  msgRow: { flexDirection: 'row', marginVertical: 4 },
  bubble: {
    maxWidth: '80%',
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  replyBox: { borderLeftWidth: 3, paddingLeft: 8, marginBottom: 6 },
  msgImage: { width: 220, height: 180, borderRadius: 10, marginBottom: 6 },
  mediaBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, marginBottom: 4 },
  msgText: { fontSize: 15, lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 4 },
  reactionsRow: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
  },
  composeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 8,
    paddingVertical: 8,
    gap: 8,
  },
  inputPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderRadius: 24,
    paddingHorizontal: 6,
    paddingVertical: 2,
    elevation: 1,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 2,
    shadowOffset: { width: 0, height: 1 },
  },
  pillIcon: { padding: 9 },
  iconBtn: { padding: 8, marginBottom: 2 },
  input: {
    flex: 1,
    paddingHorizontal: 6,
    paddingVertical: 10,
    maxHeight: 110,
    fontSize: 15,
  },
  sendBtn: { width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', elevation: 2 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 18, gap: 12 },
  emojiBar: { flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 10 },
  sheetItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
});
