export interface GroupMember {
  id: string;
  name: string;
  avatarColor: string;
  profileImageUrl?: string | null;
  role?: string;
}

export interface GroupRoom {
  id: string;
  name: string;
  description: string;
  inviteCode: string;
  lastActivityLabel: string;
  todayDreamCount: number;
  unreadCount: number;
  /** Missing in rooms cached by an older version: on. */
  notificationsEnabled?: boolean;
  memberIds: string[];
  members: GroupMember[];
  latestDreamId: string | null;
  todayGiverIds: string[];
}
