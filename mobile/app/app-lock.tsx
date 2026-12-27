import React, { useState } from 'react';
import { Alert, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppLock } from '../src/contexts/AppLockContext';
import { useTheme } from '../src/contexts/ThemeContext';

const TIMEOUT_OPTIONS = [
  { label: 'Immediately (as soon as you leave app)', value: 0 },
  { label: 'After 1 minute', value: 60 },
  { label: 'After 5 minutes', value: 300 },
  { label: 'After 15 minutes', value: 900 },
  { label: 'After 30 minutes', value: 1800 },
];

export default function AppLockSettingsScreen() {
  const {
    settings,
    hasPin,
    hasSecretCode,
    biometricAvailable,
    setPin,
    setSecretCode,
    updateSettings,
    disableAppLock,
    lockNow,
  } = useAppLock();
  const { colors } = useTheme();
  const [pinInput, setPinInput] = useState('');
  const [confirmInput, setConfirmInput] = useState('');
  const [showPinForm, setShowPinForm] = useState(!hasPin);
  const [secretInput, setSecretInput] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const handleSaveSecretCode = async () => {
    const cleaned = secretInput.trim();
    if (cleaned.length < 3) {
      setStatusMsg('Secret code must be at least 3 characters (e.g. 7860 or a word).');
      return;
    }
    await setSecretCode(cleaned);
    await updateSettings({ hideLockedFolder: true });
    setSecretInput('');
    setStatusMsg('Secret code saved! Type it in the Chats search bar to open hidden chats.');
  };

  const handleSavePin = async () => {
    if (!/^\d{4}$/.test(pinInput)) {
      Alert.alert('Invalid PIN', 'Enter exactly 4 digits.');
      return;
    }
    if (pinInput !== confirmInput) {
      Alert.alert('PIN mismatch', 'Both PIN fields must match.');
      return;
    }
    await setPin(pinInput);
    setPinInput('');
    setConfirmInput('');
    setShowPinForm(false);
    Alert.alert('App Lock Enabled', 'MitraChat is now protected with your 4-digit PIN.');
  };

  const handleToggleLock = async (next: boolean) => {
    if (next && !hasPin) {
      setShowPinForm(true);
      Alert.alert('Set a PIN first', 'Create a 4-digit PIN below to turn on App Lock.');
      return;
    }
    if (!next) {
      Alert.alert('Disable App Lock', 'Turn off PIN and biometric lock for MitraChat?', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Turn Off', style: 'destructive', onPress: () => disableAppLock() },
      ]);
      return;
    }
    await updateSettings({ enabled: true });
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ padding: 16, gap: 14 }}>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700' }}>App Lock</Text>
            <Text style={{ color: colors.textSecondary, fontSize: 12, marginTop: 2 }}>
              Require PIN or fingerprint to open MitraChat
            </Text>
          </View>
          <Switch value={settings.enabled} onValueChange={handleToggleLock} trackColor={{ true: colors.primary }} />
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '600' }}>Unlock with Fingerprint / Face</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              {biometricAvailable ? 'Biometric sensor available on this device' : 'No biometric enrolled on this device'}
            </Text>
          </View>
          <Switch
            value={settings.biometricEnabled}
            disabled={!biometricAvailable}
            onValueChange={(v) => updateSettings({ biometricEnabled: v })}
            trackColor={{ true: colors.primary }}
          />
        </View>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>Automatically Lock</Text>
        <Text style={{ color: colors.textMuted, fontSize: 12, marginBottom: 4 }}>
          MitraChat locks automatically after this time when you leave the app or turn off your screen.
        </Text>
        {TIMEOUT_OPTIONS.map((opt) => (
          <TouchableOpacity
            key={opt.value}
            style={styles.optRow}
            onPress={() => updateSettings({ autoLockSeconds: opt.value })}
          >
            <Text style={{ color: colors.text, fontSize: 14, flex: 1 }}>{opt.label}</Text>
            {settings.autoLockSeconds === opt.value ? (
              <Ionicons name="checkmark-circle" size={22} color={colors.primary} />
            ) : (
              <Ionicons name="ellipse-outline" size={22} color={colors.textMuted} />
            )}
          </TouchableOpacity>
        ))}
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <TouchableOpacity style={styles.row} onPress={() => setShowPinForm(!showPinForm)}>
          <Text style={{ color: colors.primary, fontSize: 15, fontWeight: '700', flex: 1 }}>
            {hasPin ? 'Change 4-Digit PIN' : 'Set 4-Digit PIN'}
          </Text>
          <Ionicons name={showPinForm ? 'chevron-up' : 'chevron-down'} size={20} color={colors.primary} />
        </TouchableOpacity>

        {showPinForm ? (
          <View style={{ gap: 10, marginTop: 6 }}>
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
              value={pinInput}
              onChangeText={(t) => setPinInput(t.replace(/\D/g, '').slice(0, 4))}
              placeholder="Enter 4-digit PIN"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
            />
            <TextInput
              style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border }]}
              value={confirmInput}
              onChangeText={(t) => setConfirmInput(t.replace(/\D/g, '').slice(0, 4))}
              placeholder="Confirm 4-digit PIN"
              placeholderTextColor={colors.textMuted}
              keyboardType="number-pad"
              secureTextEntry
              maxLength={4}
            />
            <TouchableOpacity style={[styles.saveBtn, { backgroundColor: colors.primary }]} onPress={handleSavePin}>
              <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 15 }}>Save PIN & Enable Lock</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.text, fontSize: 15, fontWeight: '700' }}>Hide Locked Chats Folder</Text>
            <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
              Completely hides "Locked chats" from Chats & Settings. Type your Secret Code (or PIN) in the Chats search bar to open hidden chats.
            </Text>
          </View>
          <Switch
            value={settings.hideLockedFolder}
            onValueChange={(v) => updateSettings({ hideLockedFolder: v })}
            trackColor={{ true: colors.primary }}
          />
        </View>

        <View style={[styles.divider, { backgroundColor: colors.border }]} />

        <Text style={{ color: colors.text, fontSize: 14, fontWeight: '700' }}>
          {hasSecretCode ? 'Change Secret Code' : 'Set Secret Code'}
        </Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.inputBg, color: colors.text, borderColor: colors.border, letterSpacing: 1 }]}
          value={secretInput}
          onChangeText={(t) => {
            setSecretInput(t);
            setStatusMsg('');
          }}
          placeholder="e.g. 7860 or secret word"
          placeholderTextColor={colors.textMuted}
          autoCapitalize="none"
          secureTextEntry
        />
        <TouchableOpacity style={[styles.saveBtn, { backgroundColor: colors.primary }]} onPress={handleSaveSecretCode}>
          <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 14 }}>Save Secret Code</Text>
        </TouchableOpacity>
        {statusMsg ? (
          <Text style={{ color: colors.primary, fontSize: 12, fontWeight: '600' }}>{statusMsg}</Text>
        ) : null}
      </View>

      {settings.enabled && hasPin ? (
        <TouchableOpacity
          style={[styles.saveBtn, { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1 }]}
          onPress={lockNow}
        >
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>Lock MitraChat Now</Text>
        </TouchableOpacity>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: 14, borderWidth: 1, padding: 14, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  optRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, letterSpacing: 4 },
  saveBtn: { paddingVertical: 13, borderRadius: 12, alignItems: 'center', marginTop: 4 },
});
