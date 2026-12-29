import { dreamFixture } from '../__fixtures__/dream';
import type { Message } from '../src/data/chat';
import {
  layoutTimeline,
  mergeTimeline,
  todayDreams,
  type TimelineItem,
} from '../src/data/timeline';
import type { Dream } from '../src/types/dream';

const START = new Date(2026, 5, 14, 9, 0).getTime();
const at = (minute: number) => new Date(START + minute * 60000).toISOString();

const dream = (minute: number, extra: Partial<Dream> = {}): Dream => ({
  ...dreamFixture,
  id: 'd' + minute,
  createdAt: at(minute - 500),
  givenAt: at(minute),
  ...extra,
});
const chat = (minute: number, senderId = 'friend'): Message => ({
  id: 'c' + minute,
  seq: minute + 1,
  clientId: null,
  senderId,
  nickname: senderId,
  profileImageUrl: null,
  createdAt: at(minute),
  content: 'hi',
});
const keys = (items: TimelineItem[]) => items.map(item => item.key);

test('cards and messages share one list, newest first', () => {
  const merged = mergeTimeline(
    { items: [dream(30), dream(10)], more: false },
    { items: [chat(40), chat(20)], more: false },
  );
  expect(keys(merged.items)).toEqual(['c40', 'd30', 'c20', 'd10']);
  expect(merged.needs).toEqual({ dreams: false, chat: false });
});

test('nothing older than a page that is still missing is shown', () => {
  const merged = mergeTimeline(
    { items: [dream(30), dream(1)], more: false },
    { items: [chat(40), chat(20)], more: true },
  );
  // Messages between 1 and 20 may exist, so the card at 1 has to wait.
  expect(keys(merged.items)).toEqual(['c40', 'd30', 'c20']);
  expect(merged.needs).toEqual({ dreams: false, chat: true });
});

test('paging two sources never skips, reorders or stalls', () => {
  // Deterministic pseudo-random layouts: dense chat, dense cards and mixes.
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let round = 0; round < 60; round++) {
    const share = random();
    const allDreams: Dream[] = [];
    const allChats: Message[] = [];
    const truth: string[] = [];
    for (let minute = 120; minute > 0; minute--) {
      if (random() < share) {
        allDreams.push(dream(minute));
        truth.push('d' + minute);
      } else {
        allChats.push(chat(minute));
        truth.push('c' + minute);
      }
    }
    let dreamCount = 7;
    let chatCount = 11;
    let shown = 0;
    for (;;) {
      const { items, needs } = mergeTimeline(
        {
          items: allDreams.slice(0, dreamCount),
          more: dreamCount < allDreams.length,
        },
        {
          items: allChats.slice(0, chatCount),
          more: chatCount < allChats.length,
        },
      );
      expect(keys(items)).toEqual(truth.slice(0, items.length));
      expect(items.length).toBeGreaterThan(shown);
      shown = items.length;
      if (!needs.dreams && !needs.chat) break;
      if (needs.dreams) dreamCount += 7;
      if (needs.chat) chatCount += 11;
    }
    expect(shown).toBe(truth.length);
  }
});

test('server order wins between messages whose clocks disagree', () => {
  const late = { ...chat(20), seq: 99 };
  const merged = mergeTimeline(
    { items: [], more: false },
    { items: [late, chat(21)], more: false },
  );
  expect(keys(merged.items)).toEqual(['c20', 'c21']);
});

test('days are divided and quick messages from one person are grouped', () => {
  const nextDay = 24 * 60;
  const { items } = mergeTimeline(
    { items: [dream(5)], more: false },
    {
      items: [
        chat(nextDay),
        { ...chat(7), id: 'c7b', seq: 9 },
        chat(7),
        chat(6, 'me'),
      ],
      more: false,
    },
  );
  expect(
    layoutTimeline(items).map(row => [
      row.item.key,
      row.dateKey,
      row.first,
      row.last,
    ]),
  ).toEqual([
    ['c' + nextDay, '2026-06-15', true, true],
    ['c7b', null, false, true],
    ['c7', null, true, false],
    ['c6', null, true, true],
    ['d5', '2026-06-14', true, true],
  ]);
});

test('the card view holds only today, oldest first', () => {
  const now = new Date(START + 40 * 60000);
  const list = [dream(-24 * 60), dream(10), dream(30)];
  expect(todayDreams(list, now).map(d => d.id)).toEqual(['d10', 'd30']);
});
