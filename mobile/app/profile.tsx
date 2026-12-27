import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Avatar } from '../src/components/Avatar';
import { useAuth } from '../src/contexts/AuthContext';
import { useTheme } from '../src/contexts/ThemeContext';
import { useAppLock } from '../src/contexts/AppLockContext';
import { apiRequest } from '../src/lib/api';

interface PendingAvatar {
  uri: string;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  fileName: string;
}

export default function ProfileScreen() {
  const { user, refreshUser } = useAuth();
  const { colors } = useTheme();
  const { setPickerActive } = useAppLock();
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [uniqueHandle, setUniqueHandle] = useState(user?.uniqueHandle || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  // Guaranteed in-app Crop / Fit / Zoom / Rotate editor state
  const [pending, setPending] = useState<PendingAvatar | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [fitMode, setFitMode] = useState<'cover' | 'contain'>('cover');

  const handleSave = async () => {
    setSaving(true);
    setStatusMsg(null);
    try {
      await apiRequest('PATCH', '/api/users/me/profile', {
        displayName: displayName.trim(),
        uniqueHandle: uniqueHandle.trim().toLowerCase(),
        bio: bio.trim(),
      });
      await refreshUser();
      setStatusMsg({ text: 'Profile saved successfully!' });
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Unable to save profile.',
        isError: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const openEditorWithAsset = (asset: ImagePicker.ImagePickerAsset) => {
    if (!asset.base64) {
      setStatusMsg({ text: 'Could not read image data. Please try another photo.', isError: true });
      return;
    }
    const rawMime = asset.mimeType || 'image/jpeg';
    const mimeType: 'image/jpeg' | 'image/png' | 'image/webp' =
      rawMime === 'image/png' ? 'image/png' : rawMime === 'image/webp' ? 'image/webp' : 'image/jpeg';

    setZoom(1);
    setRotation(0);
    setFitMode('cover');
    setPending({
      uri: asset.uri,
      base64: asset.base64,
      mimeType,
      fileName: asset.fileName || 'avatar.jpg',
    });
  };

  const pickFromGallery = async () => {
    setStatusMsg(null);
    setPickerActive(true);
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        setStatusMsg({ text: 'Allow photo library access to select a profile photo.', isError: true });
        return;
      }
      // Use our own guaranteed in-app Crop/Zoom/Fit/Rotate editor (allowsEditing:false ensures base64 is always returned!)
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.45,
        base64: true,
      });
      if (!result.canceled && result.assets[0]) {
        openEditorWithAsset(result.assets[0]);
      }
    } finally {
      setPickerActive(false);
    }
  };

  const takePhoto = async () => {
    setStatusMsg(null);
    setPickerActive(true);
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setStatusMsg({ text: 'Allow camera access to take a profile photo.', isError: true });
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: false,
        quality: 0.45,
        base64: true,
      });
      if (!result.canceled && result.assets[0]) {
        openEditorWithAsset(result.assets[0]);
      }
    } finally {
      setPickerActive(false);
    }
  };

  const handleUploadEditedAvatar = async () => {
    if (!pending) return;
    setSaving(true);
    setStatusMsg(null);
    try {
      await apiRequest('POST', '/api/users/me/avatar', {
        base64: pending.base64,
        contentType: pending.mimeType,
        fileName: pending.fileName,
      });
      await refreshUser();
      setPending(null);
      setStatusMsg({ text: 'Profile photo updated!' });
      Alert.alert('Updated', 'Your profile photo is now live across MitraChat!');
    } catch (err) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Photo upload failed.',
        isError: true,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.avatarWrap}>
        <Avatar name={displayName || 'User'} uri={user?.avatarUrl} size={108} />
        <View style={styles.photoBtns}>
          <TouchableOpacity
            style={[styles.photoBtn, { backgroundColor: colors.primary }]}
            onPress={pickFromGallery}
            disabled={saving}
          >
            <Ionicons name="images-outline" size={16} color="#FFFFFF" />
            <Text style={styles.photoBtnText}>Gallery (Crop)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.photoBtn, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}
            onPress={takePhoto}
            disabled={saving}
          >
            <Ionicons name="camera-outline" size={16} color={colors.text} />
            <Text style={[styles.photoBtnText, { color: colors.text }]}>Camera</Text>
          </TouchableOpacity>
        </View>
      </View>

      {statusMsg ? (
        <View
          style={[
            styles.banner,
            {
              backgroundColor: statusMsg.isError ? '#FDECEC' : colors.primaryLight,
              borderColor: statusMsg.isError ? colors.danger : colors.primary,
            },
          ]}
        >
          <Text
            style={{
              color: statusMsg.isError ? colors.danger : colors.primary,
              fontSize: 13,
              fontWeight: '600',
            }}
          >
            {statusMsg.text}
          </Text>
        </View>
      ) : null}

      <Text style={[styles.label, { color: colors.textSecondary }]}>Display Name</Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border }]}
        value={displayName}
        onChangeText={setDisplayName}
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>Unique Handle</Text>
      <TextInput
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border }]}
        value={uniqueHandle}
        onChangeText={setUniqueHandle}
        autoCapitalize="none"
      />

      <Text style={[styles.label, { color: colors.textSecondary }]}>Bio</Text>
      <TextInput
        style={[
          styles.input,
          { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border, minHeight: 80, textAlignVertical: 'top' },
        ]}
        value={bio}
        onChangeText={setBio}
        multiline
      />

      <TouchableOpacity style={[styles.btn, { backgroundColor: colors.primary }]} onPress={handleSave} disabled={saving}>
        {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.btnText}>Save Changes</Text>}
      </TouchableOpacity>

      {/* In-app Crop / Fit / Zoom / Rotate Editor Modal */}
      <Modal visible={Boolean(pending)} animationType="slide" onRequestClose={() => setPending(null)}>
        <View style={styles.editor}>
          <View style={styles.editorTop}>
            <TouchableOpacity onPress={() => setPending(null)}>
              <Ionicons name="close" size={28} color="#FFFFFF" />
            </TouchableOpacity>
            <Text style={styles.editorTitle}>Adjust Profile Photo</Text>
            <TouchableOpacity onPress={handleUploadEditedAvatar} disabled={saving}>
              {saving ? (
                <ActivityIndicator color="#25D366" />
              ) : (
                <Text style={{ color: '#25D366', fontSize: 16, fontWeight: '800' }}>Save</Text>
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.previewArea}>
            <View style={styles.circleFrame}>
              {pending ? (
                <Image
                  source={{ uri: pending.uri }}
                  resizeMode={fitMode}
                  style={{
                    width: 260,
                    height: 260,
                    transform: [{ scale: zoom }, { rotate: `${rotation}deg` }],
                  }}
                />
              ) : null}
            </View>
            <Text style={styles.hint}>Preview inside your circular profile frame</Text>
          </View>

          <View style={styles.editorControls}>
            <TouchableOpacity style={styles.ctrlBtn} onPress={() => setZoom((z) => Math.max(0.7, +(z - 0.15).toFixed(2)))}>
              <Ionicons name="remove-circle-outline" size={24} color="#FFFFFF" />
              <Text style={styles.ctrlTxt}>Zoom Out</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ctrlBtn} onPress={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}>
              <Ionicons name="add-circle-outline" size={24} color="#FFFFFF" />
              <Text style={styles.ctrlTxt}>Zoom In</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ctrlBtn} onPress={() => setFitMode((m) => (m === 'cover' ? 'contain' : 'cover'))}>
              <Ionicons name="expand-outline" size={24} color="#FFFFFF" />
              <Text style={styles.ctrlTxt}>{fitMode === 'cover' ? 'Fit Full' : 'Fill Crop'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ctrlBtn} onPress={() => setRotation((r) => (r + 90) % 360)}>
              <Ionicons name="refresh-outline" size={24} color="#FFFFFF" />
              <Text style={styles.ctrlTxt}>Rotate</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 20 },
  avatarWrap: { alignItems: 'center', marginVertical: 14, gap: 14 },
  photoBtns: { flexDirection: 'row', gap: 10 },
  photoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
  },
  photoBtnText: { color: '#FFFFFF', fontSize: 13, fontWeight: '700' },
  banner: { marginBottom: 8, padding: 12, borderRadius: 10, borderWidth: 1 },
  label: { fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  btn: { marginTop: 26, paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  btnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
  editor: { flex: 1, backgroundColor: '#0B141A', justifyContent: 'space-between', paddingTop: 48, paddingBottom: 30 },
  editorTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18 },
  editorTitle: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  previewArea: { alignItems: 'center', gap: 18 },
  circleFrame: {
    width: 260,
    height: 260,
    borderRadius: 130,
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: '#25D366',
    backgroundColor: '#111B21',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: { color: 'rgba(255,255,255,0.7)', fontSize: 13 },
  editorControls: { flexDirection: 'row', justifyContent: 'space-around', paddingHorizontal: 12 },
  ctrlBtn: { alignItems: 'center', gap: 4 },
  ctrlTxt: { color: '#FFFFFF', fontSize: 11, fontWeight: '600' },
});
