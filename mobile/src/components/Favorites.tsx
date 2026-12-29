import {
  useInfiniteQuery,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { Star } from 'lucide-react-native';
import { memo } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { requestJson, requestVoid } from '../api/httpClient';
import { useSessionStore } from '../store/sessionStore';
import { colors } from '../theme/colors';
import type { Dream } from '../types/dream';

export function useCollection(
  box: 'inbox' | 'outbox' | 'showcase',
  enabled: boolean,
) {
  const token = useSessionStore(s => s.token);
  const userId = useSessionStore(s => s.userId);
  return useInfiniteQuery({
    queryKey: ['dreams', 'collection', userId, box],
    enabled: enabled && !!token,
    queryFn: ({ pageParam }) =>
      requestJson<Dream[]>(
        '/dreams/collection?box=' + box + '&offset=' + pageParam,
        { token },
      ),
    initialPageParam: 0,
    getNextPageParam: (page, _, offset) =>
      page.length === 30 ? offset + 30 : undefined,
    retry: 1,
  });
}

export function useFavoriteIds() {
  const token = useSessionStore(s => s.token);
  const userId = useSessionStore(s => s.userId);
  return useQuery({
    queryKey: ['dreams', 'favorites', userId],
    queryFn: () => requestJson<string[]>('/dreams/favorites', { token }),
    enabled: !!token,
    staleTime: 30000,
    retry: 1,
  });
}

export const FavoriteButton = memo(function FavoriteButton({
  dream,
  overlay = false,
}: {
  dream: Dream;
  overlay?: boolean;
}) {
  const userId = useSessionStore(s => s.userId);
  if (
    !userId ||
    dream.isHidden ||
    dream.status === 'draft' ||
    (userId !== dream.giverId && userId !== dream.receiverId)
  )
    return null;
  return <FavoriteStar id={dream.id} overlay={overlay} userId={userId} />;
});

function FavoriteStar({
  id,
  overlay,
  userId,
}: {
  id: string;
  overlay: boolean;
  userId: string;
}) {
  const token = useSessionStore(s => s.token);
  const client = useQueryClient();
  const ids = useFavoriteIds();
  const selected = ids.data?.includes(id) ?? false;
  const mutationKey = ['favorite', userId, id];
  const pending = useIsMutating({ mutationKey }) > 0;
  const change = useMutation<void, Error, boolean>({
    mutationKey,
    mutationFn: (add: boolean) =>
      requestVoid('/dreams/' + id + '/favorite', {
        method: add ? 'PUT' : 'DELETE',
        token,
        timeoutMs: 15000,
      }),
    onSuccess: (_, add) => {
      client.setQueryData<string[]>(
        ['dreams', 'favorites', userId],
        (old = []) =>
          add ? [id, ...old.filter(x => x !== id)] : old.filter(x => x !== id),
      );
    },
    onError: () =>
      Alert.alert(
        '즐겨찾기를 변경하지 못했어요',
        '연결을 확인하고 다시 시도해 주세요.',
      ),
    onSettled: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['dreams', 'favorites', userId] }),
        client.invalidateQueries({
          queryKey: ['dreams', 'collection', userId],
        }),
      ]);
    },
  });
  const checked = selected;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, busy: pending }}
      accessibilityLabel={checked ? '즐겨찾기 해제' : '즐겨찾기 추가'}
      disabled={pending || ids.isLoading}
      style={[styles.button, overlay && styles.overlay]}
      onPress={() => {
        if (client.isMutating({ mutationKey })) return;
        if (!ids.data) {
          ids.refetch();
          return;
        }
        change.mutate(!selected);
      }}
    >
      <View style={overlay && styles.badge}>
        {pending ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <Star
            size={overlay ? 14 : 21}
            color={colors.textSecondary}
            fill={checked ? colors.starAccent : colors.cardBase}
          />
        )}
      </View>
    </Pressable>
  );
}
const styles = StyleSheet.create({
  button: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Only the badge is small; the touch area keeps its full size.
  overlay: {
    position: 'absolute',
    right: 0,
    top: 0,
    padding: 4,
    alignItems: 'flex-end',
    justifyContent: 'flex-start',
  },
  badge: {
    width: 19,
    height: 19,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.cardBase,
    borderRadius: 10,
  },
});
