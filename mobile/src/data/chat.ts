import { AppState, type AppStateStatus } from 'react-native';
import { API_BASE_URL } from '../config/env';
import { latestToken } from '../store/sessionStore';

export type Message = {
  id: string;
  seq: number;
  clientId: string | null;
  senderId: string;
  nickname: string;
  profileImageUrl: string | null;
  createdAt: string;
  content: string;
};
export type Change = 'reset' | 'new';
export type Connection = 'connecting' | 'live' | 'background' | 'denied';

export function mergeMessages(current: Message[], next: Message[]) {
  return Array.from(
    new Map([...current, ...next].map(m => [m.id, m])).values(),
  ).sort((a, b) => b.seq - a.seq);
}

// Retry identity only. The server authenticates the user and scopes keys per sender and room.
export function messageId() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : 8 + (r % 4)).toString(16);
  });
}

export const chatPath = (room: string) =>
  '/rooms/' + encodeURIComponent(room) + '/chat';

export function watchChat(
  room: string,
  token: string,
  update: (event: Change) => void,
  status: (state: Connection) => void,
) {
  let socket: WebSocket | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let attempts = 0;
  let denied = false;
  function disconnect() {
    clearTimeout(timer);
    const old = socket;
    socket = undefined;
    old?.close();
  }
  function connect() {
    if (socket || denied) return;
    clearTimeout(timer);
    status('connecting');
    const ws = new WebSocket(
      API_BASE_URL.replace(/^http/, 'ws') + chatPath(room) + '/live',
    );
    socket = ws;
    timer = setTimeout(() => ws.close(), 15000);
    ws.onopen = () => {
      if (socket === ws) ws.send(latestToken(token));
    };
    ws.onmessage = e => {
      if (socket !== ws || (e.data !== 'reset' && e.data !== 'new')) return;
      clearTimeout(timer);
      attempts = 0;
      status('live');
      update(e.data);
    };
    ws.onclose = e => {
      if (socket !== ws) return;
      socket = undefined;
      clearTimeout(timer);
      if (e.code === 4403) {
        denied = true;
        status('denied');
        return;
      }
      status('connecting');
      timer = setTimeout(
        connect,
        Math.min(30000, 1000 * 2 ** attempts++) + Math.random() * 500,
      );
    };
  }
  function change(state: AppStateStatus) {
    if (denied) return;
    if (state === 'active') connect();
    else {
      disconnect();
      status('background');
    }
  }
  const subscription = AppState.addEventListener('change', change);
  change(AppState.currentState ?? 'active');
  return () => {
    subscription.remove();
    disconnect();
  };
}
