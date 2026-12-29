import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { colors } from '../theme/colors';
import { DREAM_CARD_ASPECT_RATIO } from './DreamCardFrame';

export function useLoadingGlow() {
  const glow = useSharedValue(1);
  useEffect(() => {
    glow.value = withRepeat(withTiming(0.45, { duration: 700 }), -1, true);
  }, [glow]);
  return useAnimatedStyle(() => ({ opacity: glow.value }));
}

/** A blank card with its picture and lines where DreamCard draws them. */
export function LoadingDreamCard({ width }: { width: number }) {
  const glowing = useLoadingGlow();

  return (
    <View
      accessible
      accessibilityLabel="꿈카드를 불러오고 있어요"
      accessibilityRole="progressbar"
      style={[styles.card, { width }]}
    >
      <Animated.View style={[StyleSheet.absoluteFill, glowing]}>
        <View style={[styles.block, styles.picture]} />
        <View style={[styles.block, styles.title]} />
        <View style={[styles.block, styles.subtitle]} />
        <View style={[styles.block, styles.giver]} />
        <View style={[styles.block, styles.receiver]} />
        <View style={[styles.block, styles.tags]} />
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    aspectRatio: DREAM_CARD_ASPECT_RATIO,
    borderRadius: 14,
    backgroundColor: colors.cardBase,
    borderWidth: 1,
    borderColor: 'rgba(216, 205, 187, 0.7)',
  },
  block: {
    position: 'absolute',
    borderRadius: 999,
    backgroundColor: '#E2DFDA',
  },
  picture: {
    top: '9.5%',
    left: '7.5%',
    width: '85%',
    height: '54%',
    borderRadius: 10,
  },
  title: { top: '66.8%', left: '26%', width: '48%', height: '3%' },
  subtitle: { top: '72.3%', left: '30%', width: '40%', height: '2%' },
  giver: { top: '76.2%', left: '8%', width: '38%', height: '5.2%' },
  receiver: { top: '76.2%', left: '54%', width: '38%', height: '5.2%' },
  tags: { top: '86.6%', left: '31%', width: '38%', height: '2.6%' },
});
