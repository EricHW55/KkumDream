import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../config/env';
import { colors } from '../theme/colors';
import { fontFamily, handwritingFont } from '../theme/typography';

export function LegalLinks() {
  return (
    <View style={styles.links}>
      <LegalLink label="이용약관" url={TERMS_OF_SERVICE_URL} />
      <Text style={styles.divider}>·</Text>
      <LegalLink label="개인정보 처리방침" url={PRIVACY_POLICY_URL} />
    </View>
  );
}

function LegalLink({ label, url }: { label: string; url: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      hitSlop={8}
      onPress={() => {
        Linking.openURL(url).catch(() => undefined);
      }}
    >
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  links: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  linkText: {
    color: colors.primaryDark,
    ...handwritingFont('700'),
    fontSize: 13,
    textDecorationLine: 'underline',
    includeFontPadding: false,
  },
  divider: {
    color: colors.textMuted,
    fontFamily: fontFamily.handwritten,
    fontSize: 13,
  },
});
