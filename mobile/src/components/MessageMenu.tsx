import { useEffect } from 'react';
import type { LucideIcon } from 'lucide-react-native';
import {
  BackHandler,
  type LayoutRectangle,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { colors } from '../theme/colors';
import { handwritingFont } from '../theme/typography';
import { fitText } from '../utils/fitText';

const ROW_HEIGHT = 46;
const PADDING = 6;
const GAP = 8;
export const MENU_HEIGHT = ROW_HEIGHT * 3 + (PADDING + 1) * 2;

/** `top` and `bottom` are kept free: the header, and the system bar. */
type Page = { width: number; height: number; top: number; bottom: number };

type Props = {
  actions: {
    label: string;
    Icon: LucideIcon;
    danger?: boolean;
    run: () => void;
  }[];
  bubble: LayoutRectangle;
  onClose: () => void;
  page: Page;
};

/** Over the bubble; under it where there is no room, but never off the page. */
export function menuPlace(bubble: LayoutRectangle, page: Page) {
  const right = page.width - bubble.x - bubble.width;
  if (bubble.y - GAP - MENU_HEIGHT >= page.top) {
    return {
      right,
      bottom: page.height - bubble.y + GAP,
      origin: 'bottom right',
    };
  }
  const lowest = page.height - page.bottom - MENU_HEIGHT;
  return {
    right,
    top: Math.min(bubble.y + bubble.height + GAP, lowest),
    origin: 'top right',
  };
}

/** Grows out of the message that is being held. */
export function MessageMenu({ actions, bubble, onClose, page }: Props) {
  const { origin, ...place } = menuPlace(bubble, page);
  const grown = useSharedValue(0);
  const growth = useAnimatedStyle(() => ({
    opacity: Math.min(1, grown.value * 2),
    transform: [{ scale: 0.3 + grown.value * 0.7 }],
  }));
  useEffect(() => {
    grown.value = withTiming(1, {
      duration: 260,
      easing: Easing.out(Easing.cubic),
    });
  }, [grown]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => back.remove();
  }, [onClose]);

  return (
    <View
      accessibilityViewIsModal
      onAccessibilityEscape={onClose}
      style={styles.cover}
    >
      <Pressable
        accessibilityLabel="메뉴 닫기"
        accessibilityRole="button"
        onPress={onClose}
        style={StyleSheet.absoluteFill}
      />
      <Animated.View
        style={[styles.menu, place, { transformOrigin: origin }, growth]}
      >
        {actions.map(({ label, Icon, danger, run }) => (
          <Pressable
            key={label}
            accessibilityLabel={`메시지 ${label}`}
            accessibilityRole="button"
            onPress={() => {
              onClose();
              run();
            }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Icon
              color={danger ? DANGER : colors.primary}
              size={19}
              strokeWidth={2.2}
            />
            <Text style={[styles.label, danger && styles.danger]}>
              {fitText(label)}
            </Text>
          </Pressable>
        ))}
      </Animated.View>
    </View>
  );
}

const DANGER = '#B84A68';

const styles = StyleSheet.create({
  // Also over the invite card.
  cover: { ...StyleSheet.absoluteFill, zIndex: 30 },
  menu: {
    position: 'absolute',
    minWidth: 148,
    padding: PADDING,
    borderWidth: 1,
    borderColor: colors.lavenderTint,
    borderRadius: 20,
    backgroundColor: colors.cardBase,
    boxShadow: '0 4px 20px 2px rgba(139, 123, 200, 0.38)',
  },
  row: {
    height: ROW_HEIGHT,
    paddingHorizontal: 14,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pressed: { backgroundColor: colors.lavenderMist },
  label: {
    color: colors.textPrimary,
    ...handwritingFont('700'),
    fontSize: 17,
    includeFontPadding: false,
  },
  danger: { color: DANGER },
});
