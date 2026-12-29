import React from 'react';
import { Image, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { dreamFixture } from '../__fixtures__/dream';
import { ComposeScreen } from '../src/screens/ComposeScreen';
import { useSessionStore } from '../src/store/sessionStore';

jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));

// The preview buttons belong to the design step, which needs a draft.
const draft = { ...dreamFixture, status: 'draft' };

let tree: ReactTestRenderer;
let network: jest.SpyInstance;
let client: QueryClient;

// Host nodes only: every component would otherwise count more than once.
const frames = () =>
  tree.root.findAll(
    node =>
      typeof node.type === 'string' &&
      node.props.accessibilityLabel === '미리보기를 불러오고 있어요',
  ).length;

async function press(label: string) {
  const [button] = tree.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.props.accessibilityRole === 'button' &&
      node.findAllByType(Text).some(t => t.props.children === label),
  );
  await act(async () => button.props.onPress());
}

const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

beforeEach(async () => {
  jest.useFakeTimers();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  network = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async url =>
      String(url).endsWith('/dreams/draft/current')
        ? new Response(JSON.stringify(draft), { status: 200 })
        : new Response('{}', { status: 400 }),
    );
  useSessionStore.setState({ token: 'app-token', userId: 'u1' });
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>
        <ComposeScreen
          navigation={
            {
              addListener: () => () => undefined,
              setOptions: () => undefined,
            } as never
          }
          route={{ key: 'k', name: 'Compose' } as never}
        />
      </QueryClientProvider>,
    );
  });
  await wait(50);
});

afterEach(async () => {
  await act(async () => tree.unmount());
  client.clear();
  network.mockRestore();
  useSessionStore.setState({ token: null, userId: null });
  jest.useRealTimers();
});

test('texture samples stay framed until each picture has loaded', async () => {
  await press('질감 보기');
  expect(frames()).toBe(5);

  await wait(500);
  const samples = tree.root
    .findAllByType(Image)
    .filter(image => image.props.onLoadEnd);
  expect(samples).toHaveLength(5);
  expect(frames()).toBe(5);

  await act(async () => samples[0].props.onLoadEnd());
  expect(frames()).toBe(4);
});

test('plain letter papers replace their frame as soon as they are drawn', async () => {
  await press('편지지 보기');
  // The page on screen and the one beside it.
  expect(frames()).toBe(2);

  await wait(20);
  expect(frames()).toBe(1);
  await wait(500);
  expect(frames()).toBe(0);
});
