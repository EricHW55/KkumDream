import { useCallback, useEffect, useMemo } from 'react';
import { PanResponder, useWindowDimensions } from 'react-native';
import {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

/**
 * Moves an enlarged card: it slides up into view when `card` is set, drops away
 * when dismissed or dragged down, and leaves upwards for the detail screen.
 */
export function useCardSlide<T>(card: T | null, clear: () => void) {
  const { height } = useWindowDimensions();
  const translateY = useSharedValue(height);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  useEffect(() => {
    translateY.value =
      card === null
        ? height
        : withTiming(0, { duration: 300, easing: Easing.out(Easing.cubic) });
  }, [card, height, translateY]);

  const slideOut = useCallback(
    (to: number, duration: number, done: () => void) => {
      translateY.value = withTiming(
        to,
        { duration, easing: Easing.in(Easing.cubic) },
        finished => {
          if (finished) {
            scheduleOnRN(done);
          }
        },
      );
    },
    [translateY],
  );
  const dismiss = useCallback(
    () => slideOut(height, 220, clear),
    [clear, height, slideOut],
  );
  const leave = useCallback(
    (done: () => void) => slideOut(-height, 240, done),
    [height, slideOut],
  );

  const panHandlers = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, gesture) =>
          gesture.dy > 10 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
        onPanResponderRelease: (_, gesture) => {
          if (gesture.dy > 80) {
            dismiss();
          }
        },
      }).panHandlers,
    [dismiss],
  );

  return { style, panHandlers, dismiss, leave };
}
