import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createNavigationContainerRef,
  NavigationContainer,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  Alert,
  Clipboard,
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { dreamFixture } from '../__fixtures__/dream';
import { CardDeck } from '../src/components/CardDeck';
import { MENU_HEIGHT, menuPlace } from '../src/components/MessageMenu';
import { Composer } from '../src/components/RoomChat';
import { RoomProfile } from '../src/components/RoomProfile';
import * as chatData from '../src/data/chat';
import type { TimelineRow } from '../src/data/timeline';
import { GroupRoomScreen } from '../src/screens/GroupRoomScreen';
import { useSessionStore } from '../src/store/sessionStore';

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};
const at = (minute: number) => new Date(2026, 5, 14, 9, minute).toISOString();
const message = (seq: number, minute: number, senderId = 'friend') => ({
  id: 'm' + seq,
  seq,
  clientId: null as string | null,
  senderId,
  nickname: '지우',
  profileImageUrl: null,
  createdAt: at(minute),
  content: '말 ' + seq,
});

const room = {
  roomId: 'g:bell',
  title: '아주 길어서 한 줄에 다 들어가지 않는 꿈방 이름',
  inviteCode: 'DREAM-ABC123',
  memberIds: ['me', 'friend'],
  members: [
    { id: 'me', nickname: '나나', profileImageUrl: null, role: 'owner' },
    { id: 'friend', nickname: '지우', profileImageUrl: null, role: 'member' },
  ],
  notificationsEnabled: true,
};

const Stack = createNativeStackNavigator();
const Detail = () => <Text>detail screen</Text>;
const navigation = createNavigationContainerRef<{ DreamDetail: undefined }>();

let tree: ReactTestRenderer;
let client: QueryClient;
let posts: { clientId: string; content: string }[];
let messages: ReturnType<typeof message>[];
let chatStatus: number;
let reads: number;
let announce: Parameters<typeof chatData.watchChat>[2];
let cardTime: string;
let bells: { url: string; enabled: boolean }[];
let bellStatus: number;
let changes: { method: string; url: string; content?: string }[];
let changeStatus: number;

async function openRoom(id: string) {
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={metrics}>
          <NavigationContainer ref={navigation}>
            <Stack.Navigator screenOptions={{ headerShown: false }}>
              <Stack.Screen
                name="GroupRoom"
                component={GroupRoomScreen as never}
                initialParams={{ groupId: id, groupName: '새벽방' }}
              />
              <Stack.Screen name="DreamDetail" component={Detail} />
            </Stack.Navigator>
          </NavigationContainer>
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 30));
  });
}

const rows = () =>
  (tree.root.findByType(FlatList).props.data as TimelineRow[]).map(
    row => row.item.key,
  );
const press = (label: string) =>
  act(async () => {
    tree.root
      .findAll(
        node =>
          node.props.accessibilityLabel === label &&
          typeof node.props.onPress === 'function',
      )[0]
      .props.onPress();
  });
const holdMessage = (content: string) =>
  act(async () => {
    // One fake for every view: the bubble and the page it is on.
    tree.root
      .findAllByType(View)[0]
      .instance.measureInWindow.mockImplementation(
        (done: (...box: number[]) => void) => done(200, 500, 100, 44),
      );
    const bubble = tree.root.findAll(
      node =>
        typeof node.props.onLongPress === 'function' &&
        node.findAll(({ props }) => String(props.children).trim() === content)
          .length > 0,
    );
    bubble[bubble.length - 1].props.onLongPress();
  });
const typing = () => {
  const all = tree.root.findAllByType(TextInput);
  return all[all.length - 1].props;
};
const settle = () =>
  act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 20));
  });

beforeEach(() => {
  posts = [];
  chatStatus = 200;
  reads = 0;
  cardTime = at(20);
  bells = [];
  bellStatus = 204;
  changes = [];
  changeStatus = 200;
  messages = [message(2, 30), message(1, 10)];
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  useSessionStore.setState({ userId: 'me', token: 'test' });
  jest
    .spyOn(chatData, 'watchChat')
    .mockImplementation((_room, _token, update, status) => {
      announce = update;
      status('live');
      update('reset');
      return () => {};
    });
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.includes('/chat/read/')) {
      reads += 1;
      return new Response(null, { status: 204 });
    }
    if (init?.method === 'PATCH' || init?.method === 'DELETE') {
      const { method, body } = init;
      const { content } = body ? JSON.parse(String(body)) : { content: '' };
      changes.push({ method, url: url.split('/chat/')[1], content });
      if (changeStatus === 200) {
        messages = messages
          .filter(({ id }) => method === 'PATCH' || !url.endsWith(id))
          .map(old => (url.endsWith(old.id) ? { ...old, content } : old));
      }
      return new Response('{}', { status: changeStatus });
    }
    if (url.includes('/chat')) {
      if (init?.method !== 'POST') {
        return new Response(JSON.stringify(messages), { status: chatStatus });
      }
      const body = JSON.parse(String(init.body));
      posts.push(body);
      const sent = { ...message(9, 50, 'me'), ...body };
      messages = [sent, ...messages];
      return new Response(JSON.stringify(sent));
    }
    if (url.includes('/dreams')) {
      const dream = { ...dreamFixture, id: 'card', giverId: 'friend' };
      return new Response(
        JSON.stringify({
          dreams: [{ ...dream, givenAt: cardTime, createdAt: at(0) }],
          nextCursor: null,
        }),
      );
    }
    if (url.endsWith('/notifications')) {
      bells.push({ url, ...JSON.parse(String(init?.body)) });
      return new Response(null, { status: bellStatus });
    }
    if (url.endsWith('/rooms')) {
      return new Response(JSON.stringify([room]));
    }
    if (url.includes('/profiles/')) {
      const profile = { nickname: '지우', profileImageUrl: null, bio: '' };
      return new Response(JSON.stringify({ ...profile, cards: [] }));
    }
    return new Response('[]');
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  client.clear();
  jest.restoreAllMocks();
  useSessionStore.setState({ userId: null, token: null });
});

