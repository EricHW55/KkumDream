import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { DreamLibraryView } from '../components/DreamLibraryView';
import { Screen } from '../components/Screen';
import { useCollection, useFavoriteIds } from '../components/Favorites';
import { refreshOptions } from '../components/PullRefresh';
import {
  getCachedInbox,
  getCachedOutbox,
  getInboxCacheUpdatedAt,
  getOutboxCacheUpdatedAt,
  hasCachedInbox,
  hasCachedOutbox,
  loadInbox,
  loadOutbox,
} from '../data/dreamRepository';
import { useSessionStore } from '../store/sessionStore';

const boxes = {
  inbox: {
    title: '받은 꿈',
    description:
      '친구들이 보내준 꿈카드를 보관함이나 날짜별 캘린더에서 볼 수 있어요.',
    get: getCachedInbox,
    has: hasCachedInbox,
    updated: getInboxCacheUpdatedAt,
    load: loadInbox,
  },
  outbox: {
    title: '보낸 꿈',
    description:
      '내가 건넨 꿈카드를 보관함이나 날짜별 캘린더에서 다시 열어볼 수 있어요.',
    get: getCachedOutbox,
    has: hasCachedOutbox,
    updated: getOutboxCacheUpdatedAt,
    load: loadOutbox,
  },
};
export function LibraryScreen({ box }: { box: keyof typeof boxes }) {
  const userId = useSessionStore(s => s.userId);
  const token = useSessionStore(s => s.token);
  const [onlyStars, setOnlyStars] = useState(false);
  const config = boxes[box];
  const focused = useIsFocused();
  const archive = useQuery({
    queryKey: ['dreams', box, userId, token],
    queryFn: () => config.load(token, userId),
    enabled: focused && !onlyStars,
    staleTime: 60000,
    retry: 1,
    initialData: () => (config.has(userId) ? config.get(userId) : undefined),
    initialDataUpdatedAt: () => config.updated(userId) || undefined,
    refetchInterval: q =>
      box === 'outbox' &&
      q.state.data?.some(
        d => d.imageStatus === 'queued' || d.imageStatus === 'generating',
      )
        ? 5000
        : false,
  });
  const stars = useFavoriteIds();
  const favorites = useCollection(box, focused && onlyStars);
  const dreams = useMemo(() => {
    if (!onlyStars) return archive.data ?? [];
    const selected = new Set(stars.data);
    return Array.from(
      new Map(
        favorites.data?.pages
          .flat()
          .filter(d => selected.has(d.id))
          .map(d => [d.id, d]),
      ).values(),
    );
  }, [archive.data, favorites.data, onlyStars, stars.data]);
  return (
    <Screen>
      <DreamLibraryView
        title={config.title}
        description={config.description}
        calendarLabel={config.title + '카드'}
        emptyMessage={
          (onlyStars ? favorites.isError || stars.isError : archive.isError)
            ? '불러오지 못했어요. 아래로 당겨 다시 시도해 주세요.'
            : onlyStars
            ? '별을 누른 꿈카드가 여기에 모여요.'
            : config.title + ' 카드가 없습니다.'
        }
        dreams={dreams}
        viewModeCacheKey={
          'ui:dream-library:' + box + ':view-mode:' + (userId ?? 'local')
        }
        eagerPreviewGeneration={box === 'outbox'}
        isLoading={onlyStars ? favorites.isLoading : archive.isLoading}
        onlyStars={onlyStars}
        toggleStars={() => setOnlyStars(v => !v)}
        loadMore={
          onlyStars && favorites.hasNextPage
            ? () => {
                if (!favorites.isFetching)
                  favorites.fetchNextPage({ cancelRefetch: false });
              }
            : undefined
        }
        busy={favorites.isFetchingNextPage}
        reload={() =>
          Promise.all([
            (onlyStars ? favorites : archive).refetch(refreshOptions),
            token && stars.refetch(refreshOptions),
          ])
        }
      />
    </Screen>
  );
}
