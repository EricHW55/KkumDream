import { useWindowDimensions } from 'react-native';

import { useSettingsStore } from '../store/settingsStore';
import { DREAM_CARD_ASPECT_RATIO } from './DreamCardFrame';

export const ARCHIVE_GAP = 10;
const ROW_GAP = 12;

/** Grid of cards in the size set by "카드 크기", on a page padded by 20. */
export function useArchiveGrid() {
  const { width } = useWindowDimensions();
  const columns = useSettingsStore(state => state.archiveColumns);
  const cardWidth = Math.floor(
    (width - 40 - ARCHIVE_GAP * (columns - 1)) / columns,
  );
  // Cells are sized to the card footprint (the preview's shadow halo bleeds into
  // the gaps), matching the previous live-card grid.
  const cardHeight = Math.round(cardWidth / DREAM_CARD_ASPECT_RATIO);
  return { columns, cardWidth, rowHeight: cardHeight + ROW_GAP };
}

/** Styles that go with it. */
export const archiveGridStyles = {
  // Span the full device width (cancelling the page's 20px horizontal padding)
  // so the scroll container doesn't clip the edge cards' shadow halo; the
  // content padding puts the cards back in their original position.
  list: { marginHorizontal: -20 },
  content: { paddingTop: 14, paddingBottom: 28, paddingHorizontal: 20 },
  row: {
    gap: ARCHIVE_GAP,
    justifyContent: 'flex-start',
    marginBottom: ROW_GAP,
  },
} as const;
