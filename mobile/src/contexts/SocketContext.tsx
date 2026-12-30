import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { getApiBaseUrl, toWebSocketUrl } from '../lib/config';
import { useAuth } from './AuthContext';

export type SocketEvent = {
  type: string;
  [key: string]: any;
};

type Listener = (event: SocketEvent) => void;

interface SocketContextValue {
  connected: boolean;
  sendTyping: (conversationId: string, isTyping: boolean) => void;
  subscribe: (listener: Listener) => () => void;
}

const SocketContext = createContext<SocketContextValue>({
  connected: false,
  sendTyping: () => {},
  subscribe: () => () => {},
});

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { token, user } = useAuth();
  const [connected, setConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef<Set<Listener>>(new Set());
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const subscribe = useCallback((listener: Listener) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  const sendTyping = useCallback((conversationId: string, isTyping: boolean) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'typing', conversationId, isTyping }));
    }
  }, []);

  useEffect(() => {
    if (!token || !user || user.accountStatus !== 'active') {
      wsRef.current?.close();
      wsRef.current = null;
      setConnected(false);
      return;
    }

    let cancelled = false;

    const connect = async () => {
      if (cancelled) return;
      const base = await getApiBaseUrl();
      const ws = new WebSocket(toWebSocketUrl(base, token));
      wsRef.current = ws;

      ws.onopen = () => {
        if (!cancelled) setConnected(true);
      };

      // Ensure Android notification channels & permission are ready even without Firebase FCM
      if (Platform.OS === 'android') {
        Notifications.setNotificationChannelAsync('messages', {
          name: 'Messages',
          importance: Notifications.AndroidImportance.HIGH,
          sound: 'default',
          vibrationPattern: [0, 250, 150, 250],
        }).catch(() => {});
        Notifications.setNotificationChannelAsync('calls', {
          name: 'Calls',
          importance: Notifications.AndroidImportance.MAX,
          sound: 'default',
          vibrationPattern: [0, 700, 1000],
        }).catch(() => {});
        Notifications.requestPermissionsAsync().catch(() => {});
      }

      ws.onmessage = (e) => {
        try {
          const event = JSON.parse(e.data) as SocketEvent;
          if (event.type === 'call:incoming' && event.call) {
            if (Platform.OS !== 'web') {
              Notifications.scheduleNotificationAsync({
                content: {
                  title: `Incoming ${event.call.callType === 'video' ? 'Video' : 'Audio'} Call`,
                  body: `${event.call.caller?.displayName || 'Someone'} is calling you on MitraChat`,
                  sound: 'default',
                  priority: Notifications.AndroidNotificationPriority.MAX,
                },
                trigger: Platform.OS === 'android' ? { channelId: 'calls' } : null,
              }).catch(() => {});
            }
            router.push({
              pathname: '/call/incoming',
              params: {
                callId: event.call.id,
                callType: event.call.callType,
                callerName: event.call.caller?.displayName || 'Unknown',
                roomName: event.call.roomName,
              },
            });
          } else if (
            event.type === 'message:new' &&
            event.message &&
            event.message.senderId !== user.id &&
            Platform.OS !== 'web'
          ) {
            const isBg = AppState.currentState !== 'active';
            if (isBg || listenersRef.current.size <= 1) {
              const preview =
                event.message.messageType === 'text'
                  ? event.message.body
                  : event.message.messageType === 'voice'
                  ? '🎤 Voice message'
                  : event.message.messageType === 'image'
                  ? '📷 Photo'
                  : event.message.messageType === 'video'
                  ? '🎥 Video'
                  : '📎 Document';
              Notifications.scheduleNotificationAsync({
                content: {
                  title: event.message.senderName || 'New Message',
                  body: preview || 'Sent you a message',
                  sound: 'default',
                  priority: Notifications.AndroidNotificationPriority.HIGH,
                  data: { conversationId: event.conversationId },
                },
                trigger: Platform.OS === 'android' ? { channelId: 'messages' } : null,
              }).catch(() => {});
            }
          }
          for (const listener of listenersRef.current) {
            listener(event);
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onclose = () => {
        setConnected(false);
        if (!cancelled) {
          reconnectTimerRef.current = setTimeout(connect, 3500);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [token, user]);

  return (
    <SocketContext.Provider value={{ connected, sendTyping, subscribe }}>
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  return useContext(SocketContext);
}
