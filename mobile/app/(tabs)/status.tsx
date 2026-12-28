import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  RefreshControl,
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
import { Avatar } from '../../src/components/Avatar';
import { useAuth } from '../../src/contexts/AuthContext';
import { useTheme } from '../../src/contexts/ThemeContext';
import { useAppLock } from '../../src/contexts/AppLockContext';
import { apiRequest } from '../../src/lib/api';

interface StatusItem {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  statusType: 'text' | 'image';
  body: string;
  bgColor: string;
  mediaUrl: string | null;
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

const BG_COLORS = ['#008069', '#1D4ED8', '#7C3AED', '#BE123C', '#C2410C', '#0F172A'];

function timeAgo(iso: string) {
  const diffMin = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (diffMin < 1) return 'Just now';
  if (diffMin < 60) return `${diffMin}m ago`;
  const h = Math.floor(diffMin / 60);
  return `${h}h ago`;
}

export default function StatusScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const { setPickerActive } = useAppLock();
  const [myStatuses, setMyStatuses] = useState<StatusItem[]>([]);
  const [recentStatuses, setRecentStatuses] = useState<StatusItem[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [composerOpen, setComposerOpen] = useState(false);
  const [draftText, setDraftText] = useState('');
  const [bgIndex, setBgIndex] = useState(0);

  const [viewing, setViewing] = useState<StatusItem | null>(null);
  const [imgLoading, setImgLoading] = useState(false);
  const [imgError, setImgError] = useState<string | null>(null);
  const [imgZoom, setImgZoom] = useState(1);
  const [viewersOpen, setViewersOpen] = useState(false);
  const [viewers, setViewers] = useState<StatusViewer[]>([]);
  const [loadingViewers, setLoadingViewers] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const toggleLike = async (item: StatusItem) => {
    const nextLiked = !item.likedByMe;
    const nextCount = Math.max(0, (item.likeCount ?? 0) + (nextLiked ? 1 : -1));
    setViewing((prev) =>
      prev && prev.id === item.id ? { ...prev, likedByMe: nextLiked, likeCount: nextCount } : prev
    );
    try {
      const res = await apiRequest<{ liked: boolean; likeCount: number }>(
        'POST',
        `/api/statuses/${item.id}/like`,
        {}
      );
      setViewing((prev) =>
        prev && prev.id === item.id
          ? { ...prev, likedByMe: res.liked, likeCount: res.likeCount }
          : prev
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
    const text = replyText.trim();
    setSendingReply(true);
    try {
      const conv = await apiRequest<{ conversationId: string }>(
        'POST',
        '/api/conversations/direct',
        { peerUserId: viewing.userId }
      );
      const quote =
        viewing.statusType === 'text'
          ? `"${viewing.body.slice(0, 40)}"`
          : 'your photo status';
      await apiRequest('POST', `/api/messages/conversation/${conv.conversationId}`, {
        messageType: 'text',
        body: `Replied to ${quote}: ${text}`,
      });
      setReplyText('');
      Alert.alert('Reply Sent', `Your comment was sent to ${viewing.displayName}.`);
    } catch (err) {
      Alert.alert('Failed', err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const openViewersList = async (statusId: string) => {
    setViewersOpen(true);
    setLoadingViewers(true);
    try {
      const res = await apiRequest<{ viewers: StatusViewer[] }>(
        'GET',
        `/api/statuses/${statusId}/viewers`
      );
      setViewers(res.viewers);
    } catch {
      setViewers([]);
    } finally {
      setLoadingViewers(false);
    }
  };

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

  const postPhotoStatus = async () => {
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
      setUploading(true);

      // Resize to 960px JPEG (~80-150 KB) for crisp, fast, 100% reliable upload on Android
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

      await apiRequest('POST', '/api/statuses/photo', {
        base64: compressed.base64,
        contentType: 'image/jpeg',
        fileName: (asset.fileName || 'status.jpg').replace(/\.[^.]+$/, '') + '.jpg',
        body: '',
      });

      await loadStatuses();
      Alert.alert('Status Posted', 'Your photo status is now live for 24 hours!');
    } catch (err) {
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Could not post photo status.');
    } finally {
      setUploading(false);
      setPickerActive(false);
    }
  };

  const openViewer = async (item: StatusItem) => {
    setImgError(null);
    setImgZoom(1);
    setImgLoading(item.statusType === 'image' && Boolean(item.mediaUrl));
    setViewing(item);
    if (item.userId !== user?.id && !item.viewedByMe) {
      await apiRequest('POST', `/api/statuses/${item.id}/view`, {}).catch(() => {});
      loadStatuses();
    }
  };

  const deleteStatus = async (id: string) => {
    await apiRequest('DELETE', `/api/statuses/${id}`).catch(() => {});
    setViewing(null);
    loadStatuses();
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <TouchableOpacity
        style={[styles.row, { backgroundColor: colors.surface }]}
        onPress={() => (myStatuses.length > 0 ? openViewer(myStatuses[0]) : setComposerOpen(true))}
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
              ? `${myStatuses.length} active · ${myStatuses[0].viewCount} views · ${timeAgo(myStatuses[0].createdAt)}`
              : 'Tap to add status update (24h)'}
          </Text>
        </View>
      </TouchableOpacity>

      <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>RECENT UPDATES</Text>

      <FlatList
        data={recentStatuses}
        keyExtractor={(item) => item.id}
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
        renderItem={({ item }) => (
          <TouchableOpacity
            style={[styles.row, { backgroundColor: colors.surface }]}
            onPress={() => openViewer(item)}
          >
            <View style={[styles.ring, { borderColor: item.viewedByMe ? colors.textMuted : colors.fab }]}>
              <Avatar name={item.displayName} uri={item.avatarUrl} size={48} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.name, { color: colors.text }]}>{item.displayName}</Text>
              <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2 }}>
                {item.statusType === 'image' ? '📷 Photo' : item.body.slice(0, 32)} · {timeAgo(item.createdAt)}
              </Text>
            </View>
          </TouchableOpacity>
        )}
      />

      <TouchableOpacity
        style={[styles.fabSmall, { backgroundColor: colors.surfaceAlt }]}
        onPress={() => setComposerOpen(true)}
      >
        <Ionicons name="pencil" size={20} color={colors.text} />
      </TouchableOpacity>
      <TouchableOpacity
        style={[styles.fab, { backgroundColor: colors.fab }]}
        onPress={postPhotoStatus}
        disabled={uploading}
      >
        {uploading ? (
          <ActivityIndicator color="#FFFFFF" />
        ) : (
          <Ionicons name="camera" size={24} color="#FFFFFF" />
        )}
      </TouchableOpacity>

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

      {/* Full-Screen Status Viewer */}
      <Modal visible={Boolean(viewing)} animationType="fade" onRequestClose={() => setViewing(null)}>
        {viewing ? (
          <TouchableOpacity
            activeOpacity={1}
            style={[styles.viewer, { backgroundColor: viewing.statusType === 'text' ? viewing.bgColor : '#000000' }]}
            onPress={() => setViewing(null)}
          >
            <View style={styles.viewerTop}>
              <Avatar name={viewing.displayName} uri={viewing.avatarUrl} size={38} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>
                  {viewing.userId === user?.id ? 'My status' : viewing.displayName}
                </Text>
                <Text style={{ color: 'rgba(255,255,255,0.8)', fontSize: 12 }}>
                  {timeAgo(viewing.createdAt)}
                </Text>
              </View>
              {viewing.userId === user?.id ? (
                <TouchableOpacity onPress={() => deleteStatus(viewing.id)} style={{ padding: 6 }}>
                  <Ionicons name="trash-outline" size={22} color="#FFFFFF" />
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={() => setViewing(null)} style={{ padding: 6 }}>
                <Ionicons name="close" size={26} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <View style={styles.viewerBody}>
              {viewing.statusType === 'image' ? (
                viewing.mediaUrl && !imgError ? (
                  <>
                    <Image
                      source={{ uri: viewing.mediaUrl }}
                      style={[
                        styles.viewerImg,
                        { transform: [{ scale: imgZoom }] },
                      ]}
                      resizeMode="contain"
                      onLoadStart={() => setImgLoading(true)}
                      onLoadEnd={() => setImgLoading(false)}
                      onError={(e) => {
                        setImgLoading(false);
                        setImgError(e.nativeEvent?.error || 'Failed to load image');
                      }}
                    />
                    {imgLoading ? (
                      <ActivityIndicator
                        size="large"
                        color="#FFFFFF"
                        style={{ position: 'absolute' }}
                      />
                    ) : (
                      <View style={styles.zoomBar}>
                        <TouchableOpacity
                          style={styles.zoomBtn}
                          onPress={() => setImgZoom((z) => Math.max(1, +(z - 0.4).toFixed(1)))}
                        >
                          <Ionicons name="remove" size={20} color="#FFFFFF" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.zoomBtn}
                          onPress={() => setImgZoom((z) => (z === 1 ? 2 : 1))}
                        >
                          <Text style={{ color: '#FFFFFF', fontSize: 12, fontWeight: '700' }}>
                            {imgZoom.toFixed(1)}×
                          </Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.zoomBtn}
                          onPress={() => setImgZoom((z) => Math.min(3.4, +(z + 0.4).toFixed(1)))}
                        >
                          <Ionicons name="add" size={20} color="#FFFFFF" />
                        </TouchableOpacity>
                      </View>
                    )}
                  </>
                ) : (
                  <View style={{ alignItems: 'center', gap: 10, paddingHorizontal: 20 }}>
                    <Ionicons name="image-outline" size={48} color="rgba(255,255,255,0.65)" />
                    <Text style={{ color: 'rgba(255,255,255,0.85)', fontSize: 14, textAlign: 'center' }}>
                      {imgError
                        ? `Could not load status: ${imgError}`
                        : 'Status photo URL missing. Pull down to refresh.'}
                    </Text>
                    <TouchableOpacity
                      style={styles.viewerFooter}
                      onPress={() => {
                        setImgError(null);
                        loadStatuses();
                      }}
                    >
                      <Ionicons name="refresh" size={16} color="#FFFFFF" />
                      <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }}>Retry</Text>
                    </TouchableOpacity>
                  </View>
                )
              ) : (
                <Text style={styles.viewerText}>{viewing.body}</Text>
              )}
            </View>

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
          </TouchableOpacity>
        ) : null}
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
  sectionTitle: { fontSize: 12, fontWeight: '700', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  empty: { alignItems: 'center', paddingTop: 80, paddingHorizontal: 32 },
  fabSmall: {
    position: 'absolute',
    right: 25,
    bottom: 92,
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
  },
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
  composer: { flex: 1, justifyContent: 'space-between', padding: 24, paddingTop: 48 },
  composerTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  composerInput: { color: '#FFFFFF', fontSize: 28, fontWeight: '700', textAlign: 'center' },
  composerSend: {
    alignSelf: 'flex-end',
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewer: { flex: 1, justifyContent: 'space-between', paddingTop: 44, paddingBottom: 28 },
  viewerTop: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 },
  viewerBody: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  viewerImg: { width: '100%', height: '100%' },
  zoomBar: {
    position: 'absolute',
    bottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  zoomBtn: {
    minWidth: 32,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
  },
  viewerText: { color: '#FFFFFF', fontSize: 28, fontWeight: '700', textAlign: 'center', lineHeight: 38 },
  viewerFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderRadius: 20,
  },
  myFooterBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
  },
  replyInput: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(255,255,255,0.18)',
    color: '#FFFFFF',
    fontSize: 14,
  },
  iconCircle: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  viewersSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '55%',
    paddingBottom: 20,
  },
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
});
