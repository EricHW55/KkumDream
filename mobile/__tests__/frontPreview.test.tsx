import React from 'react';
import { FlatList, Image } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { captureRef, releaseCapture } from 'react-native-view-shot';

import { uploadDreamFrontPreview } from '../src/api/dreams';
import { DreamCard } from '../src/components/DreamCard';
import {
  computeFrontPreviewHash,
  DreamArchivePreview,
  DreamFrontPreviewGenerator,
  FRONT_PREVIEW_VERSION,
  withGeneratedPreview,
} from '../src/components/DreamFrontPreview';
import { DreamLibraryView } from '../src/components/DreamLibraryView';
import { dreamFixture } from '../__fixtures__/dream';
import { useSessionStore } from '../src/store/sessionStore';
import { useSettingsStore } from '../src/store/settingsStore';
import type { Dream } from '../src/types/dream';

jest.mock('react-native-view-shot', () => ({
  captureRef: jest.fn(async () => 'file:///preview.png'),
  releaseCapture: jest.fn(),
}));
jest.mock('../src/api/dreams', () => ({
  ...jest.requireActual('../src/api/dreams'),
  uploadDreamFrontPreview: jest.fn(),
}));
jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useIsFocused: () => true,
  useNavigation: () => ({
    navigate: jest.fn(),
    addListener: () => () => undefined,
  }),
}));
jest.mock('../src/components/Favorites', () => ({ FavoriteButton: () => null }));

const upload = uploadDreamFrontPreview as jest.Mock;
const card = (id: string, extra: Partial<Dream> = {}): Dream => ({
  ...dreamFixture,
  id,
  status: 'given',
  isHidden: false,
  thumbnailUrl: `https://img.test/${id}.webp`,
  frontPreviewUrl: null,
  frontPreviewVersion: null,
  frontPreviewHash: null,
  ...extra,
});
const baked = (dream: Dream): Dream => ({
  ...dream,
  frontPreviewUrl: `https://img.test/${dream.id}-front.webp`,
  frontPreviewVersion: FRONT_PREVIEW_VERSION,
  frontPreviewHash: computeFrontPreviewHash(dream),
});
const wait = (ms: number) =>
  act(async () => {
    await new Promise<void>(resolve => setTimeout(resolve, ms));
  });

let tree: ReactTestRenderer | undefined;
beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Image, 'prefetch').mockResolvedValue(true);
});
afterEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  useSessionStore.setState({ userId: null, token: null });
});

test('a session preview yields to newer card data and keeps identity', () => {
  const dream = card('a');
  const generated = baked(dream);
  expect(withGeneratedPreview(dream, generated)).toBe(generated);

  const renamed = { ...dream, receiverDisplayName: '새 이름' };
  expect(withGeneratedPreview(renamed, generated)).toBe(renamed);

  const refetched = baked(renamed);
  expect(withGeneratedPreview(refetched, generated)).toBe(refetched);
});

test('replacing the dream object mid-upload does not upload again', async () => {
  let finish!: (dream: Dream) => void;
  upload.mockReturnValue(new Promise<Dream>(resolve => (finish = resolve)));
  const onGenerated = jest.fn();
  const onError = jest.fn();
  const dream = card('a');
  const view = (value: Dream) => (
    <DreamFrontPreviewGenerator
      dream={value}
      token="test"
      onGenerated={onGenerated}
      onError={onError}
    />
  );
  await act(async () => {
    tree = create(view(dream));
  });
  const probe = tree!.root
    .findAllByType(Image)
    .find(image => image.props.style?.width === 1)!;
  await act(async () => probe.props.onLoad());
  await wait(100);
  expect(upload).toHaveBeenCalledTimes(1);

  await act(async () =>
    tree!.update(view({ ...dream, readAt: '2026-12-29T00:00:00Z' })),
  );
  await wait(100);
  await act(async () => finish(baked(dream)));

  expect(captureRef).toHaveBeenCalledTimes(1);
  expect(upload).toHaveBeenCalledTimes(1);
  expect(onGenerated).toHaveBeenCalledTimes(1);
  expect(onError).not.toHaveBeenCalled();
  expect(releaseCapture).toHaveBeenCalledWith('file:///preview.png');
});

const cell = (dream: Dream) => (
  <DreamArchivePreview dream={dream} width={110} onPress={() => undefined} />
);
const hasLiteCard = () => tree!.root.findAllByType(DreamCard).length > 0;
const bakedImage = () =>
  tree!.root
    .findAllByType(Image)
    .find(image => image.props.source?.uri?.endsWith('-front.webp'));

test('the lite card stays until the new preview has downloaded', async () => {
  const dream = card('a');
  await act(async () => {
    tree = create(cell(dream));
  });
  expect(hasLiteCard()).toBe(true);

  await act(async () => tree!.update(cell(baked(dream))));
  await wait(300);
  expect(bakedImage()).toBeDefined();
  expect(hasLiteCard()).toBe(true);

  await act(async () => bakedImage()!.props.onLoad());
  expect(hasLiteCard()).toBe(false);
});

test('a preview that is slow to arrive shows the lite card meanwhile', async () => {
  await act(async () => {
    tree = create(cell(baked(card('a'))));
  });
  expect(hasLiteCard()).toBe(false);

  await wait(300);
  expect(hasLiteCard()).toBe(true);
  await act(async () => bakedImage()!.props.onLoad());
  expect(hasLiteCard()).toBe(false);
});

const library = (dreams: Dream[]) => (
  <DreamLibraryView
    title="받은 꿈"
    description=""
    calendarLabel=""
    emptyMessage=""
    dreams={dreams}
    reload={async () => undefined}
    busy={false}
    onlyStars={false}
    toggleStars={() => undefined}
  />
);

test('archive rows are laid out one row apart', async () => {
  useSettingsStore.setState({ archiveColumns: 3 });
  await act(async () => {
    tree = create(library(Array.from({ length: 30 }, (_, i) => card(`${i}`))));
  });
  const { getItemLayout } = tree!.root.findByType(FlatList).props;
  const offsets = [0, 1, 2, 3].map(row => getItemLayout(null, row).offset);
  const { length } = getItemLayout(null, 0);
  expect(offsets).toEqual([0, length, length * 2, length * 3]);
});

test('a refetch keeps the running preview and then resumes the queue', async () => {
  useSessionStore.setState({ userId: 'u', token: 'test' });
  const dreams = [baked(card('done')), card('a'), card('b')];
  await act(async () => {
    tree = create(library(dreams));
  });
  await act(async () =>
    tree!.root.findByType(FlatList).props.onViewableItemsChanged({
      viewableItems: dreams.map(item => ({ item })),
    }),
  );
  const current = () =>
    tree!.root.findAllByType(DreamFrontPreviewGenerator)[0]?.props;
  expect(current().dream.id).toBe('a');

  await act(async () => tree!.update(library(dreams.map(d => ({ ...d })))));
  expect(current().dream.id).toBe('a');

  await act(async () => current().onGenerated(baked(dreams[1])));
  await wait(50);
  expect(current().dream.id).toBe('b');
});
