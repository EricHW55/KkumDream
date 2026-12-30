import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, requestJson, requestVoid } from '../api/httpClient';
import { useSessionStore } from '../store/sessionStore';
import { readCache, removeCache, writeCache } from './cache';
import {
  chatPath,
  mergeMessages,
  messageId,
  watchChat,
  type Connection,
  type Message,
  type Change,
} from './chat';

export type Delivery = { clientId: string; content: string; error?: string };
const limit = 40;
type Load = Change | 'older';
type SavedPage = { messages: Message[]; more: boolean };

export function useRoomChat(room: string, token: string, visible = true) {
  const path = chatPath(room);
  const uid = useSessionStore(state => state.userId);
  const cacheKey = 'users:' + uid + ':rooms:' + room + ':chat';
  // The last page seen, so messages do not pop in between the saved cards.
  const [saved] = useState(() => readCache<SavedPage>(cacheKey));
  const [messages, setMessages] = useState<Message[]>(saved?.messages ?? []);
  const [outbox, setOutbox] = useState<Delivery[]>([]);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [failure, setFailure] = useState<Load | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [more, setMore] = useState(saved?.more ?? false);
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
    let wantsOlder = false;
    let fresh = false;
    let hasMore = false;
    let stopped = false;
    let generation = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const fetchPage = (cursor: string) =>
      requestJson<Message[]>(path + '?limit=' + limit + cursor, { token });

    function forget() {
      setMessages([]);
      setMore(false);
      removeCache(cacheKey);
    }

    async function sync(load: Load) {
      if (stopped || !active) return;
      if (running) {
        if (load === 'older') wantsOlder = true;
        else if (queued !== 'reset') queued = load;
        return;
      }
      clearTimeout(retry);
      if (!fresh || !current.length) load = 'reset';
      const request = generation;
      running = true;
      if (load === 'older') setLoadingOlder(true);
      try {
        const cursor =
          load === 'reset'
            ? ''
            : load === 'older'
            ? '&before=' + current[current.length - 1].seq
            : '&after=' + current[0].seq;
        let page = await fetchPage(cursor);
        if (stopped || request !== generation) return;
        let next = page;
        // Reload as far back as before, or the reader would lose their place.
        const oldest = current[current.length - 1]?.seq;
        while (
          load === 'reset' &&
          page.length === limit &&
          oldest < page[limit - 1].seq
        ) {
          page = await fetchPage('&before=' + page[limit - 1].seq);
          if (stopped || request !== generation) return;
          next = next.concat(page);
        }
        if (load === 'new') {
          if (page.length === limit && !queued) queued = 'new';
        } else hasMore = page.length === limit;
        current = load === 'reset' ? next : mergeMessages(current, next);
        fresh = true;
        writeCache(cacheKey, {
          messages: current.slice(0, limit),
          more: hasMore || current.length > limit,
        } satisfies SavedPage);
        setMore(hasMore);
        const received = new Set(next.map(m => m.clientId));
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
          forget();
          setConnection('denied');
        } else setFailure(load);
      } finally {
        running = false;
        if (!stopped) {
          setLoadingOlder(false);
          setLoaded(true);
          if (queued) {
            const next = queued;
            queued = null;
            sync(next);
          } else if (wantsOlder) {
            wantsOlder = false;
            sync('older');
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
        if (state === 'denied') forget();
      }
      setConnection(state);
    });
    // REST remains available during a slow socket handshake.
    retry = setTimeout(() => {
      if (!running && !fresh) sync('reset');
    }, 3000);
    return () => {
      stopped = true;
      clearTimeout(retry);
      stop();
      refresh.current = () => {};
    };
  }, [room, token, path, cacheKey]);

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
  /** Rewrites my message, or deletes it when there is no new content. */
  const change = useCallback(
    async (id: string, content?: string) => {
      const deletes = content === undefined;
      try {
        await requestVoid(path + '/' + id, {
          method: deletes ? 'DELETE' : 'PATCH',
          token,
          body: deletes ? undefined : JSON.stringify({ content }),
          timeoutMs: 15000,
        });
        // Shown at once; the reload below brings the server's version.
        setMessages(old =>
          deletes
            ? old.filter(m => m.id !== id)
            : old.map(m => (m.id === id ? { ...m, content } : m)),
        );
      } finally {
        refresh.current('reset');
      }
    },
    [path, token],
  );
  return {
    messages,
    connection,
    more,
    failure,
    loaded,
    loadingOlder,
    outbox,
    send,
    change,
    setAtBottom,
    refresh,
    discard: (id: string) =>
      setOutbox(old => old.filter(item => item.clientId !== id)),
  };
}
