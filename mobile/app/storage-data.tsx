import React, { useEffect, useState } from 'react';
import {
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../src/contexts/ThemeContext';
import {
  DEFAULT_STORAGE_PREFS,
  MediaTypeFlags,
  StoragePrefs,
  clearMitraMediaCache,
  getMitraCacheSizeMB,
  getStoragePrefs,
  saveStoragePrefs,
} from '../src/lib/storagePrefs';

type SectionKey = 'autoDownloadMobile' | 'autoDownloadWifi' | 'saveToGallery';

export default function StorageDataScreen() {
  const { colors } = useTheme();
  const [prefs, setPrefs] = useState<StoragePrefs>(DEFAULT_STORAGE_PREFS);
  const [cacheMB, setCacheMB] = useState<number>(0);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    getStoragePrefs().then(setPrefs);
    getMitraCacheSizeMB().then(setCacheMB);
  }, []);

  const toggle = async (section: SectionKey, key: keyof MediaTypeFlags, value: boolean) => {
    const next: StoragePrefs = {
      ...prefs,
      [section]: {
        ...prefs[section],
        [key]: value,
      },
    };
    setPrefs(next);
    await saveStoragePrefs(next);
  };

  const handleClearCache = () => {
    Alert.alert(
      'Clear Media Cache',
      'This frees up space on your phone. Your messages and Neon cloud files stay safe.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: async () => {
            setClearing(true);
            await clearMitraMediaCache();
            const remaining = await getMitraCacheSizeMB();
            setCacheMB(remaining);
            setClearing(false);
            Alert.alert('Cleared', 'Temporary media cache cleared.');
          },
        },
      ]
    );
  };

  const ToggleRow = ({
    icon,
    label,
    desc,
    value,
    onChange,
  }: {
    icon: string;
    label: string;
    desc?: string;
    value: boolean;
    onChange: (val: boolean) => void;
  }) => (
    <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <Ionicons name={icon as any} size={20} color={colors.primary} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowLabel, { color: colors.text }]}>{label}</Text>
        {desc ? <Text style={[styles.rowDesc, { color: colors.textMuted }]}>{desc}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.primary }} />
    </View>
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}
    >
      {/* Storage usage & Clear cache */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.cardHeader}>
          <Ionicons name="folder-open-outline" size={22} color={colors.primary} />
          <View style={{ flex: 1 }}>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Local Cache Storage</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              Temporary media on this phone: {cacheMB} MB
            </Text>
          </View>
          <TouchableOpacity
            style={[styles.clearBtn, { borderColor: colors.danger }]}
            onPress={handleClearCache}
            disabled={clearing}
          >
            <Text style={{ color: colors.danger, fontSize: 12, fontWeight: '700' }}>
              {clearing ? 'Clearing...' : 'Clear Cache'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Auto-download on Mobile Data */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.sectionHeader, { color: colors.primary }]}>
          AUTO-DOWNLOAD (MOBILE DATA)
        </Text>
        <ToggleRow
          icon="image-outline"
          label="Photos"
          value={prefs.autoDownloadMobile.photos}
          onChange={(v) => toggle('autoDownloadMobile', 'photos', v)}
        />
        <ToggleRow
          icon="videocam-outline"
          label="Videos"
          value={prefs.autoDownloadMobile.videos}
          onChange={(v) => toggle('autoDownloadMobile', 'videos', v)}
        />
        <ToggleRow
          icon="document-text-outline"
          label="Documents & Files"
          value={prefs.autoDownloadMobile.documents}
          onChange={(v) => toggle('autoDownloadMobile', 'documents', v)}
        />
      </View>

      {/* Auto-download on Wi-Fi */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.sectionHeader, { color: colors.primary }]}>
          AUTO-DOWNLOAD (WI-FI)
        </Text>
        <ToggleRow
          icon="image-outline"
          label="Photos"
          value={prefs.autoDownloadWifi.photos}
          onChange={(v) => toggle('autoDownloadWifi', 'photos', v)}
        />
        <ToggleRow
          icon="videocam-outline"
          label="Videos"
          value={prefs.autoDownloadWifi.videos}
          onChange={(v) => toggle('autoDownloadWifi', 'videos', v)}
        />
        <ToggleRow
          icon="document-text-outline"
          label="Documents & Files"
          value={prefs.autoDownloadWifi.documents}
          onChange={(v) => toggle('autoDownloadWifi', 'documents', v)}
        />
      </View>

      {/* Save to Gallery (Telegram-style) */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.sectionHeader, { color: colors.primary }]}>
          SAVE TO GALLERY
        </Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 4 }}>
          Choose whether received media is saved to your phone&apos;s Gallery / Downloads (like Telegram). Keep OFF to save phone storage.
        </Text>
        <ToggleRow
          icon="images-outline"
          label="Save Photos to Gallery"
          desc="Automatically keep received photos in Gallery"
          value={prefs.saveToGallery.photos}
          onChange={(v) => toggle('saveToGallery', 'photos', v)}
        />
        <ToggleRow
          icon="film-outline"
          label="Save Videos to Gallery"
          desc="Automatically keep received videos in Gallery"
          value={prefs.saveToGallery.videos}
          onChange={(v) => toggle('saveToGallery', 'videos', v)}
        />
        <ToggleRow
          icon="download-outline"
          label="Save Documents & PDFs"
          desc="Auto-save received files to Downloads"
          value={prefs.saveToGallery.documents}
          onChange={(v) => toggle('saveToGallery', 'documents', v)}
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 6 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  cardTitle: { fontSize: 15, fontWeight: '700' },
  clearBtn: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  sectionHeader: { fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: { fontSize: 15, fontWeight: '600' },
  rowDesc: { fontSize: 11, marginTop: 2 },
});
