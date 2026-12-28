import { orderByDistance, toDateKey } from '../src/utils/dreams';

test('a dream belongs to the day it was sent on this device', () => {
  const early = new Date(2026, 0, 2, 0, 30).toISOString();
  const late = new Date(2026, 0, 2, 23, 30).toISOString();
  expect([toDateKey(early), toDateKey(late)]).toEqual(['2026-01-02', '2026-01-02']);
  expect([toDateKey(null), toDateKey('nope')]).toEqual(['unknown', 'unknown']);
});

test('cards on screen are drawn in full before the rest', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
  expect(orderByDistance(ids, ['b', 'c'])).toEqual(['b', 'c', 'a', 'd', 'e', 'f']);
  expect(orderByDistance(ids, []).slice(0, 2)).toEqual(['f', 'e']);
  expect(orderByDistance(ids, ['gone'])[0]).toBe('f');
});
