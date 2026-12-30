import React, { useState } from 'react';
import { AppState, Text, TextInput } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMMKV } from 'react-native-mmkv';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { dreamFixture } from '../__fixtures__/dream';
import { fetchRooms } from '../src/api/rooms';
import { loginWithGoogleIdToken, type AuthUser } from '../src/api/auth';
import { useSessionRenewal } from '../src/auth/useSessionRenewal';
import {
  readComposeDraftSnapshot,
  writeComposeDraftSnapshot,
} from '../src/data/composeDraftCache';
import { ComposeScreen } from '../src/screens/ComposeScreen';
import { LoginScreen } from '../src/screens/LoginScreen';
import { useSessionStore } from '../src/store/sessionStore';
import { normalizeDreamDesign } from '../src/theme/dreamDesigns';

jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('../src/components/LoginSky', () => ({ LoginSky: () => null }));

const DAY = 24 * 60 * 60 * 1000;
const EXPIRED = '로그인이 만료됐어요. 다시 로그인해 주세요.';
const user: AuthUser = {
  id: 'u1',
  nickname: '달',
  email: 'a@b.c',
  profileImageUrl: null,
  provider: 'google',
  createdAt: '2026-06-14T00:00:00Z',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const session = () => useSessionStore.getState();
const saved = () =>
  JSON.parse(createMMKV({ id: 'kkumdream-auth' }).getString('session') ?? '{}');

let tree: ReactTestRenderer | undefined;
let network: jest.SpyInstance;
const sent = () =>
  network.mock.calls.map(([url, init]) => [
    String(url).replace(/^.*\/api\/v1/, ''),
    new Headers(init.headers).get('Authorization'),
  ]);

const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
const show = (element: React.ReactElement) =>
  act(async () => {
    tree = create(element);
  });
const texts = () =>
  tree!.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join(''));

beforeEach(() => {
  jest.useFakeTimers();
  network = jest.spyOn(globalThis, 'fetch');
  session().setSession('first', user);
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  network.mockRestore();
  session().clearSession();
  jest.useRealTimers();
});

test('a rejected sign-in signs out and the login screen says why', async () => {
  network.mockImplementation(async () => reply({ detail: 'Invalid token' }, 401));
  await expect(fetchRooms('first')).rejects.toThrow();
  expect(session().isAuthenticated).toBe(false);
  expect(saved()).toEqual({});

  await show(<LoginScreen />);
  expect(texts()).toContain(EXPIRED);
  await act(async () => session().setSession('second', user));
  expect(texts()).not.toContain(EXPIRED);
});

test('only the current sign-in can expire', async () => {
  network.mockImplementation(async () => reply({ detail: 'Invalid token' }, 401));
  await expect(fetchRooms('an earlier one')).rejects.toThrow();
  await expect(loginWithGoogleIdToken('id')).rejects.toThrow();
  expect(session().token).toBe('first');

  network.mockImplementation(async () => reply({ detail: 'Not found' }, 404));
  await expect(fetchRooms('first')).rejects.toThrow();
  expect(session().token).toBe('first');

  session().clearSession();
  await show(<LoginScreen />);
  expect(texts()).not.toContain(EXPIRED);
});

function Renewal() {
  useSessionRenewal();
  return null;
}

test('the sign-in renews itself once a day while the app is used', async () => {
  let resume: (state: 'active' | 'background') => void = () => undefined;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    resume = listener as typeof resume;
    return { remove: jest.fn() } as never;
  });
  network.mockImplementation(async url =>
    String(url).endsWith('/auth/refresh')
      ? reply({ accessToken: 'renewed', tokenType: 'bearer', user })
      : reply([]),
  );
  await show(<Renewal />);
  await wait(DAY / 2);
  await act(async () => resume('active'));
  expect(sent()).toEqual([]);

  await wait(DAY);
  await act(async () => resume('active'));
  expect(sent()).toEqual([['/auth/refresh', 'Bearer first']]);
  expect(saved().token).toBe('renewed');
  // Screens hold on to the token they know, so nothing reloads under the user.
  expect(session().token).toBe('first');

  await act(async () => resume('active'));
  await fetchRooms('first');
  expect(sent().slice(1)).toEqual([['/rooms', 'Bearer renewed']]);

  session().updateUser({ ...user, nickname: '별' });
  expect(saved()).toMatchObject({ token: 'renewed', user: { nickname: '별' } });
});

test('a sign-in saved by an older version is renewed at once', async () => {
  useSessionStore.setState({ renewedAt: 0 });
  network.mockImplementation(async () => reply({ detail: 'Not Found' }, 404));
  await show(<Renewal />);
  expect(sent()).toEqual([['/auth/refresh', 'Bearer first']]);
  // A server without this route, or no connection, changes nothing.
  expect(session()).toMatchObject({ token: 'first', isAuthenticated: true });
  expect(saved().token).toBe('first');
});

let client: QueryClient;
async function showCompose() {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  function Screens() {
    const isAuthenticated = useSessionStore(state => state.isAuthenticated);
    const [isOpen, setIsOpen] = useState(true);
    if (!isAuthenticated) {
      return <LoginScreen />;
    }
    return isOpen ? (
      <ComposeScreen
        navigation={
          {
            addListener: () => () => undefined,
            setOptions: () => undefined,
            navigate: () => setIsOpen(false),
          } as never
        }
        route={{ key: 'k', name: 'Compose' } as never}
      />
    ) : null;
  }
  await show(
    <QueryClientProvider client={client}>
      <Screens />
    </QueryClientProvider>,
  );
  await wait(1000);
}

test('a dream being written is still there after signing in again', async () => {
  const answer = async (url: unknown) =>
    String(url).endsWith('/dreams/draft/current') ? reply(null) : reply({}, 400);
  network.mockImplementation(answer);
  await showCompose();
  const input = () => tree!.root.findAllByType(TextInput)[0].props;
  await act(async () => input().onChangeText('하늘을 나는 꿈'));

  network.mockImplementation(async () => reply({ detail: 'Invalid token' }, 401));
  await act(async () => {
    await fetchRooms('first').catch(() => undefined);
  });
  expect(texts()).toContain(EXPIRED);

  network.mockImplementation(answer);
  await act(async () => session().setSession('second', user));
  await wait(1000);
  expect(input().value).toBe('하늘을 나는 꿈');
  client.clear();
});

test('a dream that was given does not come back as a draft', async () => {
  const draft = { ...dreamFixture, status: 'draft' as const };
  writeComposeDraftSnapshot('u1', {
    version: 1,
    rawInput: draft.rawInput,
    mood: draft.mainMood,
    tone: 'warm',
    storyLength: 'standard',
    selectedDesign: normalizeDreamDesign(draft.design),
    draft,
    recipientMode: 'friend',
    selectedReceiverId: 'user-2',
    externalLabel: '',
    selectedGroupIds: [],
    privatePostscript: '',
  });
  network.mockImplementation(async url => {
    if (String(url).endsWith('/dreams/dream-1/give')) {
      return reply({ ...draft, status: 'given' });
    }
    return String(url).endsWith('/dreams/dream-1') ? reply(draft) : reply({}, 400);
  });
  await showCompose();
  const [send] = tree!.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAllByType(Text).some(text => text.props.children === '보내기'),
  );
  await act(async () => send.props.onPress());
  expect(sent().map(([path]) => path)).toContain('/dreams/dream-1/give');
  expect(tree!.root.findAllByType(ComposeScreen)).toEqual([]);
  expect(readComposeDraftSnapshot('u1')).toBeNull();
  client.clear();
});
