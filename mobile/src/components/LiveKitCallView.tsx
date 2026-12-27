import React, { useEffect, useRef, useState } from 'react';
import { SafeAreaView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Room, RoomEvent, Track } from 'livekit-client';
import { Avatar } from './Avatar';

export interface LiveKitCallViewProps {
  mode: 'audio' | 'video';
  serverUrl: string;
  token: string;
  peerName: string;
  isCaller: boolean;
  onEnd: () => void;
}

export function LiveKitCallView({
  mode,
  serverUrl,
  token,
  peerName,
  isCaller,
  onEnd,
}: LiveKitCallViewProps) {
  const isVideo = mode === 'video';
  const roomRef = useRef<Room | null>(null);
  const remoteMediaRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLDivElement | null>(null);

  const [muted, setMuted] = useState(false);
  const [cameraOff, setCameraOff] = useState(false);
  const [connState, setConnState] = useState<'connecting' | 'connected' | 'error'>('connecting');
  const [remoteJoined, setRemoteJoined] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (connState !== 'connected' || !remoteJoined) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [connState, remoteJoined]);

  useEffect(() => {
    let active = true;
    const room = new Room({ adaptiveStream: true });
    roomRef.current = room;

    const attachTrack = (track: any, isLocal: boolean) => {
      if (track.kind === Track.Kind.Audio && !isLocal) {
        const el = track.attach();
        el.autoplay = true;
        remoteMediaRef.current?.appendChild(el);
      }
      if (track.kind === Track.Kind.Video) {
        const el = track.attach();
        el.style.width = '100%';
        el.style.height = '100%';
        el.style.objectFit = 'cover';
        if (isLocal) {
          el.style.transform = 'scaleX(-1)';
          if (localVideoRef.current) {
            localVideoRef.current.innerHTML = '';
            localVideoRef.current.appendChild(el);
          }
        } else if (remoteMediaRef.current) {
          remoteMediaRef.current.appendChild(el);
        }
      }
    };

    room.on(RoomEvent.ParticipantConnected, () => {
      if (active) setRemoteJoined(true);
    });

    room.on(RoomEvent.ParticipantDisconnected, () => {
      if (active && room.remoteParticipants.size === 0) {
        setRemoteJoined(false);
      }
    });

    room.on(RoomEvent.TrackSubscribed, (track) => {
      attachTrack(track, false);
      if (active) setRemoteJoined(true);
    });

    room.on(RoomEvent.TrackUnsubscribed, (track) => {
      track.detach().forEach((el) => el.remove());
    });

    room.on(RoomEvent.LocalTrackPublished, (pub) => {
      if (pub.track) attachTrack(pub.track, true);
    });

    (async () => {
      try {
        await room.connect(serverUrl, token);
        if (!active) return;
        setConnState('connected');
        if (room.remoteParticipants.size > 0) setRemoteJoined(true);
        await room.localParticipant.setMicrophoneEnabled(true);
        if (isVideo) {
          await room.localParticipant.setCameraEnabled(true);
        }
      } catch (err) {
        if (!active) return;
        setConnState('error');
        setErrorMsg(err instanceof Error ? err.message : 'Unable to connect to LiveKit.');
      }
    })();

    return () => {
      active = false;
      room.disconnect();
      roomRef.current = null;
    };
  }, [serverUrl, token, isVideo]);

  const toggleMic = async () => {
    const next = !muted;
    setMuted(next);
    await roomRef.current?.localParticipant.setMicrophoneEnabled(!next).catch(() => {});
  };

  const toggleCamera = async () => {
    const next = !cameraOff;
    setCameraOff(next);
    await roomRef.current?.localParticipant.setCameraEnabled(!next).catch(() => {});
  };

  const fmt = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const statusText =
    connState === 'error'
      ? errorMsg || 'Connection failed'
      : connState === 'connecting'
      ? 'Connecting...'
      : !remoteJoined
      ? isCaller
        ? 'Ringing...'
        : 'Joining...'
      : fmt;

  return (
    <SafeAreaView style={styles.container}>
      {/* Hidden/full remote media container for Web HTMLAudioElement/HTMLVideoElement */}
      <View style={styles.mediaStage}>
        <div
          ref={remoteMediaRef}
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        />
        {isVideo ? (
          <div
            ref={localVideoRef}
            style={{
              position: 'absolute',
              top: 16,
              right: 16,
              width: 140,
              height: 190,
              borderRadius: 12,
              overflow: 'hidden',
              border: '2px solid rgba(255,255,255,0.65)',
              backgroundColor: '#111827',
              zIndex: 10,
            }}
          />
        ) : null}

        <View style={styles.center}>
          <Text style={styles.label}>MitraChat {isVideo ? 'Video' : 'Audio'} Call</Text>
          <Avatar name={peerName || 'User'} size={112} />
          <Text style={styles.name}>{peerName || 'MitraChat User'}</Text>
          <Text style={[styles.status, connState === 'error' && { color: '#FCA5A5' }]}>
            {statusText}
          </Text>
        </View>
      </View>

      <View style={styles.controls}>
        <TouchableOpacity style={[styles.ctrlBtn, muted && styles.ctrlActive]} onPress={toggleMic}>
          <Ionicons name={muted ? 'mic-off' : 'mic'} size={24} color="#FFFFFF" />
        </TouchableOpacity>
        {isVideo ? (
          <TouchableOpacity
            style={[styles.ctrlBtn, cameraOff && styles.ctrlActive]}
            onPress={toggleCamera}
          >
            <Ionicons name={cameraOff ? 'videocam-off' : 'videocam'} size={24} color="#FFFFFF" />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={styles.endBtn} onPress={onEnd}>
          <Ionicons
            name="call"
            size={26}
            color="#FFFFFF"
            style={{ transform: [{ rotate: '135deg' }] }}
          />
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B2B25', justifyContent: 'space-between' },
  mediaStage: { flex: 1, position: 'relative' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  label: { color: 'rgba(255,255,255,0.72)', fontSize: 13, letterSpacing: 1, textTransform: 'uppercase' },
  name: { color: '#FFFFFF', fontSize: 28, fontWeight: '800' },
  status: { color: '#25D366', fontSize: 16, fontWeight: '600', textAlign: 'center' },
  controls: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingVertical: 24 },
  ctrlBtn: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  ctrlActive: { backgroundColor: '#18A08B' },
  endBtn: { width: 70, height: 70, borderRadius: 35, backgroundColor: '#D14343', alignItems: 'center', justifyContent: 'center' },
});
