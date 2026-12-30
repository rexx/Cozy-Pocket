import { SavedFilters } from './stats/SavedFilters';
import { available, type StatsFilter } from '../services/savedFilterService';
import React, { useEffect, useMemo, useState } from 'react';
import { addMonths, addYears, format, subMonths } from 'date-fns';
import { ArrowDownUp, ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, EyeOff, Filter, MoreHorizontal, Store, X } from 'lucide-react';
import { CATEGORIES, formatCurrencyAmount } from '../constants';
import { PaymentMethod, PaymentMethodDisplayMode, Transaction, TransactionType } from '../types';
import {
  CategoryStatsItem,
  MerchantStatsItem,
  filterTransactionsByTags,
  filterTransactionsThroughTimestamp,
  getCategoryStats,
  getMerchantStats,
  getMonthTags,
  getMonthTransactions,
  getStatsByCurrency,
  getTrendWindowTransactions,
  getYearTransactions,
} from '../services/statsService';
import { toEpochSeconds } from '../time';
import { buildSubCategoryExclusionKey } from '../preferences';
import PageHeader from './PageHeader';
import TransactionItem from './TransactionItem';
import { categoryIconMap } from './categoryIcons';
import MonthlyTrendChart from './stats/MonthlyTrendChart';

type StatsPeriodMode = 'month' | 'year';
type StatsSortMode = 'latest' | 'amount-desc';
type StatsViewMode = 'summary' | 'trend';

const TREND_MONTH_COUNT = 12;
const ACTIVE_FILTER_COLLAPSE_THRESHOLD = 3;

interface MonthlyStatsPageProps {
  transactions: Transaction[];
  initialDate: Date;
  defaultCurrency: string;
  paymentMethodDisplayMode: PaymentMethodDisplayMode;
  excludedSubCategoryKeys: string[];
  onExcludedSubCategoryKeysChange: (keys: string[]) => void;
  onBack: () => void;
  onTransactionClick: (transaction: Transaction) => void;
}

interface CategoryStatsByCurrency {
  income: CategoryStatsItem[];
  expense: CategoryStatsItem[];
}

interface MerchantStatsByCurrency {
  income: MerchantStatsItem[];
  expense: MerchantStatsItem[];
}

const CATEGORY_BY_ID = new Map(CATEGORIES.map((category) => [category.id, category]));
const UNKNOWN_CATEGORY_COLOR = '#64748b';

const getCategoryName = (categoryId: string) => (
  CATEGORY_BY_ID.get(categoryId)?.name || '未分類'
);

const getCategoryColor = (categoryId: string) => (
  CATEGORY_BY_ID.get(categoryId)?.color || UNKNOWN_CATEGORY_COLOR
);

const getCategoryIconName = (categoryId: string) => (
  String(CATEGORY_BY_ID.get(categoryId)?.icon || 'MoreHorizontal')
);

const getSubCategoryName = (categoryId: string, subCategoryId: string) => {
  if (!subCategoryId) return '未選子類別';

  const subCategory = CATEGORY_BY_ID
    .get(categoryId)
    ?.subcategories
    ?.find((item) => item.id === subCategoryId);

  return subCategory?.name || '未知子類別';
};

const getExclusionDisplayLabel = (key: string) => {
  const separatorIndex = key.indexOf(':');
  if (separatorIndex < 0) return key;
  const categoryId = key.slice(0, separatorIndex);
  const subCategoryId = key.slice(separatorIndex + 1);
  const category = CATEGORY_BY_ID.get(categoryId);
  const categoryName = category?.name || categoryId || '未知類別';
  const subCategoryName = getSubCategoryName(categoryId, subCategoryId);
  return `${categoryName} / ${subCategoryName}`;
};

const CATEGORY_ORDER_BY_ID = new Map(CATEGORIES.map((category, index) => [category.id, index]));

// Keeps the filter chips in the app's canonical category order (expense first,
// then income). Ids outside the catalog, including the empty id that renders as
// the uncategorized label, sort last.
const compareCategoryIdsByCatalogOrder = (a: string, b: string) => {
  const orderA = CATEGORY_ORDER_BY_ID.get(a) ?? Number.MAX_SAFE_INTEGER;
  const orderB = CATEGORY_ORDER_BY_ID.get(b) ?? Number.MAX_SAFE_INTEGER;
  if (orderA !== orderB) return orderA - orderB;
  return getCategoryName(a).localeCompare(getCategoryName(b), 'zh-Hant');
};

const compareCategoryStatsItems = (a: CategoryStatsItem, b: CategoryStatsItem) => {
  if (b.total !== a.total) return b.total - a.total;
  if (b.count !== a.count) return b.count - a.count;
  return getCategoryName(a.categoryId).localeCompare(getCategoryName(b.categoryId), 'zh-Hant');
};

