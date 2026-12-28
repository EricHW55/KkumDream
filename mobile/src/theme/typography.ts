/**
 * Typography tokens for KKUMDREAM.
 *
 * Korean UI font preference now leans toward a warm handwritten feel.
 * Bundled custom Korean handwriting fonts can replace these platform
 * fallbacks later without changing component code.
 */

import { Platform, type TextStyle } from 'react-native';

import { nanumDahaengWeightFonts, nanumHandwritingFonts } from './fonts';

/**
 * Resolve the handwritten UI font.
 *
 * Android's design baseline uses the Regular font plus native `fontWeight`.
 * iOS does not synthesize the same handwritten weights, so it maps each
 * Android weight to a baked face.
 */
const BAKED_FACES = {
  medium: nanumDahaengWeightFonts.medium, // 500
  semibold: nanumDahaengWeightFonts.semibold, // 600
  bold: nanumDahaengWeightFonts.bold, // 700
  extrabold: nanumDahaengWeightFonts.extrabold, // 800
  heavy: nanumDahaengWeightFonts.heavy, // 900+
} as const;

function bakedFamily(weight: TextStyle['fontWeight']): string {
  const w = Number(weight);
  if (w >= 900) return BAKED_FACES.heavy;
  if (w >= 800) return BAKED_FACES.extrabold;
  if (w >= 700) return BAKED_FACES.bold;
  if (w >= 600) return BAKED_FACES.semibold;
  if (w >= 500) return BAKED_FACES.medium;
  return nanumHandwritingFonts.dahaeng; // 400 stays Regular
}

export function handwritingFont(
  weight: TextStyle['fontWeight'],
): Pick<TextStyle, 'fontFamily' | 'fontWeight'> {
  if (Platform.OS === 'ios') {
    return { fontFamily: bakedFamily(weight) };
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
