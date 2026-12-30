import { type ReactNode, useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  type StyleProp,
  StyleSheet,
  type ViewStyle,
} from 'react-native';
import { colors } from '../theme/colors';

export function useKeyboardShown() {
  const [shown, setShown] = useState(false);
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

/**
 * Full-screen body that stays above the keyboard. On Android `height`
 * re-lays out forever after the keyboard closes, and `padding` keeps a stale
 * navigation-bar gap, so avoidance is only on while the keyboard is showing.
 * Put safe-area padding on the child: this view overrides its own.
 */
export function KeyboardPage({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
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
