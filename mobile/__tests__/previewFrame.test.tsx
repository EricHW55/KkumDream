import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { PreviewFrame } from '../src/components/PreviewFrame';

let tree: ReactTestRenderer;
let finishLoading: () => void;

const preview = (isActive: boolean) => (
  <PreviewFrame height={100} isActive={isActive} width={100}>
    {onReady => {
      finishLoading = onReady;
      return <Text>그림</Text>;
    }}
  </PreviewFrame>
);
const hasContent = () => tree.root.findAllByType(Text).length > 0;
const hasFrame = () =>
  tree.root.findAll(node => node.props.accessibilityRole === 'progressbar')
    .length > 0;

beforeEach(() => jest.useFakeTimers());
afterEach(async () => {
  await act(async () => tree.unmount());
  jest.useRealTimers();
});

test('shows the frame first and keeps it until the picture has loaded', async () => {
  await act(async () => {
    tree = create(preview(true));
  });
  expect([hasFrame(), hasContent()]).toEqual([true, false]);

  await act(async () => jest.advanceTimersByTime(50));
  expect([hasFrame(), hasContent()]).toEqual([true, true]);

  await act(async () => finishLoading());
  expect([hasFrame(), hasContent()]).toEqual([false, true]);
});

test('lets the page on screen load before its neighbours', async () => {
  await act(async () => {
    tree = create(preview(false));
  });
  await act(async () => jest.advanceTimersByTime(50));
  expect(hasContent()).toBe(false);

  await act(async () => tree.update(preview(true)));
  await act(async () => jest.advanceTimersByTime(50));
  expect(hasContent()).toBe(true);
});
