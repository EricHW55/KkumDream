import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { dreamFixture } from '../__fixtures__/dream';
import { DreamCard } from '../src/components/DreamCard';
import {
  type FeaturedCard,
  RoomProfile,
  ShowcaseButton,
} from '../src/components/RoomProfile';
import { useSessionStore } from '../src/store/sessionStore';
import { useSettingsStore } from '../src/store/settingsStore';
import { colors } from '../src/theme/colors';

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};
const front = (id: string) => ({
  id,
  title: '꿈 ' + id,
  imageUrl: null,
  thumbnailUrl: null,
  design: dreamFixture.design,
});

let tree: ReactTestRenderer;
let client: QueryClient;
let featured: string[];
let sent: string[];
let saved: unknown;
let canOpenCards: boolean;
let openDream: jest.Mock;

// Stands in for the room screen, which owns the enlarged card.
function MemberProfile() {
  const [card, setCard] = React.useState<FeaturedCard | null>(null);
  return (
    <RoomProfile
      roomId="g"
      target="u"
      close={() => {}}
      card={card}
      setCard={setCard}
      openDream={openDream}
    />
  );
}

async function open(element: React.ReactElement) {
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={metrics}>{element}</SafeAreaProvider>
      </QueryClientProvider>,
    );
  });
  // The cards are requested only after the profile has arrived.
  for (let turn = 0; turn < 50; turn += 1) {
    await act(async () => {
      await new Promise<void>(resolve => setTimeout(resolve, 10));
    });
    if (tree.root.findAllByType(ActivityIndicator).length === 0) break;
  }
}
const box = (id: string) =>
  tree.root.findAll(
    node =>
      node.props.accessibilityRole === 'checkbox' &&
      node.props.accessibilityLabel === '꿈 ' + id &&
      typeof node.props.onPress === 'function',
  )[0];
const cardWidth = () =>
  tree.root.findAll(node => node.props.dream && node.props.width)[0].props
    .width as number;
const pick = (id: string) => act(async () => box(id).props.onPress());
const outlined = (id: string) =>
  box(id).findAll(
    node =>
      StyleSheet.flatten(node.props.style)?.borderColor === colors.primary,
  ).length > 0;
const pressText = (label: string) =>
  act(async () => {
    let node = tree.root.findAll(
      item => item.type === Text && item.props.children === label,
    )[0];
    while (typeof node.props.onPress !== 'function') node = node.parent!;
    node.props.onPress();
  });

beforeEach(() => {
  featured = [];
  sent = ['a', 'b', 'c', 'd'];
  saved = undefined;
  canOpenCards = true;
  openDream = jest.fn();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  useSessionStore.setState({ userId: 'user-1', token: 'test' });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (init?.method === 'PUT') saved = JSON.parse(String(init.body));
    const dreamId = /\/dreams\/(\w+)$/.exec(String(input))?.[1];
    if (dreamId && dreamId !== 'collection') {
      return canOpenCards
        ? new Response(
            JSON.stringify({ ...dreamFixture, id: dreamId, title: '꿈 ' + dreamId }),
          )
        : new Response('{}', { status: 403 });
    }
    const body = String(input).includes('/dreams/collection')
      ? sent.map(id => ({ ...dreamFixture, id, title: '꿈 ' + id }))
      : {
          nickname: '지우',
          profileImageUrl: null,
          bio: '',
          hasPass: true,
          cards: featured.map(front),
        };
    return new Response(JSON.stringify(body));
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  client.clear();
  jest.restoreAllMocks();
  useSessionStore.setState({ userId: null, token: null });
  useSettingsStore.setState({ archiveColumns: 3 });
});

test('the picker shows archive cards in the size chosen in settings', async () => {
  useSettingsStore.setState({ archiveColumns: 2 });
  await open(<RoomProfile close={() => {}} />);
  expect(tree.root.findByType(FlatList).props.numColumns).toBe(2);
  const wide = cardWidth();

  await act(async () => useSettingsStore.setState({ archiveColumns: 4 }));
  expect(tree.root.findByType(FlatList).props.numColumns).toBe(4);
  expect(cardWidth()).toBeLessThan(wide);
});

test('picked cards get a purple outline and are saved in the order picked', async () => {
  const close = jest.fn();
  await open(<RoomProfile close={close} />);
  expect(outlined('c')).toBe(false);

  await pick('c');
  await pick('a');
  await pick('b');
  expect(box('c').props.accessibilityState.checked).toBe(true);
  expect(outlined('c')).toBe(true);

  await pick('d');
  expect(Alert.alert).toHaveBeenCalledTimes(1);
  expect(outlined('d')).toBe(false);

  await pick('a');
  expect(outlined('a')).toBe(false);
  await pressText('선택한 내용 공개하기');
  expect(saved).toEqual({ bio: '', dreamIds: ['c', 'b'] });
  expect(close).toHaveBeenCalledTimes(1);
});

test('a featured card too old to be on the first page can still be removed', async () => {
  featured = ['old', 'a'];
  await open(<RoomProfile close={() => {}} />);
  expect(outlined('a')).toBe(true);

  await pressText('꿈 old · 해제');
  await pressText('선택한 내용 공개하기');
  expect(saved).toEqual({ bio: '', dreamIds: ['a'] });
});

const settle = () =>
  act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 50));
  });
const enlarge = async (id: string) => {
  await act(async () =>
    tree.root
      .findAll(
        node =>
          node.props.accessibilityLabel === `꿈 ${id} 크게 보기` &&
          typeof node.props.onPress === 'function',
      )[0]
      .props.onPress(),
  );
  await settle();
};

test('a featured card opens enlarged and then leads to its details', async () => {
  featured = ['a', 'b'];
  await open(<MemberProfile />);
  await enlarge('b');

  const enlarged = tree.root.findByType(DreamCard);
  expect(enlarged.props.dream.id).toBe('b');
  await act(async () => enlarged.props.onPress());
  await settle();
  expect(openDream).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }));
});

test('a card shared with other people only shows its front', async () => {
  featured = ['a'];
  canOpenCards = false;
  await open(<MemberProfile />);
  await enlarge('a');

  expect(tree.root.findAllByType(DreamCard)).toHaveLength(0);
  expect(
    tree.root.findAll(
      node =>
        node.type === Text &&
        /편지는 함께 받은 사람만/.test(String(node.props.children)),
    ).length,
  ).toBeGreaterThan(0);
  expect(openDream).not.toHaveBeenCalled();
});

test.each([
  ['a member profile', <MemberProfile />],
  ['my empty profile', <RoomProfile close={() => {}} />],
  ['the button on my page', <ShowcaseButton />],
])('%s is written in the handwriting font', async (_, element) => {
  sent = [];
  featured = _ === 'a member profile' ? ['a'] : [];
  await open(element);
  const texts = tree.root.findAll(
    node => node.type === Text || node.type === TextInput,
  );
  expect(texts.length).toBeGreaterThan(0);
  for (const text of texts) {
    expect([
      text.props.children ?? text.props.placeholder,
      StyleSheet.flatten(text.props.style)?.fontFamily,
    ]).toEqual([
      expect.anything(),
      expect.stringMatching(/^NanumDaHaengCe/),
    ]);
  }
});
