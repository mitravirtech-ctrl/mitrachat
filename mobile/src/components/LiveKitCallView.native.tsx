import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  PermissionsAndroid,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  AudioSession,
  AndroidAudioTypePresets,
  LiveKitRoom,
  VideoTrack,
  useConnectionState,
  useLocalParticipant,
  useRemoteParticipants,
  useTracks,
  isTrackReference,
} from '@livekit/react-native';
import { ConnectionState, Track } from 'livekit-client';
import { Avatar } from './Avatar';
import { useAppLock } from '../contexts/AppLockContext';
import { ensureLiveKitGlobals } from '../lib/livekitSetup.native';

ensureLiveKitGlobals();

export interface LiveKitCallViewProps {
  mode: 'audio' | 'video';
  serverUrl: string;
  token: string;
  peerName: string;
  isCaller: boolean;
  onEnd: () => void;
}

async function requestCallPermissions(
  isVideo: boolean
): Promise<{ ok: boolean; bluetoothGranted: boolean }> {
  if (Platform.OS !== 'android') return { ok: true, bluetoothGranted: true };
  try {
    const perms: (typeof PermissionsAndroid.PERMISSIONS)[keyof typeof PermissionsAndroid.PERMISSIONS][] = [
      PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,
    ];
    if (isVideo) {
      perms.push(PermissionsAndroid.PERMISSIONS.CAMERA);
    }
    const apiLevel = typeof Platform.Version === 'number' ? Platform.Version : Number(Platform.Version) || 0;
    const btPerm = PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT;
    if (apiLevel >= 31 && btPerm) {
      perms.push(btPerm);
    }

    const results = await PermissionsAndroid.requestMultiple(perms);
    const micOk = results[PermissionsAndroid.PERMISSIONS.RECORD_AUDIO] === PermissionsAndroid.RESULTS.GRANTED;
    const camOk = !isVideo || results[PermissionsAndroid.PERMISSIONS.CAMERA] === PermissionsAndroid.RESULTS.GRANTED;
    const btOk = apiLevel < 31 || !btPerm || results[btPerm] === PermissionsAndroid.RESULTS.GRANTED;
    return { ok: micOk && camOk, bluetoothGranted: btOk };
  } catch {
    return { ok: false, bluetoothGranted: false };
  }
}

