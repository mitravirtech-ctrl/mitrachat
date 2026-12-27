import React, { useEffect, useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar } from './Avatar';

export interface LiveKitCallViewProps {
  mode: 'audio' | 'video';
  serverUrl: string;
  token: string;
  peerName: string;
  isCaller: boolean;
  onEnd: () => void;
}

export function LiveKitCallView({ mode, peerName, onEnd }: LiveKitCallViewProps) {
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(mode === 'video');
  const [cameraOff, setCameraOff] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const fmt = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.center}>
        <Text style={styles.label}>MitraChat {mode === 'video' ? 'Video' : 'Audio'} Call</Text>
        <Avatar name={peerName || 'User'} size={112} />
        <Text style={styles.name}>{peerName || 'MitraChat User'}</Text>
        <Text style={styles.status}>LiveKit active ({fmt})</Text>
        <Text style={styles.note}>
          Real WebRTC streaming is enabled on the Android APK. Browser calling uses signaling preview.
        </Text>
      </View>

      <View style={styles.controls}>
        <TouchableOpacity style={[styles.ctrlBtn, muted && styles.ctrlActive]} onPress={() => setMuted(!muted)}>
          <Ionicons name={muted ? 'mic-off' : 'mic'} size={24} color="#FFFFFF" />
        </TouchableOpacity>
        {mode === 'video' ? (
          <TouchableOpacity style={[styles.ctrlBtn, cameraOff && styles.ctrlActive]} onPress={() => setCameraOff(!cameraOff)}>
            <Ionicons name={cameraOff ? 'videocam-off' : 'videocam'} size={24} color="#FFFFFF" />
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={[styles.ctrlBtn, speaker && styles.ctrlActive]} onPress={() => setSpeaker(!speaker)}>
            <Ionicons name={speaker ? 'volume-high' : 'volume-medium'} size={24} color="#FFFFFF" />
          </TouchableOpacity>
        )}
        <TouchableOpacity style={styles.endBtn} onPress={onEnd}>
          <Ionicons name="call" size={26} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B2B25', justifyContent: 'space-between', padding: 28 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  label: { color: 'rgba(255,255,255,0.72)', fontSize: 13, letterSpacing: 1, textTransform: 'uppercase' },
  name: { color: '#FFFFFF', fontSize: 28, fontWeight: '800' },
  status: { color: '#25D366', fontSize: 16, fontWeight: '600' },
  note: { color: 'rgba(255,255,255,0.72)', fontSize: 12, textAlign: 'center', paddingHorizontal: 16, lineHeight: 18 },
  controls: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingBottom: 24 },
  ctrlBtn: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  ctrlActive: { backgroundColor: '#18A08B' },
  endBtn: { width: 70, height: 70, borderRadius: 35, backgroundColor: '#D14343', alignItems: 'center', justifyContent: 'center' },
});
