import type { Dream } from '../types/dream';

export type RootStackParamList = {
  Login: undefined;
  MainTabs: undefined;
  GroupRoom: { groupId: string; groupName?: string; description?: string };
  TodayCards: { groupId: string };
  Compose: undefined;
  DreamDetail: { dream: Dream };
  ClaimDream: { dreamId?: string; claim?: string; token?: string } | undefined;
  JoinRoom: { inviteCode?: string } | undefined;
};

export type MainTabParamList = {
  Home: undefined;
  Inbox: undefined;
  Outbox: undefined;
  Profile: undefined;
};
