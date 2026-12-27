import React from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { apiRequest } from '../../src/lib/api';

export default function IncomingCallScreen() {
  const { callId, callType, callerName } = useLocalSearchParams<{
    callId: string;
    callType: 'audio' | 'video';
    callerName: string;
  }>();

  const handleAccept = async () => {
    try {
      await apiRequest('POST', `/api/calls/${callId}/accept`, {});
      router.replace({
        pathname: callType === 'video' ? '/call/video' : '/call/audio',
        params: { callId, peerName: callerName },
      });
    } catch {
      router.back();
    }
  };

  const handleReject = async () => {
    await apiRequest('POST', `/api/calls/${callId}/reject`, {}).catch(() => {});
    router.back();
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.center}>
        <Text style={styles.badge}>
          Incoming {callType === 'video' ? 'Video' : 'Audio'} Call
        </Text>
        <Avatar name={callerName || 'Caller'} size={120} />
        <Text style={styles.name}>{callerName || 'MitraChat User'}</Text>
      </View>

      <View style={styles.actions}>
        <TouchableOpacity style={[styles.btn, { backgroundColor: '#D14343' }]} onPress={handleReject}>
          <Ionicons name="call" size={30} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
          <Text style={styles.btnLabel}>Decline</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.btn, { backgroundColor: '#1A8F5E' }]} onPress={handleAccept}>
          <Ionicons name={callType === 'video' ? 'videocam' : 'call'} size={30} color="#FFFFFF" />
          <Text style={styles.btnLabel}>Accept</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B2B25', justifyContent: 'space-between', padding: 32 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18 },
  badge: { color: 'rgba(255,255,255,0.8)', fontSize: 15, letterSpacing: 0.6 },
  name: { color: '#FFFFFF', fontSize: 30, fontWeight: '800' },
  actions: { flexDirection: 'row', justifyContent: 'space-around', paddingBottom: 24 },
  btn: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  btnLabel: { color: '#FFFFFF', fontSize: 12, marginTop: 4, fontWeight: '600' },
});
