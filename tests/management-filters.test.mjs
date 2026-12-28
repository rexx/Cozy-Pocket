import { expect, it } from 'vitest';
import { getCategoryMerchants, matchesListSearch } from '../services/managementFilters';
import { getTransactionsByMerchant, renameMerchantInTransactions } from '../services/merchantService';
import { getTagUsageSummaries, replaceTagInTransactions } from '../services/tagService';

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
  const food = getCategoryMerchants(rows, 'food');
  expect(food).toEqual([{ merchant: 'Alpha Shop', count: 2 }, { merchant: 'Beta', count: 1 }]);
  expect(food.filter(row => matchesListSearch(row.merchant, ' aLpH '))).toEqual([food[0]]);
  expect(food.filter(row => matchesListSearch(row.merchant, null))).toEqual(food);
  expect(getTransactionsByMerchant(rows, food[0].merchant)).toHaveLength(3);
  const result = renameMerchantInTransactions(rows, food[0].merchant, 'target');
  expect(result.preview).toMatchObject({ affectedCount: 3, willMerge: true });
  expect(result.updatedTransactions.map(row => row.id)).toEqual(['0', '1', '2']);
});

it('handles income, empty and deleted categories', () => {
  expect(getCategoryMerchants(rows, 'salary')).toEqual([{ merchant: 'Target', count: 1 }]);
  expect(getCategoryMerchants(rows, 'medical')).toEqual([]);
  expect(getCategoryMerchants(rows, 'uncategorized')).toEqual([{ merchant: 'Legacy', count: 2 }]);
});

it('search ignores case while replacement still targets only exact tag tokens', () => {
  const matches = getTagUsageSummaries(rows).filter(row => matchesListSearch(row.tag, 'tRiP'));
  expect(matches.map(row => row.tag)).toEqual(['Trip', 'TripPlus', 'trip']);
  const result = replaceTagInTransactions(rows, 'Trip', ['Target']);
  expect(result.updatedTransactions.map(row => [row.id, row.tags])).toEqual([['0', 'Target'], ['1', 'Target']]);
});
