import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { FlatList, Text, TextInput } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { dreamFixture } from '../__fixtures__/dream';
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

const Stack = createNativeStackNavigator();
const Cards = () => <Text>cards screen</Text>;

let tree: ReactTestRenderer;
let client: QueryClient;
let posts: { clientId: string; content: string }[];
let messages: ReturnType<typeof message>[];
let chatStatus: number;

async function openRoom(id: string) {
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={metrics}>
          <NavigationContainer>
            <Stack.Navigator screenOptions={{ headerShown: false }}>
              <Stack.Screen
                name="GroupRoom"
                component={GroupRoomScreen as never}
                initialParams={{ groupId: id, groupName: '새벽방' }}
              />
              <Stack.Screen name="TodayCards" component={Cards} />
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

beforeEach(() => {
  posts = [];
  chatStatus = 200;
  messages = [message(2, 30), message(1, 10)];
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  useSessionStore.setState({ userId: 'me', token: 'test' });
  jest
    .spyOn(chatData, 'watchChat')
    .mockImplementation((_room, _token, update, status) => {
      status('live');
      update('reset');
      return () => {};
    });
  jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    if (url.includes('/chat/read/')) return new Response(null, { status: 204 });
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
          dreams: [{ ...dream, givenAt: at(20), createdAt: at(0) }],
          nextCursor: null,
        }),
      );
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

test('the former chat button opens the cards of today', async () => {
  await openRoom('g:cards');
  await press('오늘의 꿈카드 보기');
  expect(
    tree.root.findAll(node => node.props.children === 'cards screen').length,
  ).toBeGreaterThan(0);
});

test('a profile left open does not cover the screen opened next', async () => {
  await openRoom('g:profile');
  await press('지우 프로필');
  expect(tree.root.findAllByType(RoomProfile)).toHaveLength(1);
  await press('오늘의 꿈카드 보기');
  expect(tree.root.findAllByType(RoomProfile)).toHaveLength(0);
});

test('without access there is nothing to type into', async () => {
  chatStatus = 403;
  await openRoom('g:denied');
  expect(tree.root.findAllByType(TextInput)).toHaveLength(0);
});
