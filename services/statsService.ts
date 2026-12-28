import { CATEGORIES } from '../constants';
import { format, endOfMonth, endOfYear, startOfMonth, subMonths } from 'date-fns';
import { Transaction, TransactionType } from '../types';
import { toEpochMillis, toEpochSeconds } from '../time';
import { extractTransactionTags, normalizeTag } from './tagService';
import { normalizeMerchantName } from './merchantService';

export interface CurrencyStats {
  income: number;
  expense: number;
}

export interface CategoryStatsSubItem {
  subCategoryId: string;
  total: number;
  count: number;
  transactions: Transaction[];
}

export interface CategoryStatsItem {
  currency: string;
  type: TransactionType;
  categoryId: string;
  total: number;
  count: number;
  transactions: Transaction[];
  subcategories: CategoryStatsSubItem[];
}

export interface MerchantStatsItem {
  currency: string;
  type: TransactionType;
  merchant: string;
  total: number;
  count: number;
  latestTransactionAt: number;
  transactions: Transaction[];
}

type MutableCategoryStatsItem = Omit<CategoryStatsItem, 'subcategories'> & {
  subcategoryMap: Map<string, CategoryStatsSubItem>;
};

export const getStatsByCurrency = (txs: Transaction[]) => {
  return txs.reduce((acc, curr) => {
    const currency = curr.currency || 'TWD';
    if (!acc[currency]) {
      acc[currency] = { income: 0, expense: 0 };
    }

    if (curr.type === '收入') {
      acc[currency].income += Math.abs(curr.amount);
    } else {
      acc[currency].expense += Math.abs(curr.amount);
    }

    return acc;
  }, {} as Record<string, CurrencyStats>);
};

export const getCategoryStats = (txs: Transaction[]): CategoryStatsItem[] => {
  const grouped = new Map<string, MutableCategoryStatsItem>();

  txs.forEach((tx) => {
    const currency = tx.currency || 'TWD';
    const categoryId = tx.categoryId || '';
    const key = `${currency}:${tx.type}:${categoryId}`;
    const amount = Math.abs(tx.amount);
    let item = grouped.get(key);

    if (!item) {
      item = {
        currency,
        type: tx.type,
        categoryId,
        total: 0,
        count: 0,
        transactions: [],
        subcategoryMap: new Map<string, CategoryStatsSubItem>(),
      };
      grouped.set(key, item);
    }

    item.total += amount;
    item.count += 1;
    item.transactions.push(tx);

    if (tx.type === '支出' || tx.subCategoryId) {
      const subCategoryId = tx.subCategoryId || '';
      let subItem = item.subcategoryMap.get(subCategoryId);

      if (!subItem) {
        subItem = {
          subCategoryId,
          total: 0,
          count: 0,
          transactions: [],
        };
        item.subcategoryMap.set(subCategoryId, subItem);
      }

      subItem.total += amount;
      subItem.count += 1;
      subItem.transactions.push(tx);
    }
  });

  return Array.from(grouped.values())
    .map(({ subcategoryMap, ...item }) => ({
      ...item,
      subcategories: Array.from(subcategoryMap.values()).sort((a, b) => {
        if (b.total !== a.total) return b.total - a.total;
        if (b.count !== a.count) return b.count - a.count;
        return a.subCategoryId.localeCompare(b.subCategoryId);
      }),
    }))
    .sort((a, b) => {
      if (a.currency !== b.currency) return a.currency.localeCompare(b.currency);
      if (a.type !== b.type) return a.type === '支出' ? -1 : 1;
      if (b.total !== a.total) return b.total - a.total;
      if (b.count !== a.count) return b.count - a.count;
      return a.categoryId.localeCompare(b.categoryId);
    });
};

export const getMerchantStats = (txs: Transaction[]): MerchantStatsItem[] => {
  const grouped = new Map<string, MerchantStatsItem>();

  txs.forEach((tx) => {
    const merchant = normalizeMerchantName(tx.merchant || '');
    if (!merchant) return;

    const currency = tx.currency || 'TWD';
    const merchantKey = merchant.toLocaleLowerCase();
    const key = `${currency}:${tx.type}:${merchantKey}`;
    const amount = Math.abs(tx.amount);
    let item = grouped.get(key);

    if (!item) {
      item = {
        currency,
        type: tx.type,
        merchant,
        total: 0,
        count: 0,
        latestTransactionAt: 0,
        transactions: [],
      };
      grouped.set(key, item);
    }

    item.total += amount;
    item.count += 1;
    if (tx.timestamp > item.latestTransactionAt) {
      item.latestTransactionAt = tx.timestamp;
    }
    item.transactions.push(tx);
  });

  return Array.from(grouped.values()).sort((a, b) => {
    if (a.currency !== b.currency) return a.currency.localeCompare(b.currency);
    if (a.type !== b.type) return a.type === '支出' ? -1 : 1;
    if (b.total !== a.total) return b.total - a.total;
    if (b.count !== a.count) return b.count - a.count;
    if (b.latestTransactionAt !== a.latestTransactionAt) {
      return b.latestTransactionAt - a.latestTransactionAt;
    }
    return a.merchant.localeCompare(b.merchant, 'zh-Hant');
  });
};

export const getMonthTransactions = (transactions: Transaction[], date: Date) => {
  const start = toEpochSeconds(new Date(date.getFullYear(), date.getMonth(), 1).getTime());
  const end = toEpochSeconds(endOfMonth(date).getTime());
  return transactions.filter((tx) => tx.timestamp >= start && tx.timestamp <= end);
};

export const getYearTransactions = (transactions: Transaction[], date: Date) => {
  const start = toEpochSeconds(new Date(date.getFullYear(), 0, 1).getTime());
  const end = toEpochSeconds(endOfYear(date).getTime());
  return transactions.filter((tx) => tx.timestamp >= start && tx.timestamp <= end);
};

