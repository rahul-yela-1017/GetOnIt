import type { ChatMessage, ChatParticipant, MemberUpdate, TeamMember } from '../types/domain';
import { generatePortalToken, buildMemberPortalUrl, encryptPortalToken, decryptPortalToken } from './crypto';

export const ADMIN_PARTICIPANT_ID = 'admin';

export { generatePortalToken, buildMemberPortalUrl, encryptPortalToken, decryptPortalToken };

export function buildDmThreadId(participantA: string, participantB: string): string {
  const [first, second] = [participantA, participantB].sort();
  return `dm:${first}:${second}`;
}

export function getThreadIdForSelection(
  currentActorId: string,
  channelType: 'group' | 'dm',
  recipientId: string | null
): string {
  if (channelType === 'group' || !recipientId) {
    return 'group';
  }
  return buildDmThreadId(currentActorId, recipientId);
}

export function buildChatParticipants(
  members: TeamMember[],
  adminName = 'Project Admin'
): ChatParticipant[] {
  const admin: ChatParticipant = {
    id: ADMIN_PARTICIPANT_ID,
    name: adminName,
    role: 'Project Lead',
    initials: 'PA',
    avatarColor: '#0F172A',
    isAdmin: true,
  };

  const memberParticipants: ChatParticipant[] = members.map((m) => ({
    id: m.id,
    name: m.name,
    role: m.role,
    initials: m.initials,
    avatarColor: m.avatarColor,
    isAdmin: false,
  }));

  return [admin, ...memberParticipants];
}

export function filterMessagesForThread(
  messages: ChatMessage[],
  currentActorId: string,
  channelType: 'group' | 'dm',
  recipientId: string | null
): ChatMessage[] {
  const targetThreadId = getThreadIdForSelection(currentActorId, channelType, recipientId);
  return messages
    .filter((m) => m.threadId === targetThreadId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Idempotent upsert for real-time WebSocket / Firestore message streams.
 */
export function upsertChatMessage(
  existing: ChatMessage[],
  incoming: ChatMessage
): ChatMessage[] {
  if (existing.some((m) => m.id === incoming.id)) {
    return existing;
  }
  return [...existing, incoming].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * Idempotent upsert for real-time member updates feed.
 */
export function upsertMemberUpdate(
  existing: MemberUpdate[],
  incoming: MemberUpdate
): MemberUpdate[] {
  if (existing.some((u) => u.id === incoming.id)) {
    return existing;
  }
  return [incoming, ...existing].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
