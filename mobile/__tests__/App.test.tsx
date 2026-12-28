/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';

jest.mock('../src/config/env', () => ({ API_BASE_URL: 'http://127.0.0.1:1' }));

test('renders correctly', async () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    tree = ReactTestRenderer.create(<App />);
  });
  expect(tree.toJSON()).toBeTruthy();
  await ReactTestRenderer.act(async () => tree.unmount());
});
