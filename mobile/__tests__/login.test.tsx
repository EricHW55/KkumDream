import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { GoogleSignin } from '@react-native-google-signin/google-signin';

import { LoginScreen } from '../src/screens/LoginScreen';
import { useSessionStore } from '../src/store/sessionStore';

jest.mock(
  'react-native-safe-area-context',
  () => require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('../src/components/LoginSky', () => ({ LoginSky: () => null }));

const session = {
  accessToken: 'app-token',
  tokenType: 'bearer',
  user: { id: 'u1', nickname: '달', email: 'a@b.c', profileImageUrl: null },
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });

let tree: ReactTestRenderer;
let network: jest.SpyInstance;

beforeEach(async () => {
  jest.useFakeTimers();
  network = jest.spyOn(globalThis, 'fetch');
  await act(async () => {
    tree = create(<LoginScreen />);
  });
});

afterEach(async () => {
  await act(async () => tree.unmount());
  network.mockRestore();
  jest.useRealTimers();
  useSessionStore.getState().clearSession();
});

const texts = () =>
  tree.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join(''))
    .join('\n');

async function pressGoogle() {
  const button = tree.root.find(
    node =>
      node.props.accessibilityRole === 'button' &&
      typeof node.props.onPress === 'function' &&
      node.findAllByType(Text).some(t => t.props.children === 'Google로 계속하기'),
  );
  await act(async () => {
    button.props.onPress();
    await jest.advanceTimersByTimeAsync(20000);
  });
}

test('closing the Google window shows no error', async () => {
  (GoogleSignin.signIn as jest.Mock).mockResolvedValueOnce({
    type: 'cancelled',
    data: null,
  });

  await pressGoogle();

  expect(network).not.toHaveBeenCalled();
  expect(texts()).not.toMatch(/cancel|실패|못했어요/i);
  expect(texts()).toContain('Google로 계속하기');
});

test('a server that is still waking up does not fail the login', async () => {
  network
    .mockImplementationOnce(async () => reply('bad gateway', 502))
    .mockRejectedValueOnce(new Error('Network request failed'))
    .mockImplementationOnce(async () => reply(session));

  await pressGoogle();

  expect(useSessionStore.getState().token).toBe('app-token');
});

test.each([
  [401, 'Invalid Google token', '로그인하지 못했어요'],
  [500, 'Internal Server Error', '로그인하지 못했어요'],
  [403, 'Account is suspended until 2027-01-01', '이용이 제한된 계정'],
])('a %i answer is explained in Korean', async (status, detail, message) => {
  network.mockImplementation(async () => reply({ detail }, status));

  await pressGoogle();

  expect(texts()).toContain(message);
  expect(texts()).not.toContain(detail);
});
