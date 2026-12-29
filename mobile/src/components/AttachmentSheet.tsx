import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';

export type AttachmentAction = 'document' | 'camera' | 'gallery' | 'audio' | 'location' | 'contact';

interface AttachmentOption {
  key: AttachmentAction;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}

const OPTIONS: AttachmentOption[] = [
  { key: 'document', label: 'Document', icon: 'document-text', color: '#7F66FF' },
  { key: 'camera', label: 'Camera', icon: 'camera', color: '#FF2E74' },
  { key: 'gallery', label: 'Gallery', icon: 'images', color: '#C861FA' },
  { key: 'audio', label: 'Audio', icon: 'headset', color: '#F86D14' },
  { key: 'location', label: 'Location', icon: 'location', color: '#1FA855' },
  { key: 'contact', label: 'Contact', icon: 'person', color: '#00A5F4' },
];

interface AttachmentSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (action: AttachmentAction) => void;
}

export function AttachmentSheet({ visible, onClose, onSelect }: AttachmentSheetProps) {
  const { colors, isDark } = useTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose}>
        <TouchableOpacity
          activeOpacity={1}
          style={[
            styles.card,
            {
              backgroundColor: isDark ? '#1F2C34' : colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.grid}>
            {OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.key}
                style={styles.item}
                activeOpacity={0.75}
                onPress={() => {
                  onClose();
                  onSelect(opt.key);
                }}
              >
                <View style={[styles.circle, { backgroundColor: opt.color }]}>
                  <Ionicons name={opt.icon} size={26} color="#FFFFFF" />
                </View>
                <Text style={[styles.label, { color: colors.text }]}>{opt.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </TouchableOpacity>
      </TouchableOpacity>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
    paddingHorizontal: 12,
    paddingBottom: 74,
  },
  card: {
    borderRadius: 20,
    borderWidth: StyleSheet.hairlineWidth,
    paddingVertical: 22,
    paddingHorizontal: 12,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-around',
    rowGap: 20,
  },
  item: {
    width: '30%',
    alignItems: 'center',
    gap: 8,
  },
  circle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    shadowColor: '#000',
    shadowOpacity: 0.16,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 2 },
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
  },
});
