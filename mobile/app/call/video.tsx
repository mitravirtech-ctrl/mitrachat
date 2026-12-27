import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { LiveKitCallView } from '../../src/components/LiveKitCallView';
import { useSocket } from '../../src/contexts/SocketContext';
import { apiRequest } from '../../src/lib/api';

export default function VideoCallScreen() {
  const {
    calleeId,
    peerName,
    conversationId,
    callId: existingCallId,
    serverUrl: initialUrl,
    token: initialToken,
  } = useLocalSearchParams<{
    calleeId?: string;
    peerName?: string;
    conversationId?: string;
    callId?: string;
    serverUrl?: string;
    token?: string;
  }>();

  const { subscribe } = useSocket();
  const isCaller = !existingCallId && Boolean(calleeId);
  const initiatedRef = useRef(false);
  const [callId, setCallId] = useState<string | null>(existingCallId ?? null);
  const [serverUrl, setServerUrl] = useState<string>(initialUrl ?? '');
  const [token, setToken] = useState<string>(initialToken ?? '');
  const [status, setStatus] = useState(existingCallId ? 'Connecting...' : 'Calling...');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [livekitReady, setLivekitReady] = useState<boolean | null>(
    initialUrl && initialToken ? true : null
  );

  useEffect(() => {
    if (!existingCallId && calleeId && !initiatedRef.current) {
      initiatedRef.current = true;
      apiRequest<{
        call: { id: string };
        livekit: { configured: boolean; token: string | null; url: string | null };
      }>('POST', '/api/calls/initiate', {
        calleeId,
        conversationId: conversationId || null,
        callType: 'video',
      })
        .then((res) => {
          setCallId(res.call.id);
          setLivekitReady(res.livekit.configured);
          if (res.livekit.configured && res.livekit.url && res.livekit.token) {
            setServerUrl(res.livekit.url);
            setToken(res.livekit.token);
            setStatus('Ringing...');
          } else {
            setStatus('Ringing (LiveKit keys needed for video)');
          }
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Unable to start video call.';
          setErrorMsg(msg);
          setStatus('Call failed');
          Alert.alert('Call failed', msg);
        });
    }
  }, [existingCallId, calleeId, conversationId]);

  useEffect(() => {
    const unsub = subscribe((ev) => {
      if (ev.callId && ev.callId === callId) {
        if (ev.type === 'call:rejected' || ev.type === 'call:ended') {
          router.back();
        }
      }
    });
    return unsub;
  }, [subscribe, callId]);

  const handleEnd = useCallback(async () => {
    if (callId) {
      await apiRequest('POST', `/api/calls/${callId}/end`, {}).catch(() => {});
    }
    router.back();
  }, [callId]);

  if (serverUrl && token) {
    return (
      <LiveKitCallView
        mode="video"
        serverUrl={serverUrl}
        token={token}
        peerName={peerName || 'Video Call'}
        isCaller={isCaller}
        onEnd={handleEnd}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.remote}>
        <Avatar name={peerName || 'User'} size={110} />
        <Text style={styles.name}>{peerName || 'Video Call'}</Text>
        <View style={styles.statusRow}>
          {!errorMsg ? <ActivityIndicator size="small" color="#25D366" /> : null}
          <Text style={[styles.status, errorMsg ? { color: '#FCA5A5' } : null]}>{status}</Text>
        </View>
        {errorMsg ? <Text style={styles.notice}>{errorMsg}</Text> : null}
        {livekitReady === false ? (
          <Text style={styles.notice}>
            Configure LiveKit Cloud credentials on the server to enable WebRTC video streams.
          </Text>
        ) : null}
      </View>

      <View style={styles.controls}>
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
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  status: { color: 'rgba(255,255,255,0.85)', fontSize: 15 },
  notice: { color: '#FDE68A', fontSize: 12, textAlign: 'center', marginTop: 14, paddingHorizontal: 14, lineHeight: 18 },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingBottom: 20 },
  endBtn: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#D14343', alignItems: 'center', justifyContent: 'center' },
});
