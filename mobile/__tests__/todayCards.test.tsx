import React from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { dreamFixture } from '../__fixtures__/dream';
import { CardDeck, deckPose } from '../src/components/CardDeck';
import type { Dream } from '../src/types/dream';

const cards = (count: number): Dream[] =>
  Array.from({ length: count }, (_, i) => ({
    ...dreamFixture,
    id: 'd' + i,
    title: '꿈 ' + i,
  }));

let tree: ReactTestRenderer;
async function open(count: number, onOpen = jest.fn()) {
  await act(async () => {
    tree = create(<CardDeck dreams={cards(count)} onOpen={onOpen} />);
  });
  const area = tree.root.findAll(node => node.props.onLayout)[0];
  await act(async () => {
    area.props.onLayout({
      nativeEvent: { layout: { width: 400, height: 700, x: 0, y: 0 } },
    });
  });
  return onOpen;
}
afterEach(() => act(async () => tree?.unmount()));

// Card backs hold scroll views of their own.
const scroller = () =>
  tree.root.findAllByType(ScrollView).filter(node => node.props.horizontal)[0];
const label = (text: string) =>
  tree.root.findAll(
    node =>
      typeof node.props.onPress === 'function' &&
      String(node.props.accessibilityLabel).startsWith(text),
  )[0];

test('older cards pile up to the left, newer ones slide off to the right', () => {
  const width = 280;
  const step = 300;
  const front = deckPose(0, width, step);
  expect(front).toEqual({ x: 0, scale: 1, opacity: 1 });

  // The left edge of each deeper card peeks out a little further.
  const leftEdge = (depth: number) => {
    const { x, scale } = deckPose(depth, width, step);
    return x - (width * scale) / 2;
  };
  expect(leftEdge(1)).toBeLessThan(leftEdge(0));
  expect(leftEdge(2)).toBeLessThan(leftEdge(1));
  expect(leftEdge(1) - leftEdge(2)).toBeLessThan(leftEdge(0) - leftEdge(1));
  // A card in front follows the finger exactly.
  expect(deckPose(-0.5, width, step).x).toBe(step / 2);
});

test('cards move with no jump anywhere along the drag', () => {
  let previous = deckPose(-2, 280, 300);
  for (let depth = -2; depth <= 6; depth += 0.01) {
    const pose = deckPose(depth, 280, 300);
    expect(Math.abs(pose.x - previous.x)).toBeLessThan(4);
    expect(Math.abs(pose.scale - previous.scale)).toBeLessThan(0.01);
    expect(Math.abs(pose.opacity - previous.opacity)).toBeLessThan(0.05);
    previous = pose;
  }
});

test('dragging glides freely and settles on the nearest card', async () => {
  await open(5);
  const { snapToInterval, pagingEnabled, disableIntervalMomentum, contentOffset } =
    scroller().props;
  expect(snapToInterval).toBeGreaterThan(0);
  // Either of these would turn the glide into one card per swipe.
  expect(pagingEnabled).toBeFalsy();
  expect(disableIntervalMomentum).toBeFalsy();
  expect(scroller().props.decelerationRate).not.toBe('fast');
  // It opens on the newest card, with the earlier ones piled behind it.
  expect(contentOffset.x).toBe(snapToInterval * 4);
  // Every card can reach the centre.
  const { paddingHorizontal } = StyleSheet.flatten(
    scroller().props.contentContainerStyle,
  );
  expect(paddingHorizontal * 2 + snapToInterval).toBeCloseTo(400);
});

test('tapping the front card opens it', async () => {
  const onOpen = await open(3);
  await act(async () => label('꿈 2').props.onPress());
  expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'd2' }));
});

test('a single card stands alone and stays put', async () => {
  const onOpen = await open(1);
  expect(scroller().props.scrollEnabled).toBe(false);
  expect(
    tree.root.findAllByType(Text).some(node => /1 \/ 1/.test(String(node.props.children))),
  ).toBe(false);
  await act(async () => label('꿈 0').props.onPress());
  expect(onOpen).toHaveBeenCalled();
});

test('no cards yet is explained', async () => {
  await act(async () => {
    tree = create(<CardDeck dreams={[]} onOpen={jest.fn()} />);
  });
  expect(tree.root.findAllByType(ScrollView)).toHaveLength(0);
  expect(JSON.stringify(tree.toJSON())).toContain('오늘은 아직');
});
