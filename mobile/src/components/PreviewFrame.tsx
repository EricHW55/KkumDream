import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { colors } from '../theme/colors';
import { useLoadingGlow } from './LoadingDreamCard';

// Long enough for the page on screen to get a head start on the ones beside it.
const NEIGHBOUR_DELAY_MS = 350;
const LETTER_LINES = ['62%', '84%', '78%', '84%', '70%', '52%'] as const;

/** Shows a pulsing frame at once, then swaps in a preview that is slow to draw. */
export function PreviewFrame({
  width,
  height,
  isActive,
  lines = false,
  children,
}: {
  width: number;
  height: number;
  isActive: boolean;
  lines?: boolean;
  children: (onReady: () => void) => ReactNode;
}) {
  const [isMounted, setIsMounted] = useState(false);
  const [isReady, setIsReady] = useState(false);
  const onReady = useCallback(() => setIsReady(true), []);

  useEffect(() => {
    if (isMounted) {
      return undefined;
    }
    // Leaves the window one frame to appear before the heavy work starts.
    const timer = setTimeout(
      () => setIsMounted(true),
      isActive ? 16 : NEIGHBOUR_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [isActive, isMounted]);

  return (
    <View style={{ width, minHeight: height }}>
      {isMounted ? children(onReady) : null}
      {isReady ? null : <LoadingFrame lines={lines} />}
    </View>
  );
}

function LoadingFrame({ lines }: { lines: boolean }) {
  const glowing = useLoadingGlow();
  return (
    <View
      accessible
      accessibilityLabel="미리보기를 불러오고 있어요"
      accessibilityRole="progressbar"
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, styles.frame]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, styles.content, glowing]}>
        {lines ? (
          LETTER_LINES.map((lineWidth, index) => (
            <View key={index} style={[styles.line, { width: lineWidth }]} />
          ))
        ) : (
          <View style={styles.picture} />
        )}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    overflow: 'hidden',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(216, 205, 187, 0.7)',
    backgroundColor: colors.cardBase,
  },
  content: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 22,
  },
  picture: {
    width: '92%',
    height: '92%',
    borderRadius: 14,
    backgroundColor: '#E2DFDA',
  },
  line: {
    height: 10,
    borderRadius: 999,
    backgroundColor: '#E2DFDA',
  },
});
