import React from 'react';
import {
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';

interface TermsModalProps {
  visible: boolean;
  onClose: () => void;
  onAccept?: () => void;
}

const TERMS_SECTIONS = [
  {
    title: '1. Private Messaging Platform',
    body: 'MitraChat is a private personal messaging application. By creating an account or using MitraChat, you agree to follow these Terms & Conditions and respect the privacy and safety of other members.',
  },
  {
    title: '2. Account & Eligibility',
    body: 'You must provide accurate information (name and valid email) and keep your password, App Lock PIN, and secret chat codes confidential. The app administrator may approve, suspend, or remove accounts that violate these rules.',
  },
  {
    title: '3. Acceptable Use',
    body: 'You agree not to use MitraChat for spam, harassment, fraud, impersonation, malware, illegal content, or sharing anyone else’s private information without consent. Users may block or report abusive accounts at any time.',
  },
  {
    title: '4. Data Storage & Privacy Model',
    body: 'Your profile, messages, call history, and status metadata are stored securely in MitraChat’s Neon PostgreSQL database. Uploaded photos, videos, voice notes, and documents are stored in private object storage and accessed via signed URLs. Note: End-to-end encryption (E2EE) is not enabled in v1; access is protected via HTTPS, server-side authorization, and account controls.',
  },
  {
    title: '5. Media, Calls & Permissions',
    body: 'Features such as profile photos, chat wallpapers, photo statuses, voice notes, and audio/video calls require Camera, Microphone, and Storage/Gallery permissions only when you choose to use them.',
  },
  {
    title: '6. Account Deletion & Changes',
    body: 'You can delete your account anytime from Settings → Privacy & Security → Delete My Account. You can also clear messages or delete chats directly from the app. These Terms may be updated as new features are added.',
  },
];

export function TermsModal({ visible, onClose, onAccept }: TermsModalProps) {
  const { colors } = useTheme();

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={[styles.header, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
          <Ionicons name="document-text-outline" size={22} color={colors.primary} />
          <Text style={[styles.headerTitle, { color: colors.text }]}>Terms & Conditions</Text>
          <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
            <Ionicons name="close" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.body}>
          <Text style={[styles.updated, { color: colors.textMuted }]}>
            Last updated: December 2026 · MitraChat
          </Text>

          {TERMS_SECTIONS.map((sec) => (
            <View
              key={sec.title}
              style={[styles.section, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <Text style={[styles.secTitle, { color: colors.text }]}>{sec.title}</Text>
              <Text style={[styles.secBody, { color: colors.textSecondary }]}>{sec.body}</Text>
            </View>
          ))}
        </ScrollView>

        <View style={[styles.footer, { backgroundColor: colors.surface, borderTopColor: colors.border }]}>
          {onAccept ? (
            <TouchableOpacity
              style={[styles.acceptBtn, { backgroundColor: colors.primary }]}
              onPress={() => {
                onAccept();
                onClose();
              }}
            >
              <Text style={styles.acceptText}>I Agree & Continue</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              style={[styles.acceptBtn, { backgroundColor: colors.primary }]}
              onPress={onClose}
            >
              <Text style={styles.acceptText}>Close</Text>
            </TouchableOpacity>
          )}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerTitle: { flex: 1, fontSize: 18, fontWeight: '800' },
  body: { padding: 16, gap: 12, paddingBottom: 28 },
  updated: { fontSize: 12, marginBottom: 4 },
  section: { borderRadius: 12, borderWidth: 1, padding: 14, gap: 6 },
  secTitle: { fontSize: 15, fontWeight: '700' },
  secBody: { fontSize: 13.5, lineHeight: 20 },
  footer: { padding: 16, borderTopWidth: StyleSheet.hairlineWidth },
  acceptBtn: { paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  acceptText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
});
