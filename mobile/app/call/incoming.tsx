import React, { useEffect, useState } from 'react';
import { ActivityIndicator, SafeAreaView, StyleSheet, Text, TouchableOpacity, Vibration, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { useSocket } from '../../src/contexts/SocketContext';
import { apiRequest } from '../../src/lib/api';

export default function IncomingCallScreen() {
  const { callId, callType, callerName } = useLocalSearchParams<{
    callId: string;
    callType: 'audio' | 'video';
    callerName: string;
  }>();
  const { subscribe } = useSocket();
  const [accepting, setAccepting] = useState(false);

  // Vibrate while incoming call is ringing; stop immediately when accepted/declined/closed
  useEffect(() => {
    try {
      Vibration.vibrate([0, 700, 1000], true);
    } catch {
      // ignore on web
    }
    return () => {
      try {
        Vibration.cancel();
      } catch {
        // ignore
      }
    };
  }, []);

  // Auto-close if caller cancels / hangs up while ringing
  useEffect(() => {
    const unsub = subscribe((ev) => {
      if (ev.callId && ev.callId === callId) {
        if (ev.type === 'call:ended' || ev.type === 'call:rejected') {
          router.back();
        }
      }
    });
    return unsub;
  }, [subscribe, callId]);

  const handleAccept = async () => {
    if (accepting) return;
    setAccepting(true);
    try {
      const res = await apiRequest<{
        callId: string;
        callType: 'audio' | 'video';
        livekit: { configured: boolean; token: string | null; url: string | null };
      }>('POST', `/api/calls/${callId}/accept`, {});

      router.replace({
        pathname: callType === 'video' ? '/call/video' : '/call/audio',
        params: {
          callId,
          peerName: callerName,
          serverUrl: res.livekit?.url ?? '',
          token: res.livekit?.token ?? '',
        },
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
        <TouchableOpacity
          style={[styles.btn, { backgroundColor: '#1A8F5E' }]}
          onPress={handleAccept}
          disabled={accepting}
        >
          {accepting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <>
              <Ionicons name={callType === 'video' ? 'videocam' : 'call'} size={30} color="#FFFFFF" />
              <Text style={styles.btnLabel}>Accept</Text>
            </>
          )}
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
