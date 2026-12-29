import type { Dream } from '../types/dream';
import { toDateKey } from '../utils/dreams';
import type { Message } from './chat';

export type TimelineItem =
  | { kind: 'dream'; key: string; at: string; dream: Dream }
  | { kind: 'chat'; key: string; at: string; message: Message };

/** Newest first, with no holes: `more` means older ones are not loaded yet. */
type Loaded<T> = { items: T[]; more: boolean };

const dreamAt = (dream: Dream) => dream.givenAt ?? dream.createdAt;

/**
 * Cards and messages are paged separately. The merge stops where either list
 * runs out while it still has older pages, because an item of that list could
 * belong right there. `needs` names the lists to load to get past that point.
 */
export function mergeTimeline(dreams: Loaded<Dream>, chat: Loaded<Message>) {
  const items: TimelineItem[] = [];
  let d = 0;
  let c = 0;
  for (;;) {
    const dream = dreams.items[d];
    const message = chat.items[c];
    const needs = {
      dreams: !dream && dreams.more,
      chat: !message && chat.more,
    };
    if (needs.dreams || needs.chat || (!dream && !message)) {
      return { items, needs };
    }
    if (
      message &&
      (!dream || Date.parse(message.createdAt) >= Date.parse(dreamAt(dream)))
    ) {
      // My messages keep the key they had while being sent.
      const key = message.clientId ?? message.id;
      items.push({ kind: 'chat', key, at: message.createdAt, message });
      c++;
    } else {
      items.push({ kind: 'dream', key: dream.id, at: dreamAt(dream), dream });
      d++;
    }
  }
}

const minuteOf = (at: string) => Math.floor(Date.parse(at) / 60000);

function sameGroup(a?: TimelineItem, b?: TimelineItem) {
  return (
    a?.kind === 'chat' &&
    b?.kind === 'chat' &&
    a.message.senderId === b.message.senderId &&
    minuteOf(a.at) === minuteOf(b.at)
  );
}

/** Day dividers, and which message opens or closes a run by one person. */
export function layoutTimeline(items: TimelineItem[]) {
  return items.map((item, index) => {
    const older = items[index + 1];
    const day = toDateKey(item.at);
    return {
      item,
      dateKey: older && toDateKey(older.at) === day ? null : day,
      first: !sameGroup(item, older),
      last: !sameGroup(item, items[index - 1]),
    };
  });
}

export type TimelineRow = ReturnType<typeof layoutTimeline>[number];

/** Cards given today, oldest first. */
export function todayDreams(dreams: Dream[], now = new Date()) {
  const today = toDateKey(now.toISOString());
  return dreams
    .filter(dream => toDateKey(dreamAt(dream)) === today)
    .sort((a, b) => Date.parse(dreamAt(a)) - Date.parse(dreamAt(b)));
}
