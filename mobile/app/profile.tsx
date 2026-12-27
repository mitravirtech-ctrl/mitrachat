import React, { useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Avatar } from '../src/components/Avatar';
import { useAuth } from '../src/contexts/AuthContext';
import { useTheme } from '../src/contexts/ThemeContext';
import { apiRequest, uploadFileToPresignedUrl } from '../src/lib/api';

export default function ProfileScreen() {
  const { user, refreshUser } = useAuth();
  const { colors } = useTheme();
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [uniqueHandle, setUniqueHandle] = useState(user?.uniqueHandle || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    try {
      await apiRequest('PATCH', '/api/users/me/profile', {
        displayName: displayName.trim(),
        uniqueHandle: uniqueHandle.trim().toLowerCase(),
        bio: bio.trim(),
      });
      await refreshUser();
      Alert.alert('Saved', 'Your profile has been updated.');
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const uploadAvatarAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    setSaving(true);
    try {
      const signed = await apiRequest<{ uploadUrl: string; objectKey: string }>(
        'POST',
        '/api/users/me/avatar-upload-url',
        { fileName: asset.fileName || 'avatar.jpg', contentType: asset.mimeType || 'image/jpeg' }
      );
      await uploadFileToPresignedUrl(signed.uploadUrl, asset.uri, asset.mimeType || 'image/jpeg');
      await apiRequest('PATCH', '/api/users/me/profile', { avatarObjectKey: signed.objectKey });
      await refreshUser();
      Alert.alert('Updated', 'Profile picture updated!');
    } catch (err) {
      Alert.alert('Upload failed', err instanceof Error ? err.message : 'Could not update avatar.');
    } finally {
      setSaving(false);
    }
  };

  const pickFromGallery = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert('Permission needed', 'Allow photo access to update your profile picture.');
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      await uploadAvatarAsset(result.assets[0]);
    }
  };

  const takePhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return Alert.alert('Permission needed', 'Allow camera access to take a profile photo.');
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [1, 1],
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      await uploadAvatarAsset(result.assets[0]);
    }
  };

  const handleChangeAvatar = async () => {
    Alert.alert('Profile Photo (Crop & Edit)', 'Choose how to set your profile photo:', [
      { text: 'Take Photo', onPress: () => takePhoto() },
      { text: 'Choose from Gallery', onPress: () => pickFromGallery() },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return (
    <ScrollView contentContainerStyle={[styles.container, { backgroundColor: colors.background }]}>
      <TouchableOpacity style={styles.avatarWrap} onPress={handleChangeAvatar}>
        <Avatar name={displayName || 'User'} uri={user?.avatarUrl} size={96} />
        <Text style={{ color: colors.primary, fontWeight: '700', marginTop: 10 }}>Change Photo</Text>
      </TouchableOpacity>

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
        style={[styles.input, { backgroundColor: colors.surface, color: colors.text, borderColor: colors.border, minHeight: 80, textAlignVertical: 'top' }]}
        value={bio}
        onChangeText={setBio}
        multiline
      />

      <TouchableOpacity style={[styles.btn, { backgroundColor: colors.primary }]} onPress={handleSave} disabled={saving}>
        {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.btnText}>Save Changes</Text>}
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 20 },
  avatarWrap: { alignItems: 'center', marginVertical: 16 },
  label: { fontSize: 13, fontWeight: '600', marginTop: 14, marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 15 },
  btn: { marginTop: 26, paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  btnText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
