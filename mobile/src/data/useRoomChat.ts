import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, requestJson, requestVoid } from '../api/httpClient';
import {
  chatPath,
  mergeMessages,
  messageId,
  watchChat,
  type Connection,
  type Message,
  type Change,
} from './chat';

type Delivery = { clientId: string; content: string; error?: string };
const limit = 40;
type Load = Change | 'older';

export function useRoomChat(room: string, token: string, visible = true) {
  const path = chatPath(room);
  const [messages, setMessages] = useState<Message[]>([]);
  const [outbox, setOutbox] = useState<Delivery[]>([]);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [failure, setFailure] = useState<Load | null>(null);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const refresh = useRef<(load: Load) => void>(() => {});
  const sending = useRef(new Set<string>());
  const latest = messages[0]?.seq;
  const read = useRef(0);

  useEffect(() => {
    let current: Message[] = [];
    let active = true;
    let running = false;
    let queued: Change | null = null;
    let stopped = false;
    let generation = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;

    async function sync(load: Load) {
      if (stopped || !active) return;
      if (running) {
        if (load !== 'older' && queued !== 'reset') queued = load;
        return;
      }
      clearTimeout(retry);
      if (!current.length) load = 'reset';
      const request = generation;
      running = true;
      setBusy(true);
      try {
        const cursor =
          load === 'reset'
            ? ''
            : load === 'older'
            ? '&before=' + current[current.length - 1].seq
            : '&after=' + current[0].seq;
        const page = await requestJson<Message[]>(
          path + '?limit=' + limit + cursor,
          { token },
        );
        if (stopped || request !== generation) return;
        if (load === 'new') {
          if (page.length === limit && !queued) queued = 'new';
        } else setMore(page.length === limit);
        current = load === 'reset' ? page : mergeMessages(current, page);
        const received = new Set(page.map(m => m.clientId));
        setOutbox(old => old.filter(item => !received.has(item.clientId)));
        setMessages(current);
        setFailure(null);
      } catch (error) {
        if (stopped || request !== generation) return;
        if (
          error instanceof ApiError &&
          [401, 403, 404].includes(error.status)
        ) {
          active = false;
          setMessages([]);
          setConnection('denied');
        } else setFailure(load);
      } finally {
        running = false;
        if (!stopped) {
          setBusy(false);
          if (queued) {
            const next = queued;
            queued = null;
            sync(next);
          }
        }
      }
    }
    refresh.current = sync;
    const stop = watchChat(room, token, sync, state => {
      active = state !== 'background' && state !== 'denied';
      if (!active) {
        generation++;
        clearTimeout(retry);
        if (state === 'denied') setMessages([]);
      }
      setConnection(state);
    });
    // REST remains available during a slow socket handshake.
    retry = setTimeout(() => {
      if (!running && !current.length) sync('reset');
    }, 3000);
    return () => {
      stopped = true;
      clearTimeout(retry);
      stop();
      refresh.current = () => {};
    };
  }, [room, token, path]);

  useEffect(() => {
    if (
      !visible ||
      !atBottom ||
      !latest ||
      latest <= read.current ||
      connection !== 'live' ||
      failure
    )
      return;
    const timer = setTimeout(() => {
      requestVoid(path + '/read/' + latest, {
        method: 'PUT',
        token,
        timeoutMs: 12000,
      })
        .then(() => {
          read.current = Math.max(read.current, latest);
        })
        .catch(() => {
          /* A subsequent message or reconnect retries the watermark. */
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [atBottom, connection, failure, latest, path, token, visible]);

  const send = useCallback(
    async (content: string, clientId = messageId()) => {
      if (!content.trim() || sending.current.has(clientId)) return;
      sending.current.add(clientId);
      const item = { clientId, content: content.trim() };
      setOutbox(old => [item, ...old.filter(x => x.clientId !== clientId)]);
      try {
        await requestJson<Message>(path, {
          method: 'POST',
          token,
          body: JSON.stringify(item),
          timeoutMs: 15000,
        });
        refresh.current('new');
      } catch (error) {
        const reason =
          error instanceof ApiError && error.status === 429
            ? '잠시 뒤 재시도'
            : error instanceof ApiError && error.status === 422
            ? '내용을 수정해 주세요'
            : '전송 실패 · 재시도';
        setOutbox(old =>
          old.map(x => (x.clientId === clientId ? { ...x, error: reason } : x)),
        );
      } finally {
        sending.current.delete(clientId);
      }
    },
    [path, token],
  );
  return {
    messages,
    connection,
    more,
    failure,
    busy,
    outbox,
    send,
    setAtBottom,
    refresh,
    discard: (id: string) =>
      setOutbox(old => old.filter(item => item.clientId !== id)),
  };
}
