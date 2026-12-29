import { useRef, useState } from 'react';
import {
  Pressable,
  type ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  type SharedValue,
  useAnimatedReaction,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { colors } from '../theme/colors';
import { fontFamily, handwritingFont } from '../theme/typography';
import type { Dream } from '../types/dream';
import { DreamCard } from './DreamCard';
import { DREAM_CARD_ASPECT_RATIO } from './DreamCardFrame';
import { LoadingDreamCard } from './LoadingDreamCard';

const CARD_GAP = 14;
/** How far the first card in the pile peeks out. Each deeper one adds less. */
const PEEK = 22;
const PILE_DEPTH = 4;

type Names = Record<string, string>;
type Size = { width: number; height: number };

/**
 * Where a card sits, `depth` cards behind the front one. Negative depths are
 * newer cards already pulled off to the left, one `step` of finger travel each.
 */
export function deckPose(depth: number, cardWidth: number, step: number) {
  'worklet';
  if (depth <= 0) {
    return { x: depth * step, scale: 1, opacity: 1 };
  }
  const scale = Math.max(0.7, 1 - 0.05 * depth);
  const peek = (PEEK * (1 - Math.pow(0.7, depth))) / 0.3;
  return {
    // The card shrinks around its centre, so make up for the lost half-width.
    x: peek + (cardWidth * (1 - scale)) / 2,
    scale,
    opacity: Math.min(1, Math.max(0, PILE_DEPTH - depth)),
  };
}

const fitCardWidth = (size: Size) =>
  Math.floor(
    Math.min(
      size.width * 0.72,
      340,
      (size.height - 130) * DREAM_CARD_ASPECT_RATIO,
    ),
  );

export function CardDeck({
  dreams,
  loading = false,
  names,
  onOpen,
}: {
  /** Oldest first. The deck opens on the last one. */
  dreams: Dream[];
  /** Shows one blank card where the front card will be. */
  loading?: boolean;
  /** Current nicknames by user id, as the room shows them. */
  names?: Names;
  onOpen: (dream: Dream) => void;
}) {
  const [size, setSize] = useState<Size>();
  if (!dreams.length && !loading) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>오늘은 아직 꿈카드가 없어요</Text>
        <Text style={styles.emptyText}>
          이 방에 오늘 꿈카드를 보내면 여기에 한 장씩 쌓여요.
        </Text>
      </View>
    );
  }
  return (
    <View
      style={styles.root}
      onLayout={({ nativeEvent: { layout } }) =>
        setSize({ width: layout.width, height: layout.height })
      }
    >
      {!size ? null : loading ? (
        <View style={styles.stage}>
          <LoadingDreamCard width={fitCardWidth(size)} />
        </View>
      ) : (
        <Deck
          key={size.width + 'x' + size.height}
          dreams={dreams}
          names={names}
          onOpen={onOpen}
          size={size}
        />
      )}
    </View>
  );
}

/**
 * The cards only follow the scroll position; an empty native scroller on top
 * takes the touches. That gives each platform its own glide and snapping, and
 * the pile does not tremble as it would if it moved with the scrolled content.
 */
function Deck({
  dreams,
  names = {},
  onOpen,
  size,
}: {
  dreams: Dream[];
  names?: Names;
  onOpen: (dream: Dream) => void;
  size: Size;
}) {
  const cardWidth = fitCardWidth(size);
  const cardHeight = Math.round(cardWidth / DREAM_CARD_ASPECT_RATIO);
  const step = cardWidth + CARD_GAP;
  const last = dreams.length - 1;
  const [start] = useState({ x: last * step, y: 0 });
  const [index, setIndex] = useState(last);
  const front = Math.min(index, last);
  const scroller = useRef<ScrollView>(null);
  const scrollX = useSharedValue(start.x);
  const onScroll = useAnimatedScrollHandler(event => {
    scrollX.value = event.contentOffset.x;
  });
  useAnimatedReaction(
    () => Math.max(0, Math.round(scrollX.value / step)),
    (next, previous) => {
      if (previous !== null && next !== previous) {
        scheduleOnRN(setIndex, next);
      }
    },
  );

  return (
    <>
      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        pointerEvents="none"
        style={styles.stage}
      >
        {dreams.map((dream, i) =>
          i >= front - PILE_DEPTH && i <= front + 2 ? (
            <DeckCard
              key={dream.id}
              cardWidth={cardWidth}
              dream={dream}
              giverName={names[dream.giverId]}
              index={i}
              receiverName={names[dream.receiverId ?? '']}
              scrollX={scrollX}
              step={step}
            />
          ) : null,
        )}
      </View>
      <Animated.ScrollView
        ref={scroller as never}
        horizontal
        contentOffset={start}
        contentContainerStyle={{ paddingHorizontal: (size.width - step) / 2 }}
        onScroll={onScroll}
        overScrollMode="never"
        scrollEnabled={dreams.length > 1}
        scrollEventThrottle={16}
        showsHorizontalScrollIndicator={false}
        snapToInterval={step}
        style={styles.scroller}
      >
        {dreams.map((dream, i) => (
          <Pressable
            key={dream.id}
            accessibilityLabel={`${dream.title} 꿈카드, ${dreams.length}장 중 ${
              last - i + 1
            }번째`}
            accessibilityRole="button"
            onPress={() =>
              i === front
                ? onOpen(dream)
                : scroller.current?.scrollTo({ x: i * step, animated: true })
            }
            style={{ width: step, height: size.height }}
          />
        ))}
      </Animated.ScrollView>
      {dreams.length > 1 ? (
        <Text
          pointerEvents="none"
          style={[styles.count, { top: (size.height + cardHeight) / 2 + 20 }]}
        >
          {`${last - front + 1} / ${dreams.length}`}
        </Text>
      ) : null}
    </>
  );
}

function DeckCard({
  cardWidth,
  dream,
  giverName,
  index,
  receiverName,
  scrollX,
  step,
}: {
  cardWidth: number;
  dream: Dream;
  giverName?: string;
  index: number;
  receiverName?: string;
  scrollX: SharedValue<number>;
  step: number;
}) {
  const pose = useAnimatedStyle(() => {
    const { x, scale, opacity } = deckPose(
      scrollX.value / step - index,
      cardWidth,
      step,
    );
    return { opacity, transform: [{ translateX: x }, { scale }] };
  });
  return (
    <Animated.View style={[styles.card, pose]}>
      <DreamCard
        disableFlip
        dream={dream}
        giverName={giverName}
        receiverName={receiverName}
        loadFullImageProgressively
        showImageActions={false}
        width={cardWidth}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, overflow: 'hidden' },
  stage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: { position: 'absolute' },
  scroller: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    // Mirrored: pulling left goes back to the earlier cards.
    transform: [{ scaleX: -1 }],
  },
  count: {
    position: 'absolute',
    left: 0,
    right: 0,
    textAlign: 'center',
    color: colors.textSecondary,
    ...handwritingFont('700'),
    fontSize: 16,
  },
  empty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    paddingBottom: 60,
  },
  emptyTitle: {
    color: colors.textPrimary,
    ...handwritingFont('700'),
    fontSize: 20,
    textAlign: 'center',
  },
  emptyText: {
    marginTop: 8,
    color: colors.textSecondary,
    fontFamily: fontFamily.handwritten,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
});
