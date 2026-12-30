import messaging from '@react-native-firebase/messaging';
import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';
import { rootNavigationRef } from '../src/navigation/RootNavigator';
import { useSessionStore } from '../src/store/sessionStore';

// The cache of the app keeps five-minute timers, which would hold up the run.
jest.useFakeTimers();
jest.mock('../src/config/env', () => ({ API_BASE_URL: 'http://127.0.0.1:1' }));
// The real provider draws nothing until the phone reports its insets.
jest.mock('react-native-safe-area-context', () => {
  const actual = jest.requireActual('react-native-safe-area-context');
  const { createElement } = jest.requireActual('react');
  const initialMetrics = {
    frame: { x: 0, y: 0, width: 390, height: 844 },
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
  };
  return {
    ...actual,
    SafeAreaProvider: (props: object) =>
      createElement(actual.SafeAreaProvider, { initialMetrics, ...props }),
  };
});

const { act } = ReactTestRenderer;

test('tapping the notification of a chat message opens its room', async () => {
  let tap!: (message: { data: Record<string, string> }) => void;
  jest.mocked(messaging).mockReturnValue({
    getToken: () => Promise.resolve('token'),
    onTokenRefresh: () => () => undefined,
    registerDeviceForRemoteMessages: () => Promise.resolve(),
    requestPermission: () => Promise.resolve(1),
    getInitialNotification: () => Promise.resolve(null),
    onNotificationOpenedApp: (listener: typeof tap) => {
      tap = listener;
      return () => undefined;
    },
  } as never);
  useSessionStore.setState({ token: 'jwt', isAuthenticated: true });
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<App />);
  });

  await act(async () =>
    tap({ data: { route: 'GroupRoom', roomId: 'g:1', roomName: '우리 방' } }),
  );
  expect(rootNavigationRef.getCurrentRoute()).toMatchObject({
    name: 'GroupRoom',
    params: { groupId: 'g:1', groupName: '우리 방' },
  });
  await act(async () => tree.unmount());
});
