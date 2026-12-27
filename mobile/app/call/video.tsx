import React, { useEffect, useState } from 'react';
import { Alert, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { useSocket } from '../../src/contexts/SocketContext';
import { apiRequest } from '../../src/lib/api';

export default function VideoCallScreen() {
  const { calleeId, peerName, conversationId, callId: existingCallId } = useLocalSearchParams<{
    calleeId?: string;
    peerName?: string;
    conversationId?: string;
    callId?: string;
  }>();
  const { subscribe } = useSocket();
  const [callId, setCallId] = useState<string | null>(existingCallId ?? null);
  const [status, setStatus] = useState(existingCallId ? 'Connected' : 'Calling...');
  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [frontCamera, setFrontCamera] = useState(true);
  const [livekitReady, setLivekitReady] = useState<boolean | null>(null);

  useEffect(() => {
    if (!existingCallId && calleeId) {
      apiRequest<{ call: { id: string }; livekit: { configured: boolean } }>('POST', '/api/calls/initiate', {
        calleeId,
        conversationId: conversationId || null,
        callType: 'video',
      })
        .then((res) => {
          setCallId(res.call.id);
          setLivekitReady(res.livekit.configured);
          setStatus(res.livekit.configured ? 'Ringing...' : 'Ringing (LiveKit keys needed for video)');
        })
        .catch((err) => {
          Alert.alert('Call failed', err instanceof Error ? err.message : 'Unable to start video call.');
          router.back();
        });
    }
  }, [existingCallId, calleeId, conversationId]);

  useEffect(() => {
    const unsub = subscribe((ev) => {
      if (ev.callId && ev.callId === callId) {
        if (ev.type === 'call:accepted') setStatus('Connected');
        if (ev.type === 'call:rejected' || ev.type === 'call:ended') router.back();
      }
    });
    return unsub;
  }, [subscribe, callId]);

  const handleEnd = async () => {
    if (callId) {
      await apiRequest('POST', `/api/calls/${callId}/end`, {}).catch(() => {});
    }
    router.back();
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.remote}>
        <Avatar name={peerName || 'User'} size={110} />
        <Text style={styles.name}>{peerName || 'Video Call'}</Text>
        <Text style={styles.status}>{status}</Text>
        <Text style={styles.camState}>Camera: {cameraOff ? 'Off' : frontCamera ? 'Front' : 'Rear'}</Text>
        {livekitReady === false ? (
          <Text style={styles.notice}>
            Video signaling & Neon call history are live. Configure LiveKit Cloud credentials on the server to enable WebRTC video streams.
          </Text>
        ) : null}
      </View>

      <View style={styles.controls}>
        <TouchableOpacity style={[styles.ctrlBtn, muted && styles.ctrlActive]} onPress={() => setMuted(!muted)}>
          <Ionicons name={muted ? 'mic-off' : 'mic'} size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity style={[styles.ctrlBtn, cameraOff && styles.ctrlActive]} onPress={() => setCameraOff(!cameraOff)}>
          <Ionicons name={cameraOff ? 'videocam-off' : 'videocam'} size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.ctrlBtn} onPress={() => setFrontCamera(!frontCamera)}>
          <Ionicons name="camera-reverse" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity style={styles.endBtn} onPress={handleEnd}>
          <Ionicons name="call" size={26} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#071412', justifyContent: 'space-between', padding: 24 },
  remote: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
  name: { color: '#FFFFFF', fontSize: 26, fontWeight: '800' },
  status: { color: 'rgba(255,255,255,0.85)', fontSize: 15 },
  camState: { color: 'rgba(255,255,255,0.65)', fontSize: 13 },
  notice: { color: '#FDE68A', fontSize: 12, textAlign: 'center', marginTop: 14, paddingHorizontal: 14, lineHeight: 18 },
  controls: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingBottom: 20 },
  ctrlBtn: { width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  ctrlActive: { backgroundColor: '#18A08B' },
  endBtn: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#D14343', alignItems: 'center', justifyContent: 'center' },
});
