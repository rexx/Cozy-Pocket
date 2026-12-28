import { CATEGORIES } from '../constants';
import type { Transaction } from '../types';
import { getMerchantUsageSummaries } from './merchantService';

const categoryIds = new Set(CATEGORIES.map(category => category.id));

export const getCategoryMerchants = (transactions: readonly Transaction[], categoryId: string) =>
  getMerchantUsageSummaries(transactions.filter(tx => categoryId === 'uncategorized'
    ? !categoryIds.has(tx.categoryId)
    : tx.categoryId === categoryId));

export const matchesListSearch = (name: string, query: string | null) =>
  !query || name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());
