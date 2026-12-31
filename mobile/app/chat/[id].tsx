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
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import { useSocket } from '../../src/contexts/SocketContext';
import { useAppLock } from '../../src/contexts/AppLockContext';
import { apiRequest, uploadFileToPresignedUrl } from '../../src/lib/api';
import { ChatWallpaper, getChatWallpaper } from '../../src/lib/wallpaper';
import { playSendSound } from '../../src/lib/sounds';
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
import { AttachmentAction, AttachmentSheet } from '../../src/components/AttachmentSheet';
import { Avatar } from '../../src/components/Avatar';
import { ChatMessage, ContactItem } from '../../src/types';

const QUICK_EMOJIS = ['❤️', '👍', '😂', '😮', '😢', '🙏', '🔥', '👏', '🥰', '🎉', '💯', '🤩'];

const CHAT_THEMES: Array<{ key: string; label: string; outBg: string; outText: string }> = [
  { key: 'default', label: 'Default', outBg: '', outText: '' },
  { key: 'ocean', label: 'Ocean', outBg: '#0284C7', outText: '#FFFFFF' },
  { key: 'violet', label: 'Violet', outBg: '#7C3AED', outText: '#FFFFFF' },
  { key: 'sunset', label: 'Sunset', outBg: '#EA580C', outText: '#FFFFFF' },
  { key: 'rose', label: 'Rose', outBg: '#E11D48', outText: '#FFFFFF' },
  { key: 'midnight', label: 'Midnight', outBg: '#1E293B', outText: '#FFFFFF' },
];

