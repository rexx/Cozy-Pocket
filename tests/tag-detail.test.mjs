import { expect, it } from 'vitest';
import { getSettingsSection, getSettingsView } from '../settingsRoutes';
import { buildTagReplacementPreview, getTagUsageSummaries, getTransactionsByTag } from '../services/tagService';
import { summarizeTransactions } from '../services/statsService';

it('keeps tag detail history separate from the management entry', () => {
  expect(getSettingsSection('settings-tag-detail')).toBe('tags');
  expect(getSettingsView('tags')).toBe('settings-tags');
});

it('counts exact tag matches once across active months and currencies', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({
    id: i, tags: 'Other Trip Trip', currency: 'TWD', amount: -3, type: '支出',
    timestamp: new Date(2025, i, 1, 0, 1).getTime() / 1000,
    paymentMethod: ' cash ', categoryId: 'food',
  }));
  rows.push({ ...rows[11], id: 12, currency: 'USD', type: '收入', amount: 5, paymentMethod: undefined });
  rows.push({ ...rows[11], id: 13, tags: 'trip TripPlus' });
  const selected = getTransactionsByTag(rows, '#Trip');
  const result = summarizeTransactions(selected);
  expect(result.totals).toEqual({ TWD: { expense: 36, income: 0 }, USD: { expense: 0, income: 5 } });
  expect(result.months.map(row => row.month)).toEqual(['2025-12', '2025-11', '2025-10', '2025-09', '2025-08', '2025-07']);
  expect(result.recent.map(row => row.id)).toEqual([11, 12, 10, 9, 8, 7, 6, 5, 4, 3]);
  expect(result.payments).toEqual([['cash', 12], ['未指定', 1]]);
  expect(result.categories[0][1]).toBe(13);
  expect(summarizeTransactions(getTransactionsByTag(rows, 'Missing')).recent).toEqual([]);
});

it('counts transactions consistently in the list, detail and previews for repeated tags', () => {
  const rows = Array.from({ length: 12 }, (_, id) => ({
    id, timestamp: id, tags: id ? 'Trip Trip' : 'Trip #Trip Other',
  }));
  const original = structuredClone(rows);
  expect(getTagUsageSummaries(rows)).toEqual([{ tag: 'Trip', count: 12 }, { tag: 'Other', count: 1 }]);
  expect(getTransactionsByTag(rows, 'Trip')).toHaveLength(12);
  expect(buildTagReplacementPreview(rows, 'Trip', ['Other'])).toMatchObject({
    affectedCount: 12, existingReplacementTags: ['Other'],
  });
  expect(buildTagReplacementPreview(rows, 'Trip', [])).toMatchObject({
    affectedCount: 12, willBecomeUntaggedCount: 11,
  });
  expect(rows).toEqual(original);
});
