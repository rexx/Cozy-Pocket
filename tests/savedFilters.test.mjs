import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { available, parseFilters, updateFilters } from '../services/savedFilterService';
import { filterTransactionsByTags } from '../services/statsService';
import { db } from '../db';

const row = { id: 'first', name: 'a b', tags: ['a', 'b'], categories: ['food', ''], payment: '' };

it('rejects whole malformed combinations from settings', () => {
  expect(parseFilters(null)).toEqual([]);
  for (const patch of [
    { tags: ['a', '#'] }, { tags: ['a', 'b c'] }, { tags: [null] },
    { categories: [false] }, { payment: 1 }, { payment: '   ' }, { payment: null }, { name: {} }, { id: '' },
    { tags: [], categories: [] }, { month: 1 },
  ]) {
    expect(parseFilters([{ ...row, ...patch }])).toEqual([]);
  }
  expect(parseFilters([null, row, row])).toEqual([row]);
});

it('requires every option even for OR categories and matches exact tag intersections', () => {
  expect(available(row, row.tags, row.categories, [])).toBe(true);
  expect(available(row, ['a'], row.categories, [])).toBe(false);
  expect(available(row, row.tags, ['food'], [])).toBe(false);
  expect(available({ ...row, payment: '現金' }, row.tags, row.categories, [])).toBe(false);
  const rows = ['a b', 'a', 'b', 'a bb'].map(tags => ({ tags }));
  expect(filterTransactionsByTags(rows, row.tags)).toEqual([rows[0]]);
});

it('serializes concurrent settings changes and rolls back invalid writes', async () => {
  await Promise.all([row, { ...row, id: 'second' }].map(item => updateFilters(items => [...items, item])));
  await expect(updateFilters(() => [row, row])).rejects.toThrow();
  expect((await db.settings.get('statsSavedFilters')).value.map(item => item.id)).toEqual(['first', 'second']);
});

it('persists an imported payment method and requires its exact value on reapplication', async () => {
  const imported = { ...row, payment: '悠遊卡' };
  await updateFilters(() => [imported]);
  const restored = parseFilters((await db.settings.get('statsSavedFilters')).value);
  expect(restored).toEqual([imported]);
  expect(available(restored[0], row.tags, row.categories, ['悠遊卡'])).toBe(true);
  expect(available(restored[0], row.tags, row.categories, ['悠遊卡 Plus', '現金'])).toBe(false);
});
