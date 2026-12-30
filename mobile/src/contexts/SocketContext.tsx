import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { getApiBaseUrl, toWebSocketUrl } from '../lib/config';
import { apiRequest } from '../lib/api';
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
    let responseSub: Notifications.Subscription | null = null;

    if (Platform.OS !== 'web') {
      responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
        const data = response.notification.request.content.data as Record<string, any> | undefined;
        if (!data) return;
        if (data.type === 'incoming_call' && data.callId) {
          if (response.actionIdentifier === 'decline') {
            apiRequest('POST', `/api/calls/${data.callId}/reject`, {}).catch(() => {});
            return;
          }
          router.push({
            pathname: '/call/incoming',
            params: {
              callId: String(data.callId),
              callType: data.callType === 'video' ? 'video' : 'audio',
              callerName: String(data.callerName || 'MitraChat User'),
              roomName: String(data.roomName || ''),
            },
          });
        } else if (data.type === 'message') {
          router.push('/(tabs)/chats');
        }
      });
    }

    const connect = async () => {
      if (cancelled) return;
      const base = await getApiBaseUrl();
      const ws = new WebSocket(toWebSocketUrl(base, token));
      wsRef.current = ws;

      ws.onopen = () => {
        if (!cancelled) setConnected(true);
      };

      // Ensure Android notification channels, call action buttons & permission are ready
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
          lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        }).catch(() => {});
        Notifications.setNotificationCategoryAsync('incoming_call', [
          {
            identifier: 'decline',
            buttonTitle: 'Decline',
            options: { isDestructive: true, opensAppToForeground: false },
          },
          {
            identifier: 'answer',
            buttonTitle: 'Answer',
            options: { opensAppToForeground: true },
          },
        ]).catch(() => {});
        Notifications.requestPermissionsAsync().catch(() => {});
      }

      ws.onmessage = (e) => {
        try {
          const event = JSON.parse(e.data) as SocketEvent;
          if (event.type === 'call:incoming' && event.call) {
            if (Platform.OS !== 'web') {
              Notifications.scheduleNotificationAsync({
                content: {
                  title:
                    event.call.callType === 'video'
                      ? 'Incoming video call'
                      : 'Incoming voice call',
                  body: 'MitraChat · Tap to answer',
                  sound: 'default',
                  priority: Notifications.AndroidNotificationPriority.MAX,
                  categoryIdentifier: 'incoming_call',
                  data: {
                    type: 'incoming_call',
                    callId: event.call.id,
                    callType: event.call.callType,
                    callerName: event.call.caller?.displayName || 'Unknown',
                    roomName: event.call.roomName || '',
                  },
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
              // Discreet notification: never show sender name or message text
              Notifications.scheduleNotificationAsync({
                content: {
                  title: 'MitraChat',
                  body: 'You have a new message',
                  sound: 'default',
                  priority: Notifications.AndroidNotificationPriority.HIGH,
                  data: { type: 'message', conversationId: event.conversationId },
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
      responseSub?.remove?.();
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
