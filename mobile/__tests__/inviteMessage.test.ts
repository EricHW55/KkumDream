import { API_BASE_URL } from '../src/config/env';
import { buildInviteMessage } from '../src/utils/inviteMessage';

// kkumdream.app was never registered, so links to it opened nothing.
test('the invite link points at the server that serves the invite page', () => {
  const server = new URL(API_BASE_URL).origin;

  expect(buildInviteMessage('새벽방', 'DREAM ABC')).toContain(
    `${server}/r/DREAM%20ABC`,
  );
});
