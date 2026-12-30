import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Image,
  Modal,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as DocumentPicker from 'expo-document-picker';
import { Audio, ResizeMode, Video } from 'expo-av';
import { Avatar } from '../../src/components/Avatar';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import { useAppLock } from '../../src/contexts/AppLockContext';
import { apiRequest, uploadFileToPresignedUrl } from '../../src/lib/api';

interface StatusItem {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  statusType: 'text' | 'image' | 'video';
  body: string;
  bgColor: string;
  mediaUrl: string | null;
  audioUrl?: string | null;
  audioTitle?: string | null;
  durationSeconds?: number | null;
  trimStartSeconds?: number;
  filterName?: string;
  expiresAt: string;
  createdAt: string;
  viewCount: number;
  viewedByMe: boolean;
  likeCount?: number;
  likedByMe?: boolean;
}

interface StatusViewer {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  viewedAt: string;
}

interface ContactStatusGroup {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  items: StatusItem[];
  latestAt: string;
  hasUnviewed: boolean;
}

const BG_COLORS = ['#008069', '#1D4ED8', '#7C3AED', '#BE123C', '#C2410C', '#0F172A'];

const PHOTO_FILTERS: Array<{ key: string; label: string; tint: string }> = [
  { key: 'normal', label: 'Normal', tint: 'transparent' },
  { key: 'warm', label: 'Warm', tint: 'rgba(255, 165, 60, 0.22)' },
  { key: 'cool', label: 'Cool', tint: 'rgba(56, 189, 248, 0.22)' },
  { key: 'vintage', label: 'Vintage', tint: 'rgba(180, 130, 70, 0.30)' },
  { key: 'rose', label: 'Rose', tint: 'rgba(244, 63, 94, 0.20)' },
  { key: 'fade', label: 'Fade', tint: 'rgba(255, 255, 255, 0.24)' },
  { key: 'emerald', label: 'Fresh', tint: 'rgba(16, 185, 129, 0.20)' },
  { key: 'moody', label: 'Moody', tint: 'rgba(15, 23, 42, 0.38)' },
];

function getFilterTint(key?: string | null): string {
  return PHOTO_FILTERS.find((f) => f.key === (key || 'normal'))?.tint ?? 'transparent';
}

function timeAgo(iso: string) {
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const h = Math.floor(diffMin / 60);
  return `${h}h ago`;
}

const SCREEN_WIDTH = Dimensions.get('window').width;

