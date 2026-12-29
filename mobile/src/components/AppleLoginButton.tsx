import {
  AppleButton,
  appleAuth,
} from '@invertase/react-native-apple-authentication';
import { StyleSheet, View } from 'react-native';

/** Apple's own button, iOS only: its guidelines rule out a custom drawing. */
export function AppleLoginButton({
  disabled,
  height = 53,
  onPress,
}: {
  disabled: boolean;
  height?: number;
  onPress: () => void;
}) {
  if (!appleAuth.isSupported) {
    return null;
  }

  return (
    <View
      pointerEvents={disabled ? 'none' : 'auto'}
      style={[styles.wrap, disabled && styles.disabled]}
    >
      <AppleButton
        buttonStyle={AppleButton.Style.WHITE_OUTLINE}
        buttonType={AppleButton.Type.CONTINUE}
        cornerRadius={18}
        onPress={onPress}
        style={[styles.button, { height }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignSelf: 'stretch',
  },
  button: {
    width: '100%',
  },
  disabled: {
    opacity: 0.48,
  },
});
