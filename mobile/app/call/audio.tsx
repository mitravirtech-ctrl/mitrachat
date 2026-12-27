import React, { useEffect, useState } from 'react';
import { Alert, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { useSocket } from '../../src/contexts/SocketContext';
import { apiRequest } from '../../src/lib/api';

export default function AudioCallScreen() {
  const { calleeId, peerName, conversationId, callId: existingCallId } = useLocalSearchParams<{
    calleeId?: string;
    peerName?: string;
    conversationId?: string;
    callId?: string;
  }>();
  const { subscribe } = useSocket();
  const [callId, setCallId] = useState<string | null>(existingCallId ?? null);
  const [status, setStatus] = useState(existingCallId ? 'Connected' : 'Calling...');
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [livekitReady, setLivekitReady] = useState<boolean | null>(null);

  useEffect(() => {
    if (!existingCallId && calleeId) {
      apiRequest<{ call: { id: string }; livekit: { configured: boolean } }>('POST', '/api/calls/initiate', {
        calleeId,
        conversationId: conversationId || null,
        callType: 'audio',
      })
        .then((res) => {
          setCallId(res.call.id);
          setLivekitReady(res.livekit.configured);
          setStatus(res.livekit.configured ? 'Ringing...' : 'Ringing (LiveKit keys needed for media)');
        })
        .catch((err) => {
          Alert.alert('Call failed', err instanceof Error ? err.message : 'Unable to place call.');
          router.back();
        });
    }
  }, [existingCallId, calleeId, conversationId]);

  useEffect(() => {
    const unsub = subscribe((ev) => {
      if (ev.callId && ev.callId === callId) {
        if (ev.type === 'call:accepted') setStatus('Connected');
        if (ev.type === 'call:rejected' || ev.type === 'call:ended') {
          router.back();
        }
      }
    });
    return unsub;
  }, [subscribe, callId]);

  useEffect(() => {
    if (status !== 'Connected') return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [status]);

  const handleEnd = async () => {
    if (callId) {
      await apiRequest('POST', `/api/calls/${callId}/end`, {}).catch(() => {});
    }
    router.back();
  };

  const fmt = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <Text style={styles.label}>MitraChat Audio Call</Text>
        <Avatar name={peerName || 'User'} size={110} />
        <Text style={styles.name}>{peerName || 'MitraChat User'}</Text>
        <Text style={styles.status}>{status === 'Connected' ? fmt : status}</Text>
        {livekitReady === false ? (
          <Text style={styles.notice}>
            Call signaling & Neon history are live. Add LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET on the server to stream WebRTC audio across networks.
          </Text>
        ) : null}
      </View>

      <View style={styles.controls}>
        <TouchableOpacity style={[styles.ctrlBtn, muted && styles.ctrlActive]} onPress={() => setMuted(!muted)}>
          <Ionicons name={muted ? 'mic-off' : 'mic'} size={26} color="#FFFFFF" />
          <Text style={styles.ctrlLabel}>{muted ? 'Unmute' : 'Mute'}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.ctrlBtn, speaker && styles.ctrlActive]} onPress={() => setSpeaker(!speaker)}>
          <Ionicons name={speaker ? 'volume-high' : 'volume-medium'} size={26} color="#FFFFFF" />
          <Text style={styles.ctrlLabel}>Speaker</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.endBtn} onPress={handleEnd}>
          <Ionicons name="call" size={28} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
          <Text style={styles.ctrlLabel}>End</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B2B25', justifyContent: 'space-between', padding: 28 },
  top: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  label: { color: 'rgba(255,255,255,0.7)', fontSize: 13, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 16 },
  name: { color: '#FFFFFF', fontSize: 28, fontWeight: '800' },
  status: { color: 'rgba(255,255,255,0.85)', fontSize: 16 },
  notice: { color: '#FDE68A', fontSize: 12, textAlign: 'center', marginTop: 18, paddingHorizontal: 14, lineHeight: 18 },
  controls: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingBottom: 24 },
  ctrlBtn: { width: 70, height: 70, borderRadius: 35, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  ctrlActive: { backgroundColor: '#18A08B' },
  endBtn: { width: 74, height: 74, borderRadius: 37, backgroundColor: '#D14343', alignItems: 'center', justifyContent: 'center' },
  ctrlLabel: { color: '#FFFFFF', fontSize: 11, marginTop: 4 },
});
