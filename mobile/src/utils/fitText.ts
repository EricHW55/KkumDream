/**
 * Android 15+ breaks lines by glyph bounds while React Native 0.85 measures by
 * advance width, so self-sized text can lose its last word. The trailing space
 * reserves that sub-pixel difference.
 */
export const fitText = (value: string) => value + ' ';
