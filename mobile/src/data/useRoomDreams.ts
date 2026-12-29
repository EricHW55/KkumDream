import { useCallback, useMemo } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { useInfiniteQuery, type InfiniteData } from '@tanstack/react-query';

import { useSessionStore } from '../store/sessionStore';
import type { Dream } from '../types/dream';
import { isImagePending } from '../utils/dreams';
import {
  getCachedRoomDreamPage,
  loadRoomDreamPage,
  type CachedRoomDreamPage,
} from './dreamRepository';

type Pages = InfiniteData<CachedRoomDreamPage, string | null>;

/**
 * Cards of one room, oldest first. Shared by the room and its card view.
 * Nothing announces a new card, so `poll` looks for one now and then.
 */
export function useRoomDreams(roomId: string, poll: boolean) {
  const token = useSessionStore(state => state.token);
  const userId = useSessionStore(state => state.userId);
  const query = useInfiniteQuery({
    queryKey: ['rooms', roomId, 'dreams', userId, token] as const,
    queryFn: ({ pageParam }) =>
      loadRoomDreamPage(roomId, token, userId, pageParam),
    initialData: (): Pages | undefined => {
      const page = getCachedRoomDreamPage(roomId, userId);
      return page.dreams.length
        ? { pages: [page], pageParams: [null] }
        : undefined;
    },
    initialPageParam: null as string | null,
    getNextPageParam: lastPage => lastPage.nextCursor ?? undefined,
    staleTime: 0,
    refetchOnMount: false,
    refetchInterval: ({ state }) => {
      if (flattenPages(state.data?.pages).some(isImagePending)) return 5000;
      return poll ? 20000 : false;
    },
  });
  const { refetch } = query;
  useFocusEffect(
    useCallback(() => {
      refetch({ cancelRefetch: false }).catch(() => undefined);
    }, [refetch]),
  );
  const pages = query.data?.pages;
  const dreams = useMemo(() => flattenPages(pages), [pages]);
  return { ...query, dreams };
}

function flattenPages(pages: CachedRoomDreamPage[] = []) {
  const merged = new Map<string, Dream>();
  [...pages].reverse().forEach(page => {
    page.dreams.forEach(dream => merged.set(dream.id, dream));
  });
  return Array.from(merged.values());
}
