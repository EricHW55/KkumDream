import { watchChat, mergeMessages, type Message } from '../src/data/chat';
import { AppState } from 'react-native';

const msg = (seq: number): Message => ({
  seq,
  id: String(seq),
  senderId: 'user',
  nickname: 'a',
  content: 'hello',
  clientId: null,
  createdAt: '2026-01-01',
  profileImageUrl: null,
});

test('overlapping history and realtime data stay unique in server order', () => {
  expect(
    mergeMessages([msg(4), msg(1)], [msg(5), msg(4)]).map(x => x.seq),
  ).toEqual([5, 4, 1]);
});

test('socket reconnects after interruption, suspends in background, and cleans up on exit', () => {
  jest.useFakeTimers();
  const original = globalThis.WebSocket;
  const sockets: Socket[] = [];
  class Socket {
    constructor() {
      sockets.push(this);
    }
    close = jest.fn();
    send = jest.fn();
    onopen = () => {};
    onmessage = (_e: { data: string }) => {};
    onclose = (_e: { code: number }) => {};
  }
  Object.defineProperty(globalThis, 'WebSocket', {
    configurable: true,
    value: Socket,
  });
  const sub = jest
    .spyOn(AppState, 'addEventListener')
    .mockReturnValue({ remove: jest.fn() });
  const update = jest.fn();
  try {
    const stop = watchChat('g:123', 'token', update, jest.fn());
    const change = sub.mock.calls[0][1];
    change('active');
    expect(sockets).toHaveLength(1);
    sockets[0].onopen();
    sockets[0].onmessage({ data: 'reset' });
    sockets[0].onclose({ code: 1006 });
    jest.advanceTimersByTime(2500);
    expect(sockets).toHaveLength(2);
    change('background');
    expect(sockets[1].close).toHaveBeenCalled();
    jest.advanceTimersByTime(60000);
    expect(sockets).toHaveLength(2);
    change('active');
    sockets[2].onmessage({ data: 'reset' });
    expect(update).toHaveBeenCalledTimes(2);
    stop();
    expect(sockets[2].close).toHaveBeenCalled();
  } finally {
    sub.mockRestore();
    Object.defineProperty(globalThis, 'WebSocket', {
      configurable: true,
      value: original,
    });
    jest.useRealTimers();
  }
});