const MonthlyStatsPage: React.FC<MonthlyStatsPageProps> = ({
  transactions,
  initialDate,
  defaultCurrency,
  paymentMethodDisplayMode,
  excludedSubCategoryKeys,
  onExcludedSubCategoryKeysChange,
  onBack,
  onTransactionClick,
}) => {
  const [viewMode, setViewMode] = useState<StatsViewMode>('summary');
  const [periodMode, setPeriodMode] = useState<StatsPeriodMode>('month');
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const [keepCombination, setKeepCombination] = useState(false);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<PaymentMethod | ''>('');
  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>([]);
  const [excludeFutureTransactions, setExcludeFutureTransactions] = useState(true);
  const [sortMode, setSortMode] = useState<StatsSortMode>('latest');
  const [isFilterPanelOpen, setIsFilterPanelOpen] = useState(false);
  const [isExcludedPanelOpen, setIsExcludedPanelOpen] = useState(false);
  const [expandedSectionKey, setExpandedSectionKey] = useState<string | null>(null);
  const [expandedCategoryKey, setExpandedCategoryKey] = useState<string | null>(null);
  const [expandedMerchantKey, setExpandedMerchantKey] = useState<string | null>(null);
  const [categoryBreakdownExpanded, setCategoryBreakdownExpanded] = useState<Record<string, boolean>>({});
  const [merchantBreakdownExpanded, setMerchantBreakdownExpanded] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setSelectedDate(initialDate);
  }, [initialDate]);

  useEffect(() => {
    if (excludedSubCategoryKeys.length === 0) {
      setIsExcludedPanelOpen(false);
    }
  }, [excludedSubCategoryKeys]);

  const excludedSubCategorySet = useMemo(
    () => new Set(excludedSubCategoryKeys),
    [excludedSubCategoryKeys]
  );

  const toggleExcludeSubCategory = (categoryId: string, subCategoryId: string) => {
    const key = buildSubCategoryExclusionKey(categoryId, subCategoryId);
    onExcludedSubCategoryKeysChange(
      excludedSubCategoryKeys.includes(key)
        ? excludedSubCategoryKeys.filter((item) => item !== key)
        : [...excludedSubCategoryKeys, key]
    );
  };

  const removeExcludedSubCategory = (key: string) => {
    onExcludedSubCategoryKeysChange(excludedSubCategoryKeys.filter((item) => item !== key));
  };

  const clearAllExcludedSubCategories = () => {
    onExcludedSubCategoryKeysChange([]);
  };

  // Trend mode widens the scope to a rolling window; every filter below then
  // applies to whichever scope is active, so switching tabs never silently
  // changes what the tag and payment-method choices mean.
  const periodTransactions = useMemo(
    () => {
      if (viewMode === 'trend') {
        return getTrendWindowTransactions(transactions, selectedDate, TREND_MONTH_COUNT);
      }
      return periodMode === 'month'
        ? getMonthTransactions(transactions, selectedDate)
        : getYearTransactions(transactions, selectedDate);
    },
    [transactions, selectedDate, periodMode, viewMode]
  );

  // Everything downstream — filter options, totals, breakdowns, expanded
  // details — reads this list, so a transaction dated later than now cannot
  // reappear in one section after being dropped from another.
  const eligiblePeriodTransactions = useMemo(
    () => (
      excludeFutureTransactions
        ? filterTransactionsThroughTimestamp(periodTransactions, toEpochSeconds(Date.now()))
        : periodTransactions
    ),
    [periodTransactions, excludeFutureTransactions]
  );

  const hiddenFutureCount = periodTransactions.length - eligiblePeriodTransactions.length;

  const periodTags = useMemo(
    () => getMonthTags(eligiblePeriodTransactions),
    [eligiblePeriodTransactions]
  );

  // Drop only the tags the new period no longer offers; the still-valid part of
  // the selection survives a month/year switch. Returning the previous array
  // when nothing changed keeps the identity stable for downstream effects.
  useEffect(() => {
    if (keepCombination) return;
    setSelectedTags((prev) => {
      const next = prev.filter((tag) => periodTags.includes(tag));
      return next.length === prev.length ? prev : next;
    });
  }, [keepCombination, periodTags]);

  const periodPaymentMethods = useMemo(() => {
    const methodSet = new Set<PaymentMethod>();
    eligiblePeriodTransactions.forEach((tx) => {
      if (tx.paymentMethod) {
        methodSet.add(tx.paymentMethod as PaymentMethod);
      }
    });
    return Array.from(methodSet);
  }, [eligiblePeriodTransactions]);

  useEffect(() => {
    if (keepCombination) return;
    if (selectedPaymentMethod && !periodPaymentMethods.includes(selectedPaymentMethod)) {
      setSelectedPaymentMethod('');
    }
  }, [keepCombination, periodPaymentMethods, selectedPaymentMethod]);

  // Only categories the period actually contains get a chip; the full CATEGORIES
  // table would fill the row with options that can never match anything.
  const periodCategoryIds = useMemo(() => {
    const categoryIdSet = new Set<string>();
    eligiblePeriodTransactions.forEach((tx) => {
      categoryIdSet.add(tx.categoryId || '');
    });
    return Array.from(categoryIdSet).sort(compareCategoryIdsByCatalogOrder);
  }, [eligiblePeriodTransactions]);

  // Same survival rule as tags: drop only what the new period stopped offering.
  useEffect(() => {
    if (keepCombination) return;
    setSelectedCategoryIds((prev) => {
      const next = prev.filter((categoryId) => periodCategoryIds.includes(categoryId));
      return next.length === prev.length ? prev : next;
    });
  }, [keepCombination, periodCategoryIds]);

  const current = { tags: selectedTags, categories: selectedCategoryIds, payment: selectedPaymentMethod };
  const unavailable = keepCombination && !available(current, periodTags, periodCategoryIds, periodPaymentMethods);
  const applyFilter = ({ tags, categories, payment }: StatsFilter) => {
    setKeepCombination(true);
    setSelectedTags(tags);
    setSelectedCategoryIds(categories);
    setSelectedPaymentMethod(payment);
  };

  const selectedCategoryIdSet = useMemo(
    () => new Set(selectedCategoryIds),
    [selectedCategoryIds]
  );

  useEffect(() => {
    setExpandedSectionKey(null);
    setExpandedCategoryKey(null);
    setExpandedMerchantKey(null);
  }, [
    selectedDate,
    selectedTags,
    selectedPaymentMethod,
    selectedCategoryIds,
    excludeFutureTransactions,
    periodMode,
    viewMode,
  ]);

  const filteredTransactions = useMemo(
    () => unavailable ? [] : filterTransactionsByTags(eligiblePeriodTransactions, selectedTags).filter((tx) => {
      if (selectedPaymentMethod && tx.paymentMethod !== selectedPaymentMethod) return false;
      if (selectedCategoryIdSet.size > 0 && !selectedCategoryIdSet.has(tx.categoryId || '')) {
        return false;
      }
      if (excludedSubCategorySet.size > 0) {
        const exclusionKey = buildSubCategoryExclusionKey(
          tx.categoryId || '',
          tx.subCategoryId || ''
        );
        if (excludedSubCategorySet.has(exclusionKey)) return false;
      }
      return true;
    }),
    [
      unavailable,
      eligiblePeriodTransactions,
      selectedTags,
      selectedPaymentMethod,
      selectedCategoryIdSet,
      excludedSubCategorySet,
    ]
  );

  const statsByCurrency = useMemo(
    () => getStatsByCurrency(filteredTransactions),
    [filteredTransactions]
  );

  const categoryStats = useMemo(
    () => getCategoryStats(filteredTransactions),
    [filteredTransactions]
  );

  const categoryStatsByCurrency = useMemo(() => {
    const grouped = categoryStats.reduce((acc, item) => {
      if (!acc[item.currency]) {
        acc[item.currency] = { income: [], expense: [] };
      }

      if (item.type === '收入') {
        acc[item.currency].income.push(item);
      } else {
        acc[item.currency].expense.push(item);
      }

      return acc;
    }, {} as Record<string, CategoryStatsByCurrency>);

    Object.values(grouped).forEach((item) => {
      item.income.sort(compareCategoryStatsItems);
      item.expense.sort(compareCategoryStatsItems);
    });

    return grouped;
  }, [categoryStats]);

  const merchantStats = useMemo(
    () => getMerchantStats(filteredTransactions),
    [filteredTransactions]
  );

  const merchantStatsByCurrency = useMemo(() => {
    return merchantStats.reduce((acc, item) => {
      if (!acc[item.currency]) {
        acc[item.currency] = { income: [], expense: [] };
      }

      if (item.type === '收入') {
        acc[item.currency].income.push(item);
      } else {
        acc[item.currency].expense.push(item);
      }

      return acc;
    }, {} as Record<string, MerchantStatsByCurrency>);
  }, [merchantStats]);

  const currencies = Object.keys(statsByCurrency);

  const formatStatAmount = (value: number, currency: string) => (
    formatCurrencyAmount(value, currency, { withSpace: true })
  );
  const sortTransactions = (items: Transaction[]) => [...items].sort((a, b) => {
    if (sortMode === 'amount-desc') {
      const amountOrder = a.type === '支出'
        ? a.amount - b.amount
        : b.amount - a.amount;
      if (amountOrder !== 0) return amountOrder;
    }
    return b.timestamp - a.timestamp;
  });
  const monthNavButtonClassName = 'pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-[#24273c]/80 text-gray-300 shadow-lg transition-all hover:text-white active:scale-90';
  const getSectionKey = (currency: string, type: TransactionType) => `${currency}:${type}`;
  const getCategoryKey = (item: CategoryStatsItem) => `${item.currency}:${item.type}:${item.categoryId}`;
  const getMerchantKey = (item: MerchantStatsItem) => (
    `${item.currency}:${item.type}:${item.merchant.toLocaleLowerCase()}`
  );
  const isTrendView = viewMode === 'trend';
  // The trend window always steps a month at a time, so the year granularity
  // only exists in the summary view.
  const isMonthStep = isTrendView || periodMode === 'month';
  const periodLabel = isMonthStep
    ? format(selectedDate, 'yyyy 年 MM 月')
    : format(selectedDate, 'yyyy 年');
  const trendRangeLabel = `${format(subMonths(selectedDate, TREND_MONTH_COUNT - 1), 'yyyy/M')} – ${format(selectedDate, 'yyyy/M')}`;
  const periodScopeLabel = isTrendView
    ? `近 ${TREND_MONTH_COUNT} 個月`
    : periodMode === 'month' ? '這個月份' : '這個年份';
  const selectedSortLabel = sortMode === 'latest' ? '日期' : '金額';
  const hasExclusions = excludedSubCategoryKeys.length > 0;
  // The exclusion counts as an active filter only while it actually withholds
  // something. It defaults to on, so flagging it unconditionally would leave the
  // filter button lit for every user who has no future-dated transaction.
  const hasActiveFilters = selectedTags.length > 0
    || Boolean(selectedPaymentMethod)
    || selectedCategoryIds.length > 0
    || hiddenFutureCount > 0
    || hasExclusions;
  // A single tag is short enough to spell out; more than one would overflow the
  // badge at iPhone width, so it collapses to a count.
  const selectedTagsLabel = selectedTags.length === 0
    ? null
    : selectedTags.length === 1
      ? `#${selectedTags[0]}`
      : `${selectedTags.length} 個 tag`;
  // Category names are long enough that two spelled out would overflow the badge
  // at iPhone width, so the same collapse rule as tags applies.
  const selectedCategoriesLabel = selectedCategoryIds.length === 0
    ? null
    : selectedCategoryIds.length === 1
      ? getCategoryName(selectedCategoryIds[0])
      : `${selectedCategoryIds.length} 個類別`;
  const activeFilterSegments = [
    selectedTagsLabel,
    selectedPaymentMethod || null,
    selectedCategoriesLabel,
    hiddenFutureCount > 0 ? '排除未來' : null,
    hasExclusions ? `排除 ${excludedSubCategoryKeys.length} 個子類別` : null,
  ].filter((segment): segment is string => Boolean(segment));
  const activeFilterFullLabel = hasActiveFilters
    ? activeFilterSegments.join(' · ')
    : '全部交易';
  // Three or more segments no longer fit beside the currency code at iPhone
  // width, so the badge shows a count; the full label stays in the tooltip.
  const activeFilterBadgeLabel = activeFilterSegments.length >= ACTIVE_FILTER_COLLAPSE_THRESHOLD
    ? `${activeFilterSegments.length} 項篩選`
    : activeFilterFullLabel;
  const movePeriod = (direction: -1 | 1) => {
    setSelectedDate((prev) => (
      isMonthStep
        ? addMonths(prev, direction)
        : addYears(prev, direction)
    ));
  };
  const toggleTag = (tag: string) => {
    setKeepCombination(false);
    setSelectedTags((prev) => (
      prev.includes(tag) ? prev.filter((item) => item !== tag) : [...prev, tag]
    ));
  };
  const clearSelectedTags = () => {
    setKeepCombination(false);
    setSelectedTags([]);
  };
  const toggleCategory = (categoryId: string) => {
    setKeepCombination(false);
    setSelectedCategoryIds((prev) => (
      prev.includes(categoryId)
        ? prev.filter((item) => item !== categoryId)
        : [...prev, categoryId]
    ));
  };
  const clearSelectedCategories = () => {
    setKeepCombination(false);
    setSelectedCategoryIds([]);
  };
  const toggleSortMode = () => {
    setSortMode((prev) => (prev === 'latest' ? 'amount-desc' : 'latest'));
  };
  const toggleCategoryBreakdownExpanded = (currency: string) => {
    setCategoryBreakdownExpanded((prev) => ({ ...prev, [currency]: !prev[currency] }));
  };
  const toggleMerchantBreakdownExpanded = (currency: string) => {
    setMerchantBreakdownExpanded((prev) => ({ ...prev, [currency]: !prev[currency] }));
  };
  const renderMerchantStatsGroup = (
    type: TransactionType,
    items: MerchantStatsItem[],
    typeTotal: number,
    currency: string
  ) => {
    const isIncome = type === '收入';
    const groupCount = items.reduce((sum, item) => sum + item.count, 0);
    const emptyMessage = isIncome ? '沒有收入商家資料' : '沒有支出商家資料';
    const accentColor = isIncome ? '#7A4E5F' : '#427267';

    return (
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className={`text-[10px] font-black uppercase tracking-[0.3em] ${isIncome ? 'text-rose-300/70' : 'text-emerald-300/70'}`}>
            {type}商家
          </p>
          <p className="shrink-0 text-[10px] font-black text-gray-500">
            {groupCount} 筆
          </p>
        </div>

        {items.length > 0 ? (
          <div className="space-y-2">
            {items.map((item) => {
              const merchantKey = getMerchantKey(item);
              const isExpanded = expandedMerchantKey === merchantKey;
              const percentage = typeTotal > 0
                ? Math.round((item.total / typeTotal) * 100)
                : 0;
              const sortedItemTransactions = sortTransactions(item.transactions);

              return (
                <div key={merchantKey}>
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedSectionKey(null);
                      setExpandedCategoryKey(null);
                      setExpandedMerchantKey((prev) => (prev === merchantKey ? null : merchantKey));
                    }}
                    className={`w-full rounded-2xl border p-3 text-left transition-all active:scale-[0.99] ${
                      isExpanded
                        ? 'rounded-b-none border-b-0 border-cyan-300/25 bg-cyan-500/10'
                        : 'border-white/8 bg-white/[0.035] hover:border-white/15 hover:bg-white/[0.055]'
                    }`}
                    aria-expanded={isExpanded}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-lg"
                        style={{ backgroundColor: accentColor }}
                      >
                        <Store size={20} color="white" strokeWidth={2.5} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-black text-gray-100">{item.merchant}</p>
                        <p className="mt-1 text-[11px] font-bold text-gray-500">
                          {item.count} 筆 · {percentage}%
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right">
                          <p className={`text-sm font-black tabular-nums ${isIncome ? 'text-rose-300' : 'text-emerald-300'}`}>
                            {isIncome ? '+' : '-'}{formatStatAmount(item.total, currency)}
                          </p>
                          <p className="mt-1 text-[9px] font-black text-gray-600">
                            {formatStatAmount(typeTotal, currency)}
                          </p>
                        </div>
                        <ChevronDown
                          size={16}
                          className={`text-gray-500 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                          strokeWidth={2.4}
                        />
                      </div>
                    </div>

                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/5">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, percentage)}%`,
                          backgroundColor: accentColor,
                        }}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="rounded-2xl rounded-t-none border border-t-0 border-cyan-300/25 bg-cyan-500/[0.06] p-2.5">
                      <div className="overflow-hidden rounded-[1.2rem] border border-white/8 bg-[#1b1f31]/85">
                        {sortedItemTransactions.length > 0 ? (
                          sortedItemTransactions.map((transaction) => (
                            <TransactionItem
                              key={transaction.id}
                              transaction={transaction}
                              onClick={onTransactionClick}
                              paymentMethodDisplayMode={paymentMethodDisplayMode}
                              showDateTime
                              dateTimeDisplayMode="compact"
                            />
                          ))
                        ) : (
                          <div className="px-5 py-6 text-center text-sm font-bold text-gray-500">
                            沒有符合條件的交易項目
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.025] px-4 py-5 text-center text-xs font-bold text-gray-500">
            {emptyMessage}
          </div>
        )}
      </div>
    );
  };
  const renderCategoryStatsGroup = (
    type: TransactionType,
    items: CategoryStatsItem[],
    typeTotal: number,
    currency: string
  ) => {
    const isIncome = type === '收入';
    const groupCount = items.reduce((sum, item) => sum + item.count, 0);
    const emptyMessage = isIncome ? '沒有收入類別資料' : '沒有支出類別資料';

    return (
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className={`text-[10px] font-black uppercase tracking-[0.3em] ${isIncome ? 'text-rose-300/70' : 'text-emerald-300/70'}`}>
            {type}類別
          </p>
          <p className="shrink-0 text-[10px] font-black text-gray-500">
            {groupCount} 筆
          </p>
        </div>

        {items.length > 0 ? (
          <div className="space-y-2">
            {items.map((item) => {
              const categoryKey = getCategoryKey(item);
              const categoryName = getCategoryName(item.categoryId);
              const categoryColor = getCategoryColor(item.categoryId);
              const IconComp = categoryIconMap[getCategoryIconName(item.categoryId)] || MoreHorizontal;
              const isExpanded = expandedCategoryKey === categoryKey;
              const percentage = typeTotal > 0
                ? Math.round((item.total / typeTotal) * 100)
                : 0;
              const sortedItemTransactions = sortTransactions(item.transactions);

              return (
                <div key={categoryKey}>
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedSectionKey(null);
                      setExpandedMerchantKey(null);
                      setExpandedCategoryKey((prev) => (prev === categoryKey ? null : categoryKey));
                    }}
                    className={`w-full rounded-2xl border p-3 text-left transition-all active:scale-[0.99] ${
                      isExpanded
                        ? 'rounded-b-none border-b-0 border-cyan-300/25 bg-cyan-500/10'
                        : 'border-white/8 bg-white/[0.035] hover:border-white/15 hover:bg-white/[0.055]'
                    }`}
                    aria-expanded={isExpanded}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl shadow-lg"
                        style={{ backgroundColor: categoryColor }}
                      >
                        <IconComp size={20} color="white" strokeWidth={2.5} />
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-black text-gray-100">{categoryName}</p>
                        <p className="mt-1 text-[11px] font-bold text-gray-500">
                          {item.count} 筆 · {percentage}%
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right">
                          <p className={`text-sm font-black tabular-nums ${isIncome ? 'text-rose-300' : 'text-emerald-300'}`}>
                            {isIncome ? '+' : '-'}{formatStatAmount(item.total, currency)}
                          </p>
                          <p className="mt-1 text-[9px] font-black text-gray-600">
                            {formatStatAmount(typeTotal, currency)}
                          </p>
                        </div>
                        <ChevronDown
                          size={16}
                          className={`text-gray-500 transition-transform ${isExpanded ? 'rotate-180' : ''}`}
                          strokeWidth={2.4}
                        />
                      </div>
                    </div>

                    <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/5">
                      <div
                        className="h-full rounded-full"
                        style={{
                          width: `${Math.min(100, percentage)}%`,
                          backgroundColor: categoryColor,
                        }}
                      />
                    </div>
                  </button>

                  {isExpanded && (
                    <div className="space-y-3 rounded-2xl rounded-t-none border border-t-0 border-cyan-300/25 bg-cyan-500/[0.06] p-2.5">
                      {item.subcategories.length > 0 && (
                        <div className="space-y-2">
                          <p className="px-1 text-[10px] font-black uppercase tracking-[0.3em] text-gray-500">
                            {categoryName}的子類別
                          </p>
                          {item.subcategories.map((subItem) => {
                            const subCategoryDisplayName = getSubCategoryName(item.categoryId, subItem.subCategoryId);
                            const subPercentage = item.total > 0
                              ? Math.round((subItem.total / item.total) * 100)
                              : 0;

                            return (
                              <div
                                key={`${categoryKey}:${subItem.subCategoryId || 'none'}`}
                                className="rounded-2xl bg-white/[0.045] px-4 py-3"
                              >
                                <div className="flex items-center justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-black text-gray-100">
                                      {subCategoryDisplayName}
                                    </p>
                                    <p className="mt-1 text-xs font-bold text-gray-500">
                                      {subItem.count} 筆 · {subPercentage}%
                                    </p>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-3">
                                    <p className="text-sm font-black tabular-nums text-gray-200">
                                      {formatStatAmount(subItem.total, currency)}
                                    </p>
                                    <button
                                      type="button"
                                      onClick={() => toggleExcludeSubCategory(item.categoryId, subItem.subCategoryId)}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/5 text-gray-400 transition-all hover:border-white/20 hover:bg-white/10 hover:text-white active:scale-90"
                                      aria-label={`從統計排除 ${subCategoryDisplayName}`}
                                      title={`從統計排除 ${subCategoryDisplayName}`}
                                    >
                                      <EyeOff size={14} strokeWidth={2.3} />
                                    </button>
                                  </div>
                                </div>
                                <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-white/5">
                                  <div
                                    className="h-full rounded-full"
                                    style={{
                                      width: `${Math.min(100, subPercentage)}%`,
                                      backgroundColor: categoryColor,
                                    }}
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div className="space-y-2">
                        <p className="px-1 text-[10px] font-black uppercase tracking-[0.3em] text-gray-500">
                          {categoryName}的交易明細
                        </p>
                        <div className="overflow-hidden rounded-[1.2rem] border border-white/8 bg-[#1b1f31]/85">
                          {sortedItemTransactions.length > 0 ? (
                            sortedItemTransactions.map((transaction) => (
                              <TransactionItem
                                key={transaction.id}
                                transaction={transaction}
                                onClick={onTransactionClick}
                                paymentMethodDisplayMode={paymentMethodDisplayMode}
                                showDateTime
                                dateTimeDisplayMode="compact"
                              />
                            ))
                          ) : (
                            <div className="px-5 py-6 text-center text-sm font-bold text-gray-500">
                              沒有符合條件的交易項目
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.025] px-4 py-5 text-center text-xs font-bold text-gray-500">
            {emptyMessage}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#1a1c2c] text-slate-200">
      <PageHeader
        title="統計"
        leftAction={<ArrowLeft size={26} />}
        onLeftAction={onBack}
      />

      <div className="flex-1 overflow-y-auto">
        <div className="border-b border-white/5 px-5 py-4">
          <div className="rounded-2xl border border-white/10 bg-[#24273c]/80 p-3 shadow-lg">
            <div className="mb-2 grid grid-cols-2 gap-2 rounded-xl bg-[#1f2334]/80 p-1">
              {[
                { id: 'summary', label: '總覽' },
                { id: 'trend', label: '趨勢' },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setViewMode(option.id as StatsViewMode)}
                  className={`rounded-[0.9rem] px-3 py-2 text-sm font-black transition-all ${
                    viewMode === option.id
                      ? 'bg-cyan-500/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className={`grid grid-cols-2 gap-2 rounded-xl bg-[#1f2334]/80 p-1 ${isTrendView ? 'hidden' : ''}`}>
              {[
                { id: 'month', label: '月份' },
                { id: 'year', label: '年份' },
              ].map((option) => (
                <button
                  key={option.id}
                  type="button"
                  onClick={() => setPeriodMode(option.id as StatsPeriodMode)}
                  className={`rounded-[0.9rem] px-3 py-2 text-sm font-black transition-all ${
                    periodMode === option.id
                      ? 'bg-cyan-500/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                      : 'text-gray-400 hover:text-white'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>

            <div className="my-3 h-px bg-white/8" />

            <div className="flex items-center justify-between">
              <button
                onClick={() => movePeriod(-1)}
                className={monthNavButtonClassName}
                aria-label={isMonthStep ? '切換到上個月' : '切換到上一年'}
                title={isMonthStep ? '上個月' : '上一年'}
              >
                <ChevronLeft size={18} />
              </button>
              <div className="min-w-0 text-center">
                <p className="text-xl font-black tracking-tight text-white">{periodLabel}</p>
                {isTrendView && (
                  <p className="mt-1 text-[10px] font-black uppercase tracking-[0.25em] text-gray-500">
                    {trendRangeLabel}
                  </p>
                )}
              </div>
              <button
                onClick={() => movePeriod(1)}
                className={monthNavButtonClassName}
                aria-label={isMonthStep ? '切換到下個月' : '切換到下一年'}
                title={isMonthStep ? '下個月' : '下一年'}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        </div>

        <div className="border-b border-white/5 px-5 py-4">
          <div className="flex items-center justify-end gap-2">
            {hasExclusions && (
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={() => setIsExcludedPanelOpen((prev) => !prev)}
                  className="inline-flex h-[34px] items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 text-[10px] font-black text-gray-300 shadow-lg transition-all hover:text-white active:scale-[0.99]"
                  aria-expanded={isExcludedPanelOpen}
                  aria-label={isExcludedPanelOpen ? '收合已排除子類別' : '展開已排除子類別'}
                >
                  <EyeOff size={12} strokeWidth={2.3} />
                  排除 {excludedSubCategoryKeys.length}
                </button>
              </div>
            )}

            <div className="flex items-center">
              <button
                type="button"
                onClick={() => setIsFilterPanelOpen((prev) => !prev)}
                className="inline-flex h-[34px] w-[34px] items-center justify-center rounded-full border border-white/10 bg-white/5 text-gray-300 shadow-lg transition-all hover:text-white active:scale-[0.99]"
                aria-expanded={isFilterPanelOpen}
                aria-label={isFilterPanelOpen ? '收合篩選' : '展開篩選'}
              >
                <Filter size={14} strokeWidth={2.3} />
              </button>
            </div>

            <div className={`items-center ${isTrendView ? 'hidden' : 'flex'}`}>
              <button
                type="button"
                onClick={toggleSortMode}
                className="inline-flex h-[34px] items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 text-[10px] font-black text-gray-300 shadow-lg transition-all hover:text-white active:scale-[0.99]"
                aria-label={`切換排序，目前為${selectedSortLabel}`}
              >
                <ArrowDownUp size={12} strokeWidth={2.3} />
                {selectedSortLabel}
              </button>
            </div>
          </div>

          {unavailable && (
            <div role="status" className="mt-3 flex items-center justify-between gap-2 text-xs text-amber-200">
              本期缺少部分條件，常用篩選無結果
              <button type="button" className="shrink-0 py-2" onClick={() => {
                setKeepCombination(false);
                setSelectedTags([]);
                setSelectedCategoryIds([]);
                setSelectedPaymentMethod('');
              }}>清除篩選</button>
            </div>
          )}
          {isFilterPanelOpen && (
            <div className="mt-3 rounded-2xl border border-white/10 bg-[#24273c]/70 px-4 py-4 shadow-lg">
              <div className="space-y-4">
                <SavedFilters current={current} categoryName={getCategoryName} apply={applyFilter} />
                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.35em] text-gray-500">TAG</p>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    <button
                      type="button"
                      disabled={unavailable}
                      onClick={clearSelectedTags}
                      aria-pressed={selectedTags.length === 0}
                      className={`shrink-0 rounded-full border px-3 py-2 text-xs font-black transition-all ${
                        selectedTags.length === 0
                          ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                          : 'border-white/10 bg-white/5 text-gray-400 hover:text-white'
                      }`}
                    >
                      全部
                    </button>
                    {periodTags.map((tag) => {
                      const isSelected = selectedTags.includes(tag);

                      return (
                        <button
                          key={tag}
                          type="button"
                          disabled={unavailable}
                          onClick={() => toggleTag(tag)}
                          aria-pressed={isSelected}
                          className={`shrink-0 rounded-full border px-3 py-2 text-xs font-black transition-all ${
                            isSelected
                              ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                              : 'border-white/10 bg-white/5 text-gray-400 hover:text-white'
                          }`}
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.35em] text-gray-500">支付方式</p>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    <button
                      type="button"
                      disabled={unavailable}
                      onClick={() => { setKeepCombination(false); setSelectedPaymentMethod(''); }}
                      className={`shrink-0 rounded-full border px-3 py-2 text-xs font-black transition-all ${
                        selectedPaymentMethod === ''
                          ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                          : 'border-white/10 bg-white/5 text-gray-400 hover:text-white'
                      }`}
                    >
                      全部
                    </button>
                    {periodPaymentMethods.map((paymentMethod) => (
                      <button
                        key={paymentMethod}
                        type="button"
                        disabled={unavailable}
                        onClick={() => { setKeepCombination(false); setSelectedPaymentMethod(paymentMethod); }}
                        className={`shrink-0 rounded-full border px-3 py-2 text-xs font-black transition-all ${
                          selectedPaymentMethod === paymentMethod
                            ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                            : 'border-white/10 bg-white/5 text-gray-400 hover:text-white'
                        }`}
                      >
                        {paymentMethod}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.35em] text-gray-500">類別</p>
                  <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
                    <button
                      type="button"
                      disabled={unavailable}
                      onClick={clearSelectedCategories}
                      aria-pressed={selectedCategoryIds.length === 0}
                      className={`shrink-0 rounded-full border px-3 py-2 text-xs font-black transition-all ${
                        selectedCategoryIds.length === 0
                          ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                          : 'border-white/10 bg-white/5 text-gray-400 hover:text-white'
                      }`}
                    >
                      全部
                    </button>
                    {periodCategoryIds.map((categoryId) => {
                      const isSelected = selectedCategoryIds.includes(categoryId);

                      return (
                        <button
                          key={categoryId || 'uncategorized'}
                          type="button"
                          disabled={unavailable}
                          onClick={() => toggleCategory(categoryId)}
                          aria-pressed={isSelected}
                          className={`shrink-0 rounded-full border px-3 py-2 text-xs font-black transition-all ${
                            isSelected
                              ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                              : 'border-white/10 bg-white/5 text-gray-400 hover:text-white'
                          }`}
                        >
                          {getCategoryName(categoryId)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <p className="mb-2 text-[10px] font-black uppercase tracking-[0.35em] text-gray-500">時間範圍</p>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={excludeFutureTransactions}
                    onClick={() => setExcludeFutureTransactions((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-left transition-all hover:border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/50 active:scale-[0.99]"
                  >
                    <span className="min-w-0">
                      <span className="block text-xs font-black text-gray-300">排除未來交易</span>
                      <span className="mt-0.5 block text-[10px] font-black text-gray-500">
                        {excludeFutureTransactions ? '已排除未來交易' : '包含未來交易'}
                      </span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={`relative h-6 w-11 shrink-0 rounded-full border transition-all ${
                        excludeFutureTransactions
                          ? 'border-cyan-400/40 bg-cyan-500/15 shadow-[0_0_16px_rgba(34,211,238,0.12)]'
                          : 'border-white/10 bg-white/10'
                      }`}
                    >
                      <span
                        className={`absolute left-1 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full transition-transform ${
                          excludeFutureTransactions ? 'translate-x-5 bg-cyan-200' : 'translate-x-0 bg-gray-500'
                        }`}
                      />
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {hasExclusions && isExcludedPanelOpen && (
            <div className="mt-3 rounded-2xl border border-white/10 bg-[#24273c]/70 px-4 py-3 shadow-lg">
              <div className="mb-2 flex items-center justify-between gap-3">
                <p className="text-[10px] font-black uppercase tracking-[0.35em] text-gray-500">
                  已排除子類別 · {excludedSubCategoryKeys.length}
                </p>
                <button
                  type="button"
                  onClick={clearAllExcludedSubCategories}
                  className="shrink-0 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[10px] font-black text-gray-300 transition-all hover:text-white active:scale-95"
                >
                  清除全部
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {excludedSubCategoryKeys.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => removeExcludedSubCategory(key)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-black text-gray-300 transition-all hover:text-white active:scale-95"
                    aria-label={`取消排除 ${getExclusionDisplayLabel(key)}`}
                    title={`取消排除 ${getExclusionDisplayLabel(key)}`}
                  >
                    <span className="max-w-[160px] truncate">{getExclusionDisplayLabel(key)}</span>
                    <X size={12} strokeWidth={2.5} />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-5">
          {currencies.length > 0 ? (
            <div className="space-y-4">
              {currencies.map((currency) => {
                const stats = statsByCurrency[currency];
                const incomeTransactions = sortTransactions(
                  filteredTransactions.filter((tx) => tx.currency === currency && tx.type === '收入')
                );
                const expenseTransactions = sortTransactions(
                  filteredTransactions.filter((tx) => tx.currency === currency && tx.type === '支出')
                );
                const activeSectionKey = expandedSectionKey;
                const currencyCategoryStats = categoryStatsByCurrency[currency] || { income: [], expense: [] };
                const currencyMerchantStats = merchantStatsByCurrency[currency] || { income: [], expense: [] };
                const hasIncome = stats.income > 0;
                const categoryCount = (hasIncome ? currencyCategoryStats.income.length : 0) + currencyCategoryStats.expense.length;
                const merchantCount = (hasIncome ? currencyMerchantStats.income.length : 0) + currencyMerchantStats.expense.length;
                const isCategoryBreakdownExpanded = Boolean(categoryBreakdownExpanded[currency]);
                const isMerchantBreakdownExpanded = Boolean(merchantBreakdownExpanded[currency]);
                const categoryBreakdownContentId = `category-breakdown-${currency}`;
                const merchantBreakdownContentId = `merchant-breakdown-${currency}`;

                return (
                  <section
                    key={currency}
                    className="rounded-[1.6rem] border border-white/8 bg-[linear-gradient(180deg,rgba(36,39,60,0.95),rgba(20,24,39,0.95))] p-5 shadow-[0_18px_40px_rgba(0,0,0,0.28)]"
                  >
                    <div className="mb-5 flex items-center justify-between">
                      <div>
                        <p className="text-[10px] font-black uppercase tracking-[0.35em] text-gray-500">幣別</p>
                        <h2 className="mt-1 text-2xl font-black tracking-tight text-white">{currency}</h2>
                      </div>
                      <div
                        className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[10px] font-black tracking-normal text-gray-400"
                        title={activeFilterFullLabel}
                        aria-label={activeFilterFullLabel}
                      >
                        {activeFilterBadgeLabel}
                      </div>
                    </div>

                    {isTrendView ? (
                      <MonthlyTrendChart
                        transactions={filteredTransactions}
                        currency={currency}
                        endDate={selectedDate}
                        monthCount={TREND_MONTH_COUNT}
                      />
                    ) : (
                      <>
                    <div className="grid grid-cols-1 gap-3">
                      {hasIncome && (
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedCategoryKey(null);
                            setExpandedMerchantKey(null);
                            setExpandedSectionKey((prev) => prev === getSectionKey(currency, '收入') ? null : getSectionKey(currency, '收入'));
                          }}
                          className={`rounded-2xl border p-4 text-left transition-all active:scale-[0.99] ${
                            activeSectionKey === getSectionKey(currency, '收入')
                              ? 'border-rose-300/30 bg-rose-500/15'
                              : 'border-rose-400/15 bg-rose-500/10'
                          }`}
                        >
                          <p className="text-[10px] font-black uppercase tracking-[0.3em] text-rose-300/70">收入</p>
                          <p className="mt-2 text-3xl font-black tracking-tight text-rose-300">
                            +{formatStatAmount(stats.income, currency)}
                          </p>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setExpandedCategoryKey(null);
                          setExpandedMerchantKey(null);
                          setExpandedSectionKey((prev) => prev === getSectionKey(currency, '支出') ? null : getSectionKey(currency, '支出'));
                        }}
                        className={`rounded-2xl border p-4 text-left transition-all active:scale-[0.99] ${
                          activeSectionKey === getSectionKey(currency, '支出')
                            ? 'border-emerald-300/30 bg-emerald-500/15'
                            : 'border-emerald-400/15 bg-emerald-500/10'
                        }`}
                      >
                        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-emerald-300/70">支出</p>
                        <p className="mt-2 text-3xl font-black tracking-tight text-emerald-300">
                          -{formatStatAmount(stats.expense, currency)}
                        </p>
                      </button>
                    </div>

                    {hasIncome && activeSectionKey === getSectionKey(currency, '收入') && (
                      <div className="mt-4 overflow-hidden rounded-[1.2rem] border border-white/8 bg-[#1b1f31]/85">
                        {incomeTransactions.length > 0 ? (
                          incomeTransactions.map((transaction) => (
                            <TransactionItem
                              key={transaction.id}
                              transaction={transaction}
                              onClick={onTransactionClick}
                              paymentMethodDisplayMode={paymentMethodDisplayMode}
                              showDateTime
                              dateTimeDisplayMode="compact"
                            />
                          ))
                        ) : (
                          <div className="px-5 py-6 text-center text-sm font-bold text-gray-500">
                            沒有符合條件的收入項目
                          </div>
                        )}
                      </div>
                    )}

                    {activeSectionKey === getSectionKey(currency, '支出') && (
                      <div className="mt-4 overflow-hidden rounded-[1.2rem] border border-white/8 bg-[#1b1f31]/85">
                        {expenseTransactions.length > 0 ? (
                          expenseTransactions.map((transaction) => (
                            <TransactionItem
                              key={transaction.id}
                              transaction={transaction}
                              onClick={onTransactionClick}
                              paymentMethodDisplayMode={paymentMethodDisplayMode}
                              showDateTime
                              dateTimeDisplayMode="compact"
                            />
                          ))
                        ) : (
                          <div className="px-5 py-6 text-center text-sm font-bold text-gray-500">
                            沒有符合條件的支出項目
                          </div>
                        )}
                      </div>
                    )}

                    {categoryCount > 0 && (
                      <div className="mt-5 border-t border-white/8 pt-5">
                        <button
                          type="button"
                          onClick={() => toggleCategoryBreakdownExpanded(currency)}
                          aria-expanded={isCategoryBreakdownExpanded}
                          aria-controls={categoryBreakdownContentId}
                          className={`flex w-full items-end justify-between gap-3 rounded-2xl border border-transparent px-1 py-1 text-left transition-all hover:border-white/10 hover:bg-white/5 active:scale-[0.99] ${
                            isCategoryBreakdownExpanded ? 'mb-4' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <h3 className="truncate text-lg font-black text-white">依類別彙整</h3>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <div className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[10px] font-black text-gray-400">
                              {categoryCount} 類別
                            </div>
                            <ChevronDown
                              size={18}
                              strokeWidth={2.5}
                              className={`text-gray-400 transition-transform ${isCategoryBreakdownExpanded ? 'rotate-180' : ''}`}
                            />
                          </div>
                        </button>

                        {isCategoryBreakdownExpanded && (
                          <div id={categoryBreakdownContentId} className="space-y-5">
                            {renderCategoryStatsGroup('支出', currencyCategoryStats.expense, stats.expense, currency)}
                            {hasIncome && renderCategoryStatsGroup('收入', currencyCategoryStats.income, stats.income, currency)}
                          </div>
                        )}
                      </div>
                    )}

                    {merchantCount > 0 && (
                      <div className="mt-5 border-t border-white/8 pt-5">
                        <button
                          type="button"
                          onClick={() => toggleMerchantBreakdownExpanded(currency)}
                          aria-expanded={isMerchantBreakdownExpanded}
                          aria-controls={merchantBreakdownContentId}
                          className={`flex w-full items-end justify-between gap-3 rounded-2xl border border-transparent px-1 py-1 text-left transition-all hover:border-white/10 hover:bg-white/5 active:scale-[0.99] ${
                            isMerchantBreakdownExpanded ? 'mb-4' : ''
                          }`}
                        >
                          <div className="min-w-0">
                            <h3 className="truncate text-lg font-black text-white">依商家彙整</h3>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <div className="rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[10px] font-black text-gray-400">
                              {merchantCount} 商家
                            </div>
                            <ChevronDown
                              size={18}
                              strokeWidth={2.5}
                              className={`text-gray-400 transition-transform ${isMerchantBreakdownExpanded ? 'rotate-180' : ''}`}
                            />
                          </div>
                        </button>

                        {isMerchantBreakdownExpanded && (
                          <div id={merchantBreakdownContentId} className="space-y-5">
                            {currencyMerchantStats.expense.length > 0 && (
                              renderMerchantStatsGroup('支出', currencyMerchantStats.expense, stats.expense, currency)
                            )}
                            {hasIncome && currencyMerchantStats.income.length > 0 && (
                              renderMerchantStatsGroup('收入', currencyMerchantStats.income, stats.income, currency)
                            )}
                          </div>
                        )}
                      </div>
                    )}
                      </>
                    )}
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="flex min-h-full flex-col items-center justify-center px-8 text-center">
              <div className="rounded-full border border-white/10 bg-white/5 px-4 py-2 text-[10px] font-black uppercase tracking-[0.35em] text-gray-500">
                {periodLabel}
              </div>
              <p className="mt-6 text-lg font-bold text-gray-300">
                {hasActiveFilters
                  ? `目前篩選在${periodScopeLabel}沒有資料`
                  : `${periodScopeLabel}還沒有任何紀錄`}
              </p>
              <p className="mt-3 text-sm text-gray-500">
                目前摘要顯示為 {formatCurrencyAmount(0, defaultCurrency, { withSpace: true })}。
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default MonthlyStatsPage;
