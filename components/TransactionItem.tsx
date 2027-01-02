import HistoryValue, { singleLine } from './HistoryValue';
import React from 'react';
import { PaymentMethodDisplayMode, Transaction } from '../types';
import { CATEGORIES, formatCurrencyAmount, getCurrencyDisplay } from '../constants';
import { MoreHorizontal } from 'lucide-react';
import { format } from 'date-fns';
import { toEpochMillis } from '../time';
import { categoryIconMap } from './categoryIcons';
import { getPaymentMethodIcon } from './paymentMethodIcons';

/** `compact` trades the visible year and time for title width; the full value moves to title / aria-label. */
type DateTimeDisplayMode = 'full' | 'compact';

interface TransactionItemProps {
  transaction: Transaction;
  onClick?: (transaction: Transaction) => void;
  showDateTime?: boolean;
  wrapContent?: boolean;
  actionLabel?: string;
  highlights?: Partial<Record<keyof Transaction, string>>;
  otherTags?: string;
  dateTimeDisplayMode?: DateTimeDisplayMode;
  paymentMethodDisplayMode?: PaymentMethodDisplayMode;
  shouldSuppressClick?: () => boolean;
}

const SYNC_STATUS_UI: Record<'pending' | 'syncing' | 'synced' | 'error', { dotClassName: string; title: string }> = {
  pending: {
    title: '待同步',
    dotClassName: 'bg-amber-300'
  },
  syncing: {
    title: '同步中',
    dotClassName: 'border border-gray-400 bg-transparent'
  },
  synced: {
    title: '已同步',
    dotClassName: 'bg-emerald-300'
  },
  error: {
    title: '同步失敗',
    dotClassName: 'bg-rose-300'
  }
};

