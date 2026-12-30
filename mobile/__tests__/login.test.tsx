import React from 'react';
import { Linking, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { appleAuth } from '@invertase/react-native-apple-authentication';
import { GoogleSignin } from '@react-native-google-signin/google-signin';

import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../src/config/env';
import { AppleLoginButton } from '../src/components/AppleLoginButton';
import { ClaimDreamScreen } from '../src/screens/ClaimDreamScreen';
import { JoinRoomScreen } from '../src/screens/JoinRoomScreen';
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
const client = new QueryClient();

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

const appleButtons = () =>
  tree.root.findAllByType(AppleLoginButton).filter(node => node.children.length);

async function pressApple() {
  await act(async () => {
    appleButtons()[0].props.onPress();
    await jest.advanceTimersByTimeAsync(20000);
  });
}

const appleCredential = (fullName: object | null) => ({
  identityToken: 'apple-identity-token',
  authorizationCode: 'apple-code',
  nonce: 'raw-nonce',
  fullName,
});

test.each([
  [{ familyName: '김', givenName: '달님' }, '김달님'],
  [{ familyName: 'Moon', givenName: 'Luna' }, 'Luna Moon'],
  [{ familyName: null, givenName: null }, null],
  [null, null],
])('Apple sign-in starts a session (name %j)', async (name, fullName) => {
  (appleAuth.performRequest as jest.Mock).mockResolvedValueOnce(
    appleCredential(name),
  );
  network.mockImplementation(async () => reply(session));

  await pressApple();

  const [url, request] = network.mock.calls[0];
  expect(url).toMatch(/\/auth\/apple$/);
  expect(JSON.parse(request.body)).toEqual({
    identityToken: 'apple-identity-token',
    authorizationCode: 'apple-code',
    nonce: 'raw-nonce',
    fullName,
  });
  expect(useSessionStore.getState().token).toBe('app-token');
});

test('closing the Apple window shows no error', async () => {
  (appleAuth.performRequest as jest.Mock).mockRejectedValueOnce(
    Object.assign(new Error('The operation couldn’t be completed.'), {
      code: '1001',
    }),
  );

  await pressApple();

  expect(network).not.toHaveBeenCalled();
  expect(texts()).not.toMatch(/completed|못했어요/);
});

test('an Apple failure is explained in Korean', async () => {
  (appleAuth.performRequest as jest.Mock).mockRejectedValueOnce(
    Object.assign(new Error('The operation couldn’t be completed.'), {
      code: '1000',
    }),
  );

  await pressApple();

  expect(texts()).toContain('로그인하지 못했어요');
});

test.each([
  ['login', <LoginScreen key="l" />],
  [
    'room invite',
    <JoinRoomScreen
      key="j"
      navigation={{} as never}
      route={{ params: { inviteCode: 'DREAM-ABC123' } } as never}
    />,
  ],
  [
    'card link',
    <ClaimDreamScreen
      key="c"
      navigation={{} as never}
      route={{ params: { claim: 'tok' } } as never}
    />,
  ],
])('the %s screen offers Apple and the terms being accepted', async (_, screen) => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await act(async () => {
    tree.update(<QueryClientProvider client={client}>{screen}</QueryClientProvider>);
  });

  expect(appleButtons()).toHaveLength(1);
  // Google first, Apple right below it.
  const labels = tree.root
    .findAllByType(Text)
    .map(node => String(node.props.children))
    .filter(label => /^(Google|Apple)로/.test(label));
  expect(labels.map(label => label.slice(0, 5))).toEqual(['Googl', 'Apple']);
  expect(texts()).toContain('계속하면 아래 약관에 동의하게 돼요');
  tree.root
    .findAll(
      node =>
        node.props.accessibilityRole === 'link' &&
        typeof node.props.onPress === 'function',
    )
    .forEach(link => link.props.onPress());
  expect(new Set(openURL.mock.calls.flat())).toEqual(
    new Set([TERMS_OF_SERVICE_URL, PRIVACY_POLICY_URL]),
  );
  openURL.mockRestore();
});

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
