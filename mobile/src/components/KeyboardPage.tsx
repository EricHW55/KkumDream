import { type ReactNode, useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  type StyleProp,
  StyleSheet,
  type ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedKeyboard,
  useAnimatedStyle,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme/colors';

type PageProps = { children: ReactNode; style?: StyleProp<ViewStyle> };

/**
 * Android 15 and later draw the app behind the keyboard, and React Native
 * only tells when the keyboard comes or goes, not when it grows. Older
 * versions make the window itself smaller.
 */
export const followsKeyboard =
  Platform.OS === 'android' && Number(Platform.Version) >= 35;

export function useKeyboardShown() {
  const [shown, setShown] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    // Only iOS announces the keyboard before it moves.
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(
      ios ? 'keyboardWillShow' : 'keyboardDidShow',
      () => setShown(true),
    );
    const hide = Keyboard.addListener(
      ios ? 'keyboardWillHide' : 'keyboardDidHide',
      () => setShown(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return shown;
}

/** Full-screen body that stays above the keyboard. */
export function KeyboardPage(props: PageProps) {
  return followsKeyboard ? (
    <FollowingPage {...props} />
  ) : (
    <AvoidingPage {...props} />
  );
}

/**
 * Moves with the keyboard, frame by frame. The child keeps its safe-area
 * padding, as the navigation bar's share of the height is left out here.
 */
function FollowingPage({ children, style }: PageProps) {
  const insets = useSafeAreaInsets();
  // shortcut: deprecated in Reanimated 4, move to react-native-keyboard-controller
  // when it is removed. Both options keep it from adding margins of its own.
  const keyboard = useAnimatedKeyboard({
    isStatusBarTranslucentAndroid: true,
    isNavigationBarTranslucentAndroid: true,
  });
  const rise = useAnimatedStyle(() => ({
    paddingBottom: Math.max(0, keyboard.height.value - insets.bottom),
  }));
  return (
    <Animated.View style={[styles.page, style, rise]}>{children}</Animated.View>
  );
}

/**
 * The same for what is inside a Modal, whose window the hook above cannot
 * see. On Android `height`
 * re-lays out forever after the keyboard closes, and `padding` keeps a stale
 * navigation-bar gap, so avoidance is only on while the keyboard is showing.
 * Put safe-area padding on the child: this view overrides its own.
 */
export function AvoidingPage({ children, style }: PageProps) {
  const shown = useKeyboardShown();
  return (
    <KeyboardAvoidingView
      behavior="padding"
      enabled={Platform.OS === 'ios' || shown}
      style={[styles.page, style]}
    >
      {children}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
});
