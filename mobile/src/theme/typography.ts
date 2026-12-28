/**
 * Typography tokens for KKUMDREAM.
 *
 * Korean UI font preference now leans toward a warm handwritten feel.
 * Bundled custom Korean handwriting fonts can replace these platform
 * fallbacks later without changing component code.
 */

import { Platform, type TextStyle } from 'react-native';

import { iosHandwritingBold, nanumHandwritingFonts } from './fonts';

/**
 * Resolve the handwritten UI font.
 *
 * Only a Regular face exists. Android thickens it for weight 600 and up, always
 * by the same amount. iOS does not, so it gets one face baked with the same
 * algorithm (tools/font-bake).
 *
 * The iOS faces used until 2026-12, one per weight, did not match Android. They
 * are kept in tools/font-bake/previous-ios-weights, outside both builds:
 *   500 NanumDaHaengCeMedium
 *   600 NanumDaHaengCeSemiBold
 *   700 NanumDaHaengCeBold (same name as today's face, thinner)
 *   800 NanumDaHaengCeExtraBold
 *   900 NanumDaHaengCeHeavy
 */
export function handwritingFont(
  weight: TextStyle['fontWeight'],
): Pick<TextStyle, 'fontFamily' | 'fontWeight'> {
  if (Platform.OS === 'ios') {
    return {
      fontFamily:
        Number(weight) >= 600
          ? iosHandwritingBold
          : nanumHandwritingFonts.dahaeng,
    };
  }
  return { fontFamily: nanumHandwritingFonts.dahaeng, fontWeight: weight };
}

export const fontFamily = {
  /** Korean UI — bundled handwritten font. */
  korean: nanumHandwritingFonts.dahaeng,
  /** English metadata — monospaced ticket print. */
  mono: Platform.select<string | undefined>({
    ios: 'Menlo',
    android: 'monospace',
    default: 'monospace',
  }),
  /** Display serif for titles and the dream wordmark. */
  serif: Platform.select<string | undefined>({
    ios: 'Georgia',
    android: 'serif',
    default: 'serif',
  }),
  /** Hand-written feel for app UI. */
  handwritten: nanumHandwritingFonts.dahaeng,
} as const;
