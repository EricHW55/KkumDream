import React from 'react';
import { Linking, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fetchProducts, getAvailablePurchases } from 'react-native-iap';

import { PassModal } from '../src/components/PassModal';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../src/config/env';
import { usePassModalStore } from '../src/store/passModalStore';
import { useSessionStore } from '../src/store/sessionStore';

const PRODUCT_ID = 'kkumdream_pass_monthly_ios';
const purchase = {
  productId: PRODUCT_ID,
  purchaseToken: 'signed-transaction',
  platform: 'ios',
};

let tree: ReactTestRenderer;
let client: QueryClient;
let network: jest.SpyInstance;

const texts = () =>
  tree.root
    .findAllByType(Text)
    .map(node => [node.props.children].flat().join(''))
    .join('\n');

const settle = () =>
  act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, 20));
  });

async function press(label: string) {
  const target = tree.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      node.findAllByType(Text).length === 1 &&
      node.findByType(Text).props.children === label,
  )[0];
  await act(async () => {
    target.props.onPress();
  });
  await settle();
}

async function openModal(displayPrice = '₩1,900') {
  (fetchProducts as jest.Mock).mockResolvedValue([
    { id: PRODUCT_ID, displayPrice },
  ]);
  await act(async () => {
    tree = create(
      <QueryClientProvider client={client}>
        <PassModal />
      </QueryClientProvider>,
    );
  });
  await settle();
}

beforeEach(() => {
  client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  network = jest.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    const body = String(url).endsWith('/billing/pass-info')
      ? {
          iosProductId: PRODUCT_ID,
          title: '꿈드림 패스',
          description: '설명',
          originalPriceLabel: '₩2,900',
        }
      : { active: String(url).endsWith('/billing/verify') };
    return new Response(JSON.stringify(body));
  });
  useSessionStore.setState({ token: 'app-token', userId: 'u1' });
  usePassModalStore.setState({ isOpen: true });
});

afterEach(async () => {
  await act(async () => tree.unmount());
  client.clear();
  network.mockRestore();
  useSessionStore.setState({ token: null, userId: null });
  usePassModalStore.setState({ isOpen: false });
});

test('the paywall states the renewal terms and links to the legal pages', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  await openModal();

  expect(texts()).toContain('₩1,900');
  expect(texts()).toContain(' / 월');
  expect(texts()).toMatch(/매월 자동으로 갱신/);
  expect(texts()).toMatch(/24시간 전/);
  expect(texts()).not.toContain('Google Play');

  await press('이용약관');
  await press('개인정보 처리방침');
  expect(openURL.mock.calls.flat()).toEqual([
    TERMS_OF_SERVICE_URL,
    PRIVACY_POLICY_URL,
  ]);
  openURL.mockRestore();
});

test('a won price is not struck through next to another currency', async () => {
  await openModal('$1.49');

  expect(texts()).toContain('$1.49');
  expect(texts()).not.toContain('₩2,900');
});

test('restoring from the paywall activates an existing pass', async () => {
  (getAvailablePurchases as jest.Mock).mockResolvedValueOnce([purchase]);
  await openModal();

  await press('구매 복원');

  expect(texts()).toContain('패스가 활성화됐어요');
});

test('restoring without a purchase says so', async () => {
  await openModal();

  await press('구매 복원');

  expect(texts()).toContain('복원할 활성 패스 구매 내역이 없어요.');
});
