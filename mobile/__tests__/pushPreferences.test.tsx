import React from 'react';
import ReactTestRenderer from 'react-test-renderer';

import App from '../App';
import { registerDeviceToken, unregisterDeviceToken } from '../src/api/devices';
import { writeCache } from '../src/data/cache';
import { useSessionStore } from '../src/store/sessionStore';
import {
  useSettingsStore,
  type PushNotificationType,
} from '../src/store/settingsStore';

jest.mock('../src/config/env', () => ({ API_BASE_URL: 'http://127.0.0.1:1' }));
// The real provider draws nothing until native code reports the screen size.
jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
// Billing queries are unrelated and their cache timers would keep jest alive.
jest.mock('../src/hooks/usePassPurchaseRecovery', () => ({
  usePassPurchaseRecovery: jest.fn(),
}));
jest.mock('../src/components/PassModal', () => ({ PassModal: () => null }));
jest.mock('../src/navigation/RootNavigator', () => ({
  RootNavigator: () => null,
  rootNavigationRef: { isReady: () => false },
}));
jest.mock('../src/api/devices', () => ({
  registerDeviceToken: jest.fn(() => Promise.resolve()),
  unregisterDeviceToken: jest.fn(() => Promise.resolve({ ok: true })),
}));

const { act } = ReactTestRenderer;
const register = registerDeviceToken as jest.Mock;
const unregister = unregisterDeviceToken as jest.Mock;
const ALL = [
  'dream_given',
  'dream_ready',
  'dream_comment',
  'owner_comment',
  'dream_claimed',
  'room_chat',
];

const flush = () =>
  act(async () => {
    await new Promise<void>(resolve => setImmediate(resolve));
  });
const toggle = async (type: string, enabled: boolean) => {
  await act(async () =>
    useSettingsStore
      .getState()
      .setPushPreference(type as PushNotificationType, enabled),
  );
  await flush();
};
/** The saved choice as the next start of the app reads it. */
const restarted = (saved: object) => {
  writeCache('ui:settings:push-preferences', saved);
  let enabled: string[] = [];
  jest.isolateModules(() => {
    enabled = require('../src/store/settingsStore').getEnabledServerPushTypes();
  });
  return enabled;
};
const lastTypes = () => register.mock.lastCall?.[0].notificationTypes;

let tree: ReactTestRenderer.ReactTestRenderer;

beforeEach(async () => {
  jest.clearAllMocks();
  useSessionStore.setState({ token: 'app-token' });
  await act(async () => {
    tree = ReactTestRenderer.create(<App />);
  });
  await flush();
});

afterEach(async () => {
  await act(async () => tree.unmount());
  for (const type of [...ALL, 'morning_dream_card']) {
    await toggle(type, true);
  }
});

test('launch and every toggle register the enabled kinds', async () => {
  expect(lastTypes()).toEqual(ALL);

  await toggle('dream_comment', false);
  expect(lastTypes()).toEqual(ALL.filter(type => type !== 'dream_comment'));
  expect(register).toHaveBeenCalledTimes(2);

  await toggle('dream_comment', true);
  expect(lastTypes()).toEqual(ALL);
  expect(unregister).not.toHaveBeenCalled();
});

test('turning everything off unregisters the device', async () => {
  for (const type of ALL) {
    await toggle(type, false);
  }
  expect(lastTypes()).toEqual([]);
  expect(unregister).not.toHaveBeenCalled();

  await toggle('morning_dream_card', false);
  expect(unregister).toHaveBeenCalledTimes(1);
});

test('a slow request cannot overwrite a newer choice', async () => {
  let finish!: () => void;
  register.mockImplementationOnce(
    () => new Promise<void>(resolve => (finish = resolve)),
  );
  await toggle('dream_given', false);
  await toggle('dream_ready', false);
  expect(register).toHaveBeenCalledTimes(2);

  finish();
  await flush();
  expect(register).toHaveBeenCalledTimes(3);
  expect(lastTypes()).toEqual(ALL.slice(2));
});

test('a new kind starts on, except for someone who turned everything off', () => {
  const older = ALL.filter(type => type !== 'room_chat');
  const saved = (value: boolean) =>
    Object.fromEntries(
      [...older, 'morning_dream_card'].map(type => [type, value]),
    );
  expect(restarted(saved(true))).toEqual(ALL);
  expect(restarted({ ...saved(false), dream_given: true })).toEqual([
    'dream_given',
    'room_chat',
  ]);
  expect(restarted(saved(false))).toEqual([]);
});
