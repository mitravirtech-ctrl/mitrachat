import React, { useEffect, useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppLock } from '../contexts/AppLockContext';
import { useTheme } from '../contexts/ThemeContext';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'bio', '0', 'del'];

export function AppLockGate({ children }: { children: React.ReactNode }) {
  const { isLocked, settings, biometricAvailable, unlockWithBiometrics, unlockWithPin } = useAppLock();
  const { colors } = useTheme();
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (isLocked && settings.biometricEnabled && biometricAvailable) {
      unlockWithBiometrics('Unlock MitraChat').catch(() => {});
    }
  }, [isLocked, settings.biometricEnabled, biometricAvailable, unlockWithBiometrics]);

  const handlePress = async (key: string) => {
    setError('');
    if (key === 'bio') {
      if (biometricAvailable) {
        await unlockWithBiometrics('Unlock MitraChat');
      }
      return;
    }
    if (key === 'del') {
      setPin((p) => p.slice(0, -1));
      return;
    }
    if (pin.length >= 4) return;
    const next = pin + key;
    setPin(next);
    if (next.length === 4) {
      const ok = await unlockWithPin(next);
      if (!ok) {
        setError('Incorrect PIN. Try again.');
        setPin('');
      } else {
        setPin('');
      }
    }
  };

  return (
    <View style={{ flex: 1 }}>
      {/* Always keep children mounted so locking/unlocking NEVER causes a white screen */}
      {children}

      {isLocked ? (
        <View style={[styles.overlay, { backgroundColor: colors.background }]}>
          <SafeAreaView style={styles.container}>
            <View style={styles.header}>
              <View style={[styles.iconCircle, { backgroundColor: colors.primaryLight }]}>
                <Ionicons name="lock-closed" size={38} color={colors.primary} />
              </View>
              <Text style={[styles.title, { color: colors.text }]}>MitraChat Locked</Text>
              <Text style={[styles.sub, { color: colors.textSecondary }]}>Enter your 4-digit PIN to unlock</Text>

              <View style={styles.dots}>
                {[0, 1, 2, 3].map((i) => (
                  <View
                    key={i}
                    style={[
                      styles.dot,
                      {
                        borderColor: error ? colors.danger : colors.primary,
                        backgroundColor: i < pin.length ? (error ? colors.danger : colors.primary) : 'transparent',
                      },
                    ]}
                  />
                ))}
              </View>
              {error ? (
                <Text style={[styles.error, { color: colors.danger }]}>{error}</Text>
              ) : (
                <View style={{ height: 20 }} />
              )}
            </View>

            <View style={styles.pad}>
              {KEYS.map((k) => {
                const isBio = k === 'bio';
                const isDel = k === 'del';
                const hidden = isBio && (!biometricAvailable || !settings.biometricEnabled);
                return (
                  <TouchableOpacity
                    key={k}
                    disabled={hidden}
                    onPress={() => handlePress(k)}
                    style={[
                      styles.key,
                      {
                        backgroundColor: isBio || isDel ? 'transparent' : colors.surface,
                        borderColor: isBio || isDel ? 'transparent' : colors.border,
                      },
                      hidden && { opacity: 0 },
                    ]}
                  >
                    {isBio ? (
                      <Ionicons name="finger-print" size={30} color={colors.primary} />
                    ) : isDel ? (
                      <Ionicons name="backspace-outline" size={26} color={colors.text} />
                    ) : (
                      <Text style={[styles.keyText, { color: colors.text }]}>{k}</Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
          </SafeAreaView>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 9999,
    elevation: 9999,
  },
  container: { flex: 1, justifyContent: 'space-between', padding: 24 },
  header: { alignItems: 'center', marginTop: 64 },
  iconCircle: { width: 82, height: 82, borderRadius: 41, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  title: { fontSize: 26, fontWeight: '800' },
  sub: { fontSize: 14, marginTop: 6 },
  dots: { flexDirection: 'row', gap: 18, marginTop: 32, marginBottom: 12 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2 },
  error: { fontSize: 13, fontWeight: '600', height: 20 },
  pad: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingBottom: 24,
    rowGap: 14,
  },
  key: {
    width: '30%',
    aspectRatio: 1.35,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyText: { fontSize: 26, fontWeight: '700' },
});
