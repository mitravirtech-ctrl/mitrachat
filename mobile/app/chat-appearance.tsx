import React, { useEffect, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../src/contexts/ThemeContext';
import {
  ChatFontStyleId,
  ChatTypography,
  DEFAULT_TYPOGRAPHY,
  FONT_SIZE_PRESETS,
  FONT_STYLE_OPTIONS,
  getChatTypography,
  resolveFontFamily,
  saveChatTypography,
} from '../src/lib/chatTypography';

export default function ChatAppearanceScreen() {
  const { colors } = useTheme();
  const [typo, setTypo] = useState<ChatTypography>(DEFAULT_TYPOGRAPHY);

  useEffect(() => {
    getChatTypography().then(setTypo);
  }, []);

  const update = async (patch: Partial<ChatTypography>) => {
    const next: ChatTypography = {
      ...typo,
      ...patch,
    };
    setTypo(next);
    await saveChatTypography(next);
  };

  const fontFamily = resolveFontFamily(typo.fontStyle);
  const lineHeight = Math.round(typo.fontSize * 1.38);

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 40 }}
    >
      {/* Live Preview */}
      <View
        style={[
          styles.previewBox,
          { backgroundColor: colors.chatWallpaper, borderColor: colors.border },
        ]}
      >
        <Text style={[styles.previewLabel, { color: colors.textMuted }]}>LIVE PREVIEW</Text>
        <View style={[styles.bubbleIn, { backgroundColor: colors.bubbleIncoming }]}>
          <Text
            style={{
              color: colors.bubbleIncomingText,
              fontSize: typo.fontSize,
              lineHeight,
              fontFamily,
            }}
          >
            Hey! How does this font look?
          </Text>
        </View>
        <View style={[styles.bubbleOut, { backgroundColor: colors.bubbleOutgoing }]}>
          <Text
            style={{
              color: colors.bubbleOutgoingText,
              fontSize: typo.fontSize,
              lineHeight,
              fontFamily,
            }}
          >
            Super clean and easy to read!
          </Text>
        </View>
      </View>

      {/* Font Size Controls */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.rowBetween}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Chat Font Size</Text>
          <Text style={{ color: colors.primary, fontWeight: '800', fontSize: 15 }}>
            {typo.fontSize} px
          </Text>
        </View>

        <View style={styles.stepperRow}>
          <TouchableOpacity
            style={[styles.stepBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
            onPress={() => update({ fontSize: Math.max(12, typo.fontSize - 1) })}
          >
            <Ionicons name="remove" size={22} color={colors.text} />
            <Text style={{ color: colors.text, fontWeight: '700' }}>A-</Text>
          </TouchableOpacity>
          <View style={styles.sizeBar}>
            <View
              style={[
                styles.sizeBarFill,
                {
                  backgroundColor: colors.primary,
                  width: `${((typo.fontSize - 12) / 12) * 100}%`,
                },
              ]}
            />
          </View>
          <TouchableOpacity
            style={[styles.stepBtn, { backgroundColor: colors.surfaceAlt, borderColor: colors.border }]}
            onPress={() => update({ fontSize: Math.min(24, typo.fontSize + 1) })}
          >
            <Text style={{ color: colors.text, fontWeight: '700' }}>A+</Text>
            <Ionicons name="add" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>

        <View style={styles.presetsRow}>
          {FONT_SIZE_PRESETS.map((p) => {
            const active = typo.fontSize === p.value;
            return (
              <TouchableOpacity
                key={p.label}
                onPress={() => update({ fontSize: p.value })}
                style={[
                  styles.presetChip,
                  {
                    backgroundColor: active ? colors.primary : colors.surfaceAlt,
                    borderColor: active ? colors.primary : colors.border,
                  },
                ]}
              >
                <Text
                  style={{
                    color: active ? '#FFFFFF' : colors.text,
                    fontWeight: '700',
                    fontSize: 13,
                  }}
                >
                  {p.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* Font Style Picker */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, { color: colors.text, marginBottom: 6 }]}>
          Chat Font Style
        </Text>
        {FONT_STYLE_OPTIONS.map((opt) => {
          const active = typo.fontStyle === opt.id;
          const optFamily = resolveFontFamily(opt.id as ChatFontStyleId);
          return (
            <TouchableOpacity
              key={opt.id}
              onPress={() => update({ fontStyle: opt.id })}
              style={[
                styles.styleRow,
                {
                  borderColor: active ? colors.primary : colors.border,
                  backgroundColor: active ? colors.primaryLight : colors.surfaceAlt,
                },
              ]}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    color: active ? colors.primary : colors.text,
                    fontSize: 15,
                    fontWeight: '700',
                  }}
                >
                  {opt.label}
                </Text>
                <Text
                  style={{
                    color: colors.textSecondary,
                    fontSize: 14,
                    fontFamily: optFamily,
                    marginTop: 2,
                  }}
                >
                  {opt.sample}
                </Text>
              </View>
              {active ? (
                <Ionicons name="checkmark-circle" size={24} color={colors.primary} />
              ) : (
                <Ionicons name="ellipse-outline" size={22} color={colors.textMuted} />
              )}
            </TouchableOpacity>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  previewBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  previewLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.7 },
  bubbleIn: {
    alignSelf: 'flex-start',
    maxWidth: '82%',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  bubbleOut: {
    alignSelf: 'flex-end',
    maxWidth: '82%',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  card: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 12 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { fontSize: 15, fontWeight: '800' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
  },
  sizeBar: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(128,128,128,0.25)',
    overflow: 'hidden',
  },
  sizeBarFill: { height: '100%', borderRadius: 4 },
  presetsRow: { flexDirection: 'row', gap: 8 },
  presetChip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  styleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1.5,
  },
});
