import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

const COLLAPSED_GAP = -12;

type Props = {
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  maxHeight: number;
  open: boolean;
  openGap?: number;
};

export function usePanelProgress(open: boolean, onClosed?: () => void) {
  const progress = useSharedValue(open ? 1 : 0);

  useEffect(() => {
    progress.value = withTiming(
      open ? 1 : 0,
      {
        duration: open ? 420 : 320,
        easing: open ? Easing.out(Easing.cubic) : Easing.in(Easing.cubic),
      },
      finished => {
        if (finished && !open && onClosed) {
          scheduleOnRN(onClosed);
        }
      },
    );
  }, [onClosed, open, progress]);

  return progress;
}

export function CollapsiblePanel({
  children,
  contentStyle,
  maxHeight,
  open,
  openGap = 0,
}: Props) {
  const [isMounted, setIsMounted] = useState(open);
  const unmount = useCallback(() => setIsMounted(false), []);
  const progress = usePanelProgress(open, unmount);

  useEffect(() => {
    if (open) {
      setIsMounted(true);
    }
  }, [open]);

  const shellStyle = useAnimatedStyle(() => ({
    maxHeight: progress.value * maxHeight,
    opacity: progress.value,
    marginTop: COLLAPSED_GAP + progress.value * (openGap - COLLAPSED_GAP),
  }));
  const bodyStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: -14 * (1 - progress.value) }],
  }));

  return isMounted ? (
    <Animated.View
      pointerEvents={open ? 'auto' : 'none'}
      style={[styles.shell, shellStyle]}
    >
      <Animated.View style={[contentStyle, bodyStyle]}>{children}</Animated.View>
    </Animated.View>
  ) : null;
}

const styles = StyleSheet.create({
  shell: {
    overflow: 'hidden',
  },
});
