import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

import * as chatData from '../src/data/chat';
import { useRoomChat } from '../src/data/useRoomChat';
import { useSessionStore } from '../src/store/sessionStore';

const TOTAL = 130;
const message = (seq: number): chatData.Message => ({
  id: 'm' + seq,
  seq,
  clientId: null,
  senderId: 'friend',
  nickname: '친구',
  profileImageUrl: null,
  createdAt: new Date(2026, 5, 14, 9, seq).toISOString(),
  content: String(seq),
});

let chat!: ReturnType<typeof useRoomChat>;
function Probe({ room }: { room: string }) {
  chat = useRoomChat(room, 'token');
  return null;
}

async function open(room: string) {
  let emit!: (event: chatData.Change) => void;
  jest
    .spyOn(chatData, 'watchChat')
    .mockImplementation((_room, _token, update) => {
      emit = update;
      return () => {};
    });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<Probe room={room} />);
  });
  return {
    emit: (event: chatData.Change) => act(async () => emit(event)),
    close: () => act(async () => tree.unmount()),
  };
}

beforeEach(() => {
  useSessionStore.setState({ userId: 'me' });
  jest.spyOn(globalThis, 'fetch').mockImplementation(async url => {
    const query = new URL(String(url)).searchParams;
    // Nothing newer than TOTAL is ever written.
    if (query.get('after')) return new Response('[]');
    const before = Number(query.get('before') ?? TOTAL + 1);
    const top = Math.min(TOTAL, before - 1);
    const page = Array.from(
      { length: Math.min(Number(query.get('limit')), top) },
      (_, i) => message(top - i),
    );
    return new Response(JSON.stringify(page));
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  useSessionStore.setState({ userId: null });
});

test('a reconnect keeps the history the reader already scrolled to', async () => {
  const { emit, close } = await open('g:depth');
  await emit('reset');
  expect(chat.messages).toHaveLength(40);
  await act(async () => chat.refresh.current('older'));
  expect(chat.messages).toHaveLength(80);

  await emit('reset');
  expect(chat.messages.length).toBeGreaterThanOrEqual(80);
  const seqs = chat.messages.map(m => m.seq);
  expect(seqs).toEqual(seqs.map((_, i) => TOTAL - i));
  expect(chat.more).toBe(true);
  await close();
});

test('older history asked for during another request still loads', async () => {
  const { emit, close } = await open('g:queue');
  await emit('reset');
  await act(async () => {
    chat.refresh.current('new');
    chat.refresh.current('older');
  });
  expect(chat.messages).toHaveLength(80);
  await close();
});

test('the last page is there at once next time, then replaced by the server', async () => {
  const first = await open('g:cache');
  expect(chat.loaded).toBe(false);
  await first.emit('reset');
  expect(chat.loaded).toBe(true);
  await first.close();

  const second = await open('g:cache');
  expect(chat.messages.map(m => m.seq)[0]).toBe(TOTAL);
  expect(chat.more).toBe(true);
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => new Response(JSON.stringify([message(5)])));
  await second.emit('reset');
  expect(chat.messages.map(m => m.seq)).toEqual([5]);
  expect(chat.more).toBe(false);
  await second.close();
});

test('losing access removes the messages, saved ones included', async () => {
  const { emit, close } = await open('g:denied');
  await emit('reset');
  jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => new Response('{}', { status: 403 }));
  await emit('reset');
  expect(chat.messages).toHaveLength(0);
  expect(chat.connection).toBe('denied');
  await close();
  const again = await open('g:denied');
  expect(chat.messages).toHaveLength(0);
  await again.close();
});
