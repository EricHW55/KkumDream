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
