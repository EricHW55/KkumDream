import { useEffect, useMemo, useState } from 'react';

import { todayDreams } from '../data/timeline';
import type { useRoomDreams } from '../data/useRoomDreams';
import type { Dream } from '../types/dream';
import type { GroupMember } from '../types/group';
import { CardDeck } from './CardDeck';

/** How long the chat and the cards take to change places. */
export const SWITCH_MS = 180;

/** The cards a room got today, shown in place of its chat. */
export function TodayCards({
  room,
  members,
  onOpen,
}: {
  room: ReturnType<typeof useRoomDreams>;
  members: GroupMember[];
  onOpen: (dream: Dream) => void;
}) {
  const {
    dreams,
    isPending,
    isFetching,
    isFetchNextPageError,
    hasNextPage,
    fetchNextPage,
  } = room;
  const cards = todayDreams(dreams);
  const names = useMemo(
    () =>
      Object.fromEntries(members.map(member => [member.id, member.name])),
    [members],
  );
  // Everything loaded is from today, so there may be more of today further back.
  const isPartial =
    hasNextPage && !isFetchNextPageError && cards.length === dreams.length;

  useEffect(() => {
    if (isPartial && !isFetching) {
      fetchNextPage({ cancelRefetch: false }).catch(() => undefined);
    }
  }, [fetchNextPage, isFetching, isPartial]);

  // Drawing the real cards takes a while and would hold up the fade, so a blank
  // card answers the tap first.
  const [isSwitching, setIsSwitching] = useState(true);
  useEffect(() => {
    const timer = setTimeout(() => setIsSwitching(false), SWITCH_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <CardDeck
      dreams={cards}
      loading={isPending || isPartial || (isSwitching && cards.length > 0)}
      names={names}
      onOpen={onOpen}
    />
  );
}