test('the room itself is the chat, with cards and messages by time', async () => {
  await openRoom('g:order');
  expect(rows()).toEqual(['m2', 'card', 'm1']);
  expect(tree.root.findByType(FlatList).props.inverted).toBe(true);
});

test('a message typed under the timeline is sent once and stays newest', async () => {
  await openRoom('g:send');
  await act(async () => {
    tree.root.findByType(TextInput).props.onChangeText('  좋은 꿈이다 ');
  });
  await press('보내기');
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 20));
  });
  expect(posts.map(post => post.content)).toEqual(['좋은 꿈이다']);
  expect(rows()).toEqual([posts[0].clientId, 'm2', 'card', 'm1']);
  expect(tree.root.findByType(TextInput).props.value).toBe('');
});

test('holding my message copies it', async () => {
  const copy = jest.spyOn(Clipboard, 'setString').mockReturnValue(undefined);
  messages = [message(3, 40, 'me'), ...messages];
  await openRoom('g:copy');
  await holdMessage('말 3');
  await press('메시지 복사');
  expect(copy).toHaveBeenCalledWith('말 3');
  // Choosing something closes the menu.
  expect(
    tree.root.findAll(node => node.props.accessibilityLabel === '메시지 복사'),
  ).toEqual([]);
});

test.each([
  ['over the bubble', 600, 44, { bottom: 208, origin: 'bottom right' }],
  ['under it near the top', 120, 44, { top: 172, origin: 'top right' }],
  ['on a bubble that fills the page', 90, 650, { top: 784 - MENU_HEIGHT }],
])('the menu of a message opens %s', (_, y, height, place) => {
  const bubble = { x: 250, y, width: 120, height };
  const page = { width: 390, height: 800, top: 100, bottom: 16 };
  expect(menuPlace(bubble, page)).toEqual({
    right: 20,
    origin: 'top right',
    ...place,
  });
});

test('holding my message edits it, and what was being typed comes back', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  messages = [message(3, 40, 'me'), ...messages];
  await openRoom('g:edit');
  await act(async () => typing().onChangeText('쓰던 말'));
  await holdMessage('말 3');
  await press('메시지 수정');
  expect(typing().value).toBe('말 3');

  await act(async () => typing().onChangeText(' 고친 말 '));
  changeStatus = 500;
  await press('수정 저장');
  await settle();
  expect(alert).toHaveBeenCalled();
  expect(typing().value).toBe(' 고친 말 ');

  changeStatus = 200;
  await press('수정 저장');
  await settle();
  const edit = { method: 'PATCH', url: 'm3', content: '고친 말' };
  expect(changes).toEqual([edit, edit]);
  expect(rows()).toEqual(['m3', 'm2', 'card', 'm1']);
  expect(
    tree.root.findAll(({ props }) => String(props.children).trim() === '고친 말')
      .length,
  ).toBeGreaterThan(0);
  expect(typing().value).toBe('쓰던 말');
  expect(posts).toEqual([]);
});

test('an edit can be given up', async () => {
  messages = [message(3, 40, 'me'), ...messages];
  await openRoom('g:give-up');
  await holdMessage('말 3');
  await press('메시지 수정');
  await press('수정 취소');
  expect(typing().value).toBe('');
  expect(changes).toEqual([]);
});

test('holding my message deletes it after a question', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  messages = [message(3, 40, 'me'), ...messages];
  await openRoom('g:delete');
  await holdMessage('말 3');
  await press('메시지 삭제');
  expect(changes).toEqual([]);
  const answer = alert.mock.calls[0][2]!.find(({ text }) => text === '삭제')!;
  await act(async () => answer.onPress!());
  await settle();
  expect(changes).toEqual([{ method: 'DELETE', url: 'm3', content: '' }]);
  expect(rows()).toEqual(['m2', 'card', 'm1']);
});

