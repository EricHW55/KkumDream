import React from 'react';
import { Text, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { ComposeScreen } from '../src/screens/ComposeScreen';
import { useSessionStore } from '../src/store/sessionStore';

jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('@react-navigation/elements', () => ({ useHeaderHeight: () => 0 }));
jest.mock('../src/components/DreamGenerationAnimation', () => ({
  DreamGenerationAnimation: () => null,
}));

let tree: ReactTestRenderer;
let network: jest.SpyInstance;
let client: QueryClient;

const texts = () =>
  tree.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join(''))
    .join('\n');

const sentDreams = () =>
  network.mock.calls.filter(
    ([url, request]) => request?.method === 'POST' && /dreams/.test(url),
  );

async function press(label: string) {
  const [button] = tree.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.props.accessibilityRole === 'button' &&
      node.findAllByType(Text).some(t => t.props.children === label),
  );
  await act(async () => {
    button.props.onPress();
    await jest.advanceTimersByTimeAsync(50);
  });
}

async function openCompose(userId: string) {
  useSessionStore.setState({ token: 'app-token', userId });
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
    await jest.advanceTimersByTimeAsync(50);
  });
  const memo = tree.root
    .findAllByType(TextInput)
    .find(input => /꿈에서 본 장면/.test(input.props.placeholder));
  await act(async () => memo!.props.onChangeText('하늘을 나는 꿈'));
}

beforeEach(() => {
  jest.useFakeTimers();
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  // The draft request fails, so the screen stays on the writing step.
  network = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(
      async () => new Response(JSON.stringify({ detail: '실패' }), { status: 400 }),
    );
});

afterEach(async () => {
  await act(async () => tree.unmount());
  client.clear();
  network.mockRestore();
  useSessionStore.setState({ token: null, userId: null });
  jest.useRealTimers();
});

test('a dream is sent to the AI companies only after they are named and accepted', async () => {
  await openCompose('u1');

  await press('카드 미리보기 만들기');
  expect(texts()).toMatch(/Anthropic/);
  expect(texts()).toMatch(/Replicate/);
  expect(sentDreams()).toHaveLength(0);

  await press('취소');
  expect(sentDreams()).toHaveLength(0);

  await press('카드 미리보기 만들기');
  await press('동의하고 만들기');
  expect(sentDreams()).toHaveLength(1);

  await press('카드 미리보기 만들기');
  expect(sentDreams()).toHaveLength(2);
});

test('each account on the device is asked separately', async () => {
  await openCompose('u2');
  await press('카드 미리보기 만들기');
  await press('동의하고 만들기');
  expect(sentDreams()).toHaveLength(1);
  await act(async () => tree.unmount());

  await openCompose('u3');
  await press('카드 미리보기 만들기');

  expect(sentDreams()).toHaveLength(1);
  expect(texts()).toContain('동의하고 만들기');
});
