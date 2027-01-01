import type { MerchantRenamePreview } from './merchantService';
import type { TagReplacementPreview } from './tagService';
import { CATEGORIES } from '../constants';
import type { Transaction } from '../types';
import { getMerchantUsageSummaries } from './merchantService';

const categoryIds = new Set(CATEGORIES.map(category => category.id));

export const getCategoryMerchants = (transactions: readonly Transaction[], selected: ReadonlySet<string>) =>
  getMerchantUsageSummaries(transactions.filter(tx =>
    !selected.size || selected.has(categoryIds.has(tx.categoryId) ? tx.categoryId : 'uncategorized')
  ));

export const matchesListSearch = (name: string, query: string | null) =>
  !query || name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase());

export type ManagementPreview = MerchantRenamePreview | TagReplacementPreview;

// Both builders return plain, deterministic records. Fail closed on any
// difference, including new merge targets with an unchanged affected count.
export const matchesReviewedPreview = (reviewed: ManagementPreview | null, current: ManagementPreview) =>
  reviewed !== null && current.affectedCount > 0 && JSON.stringify(reviewed) === JSON.stringify(current);