const TransactionItem: React.FC<TransactionItemProps> = ({
  transaction,
  onClick,
  showDateTime = false,
  wrapContent = false,
  actionLabel,
  highlights,
  otherTags,
  dateTimeDisplayMode = 'full',
  paymentMethodDisplayMode = 'text',
  shouldSuppressClick,
}) => {
  const category = CATEGORIES.find(c => c.id === transaction.categoryId) || CATEGORIES[CATEGORIES.length - 1];
  const subCategory = category.subcategories?.find(s => s.id === transaction.subCategoryId);
  const isIncome = transaction.type === '收入';

  const iconName = (!isIncome && subCategory) ? subCategory.icon : category.icon;
  const IconComp = categoryIconMap[iconName] || MoreHorizontal;

  const highlight = (key: keyof Transaction, value: string, showLabel = false) => {
    const label = highlights?.[key];
    const text = wrapContent ? singleLine(value) : value;
    const content = !label ? text : (
      <mark title={label} className="rounded bg-amber-300/15 text-caution underline decoration-dotted underline-offset-2 box-decoration-clone">
        {(showLabel || !value) && <span>{label}：</span>}
        {text || '未填'}
      </mark>
    );
    return wrapContent && ['name', 'merchant', 'note', 'tags', 'paymentMethod'].includes(key)
      ? <HistoryValue>{content}</HistoryValue> : content;
  };

  const titleKey = transaction.name ? 'name' : transaction.merchant ? 'merchant'
    : subCategory ? 'subCategoryId' : 'categoryId';
  const categoryName = highlights?.categoryId && category.id !== transaction.categoryId
    ? transaction.categoryId : category.name;
  const title = transaction.name || transaction.merchant || subCategory?.name || categoryName;
  const subtitleParts: React.ReactNode[] = [];
  const addDetail = (key: keyof Transaction, value: string, showLabel = false) => {
    if (!value && !highlights?.[key]) return;
    subtitleParts.push(highlight(key, value, showLabel));
  };
  if (highlights?.name && !transaction.name) addDetail('name', '');
  if (titleKey !== 'merchant' && (title !== transaction.merchant || highlights?.merchant)) {
    addDetail('merchant', transaction.merchant || '', true);
  }
  if (highlights?.categoryId && titleKey !== 'categoryId') {
    addDetail('categoryId', categoryName, true);
  }
  if (subCategory && titleKey !== 'subCategoryId' && (title !== subCategory.name || highlights?.subCategoryId)) {
    addDetail('subCategoryId', subCategory.name, true);
  } else if (!subCategory) {
    if (highlights?.subCategoryId) addDetail('subCategoryId', transaction.subCategoryId || '', true);
    if (!highlights?.categoryId && title !== category.name) addDetail('categoryId', category.name);
  }
  if (highlights?.type) addDetail('type', transaction.type, true);
  addDetail('note', transaction.note || '', true);

  const tags = transaction.tags
    ? transaction.tags.split(/\s+/).filter(t => t.length > 0)
    : [];

  const comparedTags = highlights?.tags && otherTags ? new Set(otherTags.split(/\s+/)) : undefined;
  const displayAmount = isIncome ? transaction.amount : -transaction.amount;
  const sign = displayAmount < 0 ? '-' : '';
  const formattedAmount = sign + formatCurrencyAmount(displayAmount, transaction.currency);
  const amount = highlights?.amount || highlights?.currency ? (
    <>
      {sign}{highlights.currency ? highlight('currency', transaction.currency) : getCurrencyDisplay(transaction.currency)}
      {highlight('amount', Math.abs(displayAmount).toLocaleString(undefined, { maximumSignificantDigits: 17 }))}
    </>
  ) : formattedAmount;

  const transactionDate = new Date(toEpochMillis(transaction.timestamp));
  const includeSeconds = wrapContent && (highlights?.timestamp || transactionDate.getSeconds() !== 0);
  const fullDateTime = format(transactionDate, includeSeconds ? 'yyyy-MM-dd HH:mm:ss' : 'yyyy-MM-dd HH:mm');
  const isCompactDate = showDateTime && dateTimeDisplayMode === 'compact';
  const formattedTime = isCompactDate
    ? format(transactionDate, 'MM-dd')
    : showDateTime ? fullDateTime : format(transactionDate, 'HH:mm');
  const syncStatus = transaction.syncStatus || 'pending';
  const syncStatusUi = SYNC_STATUS_UI[syncStatus];
  const paymentMethodIcon = paymentMethodDisplayMode === 'icon'
    ? getPaymentMethodIcon(transaction.paymentMethod ?? '')
    : null;
  const PaymentMethodIcon = paymentMethodIcon;

  const textFit = wrapContent ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'truncate';

  return (
    <div
      role={actionLabel && onClick ? 'button' : undefined}
      aria-label={onClick ? actionLabel : undefined}
      tabIndex={actionLabel && onClick ? 0 : undefined}
      onKeyDown={actionLabel && onClick ? event => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.currentTarget.click();
        }
      } : undefined}
      onClick={() => {
        if (shouldSuppressClick?.()) return;
        onClick?.(transaction);
      }}
      className={`flex items-center gap-4 py-4 px-5 transition-all duration-200 border-b border-edge/5 last:border-0 group ${
        onClick ? 'cursor-pointer active:bg-tint/5' : ''
      }`}
    >
      <div 
        className="w-12 h-12 rounded-2xl flex items-center justify-center shadow-lg transform group-active:scale-90 transition-transform flex-shrink-0"
        style={{ backgroundColor: category.color }}
      >
        <IconComp size={22} color="white" strokeWidth={2.5} />
      </div>
      
      <div className="flex-1 min-w-0">
        <div className={`flex justify-between items-center mb-0.5 ${wrapContent ? 'flex-wrap gap-x-4' : ''}`}>
          <h3 className={`min-w-0 text-title font-bold text-base tracking-tight leading-tight ${textFit}`}>
            {highlight(titleKey, title, titleKey !== 'name')}
          </h3>
          <div className={`flex items-center gap-1.5 flex-shrink-0 ${wrapContent ? 'ml-auto' : 'ml-4'}`}>
            <span
              title={syncStatusUi.title}
              aria-label={syncStatusUi.title}
              className={`inline-block w-1.5 h-1.5 rounded-full ${syncStatusUi.dotClassName}`}
            />
            <span
              title={isCompactDate ? fullDateTime : undefined}
              aria-label={isCompactDate ? fullDateTime : undefined}
              className="text-[10px] text-subtle font-bold tabular-nums whitespace-nowrap"
            >
              {highlight('timestamp', formattedTime)}
            </span>
          </div>
        </div>
        
        <div className={`flex justify-between items-center ${wrapContent ? 'flex-wrap gap-x-4' : ''}`}>
          <p className={`min-w-0 text-hint text-xs font-medium ${textFit} ${wrapContent ? 'flex-auto' : ''}`}>
            {subtitleParts.map((part, index) => (
              <React.Fragment key={index}>{index > 0 && ' · '}{part}</React.Fragment>
            ))}
          </p>
          <div className={`flex items-center gap-2 flex-shrink-0 ${wrapContent ? 'ml-auto max-w-full flex-wrap justify-end [overflow-wrap:anywhere]' : 'ml-4'}`}>
            {PaymentMethodIcon && !highlights?.paymentMethod ? (
              <span
                title={transaction.paymentMethod}
                aria-label={transaction.paymentMethod}
                className="inline-flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md border border-edge/5 bg-tint/5 text-hint"
              >
                <PaymentMethodIcon size={13} strokeWidth={2.5} />
              </span>
            ) : (
              <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-tint/5 text-hint font-black uppercase tracking-widest border border-edge/5">
                {highlight('paymentMethod', transaction.paymentMethod)}
              </span>
            )}
            <span className={`font-black text-lg tabular-nums ${isIncome ? 'text-rose-400 light:text-negative' : 'text-emerald-400 light:text-positive'}`}>
              {amount}
            </span>
          </div>
        </div>

        {(tags.length > 0 || highlights?.tags) && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {!tags.length && <span className="text-[10px] font-bold">{highlight('tags', '')}</span>}
            {tags.map((tag, index) => (
              <span
                key={`${tag}-${index}`}
                className={`max-w-full text-[10px] px-1.5 py-0.5 rounded-md bg-tint/5 text-caption font-bold border border-edge/5 ${textFit}`}
              >
                {comparedTags?.has(tag) ? <HistoryValue>#{tag}</HistoryValue> : highlight('tags', '#' + tag)}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default TransactionItem;
