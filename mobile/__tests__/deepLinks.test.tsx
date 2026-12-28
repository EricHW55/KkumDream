import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { dreamFixture } from '../__fixtures__/dream';
import { ClaimDreamScreen } from '../src/screens/ClaimDreamScreen';
import { JoinRoomScreen } from '../src/screens/JoinRoomScreen';
import { useSessionStore } from '../src/store/sessionStore';

jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

const room = {
  roomId: 'r1',
  title: '새벽방',
  inviteCode: 'DREAM-ABC123',
  memberIds: ['user-1'],
  members: [],
};

async function openLink(screen: (navigation: never) => React.ReactElement, body: unknown) {
  const network = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => new Response(JSON.stringify(body)));
  const navigation = {
    reset: jest.fn(),
    replace: jest.fn(),
  };
  const client = new QueryClient();
  useSessionStore.setState({ userId: 'user-1', token: 'test' });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>{screen(navigation as never)}</QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 20));
  });
  const calls = network.mock.calls.length;
  await act(async () => tree.unmount());
  client.clear();
  network.mockRestore();
  useSessionStore.setState({ userId: null, token: null });
  return { navigation, calls };
}

test('an invite link joins once and opens the room', async () => {
  const { navigation, calls } = await openLink(
    nav => (
      <JoinRoomScreen
        navigation={nav}
        route={{ key: 'k', name: 'JoinRoom', params: { inviteCode: 'DREAM-ABC123' } } as never}
      />
    ),
    room,
  );
  expect(calls).toBe(1);
  expect(navigation.reset.mock.calls[0]?.[0].routes[1].params.groupId).toBe('r1');
});

test('a claim link claims once and opens the card', async () => {
  const { navigation, calls } = await openLink(
    nav => (
      <ClaimDreamScreen
        navigation={nav}
        route={{ key: 'k', name: 'ClaimDream', params: { claim: 'tok' } } as never}
      />
    ),
    dreamFixture,
  );
  expect(calls).toBe(1);
  expect(navigation.replace).toHaveBeenCalledWith('DreamDetail', { dream: dreamFixture });
});
