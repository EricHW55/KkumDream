import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { NavigationContainer } from '@react-navigation/native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { DreamLibraryView } from '../src/components/DreamLibraryView';
import { InboxScreen } from '../src/screens/InboxScreen';
import { OutboxScreen } from '../src/screens/OutboxScreen';
import { useSessionStore } from '../src/store/sessionStore';

const Tab = createBottomTabNavigator();
const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, right: 0, bottom: 0, left: 0 },
};

let tree: ReactTestRenderer;
let client: QueryClient;

const pressTab = (label: string) =>
  act(async () => {
    tree.root
      .findAll(
        node =>
          typeof node.props.onPress === 'function' &&
          String(node.props['aria-label'] ?? node.props.accessibilityLabel)
            .startsWith(label),
      )[0]
      .props.onPress({ defaultPrevented: false, preventDefault: () => {} });
  });

/** What the inbox (first) or the outbox (second) shows. */
const shown = (index: number) => {
  const view = tree.root.findAllByType(DreamLibraryView)[index];
  if (view.props.onlyStars) {
    return 'favorites';
  }
  const isCalendar = view.findAll(
    node => node.props.accessibilityLabel === '달력 월 선택',
  ).length;
  return isCalendar ? 'calendar' : 'cards';
};

beforeEach(async () => {
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => new Response('[]'));
  useSessionStore.setState({ userId: 'me', token: 'test' });
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>
        <SafeAreaProvider initialMetrics={metrics}>
          <NavigationContainer>
            <Tab.Navigator screenOptions={{ lazy: false, headerShown: false }}>
              <Tab.Screen name="Inbox" component={InboxScreen} />
              <Tab.Screen name="Outbox" component={OutboxScreen} />
            </Tab.Navigator>
          </NavigationContainer>
        </SafeAreaProvider>
      </QueryClientProvider>,
    );
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  client.clear();
});

test('pressing the open tab again goes round cards, calendar, favorites', async () => {
  const round = [];
  for (let i = 0; i < 4; i += 1) {
    round.push(shown(0));
    await pressTab('Inbox');
  }
  expect(round).toEqual(['cards', 'calendar', 'favorites', 'cards']);
});

test('coming from another tab changes nothing', async () => {
  const inbox = shown(0);
  await pressTab('Outbox');
  expect([shown(0), shown(1)]).toEqual([inbox, 'cards']);
  await pressTab('Outbox');
  expect([shown(0), shown(1)]).toEqual([inbox, 'calendar']);
});