export default function ChatRoomScreen() {
  const { id: conversationId, title, type } = useLocalSearchParams<{
    id: string;
    title?: string;
    type?: string;
  }>();
  const navigation = useNavigation();
  const { user } = useAuth();
  const { colors } = useTheme();
  const { subscribe, sendTyping, setActiveConversationId } = useSocket();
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
      setActiveConversationId(conversationId);
      getChatWallpaper(conversationId).then(setWallpaper);
      getChatTypography().then(setTypo);
      return () => {
        setActiveConversationId(null);
      };
    }, [conversationId, setActiveConversationId])
  );
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [selectedMsg, setSelectedMsg] = useState<ChatMessage | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [attachSheetOpen, setAttachSheetOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [locationInput, setLocationInput] = useState('');
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [contactQuery, setContactQuery] = useState('');
  const [contactsList, setContactsList] = useState<ContactItem[]>([]);
  const [manualContactName, setManualContactName] = useState('');
  const [manualContactInfo, setManualContactInfo] = useState('');
  const [viewerImageUrl, setViewerImageUrl] = useState<string | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [loadedImages, setLoadedImages] = useState<Record<string, boolean>>({});
  const [imageRetryKeys, setImageRetryKeys] = useState<Record<string, number>>({});
  const [pinnedMessage, setPinnedMessage] = useState<{ id: string; body: string; messageType: string } | null>(null);
  const [disappearingSeconds, setDisappearingSeconds] = useState<number | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMatches, setSearchMatches] = useState<string[]>([]);
  const [chatThemeKey, setChatThemeKey] = useState('default');
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [sendOptionsOpen, setSendOptionsOpen] = useState(false);
  const lastTapRef = useRef<{ id: string; time: number }>({ id: '', time: 0 });
  const selectionMode = selectedIds.length > 0;
  const activeChatTheme = CHAT_THEMES.find((t) => t.key === chatThemeKey) ?? CHAT_THEMES[0];

  useEffect(() => {
    AsyncStorage.getItem(`mitrachat_chat_theme_${conversationId}`)
      .then((val) => {
        if (val) setChatThemeKey(val);
      })
      .catch(() => {});
  }, [conversationId]);
  const selectedMessages = messages.filter((m) => selectedIds.includes(m.id));
  const allSelectedAreMine =
    selectedMessages.length > 0 && selectedMessages.every((m) => m.senderId === user?.id);
  const hasAnyUndeletedSelected = selectedMessages.some((m) => !m.deleted);
  const [peerTyping, setPeerTyping] = useState(false);
  const [peerId, setPeerId] = useState<string | null>(null);
  const [peerOnline, setPeerOnline] = useState(false);
  const [peerLastSeen, setPeerLastSeen] = useState<string | null>(null);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const soundRef = useRef<Audio.Sound | null>(null);
  const listRef = useRef<FlatList<ChatMessage>>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const initialScrolledRef = useRef(false);
  const prevMsgCountRef = useRef(0);
  const hasCachedMsgsRef = useRef(false);
  const msgCacheKey = `mitrachat_cached_msgs_${conversationId}`;

  // Load cached messages IMMEDIATELY (0ms) so old chats never vanish while connecting / offline!
  useEffect(() => {
    hasCachedMsgsRef.current = false;
    AsyncStorage.getItem(msgCacheKey)
      .then((raw) => {
        if (!raw) return;
        const parsed = JSON.parse(raw) as ChatMessage[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          hasCachedMsgsRef.current = true;
          setMessages((prev) => (prev.length === 0 ? parsed : prev));
          setLoading(false);
        }
      })
      .catch(() => {});
  }, [msgCacheKey]);

  // Persist latest 80 real messages to AsyncStorage so chats always stay available offline
  useEffect(() => {
    if (messages.length === 0) return;
    const realMsgs = messages.filter((m) => !m.id.startsWith('local-')).slice(-80);
    if (realMsgs.length > 0) {
      AsyncStorage.setItem(msgCacheKey, JSON.stringify(realMsgs)).catch(() => {});
    }
  }, [messages, msgCacheKey]);

  const loadConversationMeta = useCallback(async () => {
    try {
      const res = await apiRequest<{
        conversation?: {
          pinned_message_id?: string | null;
          pinned_message_body?: string | null;
          pinned_message_type?: string | null;
          disappearing_seconds?: number | null;
        };
        members: Array<{ id: string; displayName: string; isOnline?: boolean; lastSeenAt?: string | null }>;
      }>('GET', `/api/conversations/${conversationId}`);
      if (res.conversation?.pinned_message_id) {
        setPinnedMessage({
          id: res.conversation.pinned_message_id,
          body: res.conversation.pinned_message_body || 'Pinned message',
          messageType: res.conversation.pinned_message_type || 'text',
        });
      } else {
        setPinnedMessage(null);
      }
      setDisappearingSeconds(res.conversation?.disappearing_seconds ?? null);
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
      // Keep showing cached old messages silently when offline / server waking up
      if (!hasCachedMsgsRef.current) {
        Alert.alert('Offline', err instanceof Error ? err.message : 'Unable to load messages.');
      }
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
    if (selectionMode) {
      navigation.setOptions({
        headerLeft: () => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginRight: 8 }}>
            <TouchableOpacity onPress={() => setSelectedIds([])} hitSlop={8}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700' }}>
              {selectedIds.length} selected
            </Text>
          </View>
        ),
        headerTitle: () => null,
        headerRight: () => (
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <TouchableOpacity onPress={() => setBulkDeleteModalOpen(true)} hitSlop={8}>
              <Ionicons name="trash-outline" size={23} color={colors.danger} />
            </TouchableOpacity>
          </View>
        ),
      });
      return;
    }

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
      headerLeft: undefined,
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
          <TouchableOpacity onPress={() => setSearchOpen((o) => !o)} hitSlop={6}>
            <Ionicons name="search-outline" size={21} color={searchOpen ? colors.primary : colors.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setThemeModalOpen(true)} hitSlop={6}>
            <Ionicons name="color-palette-outline" size={21} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => router.push({ pathname: '/chat/info/[id]', params: { id: conversationId } })}>
            <Ionicons name="information-circle-outline" size={23} color={colors.text} />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [
    navigation,
    title,
    type,
    peerId,
    peerOnline,
    peerLastSeen,
    peerTyping,
    conversationId,
    colors,
    selectionMode,
    selectedIds.length,
  ]);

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
      } else if (ev.type === 'message:unsent') {
        const ids = new Set<string>(
          Array.isArray(ev.messageIds) ? ev.messageIds : ev.messageId ? [ev.messageId] : []
        );
        setMessages((prev) => prev.filter((m) => !ids.has(m.id)));
        setSelectedIds((prev) => prev.filter((id) => !ids.has(id)));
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
        if (ev.messageId && ev.emoji) {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== ev.messageId) return m;
              const isMe = ev.userId === user?.id;
              const nextReactions = [...(m.reactions ?? [])];
              const idx = nextReactions.findIndex((r) => r.emoji === ev.emoji);
              if (ev.action === 'removed') {
                if (idx >= 0) {
                  const updatedCount = Math.max(0, nextReactions[idx].count - 1);
                  if (updatedCount === 0) {
                    nextReactions.splice(idx, 1);
                  } else {
                    nextReactions[idx] = {
                      ...nextReactions[idx],
                      count: updatedCount,
                      reactedByMe: isMe ? false : nextReactions[idx].reactedByMe,
                    };
                  }
                }
              } else {
                if (idx >= 0) {
                  nextReactions[idx] = {
                    ...nextReactions[idx],
                    count: nextReactions[idx].count + 1,
                    reactedByMe: isMe ? true : nextReactions[idx].reactedByMe,
                  };
                } else {
                  nextReactions.push({ emoji: ev.emoji, count: 1, reactedByMe: isMe });
                }
              }
              return { ...m, reactions: nextReactions };
            })
          );
        }
      } else if (ev.type === 'conversation:pinned') {
        setPinnedMessage(ev.pinnedMessage ?? null);
      } else if (ev.type === 'conversation:disappearing') {
        setDisappearingSeconds(ev.disappearingSeconds ?? null);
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

  const handleSend = async (options?: { silent?: boolean; scheduledFor?: string | null }) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const isSilent = Boolean(options?.silent);
    const scheduledFor = options?.scheduledFor ?? null;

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
      silent: isSilent,
      scheduledFor,
    };

    // Show message bubble IMMEDIATELY without waiting for network/database!
    setMessages((prev) => [...prev, optimistic]);
    playSendSound();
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
          silent: isSilent,
          scheduledFor,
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
    messageType: 'image' | 'video' | 'document' | 'voice' | 'audio';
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
        allowsMultipleSelection: true,
        selectionLimit: 10,
        quality: 0.85,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) return;

      setSending(true);
      let failedCount = 0;
      let lastError = '';
      try {
        for (const asset of result.assets) {
          const isVideo = asset.type === 'video';
          try {
            if (!isVideo) {
              // Resize to 960px JPEG & send directly via server (fixes "Network request failed" on Android!)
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
            } else {
              await uploadAndSendMedia({
                uri: asset.uri,
                fileName: asset.fileName || 'video.mp4',
                mimeType: asset.mimeType || 'video/mp4',
                fileSizeBytes: asset.fileSize || 100000,
                messageType: 'video',
              });
            }
          } catch (err) {
            failedCount += 1;
            lastError = err instanceof Error ? err.message : 'Could not send file.';
          }
        }
        if (failedCount > 0) {
          Alert.alert(
            'Upload issue',
            failedCount === result.assets.length
              ? lastError || 'Could not send selected media.'
              : `${failedCount} of ${result.assets.length} item(s) failed to send.`
          );
        }
      } finally {
        setSending(false);
      }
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

  const pickAudioFile = async () => {
    setPickerActive(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets[0]) return;
      const audio = res.assets[0];
      await uploadAndSendMedia({
        uri: audio.uri,
        fileName: audio.name || 'audio.mp3',
        mimeType: audio.mimeType || 'audio/mpeg',
        fileSizeBytes: audio.size || 50000,
        messageType: 'audio',
      });
    } finally {
      setPickerActive(false);
    }
  };

  const takePhoto = async () => {
    setPickerActive(true);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Allow camera access to take photos.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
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
        if (!compressed.base64) throw new Error('Could not process captured photo.');
        const res = await apiRequest<{ message: ChatMessage }>(
          'POST',
          `/api/messages/conversation/${conversationId}/photo`,
          {
            base64: compressed.base64,
            contentType: 'image/jpeg',
            fileName: `camera-${Date.now()}.jpg`,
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
    } finally {
      setPickerActive(false);
    }
  };

  const sendStructuredText = async (body: string) => {
    const clientMessageId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimistic: ChatMessage = {
      id: clientMessageId,
      conversationId,
      senderId: user?.id || 'me',
      senderName: user?.displayName || 'You',
      recipientId: peerId,
      clientMessageId,
      messageType: 'text',
      body,
      deleted: false,
      replyToMessageId: null,
      replyPreview: null,
      forwardedFromMessageId: null,
      editedAt: null,
      createdAt: new Date().toISOString(),
      attachments: [],
      reactions: [],
      status: 'sent',
    };
    setMessages((prev) => [...prev, optimistic]);
    try {
      const res = await apiRequest<{ message: ChatMessage }>(
        'POST',
        `/api/messages/conversation/${conversationId}`,
        { clientMessageId, messageType: 'text', body }
      );
      setMessages((prev) => {
        const alreadyReal = prev.some((m) => m.id === res.message.id);
        if (alreadyReal) return prev.filter((m) => m.id !== clientMessageId);
        return prev.map((m) =>
          m.id === clientMessageId || m.clientMessageId === clientMessageId ? res.message : m
        );
      });
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== clientMessageId));
      Alert.alert('Send failed', err instanceof Error ? err.message : 'Unable to send message.');
    }
  };

  const loadShareContacts = useCallback(async (q = '') => {
    try {
      const path =
        q.trim().length >= 2
          ? `/api/users/search?q=${encodeURIComponent(q.trim())}`
          : '/api/users/discover';
      const res = await apiRequest<{ users: ContactItem[] }>('GET', path);
      setContactsList(res.users);
    } catch {
      // ignore
    }
  }, []);

  const handleAttachmentAction = (action: AttachmentAction) => {
    if (action === 'document') pickDocument();
    else if (action === 'camera') takePhoto();
    else if (action === 'gallery') pickImage();
    else if (action === 'audio') pickAudioFile();
    else if (action === 'location') {
      setLocationInput('');
      setLocationModalOpen(true);
    } else if (action === 'contact') {
      setContactQuery('');
      setManualContactName('');
      setManualContactInfo('');
      setContactModalOpen(true);
      loadShareContacts('');
    }
  };

  const handleSendLocation = () => {
    const raw = locationInput.trim();
    if (!raw) {
      Alert.alert('Location required', 'Enter a place name, address, or paste a Google Maps link.');
      return;
    }
    const isUrl = /^https?:\/\//i.test(raw);
    const label = isUrl ? 'Shared Location' : raw;
    const url = isUrl
      ? raw
      : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(raw)}`;
    setLocationModalOpen(false);
    setLocationInput('');
    sendStructuredText(`📍 Location\n${label}\n${url}`);
  };

  const handleSendContact = (name: string, info: string) => {
    const cleanName = name.trim();
    const cleanInfo = info.trim();
    if (!cleanName) {
      Alert.alert('Name required', 'Enter a contact name.');
      return;
    }
    setContactModalOpen(false);
    sendStructuredText(`👤 Contact\n${cleanName}${cleanInfo ? `\n${cleanInfo}` : ''}`);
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
    } catch {
      // ignore
    }
  };

  const handleToggleStar = async (msg: ChatMessage) => {
    setSelectedMsg(null);
    try {
      const res = await apiRequest<{ starred: boolean }>('POST', `/api/messages/${msg.id}/star`, {});
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, starred: res.starred } : m)));
    } catch {
      // ignore
    }
  };

  const handlePinMessage = async (messageId: string | null) => {
    setSelectedMsg(null);
    try {
      const res = await apiRequest<{ pinnedMessage: { id: string; body: string; messageType: string } | null }>(
        'POST',
        `/api/conversations/${conversationId}/pin`,
        { messageId }
      );
      setPinnedMessage(res.pinnedMessage);
    } catch {
      Alert.alert('Error', 'Unable to pin message.');
    }
  };

  const handleSetDisappearing = async (seconds: number | null) => {
    setThemeModalOpen(false);
    try {
      await apiRequest('PATCH', `/api/conversations/${conversationId}/disappearing`, { seconds });
      setDisappearingSeconds(seconds);
      Alert.alert(
        'Disappearing Messages',
        seconds === 86400
          ? 'New messages will disappear after 24 hours.'
          : seconds === 604800
          ? 'New messages will disappear after 7 days.'
          : 'Disappearing messages turned OFF.'
      );
    } catch {
      Alert.alert('Error', 'Unable to update timer.');
    }
  };

  const selectChatTheme = (key: string) => {
    setChatThemeKey(key);
    AsyncStorage.setItem(`mitrachat_chat_theme_${conversationId}`, key).catch(() => {});
  };

  const handleInChatSearch = (q: string) => {
    setSearchQuery(q);
    const cleaned = q.trim().toLowerCase();
    if (!cleaned) {
      setSearchMatches([]);
      return;
    }
    const ids = messages
      .filter((m) => !m.deleted && m.body.toLowerCase().includes(cleaned))
      .map((m) => m.id);
    setSearchMatches(ids);
  };

  const handleBubbleTap = (item: ChatMessage) => {
    if (selectionMode) {
      toggleSelectMessage(item.id);
      return;
    }
    if (item.deleted) return;
    const now = Date.now();
    if (lastTapRef.current.id === item.id && now - lastTapRef.current.time < 300) {
      lastTapRef.current = { id: '', time: 0 };
      handleReact(item.id, '❤️');
    } else {
      lastTapRef.current = { id: item.id, time: now };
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

  const toggleSelectMessage = (messageId: string) => {
    setSelectedIds((prev) =>
      prev.includes(messageId) ? prev.filter((id) => id !== messageId) : [...prev, messageId]
    );
  };

  const handleUnsend = async (messageId: string) => {
    setSelectedMsg(null);
    if (messageId.startsWith('local-')) return;
    try {
      await apiRequest('POST', `/api/messages/${messageId}/unsend`, {});
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
      setSelectedIds((prev) => prev.filter((id) => id !== messageId));
    } catch (err) {
      Alert.alert('Unsend failed', err instanceof Error ? err.message : 'Unable to unsend message.');
    }
  };

  const handleBulkDelete = async (scope: 'me' | 'everyone' | 'unsend') => {
    const validIds = selectedIds.filter((id) => !id.startsWith('local-'));
    if (validIds.length === 0) {
      setSelectedIds([]);
      setBulkDeleteModalOpen(false);
      return;
    }
    setBulkDeleting(true);
    try {
      const res = await apiRequest<{ deletedIds: string[]; scope: string }>(
        'POST',
        '/api/messages/bulk-delete',
        { messageIds: validIds, scope }
      );
      const affected = new Set(res.deletedIds ?? validIds);
      if (scope === 'me' || scope === 'unsend') {
        setMessages((prev) => prev.filter((m) => !affected.has(m.id)));
      } else {
        setMessages((prev) =>
          prev.map((m) => (affected.has(m.id) ? { ...m, deleted: true, body: '', attachments: [] } : m))
        );
      }
      setSelectedIds([]);
      setBulkDeleteModalOpen(false);
    } catch (err) {
      Alert.alert('Delete failed', err instanceof Error ? err.message : 'Unable to delete messages.');
    } finally {
      setBulkDeleting(false);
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
      {searchOpen ? (
        <View style={[styles.searchBarRow, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={{ flex: 1, color: colors.text, fontSize: 14.5, paddingVertical: 6 }}
            value={searchQuery}
            onChangeText={handleInChatSearch}
            placeholder="Search messages in this chat..."
            placeholderTextColor={colors.textMuted}
            autoFocus
          />
          {searchQuery.length > 0 ? (
            <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '700' }}>
              {searchMatches.length} found
            </Text>
          ) : null}
          <TouchableOpacity
            onPress={() => {
              setSearchOpen(false);
              setSearchQuery('');
              setSearchMatches([]);
            }}
          >
            <Ionicons name="close" size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}
      {pinnedMessage ? (
        <View style={[styles.pinnedBanner, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <Ionicons name="pin" size={16} color={colors.primary} />
          <Text style={{ flex: 1, color: colors.text, fontSize: 13, fontWeight: '600' }} numberOfLines={1}>
            {pinnedMessage.body || `[${pinnedMessage.messageType}]`}
          </Text>
          <TouchableOpacity onPress={() => handlePinMessage(null)} hitSlop={8}>
            <Ionicons name="close" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      ) : null}
      {disappearingSeconds ? (
        <View style={[styles.typingBanner, { backgroundColor: colors.surfaceAlt, flexDirection: 'row', alignItems: 'center', gap: 6 }]}>
          <Ionicons name="timer-outline" size={14} color={colors.primary} />
          <Text style={{ color: colors.textSecondary, fontSize: 11.5, fontWeight: '600' }}>
            Disappearing messages: {disappearingSeconds === 86400 ? '24 hours' : disappearingSeconds === 604800 ? '7 days' : `${Math.round(disappearingSeconds / 60)}m`}
          </Text>
        </View>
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
          onContentSizeChange={() => {
            if (!initialScrolledRef.current && messages.length > 0) {
              initialScrolledRef.current = true;
              prevMsgCountRef.current = messages.length;
              listRef.current?.scrollToEnd({ animated: false });
            } else if (messages.length > prevMsgCountRef.current) {
              prevMsgCountRef.current = messages.length;
              listRef.current?.scrollToEnd({ animated: true });
            } else {
              prevMsgCountRef.current = messages.length;
            }
          }}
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
            const isSelected = selectedIds.includes(item.id);
            const isSearchHit = searchMatches.includes(item.id);
            const bubbleBg = isMine
              ? activeChatTheme.outBg || colors.bubbleOutgoing
              : colors.bubbleIncoming;
            const textColor = isMine
              ? activeChatTheme.outText || colors.bubbleOutgoingText
              : colors.bubbleIncomingText;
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
                onPress={() => handleBubbleTap(item)}
                onLongPress={() => {
                  if (selectionMode) {
                    toggleSelectMessage(item.id);
                  } else {
                    setSelectedMsg(item);
                  }
                }}
                style={[
                  styles.msgRow,
                  selectionMode ? { alignItems: 'center' } : null,
                  isSelected
                    ? {
                        backgroundColor: colors.primaryLight,
                        borderRadius: 12,
                        paddingHorizontal: 6,
                        paddingVertical: 2,
                      }
                    : isSearchHit
                    ? {
                        backgroundColor: 'rgba(245, 158, 11, 0.22)',
                        borderRadius: 12,
                        paddingHorizontal: 4,
                      }
                    : null,
                  isMine ? { justifyContent: selectionMode ? 'space-between' : 'flex-end' } : { justifyContent: 'flex-start' },
                ]}
              >
                {selectionMode ? (
                  <Ionicons
                    name={isSelected ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={isSelected ? colors.primary : colors.textMuted}
                    style={{ marginRight: 8 }}
                  />
                ) : null}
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
                      {att && (item.messageType === 'image' || att.mimeType?.startsWith('image/')) && att.url ? (
                        failedImages[item.id] ? (
                          <TouchableOpacity
                            style={[styles.msgImage, styles.imgFallback, { borderColor: isMine ? 'rgba(255,255,255,0.35)' : colors.border }]}
                            onPress={() => {
                              setFailedImages((prev) => ({ ...prev, [item.id]: false }));
                              setLoadedImages((prev) => ({ ...prev, [item.id]: false }));
                              setImageRetryKeys((prev) => ({ ...prev, [item.id]: (prev[item.id] ?? 0) + 1 }));
                              loadMessages();
                            }}
                          >
                            <Ionicons name="refresh-circle-outline" size={32} color={textColor} />
                            <Text style={{ color: textColor, fontSize: 12, marginTop: 4, fontWeight: '600' }}>
                              Tap to reload photo
                            </Text>
                          </TouchableOpacity>
                        ) : (
                          <TouchableOpacity
                            activeOpacity={0.9}
                            onPress={() => {
                              if (selectionMode) {
                                toggleSelectMessage(item.id);
                              } else {
                                setViewerImageUrl(att.url!);
                              }
                            }}
                            onLongPress={() => {
                              if (selectionMode) {
                                toggleSelectMessage(item.id);
                              } else {
                                setSelectedMsg(item);
                              }
                            }}
                            style={{ position: 'relative' }}
                          >
                            <Image
                              key={`${item.id}-${imageRetryKeys[item.id] ?? 0}`}
                              source={{ uri: att.url }}
                              style={[styles.msgImage, { backgroundColor: 'rgba(0,0,0,0.08)' }]}
                              resizeMode="cover"
                              onLoadEnd={() => setLoadedImages((prev) => ({ ...prev, [item.id]: true }))}
                              onError={() => setFailedImages((prev) => ({ ...prev, [item.id]: true }))}
                            />
                            {!loadedImages[item.id] ? (
                              <View style={[styles.msgImage, styles.imgSpinnerOverlay]}>
                                <ActivityIndicator size="small" color={isMine ? colors.primary : colors.primary} />
                              </View>
                            ) : null}
                          </TouchableOpacity>
                        )
                      ) : null}
                      {att && (item.messageType === 'voice' || item.messageType === 'audio') && att.url ? (
                        <TouchableOpacity style={styles.mediaBtn} onPress={() => playAudio(item.id, att.url!)}>
                          <Ionicons
                            name={playingId === item.id ? 'pause-circle' : 'play-circle'}
                            size={30}
                            color={textColor}
                          />
                          <Text style={{ color: textColor, fontSize: 13, flexShrink: 1 }} numberOfLines={1}>
                            {playingId === item.id
                              ? 'Playing...'
                              : item.messageType === 'audio'
                              ? att.fileName
                              : 'Voice message'}
                          </Text>
                        </TouchableOpacity>
                      ) : null}
                      {att && (item.messageType === 'document' || item.messageType === 'video') && !att.mimeType?.startsWith('image/') && att.url ? (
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
                      {item.body && item.body.startsWith('📍 Location\n') ? (() => {
                        const parts = item.body.split('\n');
                        const locLabel = parts[1] || 'Shared Location';
                        const locUrl = parts[2] || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(locLabel)}`;
                        return (
                          <TouchableOpacity
                            style={[styles.cardBubble, { borderColor: isMine ? 'rgba(255,255,255,0.28)' : colors.border }]}
                            onPress={() => Linking.openURL(locUrl)}
                          >
                            <View style={[styles.cardIconCircle, { backgroundColor: '#1FA855' }]}>
                              <Ionicons name="location" size={22} color="#FFFFFF" />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={{ color: textColor, fontSize: 14, fontWeight: '700' }} numberOfLines={2}>
                                {locLabel}
                              </Text>
                              <Text style={{ color: textColor, fontSize: 11.5, opacity: 0.78, marginTop: 2 }}>
                                Tap to open in Google Maps
                              </Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })() : item.body && item.body.startsWith('👤 Contact\n') ? (() => {
                        const parts = item.body.split('\n');
                        const cName = parts[1] || 'Contact';
                        const cInfo = parts[2] || '';
                        return (
                          <View style={[styles.cardBubble, { borderColor: isMine ? 'rgba(255,255,255,0.28)' : colors.border }]}>
                            <View style={[styles.cardIconCircle, { backgroundColor: '#00A5F4' }]}>
                              <Ionicons name="person" size={20} color="#FFFFFF" />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={{ color: textColor, fontSize: 14.5, fontWeight: '700' }} numberOfLines={1}>
                                {cName}
                              </Text>
                              {cInfo ? (
                                <Text style={{ color: textColor, fontSize: 12, opacity: 0.8, marginTop: 1 }} numberOfLines={1}>
                                  {cInfo}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                        );
                      })() : item.body ? (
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
                    {item.starred && !item.deleted ? (
                      <Ionicons name="star" size={11} color="#F59E0B" style={{ marginRight: 4 }} />
                    ) : null}
                    {item.silent && !item.deleted ? (
                      <Ionicons name="notifications-off" size={11} color={textColor} style={{ marginRight: 4, opacity: 0.7 }} />
                    ) : null}
                    {item.scheduledFor && new Date(item.scheduledFor).getTime() > Date.now() ? (
                      <Ionicons name="time-outline" size={11} color={textColor} style={{ marginRight: 4, opacity: 0.8 }} />
                    ) : null}
                    {item.editedAt && !item.deleted ? (
                      <Text style={{ color: textColor, fontSize: 10, opacity: 0.65, marginRight: 4 }}>edited</Text>
                    ) : null}
                    <Text style={{ color: textColor, fontSize: 10, opacity: 0.7, paddingRight: 3 }}>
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
          <TextInput
            style={[styles.input, { color: colors.text, paddingLeft: 12 }]}
            value={text}
            onChangeText={handleTextChange}
            placeholder="Message"
            placeholderTextColor={colors.textMuted}
            multiline
          />
          <TouchableOpacity
            onPress={() => setAttachSheetOpen(true)}
            style={styles.pillIcon}
            disabled={sending}
          >
            <Ionicons name="attach-outline" size={23} color={colors.textSecondary} />
          </TouchableOpacity>
          {text.trim().length === 0 ? (
            <TouchableOpacity onPress={takePhoto} style={styles.pillIcon} disabled={sending}>
              <Ionicons name="camera-outline" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          ) : null}
        </View>
        {text.trim().length > 0 ? (
          <TouchableOpacity
            style={[styles.sendBtn, { backgroundColor: colors.primary }]}
            onPress={() => handleSend()}
            onLongPress={() => setSendOptionsOpen(true)}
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
            {selectedMsg && !selectedMsg.deleted ? (
              <>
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
                <TouchableOpacity
                  style={styles.sheetItem}
                  onPress={() => selectedMsg && handleToggleStar(selectedMsg)}
                >
                  <Ionicons
                    name={selectedMsg.starred ? 'star' : 'star-outline'}
                    size={20}
                    color={selectedMsg.starred ? '#F59E0B' : colors.text}
                  />
                  <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>
                    {selectedMsg.starred ? 'Unstar' : 'Star message'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.sheetItem}
                  onPress={() =>
                    selectedMsg &&
                    handlePinMessage(pinnedMessage?.id === selectedMsg.id ? null : selectedMsg.id)
                  }
                >
                  <Ionicons name="pin-outline" size={20} color={colors.primary} />
                  <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>
                    {pinnedMessage?.id === selectedMsg.id ? 'Unpin message' : 'Pin message'}
                  </Text>
                </TouchableOpacity>
                {selectedMsg.senderId === user?.id && selectedMsg.messageType === 'text' ? (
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
              </>
            ) : null}
            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                if (selectedMsg) {
                  setSelectedIds([selectedMsg.id]);
                }
                setSelectedMsg(null);
              }}
            >
              <Ionicons name="checkmark-circle-outline" size={20} color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Select multiple</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetItem} onPress={() => selectedMsg && handleDeleteForMe(selectedMsg.id)}>
              <Ionicons name="trash-outline" size={20} color={colors.danger} />
              <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '600' }}>Delete for me</Text>
            </TouchableOpacity>
            {selectedMsg?.senderId === user?.id && !selectedMsg?.deleted ? (
              <TouchableOpacity
                style={styles.sheetItem}
                onPress={() => selectedMsg && handleDeleteForEveryone(selectedMsg.id)}
              >
                <Ionicons name="trash" size={20} color={colors.danger} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '700' }}>Delete for everyone</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>
                    Shows &quot;This message was deleted&quot; on both sides
                  </Text>
                </View>
              </TouchableOpacity>
            ) : null}
            {selectedMsg?.senderId === user?.id ? (
              <TouchableOpacity
                style={styles.sheetItem}
                onPress={() => selectedMsg && handleUnsend(selectedMsg.id)}
              >
                <Ionicons name="remove-circle-outline" size={20} color={colors.danger} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '700' }}>Unsend</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>
                    Removes from both sides — no &quot;deleted&quot; shown
                  </Text>
                </View>
              </TouchableOpacity>
            ) : null}
          </View>
        </TouchableOpacity>
      </Modal>

      <Modal
        visible={bulkDeleteModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => !bulkDeleting && setBulkDeleteModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => !bulkDeleting && setBulkDeleteModalOpen(false)}
        >
          <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
            <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 4 }}>
              Delete {selectedIds.length} message{selectedIds.length === 1 ? '' : 's'}?
            </Text>
            <TouchableOpacity
              style={styles.sheetItem}
              disabled={bulkDeleting}
              onPress={() => handleBulkDelete('me')}
            >
              <Ionicons name="trash-outline" size={20} color={colors.danger} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '600' }}>Delete for me</Text>
                <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>Hides selected messages only for you</Text>
              </View>
            </TouchableOpacity>
            {allSelectedAreMine && hasAnyUndeletedSelected ? (
              <TouchableOpacity
                style={styles.sheetItem}
                disabled={bulkDeleting}
                onPress={() => handleBulkDelete('everyone')}
              >
                <Ionicons name="trash" size={20} color={colors.danger} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '700' }}>Delete for everyone</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>
                    Shows &quot;This message was deleted&quot; on both sides
                  </Text>
                </View>
              </TouchableOpacity>
            ) : null}
            {allSelectedAreMine ? (
              <TouchableOpacity
                style={styles.sheetItem}
                disabled={bulkDeleting}
                onPress={() => handleBulkDelete('unsend')}
              >
                <Ionicons name="remove-circle-outline" size={20} color={colors.danger} />
                <View style={{ flex: 1 }}>
                  <Text style={{ color: colors.danger, fontSize: 15, fontWeight: '700' }}>Unsend</Text>
                  <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>
                    Removes from both sides — no &quot;deleted&quot; shown
                  </Text>
                </View>
              </TouchableOpacity>
            ) : (
              <Text style={{ color: colors.textMuted, fontSize: 12, paddingVertical: 4 }}>
                Select only your own messages to use Delete for everyone or Unsend.
              </Text>
            )}
            <TouchableOpacity
              style={[styles.sheetItem, { justifyContent: 'center', marginTop: 4 }]}
              disabled={bulkDeleting}
              onPress={() => setBulkDeleteModalOpen(false)}
            >
              {bulkDeleting ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Text style={{ color: colors.textSecondary, fontSize: 15, fontWeight: '600' }}>Cancel</Text>
              )}
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>
      {/* Full-screen WhatsApp-style Photo Viewer */}
      <Modal
        visible={Boolean(viewerImageUrl)}
        transparent={false}
        animationType="fade"
        onRequestClose={() => setViewerImageUrl(null)}
      >
        <View style={styles.viewerBackdrop}>
          <View style={styles.viewerHeader}>
            <TouchableOpacity onPress={() => setViewerImageUrl(null)} hitSlop={10} style={styles.viewerBtn}>
              <Ionicons name="close" size={28} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => viewerImageUrl && Linking.openURL(viewerImageUrl)}
              hitSlop={10}
              style={styles.viewerBtn}
            >
              <Ionicons name="open-outline" size={24} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          {viewerImageUrl ? (
            <Image
              source={{ uri: viewerImageUrl }}
              style={styles.viewerImage}
              resizeMode="contain"
            />
          ) : null}
        </View>
      </Modal>

      {/* Telegram-style Silent Send & Schedule Message Modal */}
      <Modal
        visible={sendOptionsOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSendOptionsOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setSendOptionsOpen(false)}
        >
          <View style={[styles.sheet, { backgroundColor: colors.surface }]}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 4 }}>
              Send Options (Telegram-style)
            </Text>
            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setSendOptionsOpen(false);
                handleSend({ silent: true });
              }}
            >
              <Ionicons name="notifications-off-outline" size={20} color={colors.primary} />
              <View>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Send without sound</Text>
                <Text style={{ color: colors.textMuted, fontSize: 11.5 }}>Delivers silently with no push notification</Text>
              </View>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setSendOptionsOpen(false);
                handleSend({ scheduledFor: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
              }}
            >
              <Ionicons name="time-outline" size={20} color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Schedule in 10 minutes</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setSendOptionsOpen(false);
                handleSend({ scheduledFor: new Date(Date.now() + 60 * 60 * 1000).toISOString() });
              }}
            >
              <Ionicons name="time-outline" size={20} color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Schedule in 1 hour</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.sheetItem}
              onPress={() => {
                setSendOptionsOpen(false);
                const t = new Date();
                t.setDate(t.getDate() + 1);
                t.setHours(9, 0, 0, 0);
                handleSend({ scheduledFor: t.toISOString() });
              }}
            >
              <Ionicons name="sunny-outline" size={20} color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Schedule Tomorrow 9:00 AM</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* FB Messenger Theme & WhatsApp Disappearing Messages Modal */}
      <Modal
        visible={themeModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setThemeModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setThemeModalOpen(false)}
        >
          <TouchableOpacity activeOpacity={1} style={[styles.sheet, { backgroundColor: colors.surface }]}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>Chat Theme</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingVertical: 6 }}>
              {CHAT_THEMES.map((t) => {
                const active = chatThemeKey === t.key;
                return (
                  <TouchableOpacity
                    key={t.key}
                    onPress={() => selectChatTheme(t.key)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 6,
                      paddingHorizontal: 12,
                      paddingVertical: 8,
                      borderRadius: 16,
                      borderWidth: active ? 2 : 1,
                      borderColor: active ? colors.primary : colors.border,
                    }}
                  >
                    <View
                      style={{
                        width: 16,
                        height: 16,
                        borderRadius: 8,
                        backgroundColor: t.outBg || colors.bubbleOutgoing,
                      }}
                    />
                    <Text style={{ color: colors.text, fontSize: 13, fontWeight: '600' }}>{t.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 8 }}>
              Disappearing Messages
            </Text>
            <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 4 }}>
              {(
                [
                  [null, 'Off'],
                  [86400, '24 hours'],
                  [604800, '7 days'],
                ] as Array<[number | null, string]>
              ).map(([sec, lbl]) => {
                const active = disappearingSeconds === sec;
                return (
                  <TouchableOpacity
                    key={lbl}
                    onPress={() => handleSetDisappearing(sec)}
                    style={{
                      flex: 1,
                      paddingVertical: 10,
                      borderRadius: 12,
                      alignItems: 'center',
                      backgroundColor: active ? colors.primary : colors.surfaceAlt,
                    }}
                  >
                    <Text style={{ color: active ? '#FFFFFF' : colors.text, fontSize: 13, fontWeight: '700' }}>
                      {lbl}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      <AttachmentSheet
        visible={attachSheetOpen}
        onClose={() => setAttachSheetOpen(false)}
        onSelect={handleAttachmentAction}
      />

      {/* Share Location Modal */}
      <Modal
        visible={locationModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLocationModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setLocationModalOpen(false)}
        >
          <TouchableOpacity activeOpacity={1} style={[styles.sheet, { backgroundColor: colors.surface }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={[styles.cardIconCircle, { backgroundColor: '#1FA855' }]}>
                <Ionicons name="location" size={20} color="#FFFFFF" />
              </View>
              <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', flex: 1 }}>
                Share Location
              </Text>
              <TouchableOpacity onPress={() => setLocationModalOpen(false)}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <TextInput
              style={[
                styles.modalInput,
                { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBg },
              ]}
              value={locationInput}
              onChangeText={setLocationInput}
              placeholder="Enter place, address, or Google Maps link"
              placeholderTextColor={colors.textMuted}
              autoFocus
            />
            <TouchableOpacity
              style={[styles.modalSecondaryBtn, { borderColor: colors.border }]}
              onPress={() => Linking.openURL('https://maps.google.com')}
            >
              <Ionicons name="map-outline" size={18} color="#1FA855" />
              <Text style={{ color: colors.text, fontSize: 14, fontWeight: '600' }}>
                Open Google Maps to copy link
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modalPrimaryBtn, { backgroundColor: '#1FA855' }]}
              onPress={handleSendLocation}
            >
              <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700' }}>Send Location</Text>
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Share Contact Modal */}
      <Modal
        visible={contactModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setContactModalOpen(false)}
      >
        <TouchableOpacity
          style={styles.modalBackdrop}
          activeOpacity={1}
          onPress={() => setContactModalOpen(false)}
        >
          <TouchableOpacity
            activeOpacity={1}
            style={[styles.sheet, { backgroundColor: colors.surface, maxHeight: '78%' }]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={[styles.cardIconCircle, { backgroundColor: '#00A5F4' }]}>
                <Ionicons name="person" size={20} color="#FFFFFF" />
              </View>
              <Text style={{ color: colors.text, fontSize: 17, fontWeight: '800', flex: 1 }}>
                Share Contact
              </Text>
              <TouchableOpacity onPress={() => setContactModalOpen(false)}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={[
                styles.modalInput,
                { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBg },
              ]}
              value={contactQuery}
              onChangeText={(q) => {
                setContactQuery(q);
                loadShareContacts(q);
              }}
              placeholder="Search MitraChat contacts..."
              placeholderTextColor={colors.textMuted}
            />

            <FlatList
              data={contactsList}
              keyExtractor={(c) => c.id}
              style={{ maxHeight: 200 }}
              ListEmptyComponent={
                <Text style={{ color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: 12 }}>
                  No contacts found. You can enter one manually below.
                </Text>
              }
              renderItem={({ item: c }) => (
                <TouchableOpacity
                  style={[styles.sheetItem, { paddingVertical: 8 }]}
                  onPress={() => handleSendContact(c.displayName, `@${c.uniqueHandle}`)}
                >
                  <Avatar name={c.displayName} uri={c.avatarUrl} size={38} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '600' }}>
                      {c.displayName}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 12 }}>@{c.uniqueHandle}</Text>
                  </View>
                  <Ionicons name="send" size={18} color={colors.primary} />
                </TouchableOpacity>
              )}
            />

            <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 10, gap: 8 }}>
              <Text style={{ color: colors.textSecondary, fontSize: 12, fontWeight: '700' }}>
                Or share manually
              </Text>
              <TextInput
                style={[
                  styles.modalInput,
                  { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBg },
                ]}
                value={manualContactName}
                onChangeText={setManualContactName}
                placeholder="Name (e.g. Rahul Sharma)"
                placeholderTextColor={colors.textMuted}
              />
              <TextInput
                style={[
                  styles.modalInput,
                  { color: colors.text, borderColor: colors.border, backgroundColor: colors.inputBg },
                ]}
                value={manualContactInfo}
                onChangeText={setManualContactInfo}
                placeholder="Phone number or handle"
                placeholderTextColor={colors.textMuted}
              />
              <TouchableOpacity
                style={[styles.modalPrimaryBtn, { backgroundColor: '#00A5F4' }]}
                onPress={() => handleSendContact(manualContactName, manualContactInfo)}
              >
                <Text style={{ color: '#FFFFFF', fontSize: 15, fontWeight: '700' }}>Send Contact</Text>
              </TouchableOpacity>
            </View>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  typingBanner: { paddingVertical: 4, paddingHorizontal: 14 },
  searchBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pinnedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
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
  imgFallback: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    backgroundColor: 'rgba(0,0,0,0.06)',
  },
  imgSpinnerOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4, marginBottom: 4 },
  msgText: { fontSize: 15, lineHeight: 20, flexShrink: 1, paddingRight: 3 },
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
  emojiBar: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-around', gap: 10, paddingBottom: 10 },
  sheetItem: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  cardBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
    paddingHorizontal: 4,
    minWidth: 190,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  cardIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14.5,
  },
  modalPrimaryBtn: {
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
  },
  viewerBackdrop: {
    flex: 1,
    backgroundColor: '#000000',
  },
  viewerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: Platform.OS === 'ios' ? 50 : 18,
    paddingHorizontal: 14,
    paddingBottom: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
  },
  viewerBtn: {
    padding: 6,
  },
  viewerImage: {
    flex: 1,
    width: '100%',
  },
});
