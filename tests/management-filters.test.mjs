import { expect, it } from 'vitest';
import { getCategoryMerchants, matchesListSearch, matchesReviewedPreview } from '../services/managementFilters';
import { buildMerchantRenamePreview, getTransactionsByMerchant, renameMerchantInTransactions } from '../services/merchantService';
import { buildTagReplacementPreview, getTagUsageSummaries, replaceTagInTransactions } from '../services/tagService';

const rows = [
  ['Alpha Shop', 'food', 'Trip'],
  [' ALPHA  SHOP ', 'transport', 'Trip Target'],
  ['alpha shop', 'food', 'trip'],
  ['Beta', 'food', 'TripPlus'],
  ['Target', 'salary', 'Target'],
  ['Legacy', 'retired', ''],
  ['Legacy', undefined, ''],
  ['', 'food', ''],
].map(([merchant, categoryId, tags], id) => ({ id: String(id), merchant, categoryId, tags, timestamp: id * 60 }));

it('counts only matching categories, then narrows by name without changing the full selection', () => {
  const food = getCategoryMerchants(rows, new Set(['food']));
  expect(food).toEqual([{ merchant: 'Alpha Shop', count: 2 }, { merchant: 'Beta', count: 1 }]);
  expect(food.filter(row => matchesListSearch(row.merchant, ' aLpH '))).toEqual([food[0]]);
  expect(food.filter(row => matchesListSearch(row.merchant, null))).toEqual(food);
  expect(getTransactionsByMerchant(rows, food[0].merchant)).toHaveLength(3);
  const result = renameMerchantInTransactions(rows, food[0].merchant, 'target');
  expect(result.preview).toMatchObject({ affectedCount: 3, willMerge: true });
  expect(result.updatedTransactions.map(row => row.id)).toEqual(['0', '1', '2']);
});

it('unions categories before grouping merchants and intersects with search', () => {
  const selected = new Set(['food', 'transport', 'uncategorized']);
  const list = getCategoryMerchants(rows, selected);
  expect(list).toEqual([
    { merchant: 'Alpha Shop', count: 3 },
    { merchant: 'Legacy', count: 2 },
    { merchant: 'Beta', count: 1 },
  ]);
  expect(list.filter(row => matchesListSearch(row.merchant, 'ALPH'))).toEqual([list[0]]);
  selected.delete('food');
  expect(getCategoryMerchants(rows, selected).map(row => row.count)).toEqual([2, 1]);
  selected.clear();
  expect(getCategoryMerchants(rows, selected)).toHaveLength(4);
});

it('handles income, empty and deleted categories', () => {
  expect(getCategoryMerchants(rows, new Set(['salary']))).toEqual([{ merchant: 'Target', count: 1 }]);
  expect(getCategoryMerchants(rows, new Set(['medical']))).toEqual([]);
  expect(getCategoryMerchants(rows, new Set(['uncategorized']))).toEqual([{ merchant: 'Legacy', count: 2 }]);
});

it('search ignores case while replacement still targets only exact tag tokens', () => {
  const matches = getTagUsageSummaries(rows).filter(row => matchesListSearch(row.tag, 'tRiP'));
  expect(matches.map(row => row.tag)).toEqual(['Trip', 'TripPlus', 'trip']);
  const result = replaceTagInTransactions(rows, 'Trip', ['Target']);
  expect(result.updatedTransactions.map(row => [row.id, row.tags])).toEqual([['0', 'Target'], ['1', 'Target']]);
});

it('rejects the reviewed rename when the last dining row moves to the proposed target', () => {
  const original = ['food', 'transport', 'transport'].map(categoryId => ({ merchant: 'Multi', categoryId }));
  const edited = [{ ...original[0], merchant: 'New' }, ...original.slice(1)];
  const preview = list => buildMerchantRenamePreview(list, 'Multi', 'New');
  expect(getCategoryMerchants(edited, new Set(['food']))).toEqual([{ merchant: 'New', count: 1 }]);
  expect(preview(original)).toMatchObject({ affectedCount: 3, willMerge: false });
  expect(preview(edited)).toMatchObject({ affectedCount: 2, willMerge: true });
  expect(matchesReviewedPreview(preview(original), preview(edited))).toBe(false);
  expect(matchesReviewedPreview(preview(edited), preview(edited))).toBe(true);
  expect(matchesReviewedPreview(preview(original), preview([...original, { merchant: 'New' }]))).toBe(false);
});

it('requires new approval when tag merge or removal consequences change at the same count', () => {
  const old = [{ tags: 'Old' }, { tags: 'Old' }];
  const edited = [{ tags: 'Old New' }, old[1]];
  for (const replacement of [[], ['New'], ['New', 'Extra']]) {
    const preview = list => buildTagReplacementPreview(list, 'Old', replacement);
    expect(matchesReviewedPreview(preview(old), preview(edited))).toBe(false);
    expect(matchesReviewedPreview(preview(edited), preview(edited))).toBe(true);
  }
});
