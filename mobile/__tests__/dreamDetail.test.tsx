import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { dreamFixture } from '../__fixtures__/dream';
import { ReactionBar } from '../src/components/ReactionBar';
import { DreamDetailScreen } from '../src/screens/DreamDetailScreen';
import { useSessionStore } from '../src/store/sessionStore';

jest.mock('../src/components/DreamCard', () => ({ DreamCard: () => null }));
jest.mock('../src/components/CardFlipGuide', () => ({ CardFlipGuide: () => null }));
jest.mock('../src/components/Favorites', () => ({ FavoriteButton: () => null }));
jest.mock('../src/components/ReactionBar', () => ({ ReactionBar: () => null }));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

test('opening a card loads the reactions it already has', async () => {
  const dream = { ...dreamFixture, id: 'd1' };
  const reactions = [{ reactionType: 'heart', count: 3, reacted: true }];
  const network = jest.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    const path = String(url);
    const body = path.endsWith('/reactions')
      ? reactions
      : path.endsWith('/comments')
      ? []
      : dream;
    return new Response(JSON.stringify(body));
  });
  useSessionStore.setState({ userId: 'user-1', token: 'test' });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const navigation = { setOptions: jest.fn(), navigate: jest.fn() };
  let tree!: ReactTestRenderer;
  try {
    await act(async () => {
      tree = create(
        <QueryClientProvider client={client}>
          <DreamDetailScreen
            navigation={navigation as never}
            route={{ key: 'k', name: 'DreamDetail', params: { dream } } as never}
          />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise<void>(resolve => setTimeout(resolve, 20));
    });
    expect(tree.root.findByType(ReactionBar).props.summary).toEqual(reactions);
  } finally {
    await act(async () => tree?.unmount());
    client.clear();
    network.mockRestore();
    useSessionStore.setState({ userId: null, token: null });
  }
});
