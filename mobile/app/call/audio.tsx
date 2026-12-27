import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from '../../src/components/Avatar';
import { LiveKitCallView } from '../../src/components/LiveKitCallView';
import { useSocket } from '../../src/contexts/SocketContext';
import { apiRequest } from '../../src/lib/api';

export default function AudioCallScreen() {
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
        callType: 'audio',
      })
        .then((res) => {
          setCallId(res.call.id);
          setLivekitReady(res.livekit.configured);
          if (res.livekit.configured && res.livekit.url && res.livekit.token) {
            setServerUrl(res.livekit.url);
            setToken(res.livekit.token);
            setStatus('Ringing...');
          } else {
            setStatus('Ringing (LiveKit keys needed for media)');
          }
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Unable to place call.';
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
        mode="audio"
        serverUrl={serverUrl}
        token={token}
        peerName={peerName || 'MitraChat User'}
        isCaller={isCaller}
        onEnd={handleEnd}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.top}>
        <Text style={styles.label}>MitraChat Audio Call</Text>
        <Avatar name={peerName || 'User'} size={110} />
        <Text style={styles.name}>{peerName || 'MitraChat User'}</Text>
        <View style={styles.statusRow}>
          {!errorMsg ? <ActivityIndicator size="small" color="#25D366" /> : null}
          <Text style={[styles.status, errorMsg ? { color: '#FCA5A5' } : null]}>{status}</Text>
        </View>
        {errorMsg ? <Text style={styles.notice}>{errorMsg}</Text> : null}
        {livekitReady === false ? (
          <Text style={styles.notice}>
            Add LIVEKIT_URL, LIVEKIT_API_KEY, and LIVEKIT_API_SECRET on Render to stream WebRTC audio across networks.
          </Text>
        ) : null}
      </View>

      <View style={styles.controls}>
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
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  status: { color: 'rgba(255,255,255,0.85)', fontSize: 16 },
  notice: { color: '#FDE68A', fontSize: 12, textAlign: 'center', marginTop: 18, paddingHorizontal: 14, lineHeight: 18 },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingBottom: 24 },
  endBtn: { width: 74, height: 74, borderRadius: 37, backgroundColor: '#D14343', alignItems: 'center', justifyContent: 'center' },
  ctrlLabel: { color: '#FFFFFF', fontSize: 11, marginTop: 4 },
});
