export interface UserProfile {
  id: string;
  email: string;
  role: 'owner' | 'admin' | 'user';
  accountStatus: 'pending' | 'active' | 'rejected' | 'deactivated' | 'deleted';
  emailVerified: boolean;
  uniqueHandle: string;
  displayName: string;
  bio: string;
  avatarObjectKey: string | null;
  avatarUrl: string | null;
  showLastSeen: boolean;
  showOnlineStatus: boolean;
  showReadReceipts: boolean;
  isPrivateAccount?: boolean;
  allowProfilePhotoVisibility: 'everyone_approved' | 'contacts' | 'nobody';
}

export interface ConversationSummary {
  id: string;
  type: 'direct' | 'group';
  title: string;
  description: string | null;
  avatarUrl: string | null;
  lastMessageAt: string | null;
  lastMessage: {
    id: string;
    body: string;
    messageType: string;
    senderId: string;
    deleted: boolean;
  } | null;
  unreadCount: number;
  memberCount: number;
  isLocked?: boolean;
  lockedAt?: string | null;
  peer: {
    id: string;
    displayName: string | null;
    uniqueHandle: string | null;
    isOnline: boolean;
    lastSeenAt: string | null;
  } | null;
}

export interface MessageAttachment {
  id: string;
  objectKey: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  durationMs: number | null;
  width: number | null;
  height: number | null;
  url: string | null;
}

export interface MessageReaction {
  emoji: string;
  count: number;
  reactedByMe: boolean;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string;
  senderName: string;
  recipientId: string | null;
  clientMessageId: string | null;
  messageType: 'text' | 'image' | 'video' | 'document' | 'audio' | 'voice' | 'system';
  body: string;
  deleted: boolean;
  replyToMessageId: string | null;
  replyPreview: { body: string; senderName: string } | null;
  forwardedFromMessageId: string | null;
  editedAt: string | null;
  createdAt: string;
  attachments: MessageAttachment[];
  reactions: MessageReaction[];
  status: 'sent' | 'delivered' | 'read';
  silent?: boolean;
  expiresAt?: string | null;
  scheduledFor?: string | null;
  starred?: boolean;
}

export interface ContactItem {
  id: string;
  uniqueHandle: string;
  displayName: string;
  nickname?: string | null;
  bio: string;
  avatarUrl: string | null;
  isOnline: boolean;
  lastSeenAt: string | null;
  isContact?: boolean;
}

export interface CallRecord {
  id: string;
  conversation_id: string | null;
  caller_id: string;
  callee_id: string | null;
  call_type: 'audio' | 'video';
  room_name: string;
  status: string;
  started_at: string | null;
  ended_at: string | null;
  duration_seconds: number;
  created_at: string;
  caller_name: string | null;
  callee_name: string | null;
}

export interface InvitationItem {
  id: string;
  code: string;
  email: string | null;
  max_uses: number;
  uses_count: number;
  status: string;
  note: string | null;
  expires_at: string;
  used_at: string | null;
  created_at: string;
  created_by_name?: string | null;
  used_by_name?: string | null;
}