test('the cards of today take the place of the chat and back', async () => {
  cardTime = new Date().toISOString();
  await openRoom('g:cards');
  await act(async () => {
    tree.root.findByType(TextInput).props.onChangeText('쓰던 말');
  });
  await press('오늘의 꿈카드 보기');
  // A blank card answers the tap; the real ones are drawn after the fade.
  expect(tree.root.findByType(CardDeck).props.loading).toBe(true);
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 250));
  });
  expect(tree.root.findByType(CardDeck).props.loading).toBe(false);
  expect(tree.root.findByType(CardDeck).props.dreams).toEqual([
    expect.objectContaining({ id: 'card' }),
  ]);
  // Still the same room, not a screen on top of it.
  expect(navigation.getRootState().routes).toHaveLength(1);

  await press('채팅 보기');
  expect(tree.root.findAllByType(CardDeck)).toHaveLength(0);
  expect(tree.root.findByType(TextInput).props.value).toBe('쓰던 말');
});

test('each room opens on the view it was left in', async () => {
  const reopen = async (id: string) => {
    await act(async () => tree.unmount());
    await openRoom(id);
  };
  const showsCards = () => tree.root.findAllByType(CardDeck).length > 0;
  await openRoom('g:left-a');
  expect(showsCards()).toBe(false);
  await press('오늘의 꿈카드 보기');

  await reopen('g:left-b');
  expect(showsCards()).toBe(false);
  await reopen('g:left-a');
  expect(showsCards()).toBe(true);
  expect(reads).toBe(0);

  await press('채팅 보기');
  await reopen('g:left-a');
  expect(showsCards()).toBe(false);
});

test('messages behind the cards stay unread until the chat is back', async () => {
  await openRoom('g:unread');
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 450));
  });
  const before = reads;
  expect(before).toBeGreaterThan(0);
  await press('오늘의 꿈카드 보기');
  messages = [message(3, 40), ...messages];
  await act(async () => {
    announce('new');
    await new Promise<void>(resolve => setTimeout(resolve, 450));
  });
  expect(rows()[0]).toBe('m3');
  expect(reads).toBe(before);

  await press('채팅 보기');
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 450));
  });
  expect(reads).toBeGreaterThan(before);
});

test('a profile left open does not cover the screen opened next', async () => {
  await openRoom('g:profile');
  await press('지우 프로필');
  expect(tree.root.findAllByType(RoomProfile)).toHaveLength(1);
  await act(async () => navigation.navigate('DreamDetail'));
  expect(tree.root.findAllByType(RoomProfile)).toHaveLength(0);
});

test('without access there is nothing to type into', async () => {
  chatStatus = 403;
  await openRoom('g:denied');
  expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
});

const labels = () =>
  tree.root
    .findAll(node => typeof node.props.onPress === 'function')
    .map(node => node.props.accessibilityLabel);
const texts = () =>
  tree.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join('').trim());

test('a long room name stays on one line, and members are in the settings', async () => {
  await openRoom('g:bell');
  const name = tree.root
    .findAllByType(Text)
    .find(node => String(node.props.children).startsWith(room.title))!;
  expect(name.props.numberOfLines).toBe(1);
  expect(labels()).not.toContain('멤버 보기');

  await press('방 설정');
  await press('멤버 보기');
  expect(texts()).toEqual(expect.arrayContaining(['멤버', '2명', '지우']));
  // One step back, not out of the settings.
  await press('닫기');
  expect(texts()).toContain('꿈방 나가기');
  await press('닫기');
  expect(texts()).not.toContain('꿈방 나가기');
});

test('the bell turns the notifications of this room off and on', async () => {
  const bell = () =>
    tree.root.findAll(
      node =>
        node.props.accessibilityLabel === '이 꿈방 알림' &&
        typeof node.props.onPress === 'function',
    )[0].props.accessibilityState.checked;
  await openRoom('g:bell');
  await press('방 설정');
  expect(bell()).toBe(true);
  await press('이 꿈방 알림');
  expect(bell()).toBe(false);
  await press('이 꿈방 알림');
  expect(bell()).toBe(true);
  expect(bells.map(({ enabled }) => enabled)).toEqual([false, true]);
  expect(bells[0].url).toContain('/rooms/g%3Abell/notifications');

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  bellStatus = 500;
  await press('이 꿈방 알림');
  expect(bell()).toBe(true);
  expect(alert).toHaveBeenCalled();
});

test.each([
  ['buttons', 48, 58],
  ['a gesture bar', 24, 34],
  ['nothing', 0, 16],
])('the message box keeps clear of %s below it', async (_, bottom, space) => {
  await act(async () => {
    tree = create(
      <SafeAreaProvider
        initialMetrics={{ ...metrics, insets: { ...metrics.insets, bottom } }}
      >
        <Composer submit={() => undefined} />
      </SafeAreaProvider>,
    );
  });
  const box = tree.root.findByType(TextInput).parent!.parent!;
  const spaces = [];
  for (let node = box; node; node = node.parent!) {
    spaces.push(StyleSheet.flatten(node.props.style)?.paddingBottom);
  }
  expect(spaces).toContain(space);
});
