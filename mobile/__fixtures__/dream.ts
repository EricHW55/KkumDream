import type { Dream } from '../src/types/dream';

const now = new Date().toISOString();

export const dreamFixture: Dream = {
  id: 'dream-1',
  giverId: 'user-1',
  receiverId: 'user-2',
  receiverLabel: null,
  privatePostscript: null,
  groupIds: [],
  rawInput: '학교 옥상에서 친구와 함께 밤하늘을 날았다.',
  title: '고요한 옥상 비행',
  titleVisible: true,
  shortMessage: '오늘 내가 꾼 꿈을 너에게 줄게',
  summary: '밤의 옥상에서 시작된 조용하고 이상한 비행.',
  story:
    '꿈속에서 우리는 학교 옥상에 서 있었다. 발밑의 그림자가 물처럼 흔들리더니, 어느새 몸이 가벼워졌다. 도시의 불빛은 별자리처럼 멀어졌고, 너는 아무 말 없이 내 손에 작은 카드를 쥐여 주었다.',
  imagePrompt:
    'A dreamy storybook illustration of two friends flying above a school rooftop',
  imageUrl: null,
  thumbnailUrl: null,
  mainMood: '몽환',
  tags: ['몽환', '친구', '비행'],
  design: {
    cardColor: 'lilac',
    cardFrame: 'ticket',
    fontStyle: 'dahaeng',
    imageTexture: 'watercolor',
    letterPaper: 'plain',
  },
  status: 'opened',
  imageStatus: 'ready',
  createdAt: now,
  givenAt: now,
  readAt: now,
  openedBackAt: null,
  ownerMainCommentId: null,
};
