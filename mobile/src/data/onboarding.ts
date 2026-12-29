import { createMMKV } from 'react-native-mmkv';

const storage = createMMKV({ id: 'kkumdream-onboarding' });

const CARD_FLIP_GUIDE_KEY = 'hasSeenCardFlipGuide';
const AI_SHARING_KEY = 'hasAcceptedAiSharing';

export function hasSeenCardFlipGuide() {
  return storage.getBoolean(CARD_FLIP_GUIDE_KEY) ?? false;
}

export function markCardFlipGuideSeen() {
  storage.set(CARD_FLIP_GUIDE_KEY, true);
}

export function hasAcceptedAiSharing(userId: string) {
  return storage.getBoolean(`${AI_SHARING_KEY}:${userId}`) ?? false;
}

export function markAiSharingAccepted(userId: string) {
  storage.set(`${AI_SHARING_KEY}:${userId}`, true);
}
