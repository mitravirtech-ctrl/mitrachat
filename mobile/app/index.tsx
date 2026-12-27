import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../src/contexts/AuthContext';
import { useTheme } from '../src/contexts/ThemeContext';

export default function SplashGate() {
  const { user, loading } = useAuth();
  const { colors } = useTheme();

  useEffect(() => {
    if (loading) return;
    if (user && user.accountStatus === 'active') {
      router.replace('/(tabs)/chats');
    } else {
      router.replace('/(auth)/welcome');
    }
  }, [loading, user]);

  return (
    <View style={[styles.container, { backgroundColor: colors.primary }]}>
      <View style={styles.logoCircle}>
        <Ionicons name="chatbubble-ellipses" size={48} color="#0B5D4F" />
      </View>
      <Text style={styles.title}>MitraChat</Text>
      <Text style={styles.subtitle}>Private. Invite-only. Connected.</Text>
      <ActivityIndicator size="large" color="#FFFFFF" style={{ marginTop: 28 }} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  logoCircle: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 18,
  },
  title: { fontSize: 34, fontWeight: '800', color: '#FFFFFF', letterSpacing: 0.5 },
  subtitle: { fontSize: 15, color: 'rgba(255,255,255,0.85)', marginTop: 6 },
});
