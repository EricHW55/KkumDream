import {
  loadRoomDreamPage,
  loadInbox,
  loadRooms,
  loadOutbox,
} from '../src/data/dreamRepository';

test('offline refresh and history errors cannot overwrite existing pages with empty data', async () => {
  const network = jest
    .spyOn(globalThis, 'fetch')
    .mockRejectedValue(new Error('offline'));
  try {
    for (const load of [loadInbox, loadOutbox, loadRooms]) {
      await expect(load('test', 'user')).rejects.toThrow('offline');
    }
    await expect(
      loadRoomDreamPage('g:1', 'test', 'user', 'cursor'),
    ).rejects.toThrow('offline');
  } finally {
    network.mockRestore();
  }
});
