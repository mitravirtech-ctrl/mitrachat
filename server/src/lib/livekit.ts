import { AccessToken } from 'livekit-server-sdk';
import { env, isLiveKitConfigured } from '../config/env';

export async function createLiveKitCallToken(params: {
  roomName: string;
  userId: string;
  displayName: string;
  callType: 'audio' | 'video';
}): Promise<{ token: string; url: string; configured: true } | { token: null; url: null; configured: false }> {
  if (!isLiveKitConfigured) {
    return { token: null, url: null, configured: false };
  }

  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: params.userId,
    name: params.displayName,
    ttl: '2h',
  });

  at.addGrant({
    roomJoin: true,
    room: params.roomName,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });

  const token = await at.toJwt();
  return {
    token,
    url: env.LIVEKIT_URL,
    configured: true,
  };
}
