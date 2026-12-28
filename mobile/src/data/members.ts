import type { GroupMember } from '../types/group';

const fallbackColors = ['#6F61AD', '#9B8AC7', '#9BDDEB', '#8ED7E8', '#76CDBA'];

export function colorForId(id: string) {
  const total = Array.from(id).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return fallbackColors[total % fallbackColors.length];
}

// Stands in for people the cached room list does not know.
export function getDisplayMember(
  memberId: string,
  sessionUserId?: string | null,
): GroupMember {
  const isMe = memberId === sessionUserId;
  return {
    id: memberId,
    name: isMe ? '나' : '꿈친구',
    avatarColor: isMe ? fallbackColors[0] : colorForId(memberId),
  };
}