// The caller supplies the cutoff so a single render compares every section
// against the same instant; a helper-owned Date.now() would drift between the
// filter options and the totals derived from them.
export const filterTransactionsThroughTimestamp = (
  transactions: Transaction[],
  maxTimestamp: number
) => transactions.filter((tx) => toEpochSeconds(tx.timestamp) <= maxTimestamp);

export interface MonthlyTrendCategoryPoint {
  categoryId: string;
  total: number;
  count: number;
}

export interface MonthlyTrendBucket {
  year: number;
  month: number; // 0-indexed, matching Date
  total: number;
  categories: MonthlyTrendCategoryPoint[];
}

export interface MonthlyTrendOptions {
  endDate: Date;
  monthCount: number;
  currency: string;
  type: TransactionType;
}

const getMonthBucketKey = (year: number, month: number) => `${year}-${month}`;

export const getTrendWindowTransactions = (
  transactions: Transaction[],
  endDate: Date,
  monthCount: number
) => {
  const start = toEpochSeconds(startOfMonth(subMonths(endDate, monthCount - 1)).getTime());
  const end = toEpochSeconds(endOfMonth(endDate).getTime());
  return transactions.filter((tx) => tx.timestamp >= start && tx.timestamp <= end);
};

// Every month in the window gets a bucket, empty ones included. Dropping a
// silent month would compress the x axis and read as "that month does not
// exist" rather than "nothing was spent".
export const getMonthlyTrend = (
  transactions: Transaction[],
  options: MonthlyTrendOptions
): MonthlyTrendBucket[] => {
  const { endDate, monthCount, currency, type } = options;
  const buckets: MonthlyTrendBucket[] = [];
  const bucketByKey = new Map<string, MonthlyTrendBucket>();
  const categoryMapByKey = new Map<string, Map<string, MonthlyTrendCategoryPoint>>();

  for (let offset = monthCount - 1; offset >= 0; offset -= 1) {
    const monthStart = subMonths(startOfMonth(endDate), offset);
    const year = monthStart.getFullYear();
    const month = monthStart.getMonth();
    const bucket: MonthlyTrendBucket = { year, month, total: 0, categories: [] };
    const key = getMonthBucketKey(year, month);

    buckets.push(bucket);
    bucketByKey.set(key, bucket);
    categoryMapByKey.set(key, new Map<string, MonthlyTrendCategoryPoint>());
  }

  transactions.forEach((tx) => {
    if (tx.type !== type) return;
    if ((tx.currency || 'TWD') !== currency) return;

    const txDate = new Date(toEpochMillis(tx.timestamp));
    const key = getMonthBucketKey(txDate.getFullYear(), txDate.getMonth());
    const bucket = bucketByKey.get(key);
    const categoryMap = categoryMapByKey.get(key);
    if (!bucket || !categoryMap) return;

    const categoryId = tx.categoryId || '';
    const amount = Math.abs(tx.amount);
    let point = categoryMap.get(categoryId);

    if (!point) {
      point = { categoryId, total: 0, count: 0 };
      categoryMap.set(categoryId, point);
    }

    point.total += amount;
    point.count += 1;
    bucket.total += amount;
  });

  buckets.forEach((bucket) => {
    const categoryMap = categoryMapByKey.get(getMonthBucketKey(bucket.year, bucket.month));
    if (!categoryMap) return;
    bucket.categories = Array.from(categoryMap.values()).sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      return a.categoryId.localeCompare(b.categoryId);
    });
  });

  return buckets;
};

export const getMonthTags = (transactions: Transaction[]) => {
  const tagSet = new Set<string>();
  transactions.forEach((tx) => {
    extractTransactionTags(tx).forEach((tag) => tagSet.add(tag));
  });
  // Code point order, matching joinTags and the Tag 管理 list.
  return Array.from(tagSet).sort();
};

// AND semantics: a transaction is kept only when it carries every selected tag.
// Matching is exact token comparison, so "Ipass" never matches "Ipass永豐".
export const filterTransactionsByTags = (transactions: Transaction[], tags: string[]) => {
  const normalizedTags = tags.map(normalizeTag).filter(Boolean);
  if (normalizedTags.length === 0) return transactions;

  return transactions.filter((tx) => {
    const transactionTags = new Set(extractTransactionTags(tx));
    return normalizedTags.every((tag) => transactionTags.has(tag));
  });
};

const ranked = (counts: Map<string, number>) => Array.from(counts)
  .sort(([a, left], [b, right]) => right - left || a.localeCompare(b, 'zh-Hant'));

// getTransactionsByMerchant already returns the newest transactions first.
export const summarizeMerchant = (transactions: Transaction[]) => {
  const months = new Map<string, Transaction[]>();
  const categories = new Map<string, number>();
  const payments = new Map<string, number>();
  for (const tx of transactions) {
    const month = format(toEpochMillis(tx.timestamp), 'yyyy-MM');
    if (months.size < 6 || months.has(month)) {
      const monthly = months.get(month) ?? [];
      monthly.push(tx);
      months.set(month, monthly);
    }
    const category = CATEGORIES.find(item => item.id === tx.categoryId)?.name ?? '未分類';
    const payment = (tx.paymentMethod ?? '').trim() || '未指定';
    categories.set(category, (categories.get(category) ?? 0) + 1);
    payments.set(payment, (payments.get(payment) ?? 0) + 1);
  }
  return {
    totals: getStatsByCurrency(transactions),
    months: Array.from(months, ([month, items]) => ({ month, totals: getStatsByCurrency(items) })),
    categories: ranked(categories),
    payments: ranked(payments),
    recent: transactions.slice(0, 10),
  };
};
