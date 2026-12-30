import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Linking } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ReactTestRenderer from 'react-test-renderer';
import {
  RootNavigator,
  rootNavigationRef,
} from '../src/navigation/RootNavigator';
import { useSessionStore } from '../src/store/sessionStore';

jest.mock('../src/config/env', () => ({ API_BASE_URL: 'http://127.0.0.1:1' }));

const { act } = ReactTestRenderer;
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

async function openFromColdStart(url: string, isAuthenticated: boolean) {
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(url);
  useSessionStore.setState({ isAuthenticated });
  const client = new QueryClient({
    defaultOptions: {
      queries: { gcTime: Infinity, retry: false },
      mutations: { gcTime: Infinity },
    },
  });
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={metrics}>
          <RootNavigator />
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  });
  return async () => {
    await act(async () => tree.unmount());
    client.clear();
  };
}

const routeNames = () =>
  rootNavigationRef.getRootState().routes.map(route => route.name);

test('morning reminder opens compose on top of home', async () => {
  const close = await openFromColdStart('kkumdream://compose', true);
  expect(routeNames()).toEqual(['MainTabs', 'Compose']);

  await act(async () => rootNavigationRef.goBack());
  expect(routeNames()).toEqual(['MainTabs']);
  expect(rootNavigationRef.getCurrentRoute()?.name).toBe('Home');
  await close();
});

test('signed-out card links still open without home', async () => {
  const close = await openFromColdStart('kkumdream://d/1', false);
  expect(routeNames()).toEqual(['ClaimDream']);
  await close();
});

test('a notification of another room opens on top, of the same one does not', async () => {
  const close = await openFromColdStart('kkumdream://', true);
  const open = (groupId: string) =>
    act(async () =>
      rootNavigationRef.navigate('GroupRoom', { groupId, groupName: '방' }),
    );
  await open('g:a');
  await open('g:a');
  expect(routeNames()).toEqual(['MainTabs', 'GroupRoom']);
  await open('g:b');
  expect(routeNames()).toEqual(['MainTabs', 'GroupRoom', 'GroupRoom']);
  expect(rootNavigationRef.getCurrentRoute()?.params).toMatchObject({
    groupId: 'g:b',
  });
  await close();
});
