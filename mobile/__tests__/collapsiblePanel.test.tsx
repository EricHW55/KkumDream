import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import { CollapsiblePanel } from '../src/components/CollapsiblePanel';

test('a panel holds its content only while it is open', async () => {
  const panel = (open: boolean) => (
    <CollapsiblePanel maxHeight={100} open={open}>
      <Text>content</Text>
    </CollapsiblePanel>
  );
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(panel(false));
  });
  expect(tree.root.findAllByType(Text)).toHaveLength(0);
  await act(async () => tree.update(panel(true)));
  expect(tree.root.findAllByType(Text)).toHaveLength(1);
  await act(async () => tree.update(panel(false)));
  expect(tree.root.findAllByType(Text)).toHaveLength(0);
  await act(async () => tree.unmount());
});
