import type { Dream } from '../types/dream';

export function isImagePending(dream?: Dream) {
  return dream?.imageStatus === 'queued' || dream?.imageStatus === 'generating';
}

// Local calendar day, so a dream sent at 8am does not land on yesterday (UTC).
export function toDateKey(value: string | null) {
  const date = new Date(value ?? NaN);
  if (Number.isNaN(date.getTime())) {
    return 'unknown';
  }
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

// Cards on screen first, then the nearest ones. Without viewability data yet,
// the list is at its latest (last) card.
export function orderByDistance(ids: string[], viewableIds: string[]) {
  const seen = viewableIds.map(id => ids.indexOf(id)).filter(i => i >= 0);
  const center = seen.length
    ? (Math.min(...seen) + Math.max(...seen)) / 2
    : ids.length - 1;
  return ids
    .map((id, index) => ({ id, distance: Math.abs(index - center) }))
    .sort((left, right) => left.distance - right.distance)
    .map(item => item.id);
}
