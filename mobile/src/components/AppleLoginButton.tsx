import { appleAuth } from '@invertase/react-native-apple-authentication';
import { Pressable, StyleSheet, Text } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors } from '../theme/colors';
import { interactionStyles } from '../theme/interactions';
import { handwritingFont } from '../theme/typography';
import { fitText } from '../utils/fitText';

export const LOGIN_BUTTON_HEIGHT = 50;
/** Apple fixes the size of the title to that of its button. */
export const loginLabelSize = (height: number) => Math.round(height * 0.43);

/**
 * A custom Sign in with Apple button, iOS only. App Review checks these against
 * Apple's guidelines: keep the title, the black logo and title on white, and a
 * size no smaller than the other sign-in buttons.
 * https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple
 */
export function AppleLoginButton({
  disabled,
  height = LOGIN_BUTTON_HEIGHT,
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
    <Pressable
      accessibilityLabel="Apple로 계속하기"
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { height },
        disabled && styles.disabled,
        pressed && interactionStyles.pressed,
      ]}
    >
      <AppleLogo height={height} />
      <Text style={[styles.label, { fontSize: loginLabelSize(height) }]}>
        {fitText('Apple로 계속하기')}
      </Text>
    </Pressable>
  );
}

/**
 * Left-aligned medium black logo from Apple Design Resources, unchanged. Its
 * margins are part of the artwork: the height has to match the button's.
 */
function AppleLogo({ height }: { height: number }) {
  return (
    <Svg height={height} width={(height * 31) / 44} viewBox="0 0 31 44">
      <Path
        fill="#000000"
        d="M15.7099491,14.8846154 C16.5675461,14.8846154 17.642562,14.3048315 18.28274,13.5317864 C18.8625238,12.8312142 19.2852829,11.852829 19.2852829,10.8744437 C19.2852829,10.7415766 19.2732041,10.6087095 19.2490464,10.5 C18.2948188,10.5362365 17.1473299,11.140178 16.4588366,11.9494596 C15.9152893,12.56548 15.4200572,13.5317864 15.4200572,14.5222505 C15.4200572,14.6671964 15.4442149,14.8121424 15.4562937,14.8604577 C15.5166879,14.8725366 15.6133185,14.8846154 15.7099491,14.8846154 Z M12.6902416,29.5 C13.8618881,29.5 14.3812778,28.714876 15.8428163,28.714876 C17.3285124,28.714876 17.6546408,29.4758423 18.9591545,29.4758423 C20.2395105,29.4758423 21.0971074,28.292117 21.9063891,27.1325493 C22.8123013,25.8038779 23.1867451,24.4993643 23.2109027,24.4389701 C23.1263509,24.4148125 20.6743484,23.4122695 20.6743484,20.5979021 C20.6743484,18.1579784 22.6069612,17.0588048 22.7156707,16.974253 C21.4353147,15.1382708 19.490623,15.0899555 18.9591545,15.0899555 C17.5217737,15.0899555 16.3501271,15.9596313 15.6133185,15.9596313 C14.8161157,15.9596313 13.7652575,15.1382708 12.521138,15.1382708 C10.1536872,15.1382708 7.75,17.0950413 7.75,20.7911634 C7.75,23.0861411 8.64383344,25.513986 9.74300699,27.0842339 C10.6851558,28.4129053 11.5065162,29.5 12.6902416,29.5 Z"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  button: {
    alignSelf: 'stretch',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.divider,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
  },
  label: {
    color: '#000000',
    ...handwritingFont('700'),
    includeFontPadding: false,
  },
  disabled: {
    opacity: 0.48,
  },
});