function CallRoomInner({
  mode,
  peerName,
  isCaller,
  onEnd,
}: {
  mode: 'audio' | 'video';
  peerName: string;
  isCaller: boolean;
  onEnd: () => void;
}) {
  const isVideo = mode === 'video';
  const connectionState = useConnectionState();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  const remoteParticipants = useRemoteParticipants();
  const cameraTracks = useTracks([Track.Source.Camera], { onlySubscribed: false });

  const [speaker, setSpeaker] = useState(isVideo);
  const [frontCamera, setFrontCamera] = useState(true);
  const [seconds, setSeconds] = useState(0);

  const remoteJoined = remoteParticipants.length > 0;
  const isConnected = connectionState === ConnectionState.Connected;
  const hadRemoteRef = useRef(false);

  // Track if remote ever joined, and auto-end the call cleanly when they leave
  useEffect(() => {
    if (remoteJoined) {
      hadRemoteRef.current = true;
      return;
    }
    if (hadRemoteRef.current && !remoteJoined) {
      const t = setTimeout(() => {
        onEnd();
      }, 1000);
      return () => clearTimeout(t);
    }
  }, [remoteJoined, onEnd]);

  // Timer starts once both users are in the room
  useEffect(() => {
    if (!isConnected || !remoteJoined) return;
    const t = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [isConnected, remoteJoined]);

  // Apply speaker / earpiece routing on Android
  useEffect(() => {
    if (Platform.OS === 'android') {
      AudioSession.selectAudioOutput(speaker ? 'speaker' : 'earpiece').catch(() => {});
    }
  }, [speaker]);

  const toggleMic = useCallback(async () => {
    await localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled).catch(() => {});
  }, [localParticipant, isMicrophoneEnabled]);

  const toggleCamera = useCallback(async () => {
    await localParticipant.setCameraEnabled(!isCameraEnabled).catch(() => {});
  }, [localParticipant, isCameraEnabled]);

  const flipCamera = useCallback(async () => {
    try {
      const pub = localParticipant.getTrackPublication(Track.Source.Camera);
      const track = pub?.track as any;
      const nativeTrack = track?.mediaStreamTrack;
      if (nativeTrack && typeof nativeTrack._switchCamera === 'function') {
        nativeTrack._switchCamera();
        setFrontCamera((prev) => !prev);
      } else {
        await localParticipant.setCameraEnabled(false);
        await localParticipant.setCameraEnabled(true);
        setFrontCamera((prev) => !prev);
      }
    } catch {
      // ignore switch failure
    }
  }, [localParticipant]);

  const fmt = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const statusText =
    connectionState === ConnectionState.Connecting
      ? 'Connecting...'
      : connectionState === ConnectionState.Reconnecting
      ? 'Reconnecting...'
      : !remoteJoined
      ? isCaller
        ? 'Ringing...'
        : 'Joining...'
      : fmt;

  const localCamTrack = cameraTracks.find(
    (t) => isTrackReference(t) && t.participant.isLocal && t.publication?.track
  );
  const remoteCamTrack = cameraTracks.find(
    (t) => isTrackReference(t) && !t.participant.isLocal && t.publication?.track
  );

  return (
    <SafeAreaView style={[styles.container, isVideo && styles.videoBg]}>
      {isVideo ? (
        <View style={styles.videoStage}>
          {remoteCamTrack && isTrackReference(remoteCamTrack) ? (
            <VideoTrack
              trackRef={remoteCamTrack}
              style={styles.fullVideo}
              objectFit="cover"
            />
          ) : (
            <View style={styles.waitingOverlay}>
              <Avatar name={peerName || 'User'} size={110} />
              <Text style={styles.name}>{peerName || 'Video Call'}</Text>
              <Text style={styles.status}>{statusText}</Text>
            </View>
          )}

          {/* Top info pill when remote video is live */}
          {remoteCamTrack ? (
            <View style={styles.topPill}>
              <Text style={styles.topPillName}>{peerName}</Text>
              <Text style={styles.topPillStatus}>{statusText}</Text>
            </View>
          ) : null}

          {/* Local PiP preview */}
          {localCamTrack && isTrackReference(localCamTrack) && isCameraEnabled ? (
            <View style={styles.pipBox}>
              <VideoTrack
                trackRef={localCamTrack}
                style={styles.fullVideo}
                objectFit="cover"
                mirror={frontCamera}
                zOrder={1}
              />
            </View>
          ) : null}
        </View>
      ) : (
        <View style={styles.audioStage}>
          <Text style={styles.label}>MitraChat Audio Call</Text>
          <Avatar name={peerName || 'User'} size={116} />
          <Text style={styles.name}>{peerName || 'MitraChat User'}</Text>
          <Text style={styles.status}>{statusText}</Text>
          {remoteJoined ? (
            <Text style={styles.encryptedHint}>LiveKit HD Audio Connected</Text>
          ) : null}
        </View>
      )}

      <View style={styles.controlsBar}>
        <TouchableOpacity
          style={[styles.ctrlBtn, !isMicrophoneEnabled && styles.ctrlActive]}
          onPress={toggleMic}
        >
          <Ionicons name={isMicrophoneEnabled ? 'mic' : 'mic-off'} size={24} color="#FFFFFF" />
          <Text style={styles.ctrlLabel}>{isMicrophoneEnabled ? 'Mute' : 'Unmute'}</Text>
        </TouchableOpacity>

        {isVideo ? (
          <>
            <TouchableOpacity
              style={[styles.ctrlBtn, !isCameraEnabled && styles.ctrlActive]}
              onPress={toggleCamera}
            >
              <Ionicons name={isCameraEnabled ? 'videocam' : 'videocam-off'} size={24} color="#FFFFFF" />
              <Text style={styles.ctrlLabel}>Video</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.ctrlBtn} onPress={flipCamera}>
              <Ionicons name="camera-reverse" size={24} color="#FFFFFF" />
              <Text style={styles.ctrlLabel}>Flip</Text>
            </TouchableOpacity>
          </>
        ) : (
          <TouchableOpacity
            style={[styles.ctrlBtn, speaker && styles.ctrlActive]}
            onPress={() => setSpeaker((s) => !s)}
          >
            <Ionicons name={speaker ? 'volume-high' : 'volume-medium'} size={24} color="#FFFFFF" />
            <Text style={styles.ctrlLabel}>Speaker</Text>
          </TouchableOpacity>
        )}

        <TouchableOpacity style={styles.endBtn} onPress={onEnd}>
          <Ionicons
            name="call"
            size={26}
            color="#FFFFFF"
            style={{ transform: [{ rotate: '135deg' }] }}
          />
          <Text style={styles.ctrlLabel}>End</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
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
  const { setPickerActive } = useAppLock();
  const [ready, setReady] = useState(false);
  const [permDenied, setPermDenied] = useState(false);
  const [connError, setConnError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      // Prevent App Lock from firing when Android shows Camera/Mic/Bluetooth permission dialogs
      setPickerActive(true);
      let granted = { ok: false, bluetoothGranted: false };
      try {
        granted = await requestCallPermissions(isVideo);
      } finally {
        setPickerActive(false);
      }
      if (!mounted) return;
      if (!granted.ok) {
        setPermDenied(true);
        return;
      }
      try {
        if (Platform.OS === 'android') {
          const preferredOutputList: ('bluetooth' | 'headset' | 'speaker' | 'earpiece')[] = granted.bluetoothGranted
            ? isVideo
              ? ['bluetooth', 'headset', 'speaker', 'earpiece']
              : ['bluetooth', 'headset', 'earpiece', 'speaker']
            : isVideo
            ? ['headset', 'speaker', 'earpiece']
            : ['headset', 'earpiece', 'speaker'];

          await AudioSession.configureAudio({
            android: {
              preferredOutputList,
              audioTypeOptions: AndroidAudioTypePresets.communication,
            },
          });
        }
        await AudioSession.startAudioSession();
        if (Platform.OS === 'android') {
          await AudioSession.selectAudioOutput(isVideo ? 'speaker' : 'earpiece');
        }
      } catch {
        // Never crash the app if an OEM audio driver throws during routing
      }
      if (mounted) setReady(true);
    })();

    return () => {
      mounted = false;
      AudioSession.stopAudioSession().catch(() => {});
    };
  }, [isVideo, setPickerActive]);

  if (connError) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.audioStage}>
          <Ionicons name="warning-outline" size={64} color="#FDE68A" />
          <Text style={styles.name}>Call Connection Failed</Text>
          <Text style={styles.permText}>{connError}</Text>
          <TouchableOpacity style={styles.endBtn} onPress={onEnd}>
            <Ionicons name="call" size={26} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (permDenied) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.audioStage}>
          <Ionicons name="mic-off-circle" size={64} color="#FDE68A" />
          <Text style={styles.name}>Permission Required</Text>
          <Text style={styles.permText}>
            Please allow Microphone{isVideo ? ' and Camera' : ''} permission in Android Settings to make calls.
          </Text>
          <TouchableOpacity style={styles.endBtn} onPress={onEnd}>
            <Ionicons name="close" size={28} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  if (!ready) {
    return (
      <SafeAreaView style={styles.container}>
        <View style={styles.audioStage}>
          <ActivityIndicator size="large" color="#25D366" />
          <Text style={styles.status}>Starting call...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <LiveKitRoom
      serverUrl={serverUrl}
      token={token}
      connect={true}
      audio={true}
      video={isVideo}
      options={{ adaptiveStream: { pixelDensity: 'screen' } }}
      onError={(err) => {
        setConnError(err?.message || 'Unable to connect to LiveKit call server.');
      }}
      onDisconnected={() => {
        // Controlled by signaling / end button
      }}
    >
      <CallRoomInner mode={mode} peerName={peerName} isCaller={isCaller} onEnd={onEnd} />
    </LiveKitRoom>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0B2B25', justifyContent: 'space-between' },
  videoBg: { backgroundColor: '#071412' },
  audioStage: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  videoStage: { flex: 1, position: 'relative', backgroundColor: '#071412' },
  fullVideo: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  waitingOverlay: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  label: { color: 'rgba(255,255,255,0.72)', fontSize: 13, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 12 },
  name: { color: '#FFFFFF', fontSize: 28, fontWeight: '800', textAlign: 'center' },
  status: { color: 'rgba(255,255,255,0.88)', fontSize: 16, fontWeight: '600' },
  encryptedHint: { color: '#25D366', fontSize: 13, marginTop: 6, fontWeight: '600' },
  permText: { color: 'rgba(255,255,255,0.8)', fontSize: 14, textAlign: 'center', lineHeight: 20, marginBottom: 18 },
  topPill: {
    position: 'absolute',
    top: 18,
    left: 16,
    backgroundColor: 'rgba(0,0,0,0.45)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
  },
  topPillName: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  topPillStatus: { color: '#25D366', fontSize: 12, fontWeight: '600', marginTop: 2 },
  pipBox: {
    position: 'absolute',
    top: 18,
    right: 16,
    width: 112,
    height: 158,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.65)',
    backgroundColor: '#111827',
  },
  controlsBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  ctrlBtn: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlActive: { backgroundColor: '#18A08B' },
  endBtn: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: '#D14343',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctrlLabel: { color: '#FFFFFF', fontSize: 10, marginTop: 3, fontWeight: '600' },
});
