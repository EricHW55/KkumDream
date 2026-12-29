import { useCallback, useEffect, useMemo } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import { CardDeck } from '../components/CardDeck';
import { PaperTextureOverlay } from '../components/PaperTextureOverlay';
import { getCachedRooms } from '../data/dreamRepository';
import { todayDreams } from '../data/timeline';
import { useRoomDreams } from '../data/useRoomDreams';
import type { RootStackParamList } from '../navigation/types';
import { useSessionStore } from '../store/sessionStore';
import { colors } from '../theme/colors';
import type { Dream } from '../types/dream';

type Props = NativeStackScreenProps<RootStackParamList, 'TodayCards'>;

export function TodayCardsScreen({ navigation, route }: Props) {
  const {
    dreams,
    isPending,
    isFetching,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
  } = useRoomDreams(route.params.groupId, useIsFocused());
  const cards = todayDreams(dreams);
  const userId = useSessionStore(state => state.userId);
  const names = useMemo(() => {
    const room = getCachedRooms(userId).find(
      item => item.id === route.params.groupId,
    );
    return Object.fromEntries(
      (room?.members ?? []).map(member => [member.id, member.name]),
    );
  }, [route.params.groupId, userId]);
  // Everything loaded is from today, so there may be more of today further back.
  const isPartial =
    hasNextPage && !isFetchNextPageError && cards.length === dreams.length;

  useEffect(() => {
    if (isPartial && !isFetching) {
      fetchNextPage({ cancelRefetch: false }).catch(() => undefined);
    }
  }, [fetchNextPage, isFetching, isPartial]);

  const openDream = useCallback(
    (dream: Dream) => navigation.navigate('DreamDetail', { dream }),
    [navigation],
  );

  return (
    <View style={styles.root}>
      <PaperTextureOverlay />
      {isPending || isPartial ? (
        <ActivityIndicator color={colors.primary} style={styles.loading} />
      ) : (
        <CardDeck dreams={cards} names={names} onOpen={openDream} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  loading: { flex: 1 },
});