export default function StatusScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const { setPickerActive } = useAppLock();
  const [myStatuses, setMyStatuses] = useState<StatusItem[]>([]);
  const [recentStatuses, setRecentStatuses] = useState<StatusItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);

  // Text status composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [bgIndex, setBgIndex] = useState(0);

  // Multi-status & multi-contact WhatsApp story viewer
  const [allQueues, setAllQueues] = useState<StatusItem[][]>([]);
  const [queueIndex, setQueueIndex] = useState(0);
  const [viewerIndex, setViewerIndex] = useState(0);
  const viewerQueue = allQueues[queueIndex] ?? [];
  const viewing = viewerQueue[viewerIndex] ?? null;

  const [progress, setProgress] = useState(0); // 0..1 for current status segment
  const [imgLoading, setImgLoading] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<StatusViewer[]>([]);
  const [loadingViewers, setLoadingViewers] = useState(false);
  const [myListOpen, setMyListOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  // Audio / Video playback refs
  const [statusMuted, setStatusMuted] = useState(false);
  const bgSoundRef = useRef<Audio.Sound | null>(null);
  const previewSoundRef = useRef<Audio.Sound | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const videoRef = useRef<Video | null>(null);
  const previewVideoRef = useRef<Video | null>(null);

  // Photo (+ Filter + Text Overlay + Song Trim) composer state
  const [photoDraft, setPhotoDraft] = useState<{ uri: string; fileName: string } | null>(null);
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoFilter, setPhotoFilter] = useState('normal');
  const [pickedSong, setPickedSong] = useState<{ uri: string; name: string; mimeType: string } | null>(null);
  const [songStartSec, setSongStartSec] = useState('0');
  const [songDurationSec, setSongDurationSec] = useState('30');

  // Video (Start + Duration trim) composer state
  const [videoDraft, setVideoDraft] = useState<{ uri: string; fileName: string; mimeType: string } | null>(null);
  const [videoCaption, setVideoCaption] = useState('');
  const [videoDurationSec, setVideoDurationSec] = useState('30');
  const [videoStartSec, setVideoStartSec] = useState('0');

  const loadStatuses = useCallback(async () => {
    try {
      const res = await apiRequest<{ myStatuses: StatusItem[]; recentStatuses: StatusItem[] }>(
        'GET',
        '/api/statuses'
      );
      setMyStatuses(res.myStatuses);
      setRecentStatuses(res.recentStatuses);
    } catch {
      // ignore
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadStatuses();
    }, [loadStatuses])
  );

  // Group other users' statuses by userId so ALL statuses per contact appear in one sequential queue
  const contactGroups = useMemo<ContactStatusGroup[]>(() => {
    const map = new Map<string, StatusItem[]>();
    for (const st of recentStatuses) {
      const list = map.get(st.userId) ?? [];
      list.push(st);
      map.set(st.userId, list);
    }
    const groups: ContactStatusGroup[] = [];
    for (const [uid, items] of map.entries()) {
      // Chronological order inside viewer (oldest -> newest, just like WhatsApp)
      const sorted = [...items].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      const latest = sorted[sorted.length - 1];
      groups.push({
        userId: uid,
        displayName: latest.displayName,
        avatarUrl: latest.avatarUrl,
        items: sorted,
        latestAt: latest.createdAt,
        hasUnviewed: sorted.some((s) => !s.viewedByMe),
      });
    }
    return groups.sort(
      (a, b) => new Date(b.latestAt).getTime() - new Date(a.latestAt).getTime()
    );
  }, [recentStatuses]);

  const closeViewer = useCallback(() => {
    setAllQueues([]);
    setQueueIndex(0);
    setViewerIndex(0);
    setProgress(0);
    setViewersOpen(false);
    setReplyText('');
  }, []);

  const openQueue = useCallback(
    (items: StatusItem[], startIdx = 0, queues?: StatusItem[][], startQueueIdx = 0) => {
      if (items.length === 0) return;
      setImgError(null);
      setProgress(0);
      setAllQueues(queues && queues.length > 0 ? queues : [items]);
      setQueueIndex(queues && queues.length > 0 ? startQueueIdx : 0);
      setViewerIndex(Math.min(Math.max(0, startIdx), items.length - 1));
    },
    []
  );

  const goNext = useCallback(() => {
    if (viewerIndex < viewerQueue.length - 1) {
      setImgError(null);
      setProgress(0);
      setViewerIndex((i) => i + 1);
    } else if (queueIndex < allQueues.length - 1) {
      // Seamlessly move to the NEXT person's statuses (just like WhatsApp!)
      setImgError(null);
      setProgress(0);
      setQueueIndex((q) => q + 1);
      setViewerIndex(0);
    } else {
      closeViewer();
    }
  }, [viewerIndex, viewerQueue.length, queueIndex, allQueues.length, closeViewer]);

  const goPrev = useCallback(() => {
    if (viewerIndex > 0) {
      setImgError(null);
      setProgress(0);
      setViewerIndex((i) => i - 1);
    } else if (queueIndex > 0) {
      // Seamlessly jump back to the PREVIOUS person's last status (just like WhatsApp!)
      const prevItems = allQueues[queueIndex - 1] ?? [];
      setImgError(null);
      setProgress(0);
      setQueueIndex((q) => q - 1);
      setViewerIndex(Math.max(0, prevItems.length - 1));
    } else {
      setProgress(0);
    }
  }, [viewerIndex, queueIndex, allQueues]);

  // Mark status as viewed when opening each item in the queue
  useEffect(() => {
    if (!viewing) return;
    setImgLoading(viewing.statusType === 'image' && Boolean(viewing.mediaUrl));
    if (viewing.userId !== user?.id && !viewing.viewedByMe) {
      apiRequest('POST', `/api/statuses/${viewing.id}/view`, {})
        .then(() => {
          setRecentStatuses((prev) =>
            prev.map((s) => (s.id === viewing.id ? { ...s, viewedByMe: true } : s))
          );
        })
        .catch(() => {});
    }
  }, [viewing?.id, user?.id]);

  // Progress bar timer + auto-advance for Text & Photo statuses (Video advances via playback position)
  useEffect(() => {
    if (!viewing || viewersOpen) return;
    if (viewing.statusType === 'video') return;
    const totalSec =
      viewing.durationSeconds && viewing.durationSeconds > 0
        ? viewing.durationSeconds
        : viewing.audioUrl
        ? 30
        : 6;
    const totalMs = totalSec * 1000;
    const startTime = Date.now();
    setProgress(0);
    const interval = setInterval(() => {
      const elapsed = Date.now() - startTime;
      const pct = Math.min(1, elapsed / totalMs);
      setProgress(pct);
      if (pct >= 1) {
        clearInterval(interval);
        goNext();
      }
    }, 80);
    return () => clearInterval(interval);
  }, [viewing?.id, viewersOpen, goNext]);

  // Auto-play background song when viewing a Photo Status with audio (honoring start & duration!)
  useEffect(() => {
    let cancelled = false;
    const stopPrev = async () => {
      if (bgSoundRef.current) {
        await bgSoundRef.current.unloadAsync().catch(() => {});
        bgSoundRef.current = null;
      }
    };
    stopPrev();
    if (viewing && viewing.statusType === 'image' && viewing.audioUrl) {
      const startMs = Math.max(0, (viewing.trimStartSeconds ?? 0) * 1000);
      const endMs = viewing.durationSeconds ? startMs + viewing.durationSeconds * 1000 : null;
      Audio.setAudioModeAsync({ playsInSilentModeIOS: true })
        .then(() =>
          Audio.Sound.createAsync(
            { uri: viewing.audioUrl! },
            {
              shouldPlay: true,
              positionMillis: startMs,
              isLooping: !endMs,
              isMuted: statusMuted,
            }
          )
        )
        .then(({ sound }) => {
          if (cancelled) {
            sound.unloadAsync().catch(() => {});
          } else {
            bgSoundRef.current = sound;
            if (endMs) {
              sound.setOnPlaybackStatusUpdate((st) => {
                if (st.isLoaded && st.positionMillis >= endMs) {
                  sound.setPositionAsync(startMs).catch(() => {});
                }
              });
            }
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      stopPrev();
    };
  }, [viewing?.id, viewing?.audioUrl]);

  useEffect(() => {
    if (bgSoundRef.current) {
      bgSoundRef.current.setIsMutedAsync(statusMuted).catch(() => {});
    }
  }, [statusMuted]);

  // Stop song preview when leaving Photo composer
  useEffect(() => {
    if (!photoDraft && previewSoundRef.current) {
      previewSoundRef.current.unloadAsync().catch(() => {});
      previewSoundRef.current = null;
      setPreviewPlaying(false);
    }
  }, [photoDraft]);

  const togglePreviewSong = async () => {
    if (!pickedSong) return;
    try {
      if (previewPlaying && previewSoundRef.current) {
        await previewSoundRef.current.stopAsync().catch(() => {});
        await previewSoundRef.current.unloadAsync().catch(() => {});
        previewSoundRef.current = null;
        setPreviewPlaying(false);
        return;
      }
      if (previewSoundRef.current) {
        await previewSoundRef.current.unloadAsync().catch(() => {});
      }
      const startMs = Math.max(0, (parseInt(songStartSec, 10) || 0) * 1000);
      const durMs = Math.max(1, (parseInt(songDurationSec, 10) || 30) * 1000);
      const endMs = startMs + durMs;
      await Audio.setAudioModeAsync({ playsInSilentModeIOS: true });
      const { sound } = await Audio.Sound.createAsync(
        { uri: pickedSong.uri },
        { shouldPlay: true, positionMillis: startMs }
      );
      previewSoundRef.current = sound;
      setPreviewPlaying(true);
      sound.setOnPlaybackStatusUpdate((st) => {
        if (st.isLoaded && st.positionMillis >= endMs) {
          sound.stopAsync().catch(() => {});
          setPreviewPlaying(false);
        }
      });
    } catch {
      setPreviewPlaying(false);
    }
  };

  const toggleLike = async (item: StatusItem) => {
    const nextLiked = !item.likedByMe;
    const nextCount = Math.max(0, (item.likeCount ?? 0) + (nextLiked ? 1 : -1));
    setAllQueues((prev) =>
      prev.map((q) =>
        q.map((s) => (s.id === item.id ? { ...s, likedByMe: nextLiked, likeCount: nextCount } : s))
      )
    );
    try {
      const res = await apiRequest<{ liked: boolean; likeCount: number }>(
        'POST',
        `/api/statuses/${item.id}/like`,
        {}
      );
      setAllQueues((prev) =>
        prev.map((q) =>
          q.map((s) =>
            s.id === item.id ? { ...s, likedByMe: res.liked, likeCount: res.likeCount } : s
          )
        )
      );
      loadStatuses();
    } catch {
      loadStatuses();
    }
  };

  const shareStatus = async (item: StatusItem) => {
    try {
      await Share.share({
        message:
          item.statusType === 'text'
            ? item.body
            : `Check out ${item.displayName}'s status on MitraChat${item.mediaUrl ? `: ${item.mediaUrl}` : ''}`,
      });
    } catch {
      // ignore cancel
    }
  };

  const sendStatusReply = async () => {
    if (!viewing || !replyText.trim() || viewing.userId === user?.id) return;
    setSendingReply(true);
    try {
      const convRes = await apiRequest<{ conversationId: string }>('POST', '/api/conversations/direct', {
        peerUserId: viewing.userId,
      });
      const label =
        viewing.statusType === 'text'
          ? `"${viewing.body.slice(0, 40)}"`
          : viewing.statusType === 'video'
          ? 'your video status'
          : 'your photo status';
      await apiRequest('POST', `/api/messages/conversation/${convRes.conversationId}`, {
        messageType: 'text',
        body: `Replied to ${label}: ${replyText.trim()}`,
      });
      setReplyText('');
      Alert.alert('Sent!', `Your reply was sent to ${viewing.displayName}.`);
    } catch (err) {
      Alert.alert('Reply failed', err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const openViewersList = async (statusId: string) => {
    setViewersOpen(true);
    setLoadingViewers(true);
    try {
      const res = await apiRequest<{ viewers: StatusViewer[] }>('GET', `/api/statuses/${statusId}/viewers`);
      setViewers(res.viewers);
    } catch {
      setViewers([]);
    } finally {
      setLoadingViewers(false);
    }
  };

  const postTextStatus = async () => {
    const body = draftText.trim();
    if (!body) return;
    setUploading(true);
    try {
      await apiRequest('POST', '/api/statuses', {
        statusType: 'text',
        body,
        bgColor: BG_COLORS[bgIndex],
      });
      setDraftText('');
      setComposerOpen(false);
      await loadStatuses();
    } catch (err) {
      Alert.alert('Failed', err instanceof Error ? err.message : 'Unable to post status.');
    } finally {
      setUploading(false);
    }
  };

  const openMediaChoice = () => {
    Alert.alert('Add Status', 'Choose what you want to share (24 hours):', [
      { text: 'Cancel', style: 'cancel' },
      { text: '📷 Photo (Filter + Text + Song)', onPress: pickPhotoForStatus },
      { text: '🎥 Video (set start & time)', onPress: pickVideoForStatus },
    ]);
  };

  const pickPhotoForStatus = async () => {
    setPickerActive(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Allow photo access to post a photo status.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      setPhotoCaption('');
      setPhotoFilter('normal');
      setPickedSong(null);
      setSongStartSec('0');
      setSongDurationSec('30');
      setPhotoDraft({
        uri: asset.uri,
        fileName: (asset.fileName || 'status.jpg').replace(/\.[^.]+$/, '') + '.jpg',
      });
    } finally {
      setPickerActive(false);
    }
  };

  const pickSongForPhoto = async () => {
    setPickerActive(true);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: 'audio/*',
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets[0]) return;
      const song = res.assets[0];
      setPickedSong({
        uri: song.uri,
        name: song.name || 'Song.mp3',
        mimeType: song.mimeType || 'audio/mpeg',
      });
      setSongStartSec('0');
      setSongDurationSec('30');
    } finally {
      setPickerActive(false);
    }
  };

  const submitPhotoStatus = async () => {
    if (!photoDraft) return;
    setUploading(true);
    if (previewSoundRef.current) {
      await previewSoundRef.current.unloadAsync().catch(() => {});
      previewSoundRef.current = null;
      setPreviewPlaying(false);
    }
    try {
      let audioObjectKey: string | null = null;
      let audioTitle: string | null = null;
      let durationSeconds: number | null = null;
      let trimStartSeconds = 0;

      if (pickedSong) {
        const allowedAudio = [
          'audio/mpeg',
          'audio/mp4',
          'audio/m4a',
          'audio/x-m4a',
          'audio/wav',
          'audio/ogg',
          'audio/aac',
        ];
        const ct = allowedAudio.includes(pickedSong.mimeType) ? pickedSong.mimeType : 'audio/mpeg';
        const signed = await apiRequest<{ uploadUrl: string; objectKey: string }>(
          'POST',
          '/api/statuses/upload-url',
          { fileName: pickedSong.name, contentType: ct }
        );
        await uploadFileToPresignedUrl(signed.uploadUrl, pickedSong.uri, ct);
        audioObjectKey = signed.objectKey;
        audioTitle = pickedSong.name.replace(/\.[^.]+$/, '');
        trimStartSeconds = Math.max(0, parseInt(songStartSec, 10) || 0);
        durationSeconds = Math.min(180, Math.max(1, parseInt(songDurationSec, 10) || 30));
      }

      const compressed = await ImageManipulator.manipulateAsync(
        photoDraft.uri,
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

      await apiRequest('POST', '/api/statuses/photo', {
        base64: compressed.base64,
        contentType: 'image/jpeg',
        fileName: photoDraft.fileName,
        body: photoCaption.trim(),
        audioObjectKey,
        audioTitle,
        durationSeconds,
        trimStartSeconds,
        filterName: photoFilter,
      });

      setPhotoDraft(null);
      setPickedSong(null);
      setPhotoCaption('');
      setPhotoFilter('normal');
      await loadStatuses();
      Alert.alert(
        'Status Posted',
        audioTitle
          ? `Your photo status with song (${durationSeconds}s) is now live!`
          : 'Your photo status is now live for 24 hours!'
      );
    } catch (err) {
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Could not post photo status.');
    } finally {
      setUploading(false);
    }
  };

  const pickVideoForStatus = async () => {
    setPickerActive(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission needed', 'Allow media library access to post a video status.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'],
        allowsEditing: false,
        quality: 0.85,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      const detectedSec = asset.duration
        ? Math.min(60, Math.max(5, Math.round(asset.duration / 1000)))
        : 30;
      setVideoCaption('');
      setVideoStartSec('0');
      setVideoDurationSec(String(detectedSec));
      setVideoDraft({
        uri: asset.uri,
        fileName: asset.fileName || `status-${Date.now()}.mp4`,
        mimeType:
          asset.mimeType === 'video/quicktime' || asset.mimeType === 'video/webm'
            ? asset.mimeType
            : 'video/mp4',
      });
    } finally {
      setPickerActive(false);
    }
  };

  const submitVideoStatus = async () => {
    if (!videoDraft) return;
    const dur = Math.min(180, Math.max(1, parseInt(videoDurationSec, 10) || 30));
    const start = Math.max(0, parseInt(videoStartSec, 10) || 0);
    setUploading(true);
    try {
      const signed = await apiRequest<{ uploadUrl: string; objectKey: string }>(
        'POST',
        '/api/statuses/upload-url',
        { fileName: videoDraft.fileName, contentType: videoDraft.mimeType }
      );
      await uploadFileToPresignedUrl(signed.uploadUrl, videoDraft.uri, videoDraft.mimeType);
      await apiRequest('POST', '/api/statuses', {
        statusType: 'video',
        body: videoCaption.trim(),
        bgColor: '#000000',
        mediaObjectKey: signed.objectKey,
        durationSeconds: dur,
        trimStartSeconds: start,
      });
      setVideoDraft(null);
      setVideoCaption('');
      await loadStatuses();
      Alert.alert('Status Posted', `Your ${dur}s video status is now live for 24 hours!`);
    } catch (err) {
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Could not post video status.');
    } finally {
      setUploading(false);
    }
  };

  const deleteStatus = async (id: string) => {
    await apiRequest('DELETE', `/api/statuses/${id}`).catch(() => {});
    setMyStatuses((prev) => prev.filter((s) => s.id !== id));
    setAllQueues((prev) => {
      const next = prev
        .map((q) => q.filter((s) => s.id !== id))
        .filter((q) => q.length > 0);
      if (next.length === 0) {
        setQueueIndex(0);
        setViewerIndex(0);
      } else {
        const clampedQ = Math.min(queueIndex, next.length - 1);
        setQueueIndex(clampedQ);
        setViewerIndex((vi) => Math.min(vi, next[clampedQ].length - 1));
      }
      return next;
    });
    loadStatuses();
  };

  const myChronological = useMemo(
    () =>
      [...myStatuses].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      ),
    [myStatuses]
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <TouchableOpacity
        style={[styles.row, { backgroundColor: colors.surface }]}
        onPress={() =>
          myChronological.length > 0 ? openQueue(myChronological, 0) : openMediaChoice()
        }
      >
        <View style={[styles.ring, { borderColor: myStatuses.length > 0 ? colors.fab : 'transparent' }]}>
          <Avatar name={user?.displayName || 'Me'} uri={user?.avatarUrl} size={50} />
          <View style={[styles.plusBadge, { backgroundColor: colors.fab, borderColor: colors.surface }]}>
            <Ionicons name="add" size={14} color="#FFFFFF" />
          </View>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.name, { color: colors.text }]}>My status</Text>
          <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2 }}>
            {myStatuses.length > 0
              ? `${myStatuses.length} ${myStatuses.length === 1 ? 'update' : 'updates'} · ${timeAgo(myStatuses[0].createdAt)}`
              : 'Tap to add photo, video or song status (24h)'}
          </Text>
        </View>
        {myStatuses.length > 0 ? (
          <TouchableOpacity
            onPress={() => setMyListOpen(true)}
            style={{ padding: 8 }}
            hitSlop={8}
          >
            <Ionicons name="ellipsis-vertical" size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        ) : null}
      </TouchableOpacity>

      <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>RECENT UPDATES</Text>

      <FlatList
        data={contactGroups}
        keyExtractor={(g) => g.userId}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await loadStatuses();
              setRefreshing(false);
            }}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            <Ionicons name="disc-outline" size={48} color={colors.textMuted} />
            <Text style={{ color: colors.textSecondary, marginTop: 10, textAlign: 'center' }}>
              No status updates from your contacts yet.
            </Text>
          </View>
        }
        renderItem={({ item: g, index: gIdx }) => {
          const latest = g.items[g.items.length - 1];
          const previewLabel =
            g.items.length > 1
              ? `${g.items.length} updates`
              : latest.statusType === 'video'
              ? `🎥 Video${latest.durationSeconds ? ` (${latest.durationSeconds}s)` : ''}`
              : latest.statusType === 'image'
              ? latest.audioTitle
                ? `📷 Photo · ♪ ${latest.audioTitle}`
                : '📷 Photo'
              : latest.body.slice(0, 32);
          return (
            <TouchableOpacity
              style={[styles.row, { backgroundColor: colors.surface }]}
              onPress={() =>
                openQueue(
                  g.items,
                  0,
                  contactGroups.map((cg) => cg.items),
                  gIdx
                )
              }
            >
              <View style={[styles.ring, { borderColor: g.hasUnviewed ? colors.fab : colors.textMuted }]}>
                <Avatar name={g.displayName} uri={g.avatarUrl} size={48} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.name, { color: colors.text }]}>{g.displayName}</Text>
                <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2 }}>
                  {previewLabel} · {timeAgo(g.latestAt)}
                </Text>
              </View>
            </TouchableOpacity>
          );
        }}
      />

      <TouchableOpacity
        style={[styles.fabSmall, { backgroundColor: colors.surfaceAlt }]}
        onPress={() => setComposerOpen(true)}
      >
        <Ionicons name="pencil" size={20} color={colors.text} />
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.fab, { backgroundColor: colors.fab }]}
        onPress={openMediaChoice}
        disabled={uploading}
      >
        {uploading ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Ionicons name="camera" size={24} color="#FFFFFF" />
        )}
      </TouchableOpacity>

      {/* My Statuses Manager Sheet (shows ALL your posted statuses individually!) */}
      <Modal
        visible={myListOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setMyListOpen(false)}
      >
        <TouchableOpacity
          style={styles.sheetBackdrop}
          activeOpacity={1}
          onPress={() => setMyListOpen(false)}
        >
          <View style={[styles.viewersSheet, { backgroundColor: colors.surface }]}>
            <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
              <Ionicons name="albums-outline" size={20} color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800', flex: 1 }}>
                My statuses ({myChronological.length})
              </Text>
              <TouchableOpacity onPress={() => setMyListOpen(false)}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={myChronological}
              keyExtractor={(s) => s.id}
              renderItem={({ item, index }) => (
                <TouchableOpacity
                  style={[styles.viewerRow, { borderBottomColor: colors.border }]}
                  onPress={() => {
                    setMyListOpen(false);
                    openQueue(myChronological, index);
                  }}
                >
                  {item.statusType === 'image' && item.mediaUrl ? (
                    <Image source={{ uri: item.mediaUrl }} style={styles.myThumb} />
                  ) : (
                    <View
                      style={[
                        styles.myThumb,
                        {
                          backgroundColor: item.statusType === 'text' ? item.bgColor : '#111827',
                          alignItems: 'center',
                          justifyContent: 'center',
                        },
                      ]}
                    >
                      <Ionicons
                        name={item.statusType === 'video' ? 'videocam' : 'text'}
                        size={20}
                        color="#FFFFFF"
                      />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: colors.text, fontSize: 14.5, fontWeight: '700' }} numberOfLines={1}>
                      {item.statusType === 'video'
                        ? `Video${item.durationSeconds ? ` (${item.durationSeconds}s)` : ''}`
                        : item.statusType === 'image'
                        ? item.audioTitle
                          ? `Photo · ♪ ${item.audioTitle}`
                          : item.body || 'Photo status'
                        : item.body}
                    </Text>
                    <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                      {item.viewCount} views · {timeAgo(item.createdAt)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      Alert.alert('Delete status?', 'Remove this status update?', [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Delete', style: 'destructive', onPress: () => deleteStatus(item.id) },
                      ])
                    }
                    style={{ padding: 6 }}
                  >
                    <Ionicons name="trash-outline" size={20} color={colors.danger} />
                  </TouchableOpacity>
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Text Status Composer */}
      <Modal visible={composerOpen} animationType="slide" onRequestClose={() => setComposerOpen(false)}>
        <View style={[styles.composer, { backgroundColor: BG_COLORS[bgIndex] }]}>
          <View style={styles.composerTop}>
            <TouchableOpacity onPress={() => setComposerOpen(false)}>
              <Ionicons name="close" size={28} color="#FFFFFF" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setBgIndex((i) => (i + 1) % BG_COLORS.length)}>
              <Ionicons name="color-palette-outline" size={26} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.composerInput}
            value={draftText}
            onChangeText={setDraftText}
            placeholder="Type a status..."
            placeholderTextColor="rgba(255,255,255,0.65)"
            multiline
            maxLength={400}
            autoFocus
          />
          <TouchableOpacity
            style={styles.composerSend}
            onPress={postTextStatus}
            disabled={uploading}
          >
            {uploading ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <Ionicons name="send" size={22} color="#FFFFFF" />
            )}
          </TouchableOpacity>
        </View>
      </Modal>

      {/* Full-Screen Multi-Status WhatsApp Story Viewer */}
      <Modal visible={Boolean(viewing)} animationType="fade" onRequestClose={closeViewer}>
        {viewing ? (
          <View
            style={[
              styles.viewer,
              { backgroundColor: viewing.statusType === 'text' ? viewing.bgColor : '#000000' },
            ]}
          >
            {/* Segmented Progress Bars (1 per status!) */}
            <View style={styles.progressRow}>
              {viewerQueue.map((st, idx) => {
                const fill =
                  idx < viewerIndex ? 1 : idx === viewerIndex ? progress : 0;
                return (
                  <View key={st.id} style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${Math.round(fill * 100)}%` }]} />
                  </View>
                );
              })}
            </View>

            <View style={styles.viewerTop}>
              <Avatar name={viewing.displayName} uri={viewing.avatarUrl} size={38} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>
                  {viewing.userId === user?.id ? 'My status' : viewing.displayName}
                </Text>
                <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>
                  {timeAgo(viewing.createdAt)} · {viewerIndex + 1}/{viewerQueue.length}
                </Text>
              </View>
              {(viewing.statusType === 'video' || viewing.audioUrl) ? (
                <TouchableOpacity onPress={() => setStatusMuted((m) => !m)} style={{ padding: 6 }}>
                  <Ionicons
                    name={statusMuted ? 'volume-mute' : 'volume-high'}
                    size={22}
                    color="#FFFFFF"
                  />
                </TouchableOpacity>
              ) : null}
              {viewing.userId === user?.id ? (
                <TouchableOpacity onPress={() => deleteStatus(viewing.id)} style={{ padding: 6 }}>
                  <Ionicons name="trash-outline" size={22} color="#FFFFFF" />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={closeViewer} style={{ padding: 6 }}>
                <Ionicons name="close" size={26} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              activeOpacity={1}
              style={styles.viewerBody}
              onPress={(e) => {
                if (e.nativeEvent.locationX < SCREEN_WIDTH * 0.35) goPrev();
                else goNext();
              }}
            >
              {viewing.statusType === 'video' ? (
                viewing.mediaUrl ? (
                  <>
                    <Video
                      ref={videoRef}
                      source={{ uri: viewing.mediaUrl }}
                      style={styles.viewerImg}
                      resizeMode={ResizeMode.CONTAIN}
                      shouldPlay={!viewersOpen}
                      isMuted={statusMuted}
                      positionMillis={(viewing.trimStartSeconds ?? 0) * 1000}
                      onPlaybackStatusUpdate={(st) => {
                        if (!st.isLoaded) return;
                        const startMs = (viewing.trimStartSeconds ?? 0) * 1000;
                        const durMs = viewing.durationSeconds
                          ? viewing.durationSeconds * 1000
                          : st.durationMillis ?? 30000;
                        const elapsed = Math.max(0, st.positionMillis - startMs);
                        setProgress(Math.min(1, elapsed / Math.max(1000, durMs)));
                        if (elapsed >= durMs || st.didJustFinish) {
                          goNext();
                        }
                      }}
                    />
                    {viewing.body ? (
                      <View style={styles.captionOverlay}>
                        <Text style={styles.captionText}>{viewing.body}</Text>
                      </View>
                    ) : null}
                  </>
                ) : (
                  <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 14 }}>
                    Status video URL missing. Pull down to refresh.
                  </Text>
                )
              ) : viewing.statusType === 'image' ? (
                viewing.mediaUrl && !imgError ? (
                  <>
                    <Image
                      source={{ uri: viewing.mediaUrl }}
                      style={styles.viewerImg}
                      resizeMode="contain"
                      onLoadStart={() => setImgLoading(true)}
                      onLoadEnd={() => setImgLoading(false)}
                      onError={(e) => {
                        setImgLoading(false);
                        setImgError(e.nativeEvent?.error || 'Failed to load image');
                      }}
                    />
                    {/* Applied Filter Tint Overlay */}
                    {viewing.filterName && viewing.filterName !== 'normal' ? (
                      <View
                        pointerEvents="none"
                        style={[
                          StyleSheet.absoluteFillObject,
                          { backgroundColor: getFilterTint(viewing.filterName) },
                        ]}
                      />
                    ) : null}
                    {imgLoading ? (
                      <ActivityIndicator
                        size="large"
                        color="#FFFFFF"
                        style={{ position: 'absolute' }}
                      />
                    ) : null}
                    {viewing.body ? (
                      <View style={styles.photoTextOverlay}>
                        <Text style={styles.photoTextOverlayLabel}>{viewing.body}</Text>
                      </View>
                    ) : null}
                    {viewing.audioTitle ? (
                      <View style={styles.musicPill}>
                        <Ionicons name="musical-notes" size={15} color="#FFFFFF" />
                        <Text style={styles.musicPillText} numberOfLines={1}>
                          {viewing.audioTitle}
                        </Text>
                      </View>
                    ) : null}
                  </>
                ) : (
                  <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 14, textAlign: 'center' }}>
                    {imgError || 'Status photo unavailable.'}
                  </Text>
                )
              ) : (
                <Text style={styles.viewerText}>{viewing.body}</Text>
              )}
            </TouchableOpacity>

            {viewing.userId === user?.id ? (
              <View style={styles.myFooterBar}>
                <TouchableOpacity
                  style={styles.viewerFooter}
                  onPress={() => openViewersList(viewing.id)}
                >
                  <Ionicons name="eye-outline" size={20} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 14, fontWeight: '700' }}>
                    {viewing.viewCount} {viewing.viewCount === 1 ? 'view' : 'views'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.viewerFooter}
                  onPress={() => shareStatus(viewing)}
                >
                  <Ionicons name="share-social-outline" size={18} color="#FFFFFF" />
                  <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>
                    {viewing.likeCount ?? 0} ❤️ · Share
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.replyBar}>
                <TextInput
                  style={styles.replyInput}
                  value={replyText}
                  onChangeText={setReplyText}
                  placeholder="Reply / comment..."
                  placeholderTextColor="rgba(255,255,255,0.65)"
                />
                {replyText.trim().length > 0 ? (
                  <TouchableOpacity
                    style={styles.iconCircle}
                    onPress={sendStatusReply}
                    disabled={sendingReply}
                  >
                    {sendingReply ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <Ionicons name="send" size={18} color="#FFFFFF" />
                    )}
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity
                  style={styles.iconCircle}
                  onPress={() => toggleLike(viewing)}
                >
                  <Ionicons
                    name={viewing.likedByMe ? 'heart' : 'heart-outline'}
                    size={22}
                    color={viewing.likedByMe ? '#FF4D67' : '#FFFFFF'}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.iconCircle}
                  onPress={() => shareStatus(viewing)}
                >
                  <Ionicons name="share-social-outline" size={20} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : null}
      </Modal>

      {/* Photo (+ Filter + Text Overlay + Song Start/Duration Trim) Composer Modal */}
      <Modal
        visible={Boolean(photoDraft)}
        animationType="slide"
        onRequestClose={() => !uploading && setPhotoDraft(null)}
      >
        <View style={styles.mediaComposer}>
          <View style={styles.composerTop}>
            <TouchableOpacity onPress={() => !uploading && setPhotoDraft(null)}>
              <Ionicons name="close" size={28} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '700' }}>Photo Status</Text>
            <TouchableOpacity onPress={pickSongForPhoto} disabled={uploading} style={styles.songBtn}>
              <Ionicons name="musical-notes" size={18} color="#FFFFFF" />
              <Text style={{ color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' }}>
                {pickedSong ? 'Change' : 'Add Song'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.previewStage}>
            {photoDraft ? (
              <>
                <Image source={{ uri: photoDraft.uri }} style={styles.previewMedia} resizeMode="contain" />
                {photoFilter !== 'normal' ? (
                  <View
                    pointerEvents="none"
                    style={[
                      StyleSheet.absoluteFillObject,
                      { backgroundColor: getFilterTint(photoFilter) },
                    ]}
                  />
                ) : null}
                {photoCaption.trim().length > 0 ? (
                  <View pointerEvents="none" style={styles.photoTextOverlay}>
                    <Text style={styles.photoTextOverlayLabel}>{photoCaption}</Text>
                  </View>
                ) : null}
              </>
            ) : null}
          </View>

          {/* Filter Picker Strip */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterStrip}
          >
            {PHOTO_FILTERS.map((f) => {
              const active = photoFilter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[styles.filterChip, active && { borderColor: colors.fab, backgroundColor: 'rgba(37,211,102,0.2)' }]}
                  onPress={() => setPhotoFilter(f.key)}
                >
                  <View
                    style={[
                      styles.filterSwatch,
                      { backgroundColor: f.tint === 'transparent' ? '#64748B' : f.tint },
                    ]}
                  />
                  <Text style={styles.filterLabel}>{f.label}</Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          {/* Song Trim Controls (Start from + Duration + Preview!) */}
          {pickedSong ? (
            <View style={styles.timeControls}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <TouchableOpacity onPress={togglePreviewSong} style={styles.playMiniBtn}>
                  <Ionicons name={previewPlaying ? 'pause' : 'play'} size={15} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={{ color: '#FFFFFF', flex: 1, fontSize: 13, fontWeight: '700' }} numberOfLines={1}>
                  ♪ {pickedSong.name}
                </Text>
                <TouchableOpacity onPress={() => setPickedSong(null)}>
                  <Ionicons name="close-circle" size={20} color="rgba(255,255,255,0.7)" />
                </TouchableOpacity>
              </View>
              <Text style={styles.timeLabel}>Song start from (sec):</Text>
              <View style={styles.timeChipsRow}>
                {['0', '10', '20', '30', '45', '60'].map((sec) => (
                  <TouchableOpacity
                    key={sec}
                    style={[styles.timeChip, songStartSec === sec && { backgroundColor: '#1D4ED8' }]}
                    onPress={() => setSongStartSec(sec)}
                  >
                    <Text style={styles.timeChipText}>{sec}s</Text>
                  </TouchableOpacity>
                ))}
                <TextInput
                  style={styles.timeInput}
                  value={songStartSec}
                  onChangeText={setSongStartSec}
                  keyboardType="number-pad"
                  placeholder="0"
                  placeholderTextColor="rgba(255,255,255,0.5)"
                  maxLength={3}
                />
              </View>
              <Text style={[styles.timeLabel, { marginTop: 6 }]}>Song duration (sec):</Text>
              <View style={styles.timeChipsRow}>
                {['15', '30', '45', '60'].map((sec) => (
                  <TouchableOpacity
                    key={sec}
                    style={[styles.timeChip, songDurationSec === sec && { backgroundColor: colors.fab }]}
                    onPress={() => setSongDurationSec(sec)}
                  >
                    <Text style={styles.timeChipText}>{sec}s</Text>
                  </TouchableOpacity>
                ))}
                <TextInput
                  style={styles.timeInput}
                  value={songDurationSec}
                  onChangeText={setSongDurationSec}
                  keyboardType="number-pad"
                  placeholder="30"
                  placeholderTextColor="rgba(255,255,255,0.5)"
                  maxLength={3}
                />
              </View>
            </View>
          ) : null}

          <View style={styles.mediaBottomBar}>
            <TextInput
              style={styles.mediaCaptionInput}
              value={photoCaption}
              onChangeText={setPhotoCaption}
              placeholder="Write text on photo..."
              placeholderTextColor="rgba(255,255,255,0.65)"
              maxLength={300}
            />
            <TouchableOpacity
              style={[styles.postMediaBtn, { backgroundColor: colors.fab }]}
              onPress={submitPhotoStatus}
              disabled={uploading}
            >
              {uploading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Ionicons name="send" size={20} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Video Status Composer Modal (with Start Time & Duration picker) */}
      <Modal
        visible={Boolean(videoDraft)}
        animationType="slide"
        onRequestClose={() => !uploading && setVideoDraft(null)}
      >
        <View style={styles.mediaComposer}>
          <View style={styles.composerTop}>
            <TouchableOpacity onPress={() => !uploading && setVideoDraft(null)}>
              <Ionicons name="close" size={28} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={{ color: '#FFFFFF', fontSize: 17, fontWeight: '700' }}>Video Status</Text>
            <View style={{ width: 28 }} />
          </View>
          {videoDraft ? (
            <Video
              ref={previewVideoRef}
              source={{ uri: videoDraft.uri }}
              style={styles.previewMedia}
              resizeMode={ResizeMode.CONTAIN}
              shouldPlay
              positionMillis={(parseInt(videoStartSec, 10) || 0) * 1000}
              onPlaybackStatusUpdate={(st) => {
                if (!st.isLoaded) return;
                const startMs = Math.max(0, (parseInt(videoStartSec, 10) || 0) * 1000);
                const maxMs = startMs + Math.max(1, (parseInt(videoDurationSec, 10) || 30) * 1000);
                if (st.positionMillis >= maxMs || st.didJustFinish) {
                  previewVideoRef.current?.setPositionAsync(startMs).catch(() => {});
                }
              }}
            />
          ) : null}
          <View style={styles.timeControls}>
            <Text style={styles.timeLabel}>Duration (how many seconds to show):</Text>
            <View style={styles.timeChipsRow}>
              {['15', '30', '45', '60'].map((sec) => {
                const active = videoDurationSec === sec;
                return (
                  <TouchableOpacity
                    key={sec}
                    style={[styles.timeChip, active && { backgroundColor: colors.fab }]}
                    onPress={() => setVideoDurationSec(sec)}
                  >
                    <Text style={styles.timeChipText}>{sec}s</Text>
                  </TouchableOpacity>
                );
              })}
              <TextInput
                style={styles.timeInput}
                value={videoDurationSec}
                onChangeText={setVideoDurationSec}
                keyboardType="number-pad"
                placeholder="sec"
                placeholderTextColor="rgba(255,255,255,0.5)"
                maxLength={3}
              />
            </View>
            <Text style={[styles.timeLabel, { marginTop: 8 }]}>Start from (seconds):</Text>
            <View style={styles.timeChipsRow}>
              {['0', '5', '10', '15', '30'].map((sec) => {
                const active = videoStartSec === sec;
                return (
                  <TouchableOpacity
                    key={sec}
                    style={[styles.timeChip, active && { backgroundColor: '#1D4ED8' }]}
                    onPress={() => setVideoStartSec(sec)}
                  >
                    <Text style={styles.timeChipText}>{sec}s</Text>
                  </TouchableOpacity>
                );
              })}
              <TextInput
                style={styles.timeInput}
                value={videoStartSec}
                onChangeText={setVideoStartSec}
                keyboardType="number-pad"
                placeholder="0"
                placeholderTextColor="rgba(255,255,255,0.5)"
                maxLength={3}
              />
            </View>
          </View>
          <View style={styles.mediaBottomBar}>
            <TextInput
              style={styles.mediaCaptionInput}
              value={videoCaption}
              onChangeText={setVideoCaption}
              placeholder="Add a caption..."
              placeholderTextColor="rgba(255,255,255,0.65)"
              maxLength={300}
            />
            <TouchableOpacity
              style={[styles.postMediaBtn, { backgroundColor: colors.fab }]}
              onPress={submitVideoStatus}
              disabled={uploading}
            >
              {uploading ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Ionicons name="send" size={20} color="#FFFFFF" />
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* WhatsApp-style Status Viewers Sheet */}
      <Modal
        visible={viewersOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setViewersOpen(false)}
      >
        <TouchableOpacity
          style={styles.sheetBackdrop}
          activeOpacity={1}
          onPress={() => setViewersOpen(false)}
        >
          <View style={[styles.viewersSheet, { backgroundColor: colors.surface }]}>
            <View style={[styles.sheetHeader, { borderBottomColor: colors.border }]}>
              <Ionicons name="eye-outline" size={20} color={colors.primary} />
              <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800', flex: 1 }}>
                Viewed by {viewers.length}
              </Text>
              <TouchableOpacity onPress={() => setViewersOpen(false)}>
                <Ionicons name="close" size={22} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            {loadingViewers ? (
              <View style={{ padding: 28, alignItems: 'center' }}>
                <ActivityIndicator color={colors.primary} />
              </View>
            ) : viewers.length === 0 ? (
              <Text style={{ color: colors.textMuted, textAlign: 'center', padding: 28 }}>
                No views yet.
              </Text>
            ) : (
              <FlatList
                data={viewers}
                keyExtractor={(v) => v.userId}
                renderItem={({ item }) => (
                  <View style={[styles.viewerRow, { borderBottomColor: colors.border }]}>
                    <Avatar name={item.displayName} uri={item.avatarUrl} size={42} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>
                        {item.displayName}
                      </Text>
                      <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                        {timeAgo(item.viewedAt)}
                      </Text>
                    </View>
                  </View>
                )}
              />
            )}
          </View>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
  ring: { position: 'relative', borderWidth: 2.5, borderRadius: 30, padding: 2 },
  plusBadge: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  name: { fontSize: 16, fontWeight: '700' },
  sectionTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6, paddingHorizontal: 16, paddingVertical: 10 },
  empty: { alignItems: 'center', paddingTop: 60, paddingHorizontal: 32 },
  fabSmall: {
    position: 'absolute',
    right: 24,
    bottom: 92,
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 20,
    width: 56,
    height: 56,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 5,
  },
  composer: { flex: 1, padding: 20, justifyContent: 'space-between' },
  composerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 12, paddingHorizontal: 12 },
  composerInput: { color: '#FFFFFF', fontSize: 28, fontWeight: '700', textAlign: 'center', maxHeight: 320 },
  composerSend: {
    alignSelf: 'flex-end',
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  viewer: { flex: 1, paddingTop: 14, paddingBottom: 16 },
  progressRow: {
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 10,
    paddingBottom: 8,
  },
  progressTrack: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.3)',
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#FFFFFF',
  },
  viewerTop: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingBottom: 6 },
  viewerBody: { flex: 1, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  viewerImg: { width: '100%', height: '100%' },
  viewerText: { color: '#FFFFFF', fontSize: 28, fontWeight: '700', textAlign: 'center', lineHeight: 38, paddingHorizontal: 24 },
  myFooterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    paddingTop: 8,
  },
  viewerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 24,
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  replyInput: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.16)',
    borderColor: 'rgba(255,255,255,0.35)',
    borderWidth: 1,
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 10,
    color: '#FFFFFF',
    fontSize: 14.5,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  viewersSheet: { borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '60%', paddingBottom: 20 },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  viewerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 11,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  myThumb: { width: 46, height: 46, borderRadius: 10 },
  mediaComposer: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'space-between',
    paddingVertical: 12,
  },
  previewStage: {
    flex: 1,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  previewMedia: {
    width: '100%',
    height: '100%',
  },
  filterStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    backgroundColor: 'rgba(255,255,255,0.1)',
  },
  filterSwatch: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.5)',
  },
  filterLabel: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  songBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
  },
  playMiniBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#25D366',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  mediaCaptionInput: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.16)',
    color: '#FFFFFF',
    borderRadius: 24,
    paddingHorizontal: 16,
    paddingVertical: 11,
    fontSize: 14.5,
  },
  postMediaBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeControls: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  timeLabel: {
    color: 'rgba(255,255,255,0.85)',
    fontSize: 11.5,
    fontWeight: '700',
    marginBottom: 4,
  },
  timeChipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  timeChip: {
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  timeChipText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  timeInput: {
    backgroundColor: 'rgba(255,255,255,0.16)',
    color: '#FFFFFF',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
    width: 52,
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '700',
  },
  photoTextOverlay: {
    position: 'absolute',
    bottom: 94,
    left: 20,
    right: 20,
    alignItems: 'center',
  },
  photoTextOverlayLabel: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.48)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 12,
    overflow: 'hidden',
  },
  musicPill: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.68)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    maxWidth: '82%',
  },
  musicPillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  captionOverlay: {
    position: 'absolute',
    bottom: 32,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(0,0,0,0.52)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
    alignItems: 'center',
  },
  captionText: {
    color: '#FFFFFF',
    fontSize: 14,
    textAlign: 'center',
  },
});
