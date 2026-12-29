import React, { useMemo } from 'react';
import { format } from 'date-fns';
import { formatCurrencyAmount } from '../constants';
import { summarizeTransactions } from '../services/statsService';
import { toEpochMillis } from '../time';
import type { PaymentMethodDisplayMode, Transaction } from '../types';
import TransactionItem from './TransactionItem';
import { sectionPanelClassName } from './settings/SettingsSection';

interface Props {
  heading: string;
  emptyMessage: string;
  transactions: Transaction[];
  paymentMethodDisplayMode: PaymentMethodDisplayMode;
  onTransactionClick: (transaction: Transaction) => void;
}

const Amounts = ({ totals }: { totals: ReturnType<typeof summarizeTransactions>['totals'] }) => (
  <dl className="space-y-2 text-sm tabular-nums">
    {Object.entries(totals).map(([currency, amounts]) => (
      <div key={currency} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <dt className="mr-auto text-xs font-bold text-slate-400">{currency}</dt>
        <dd className="font-bold text-white">支出 {formatCurrencyAmount(amounts.expense, currency)}</dd>
        {amounts.income !== 0 && (
          <dd className="font-bold text-emerald-300">收入 {formatCurrencyAmount(amounts.income, currency)}</dd>
        )}
      </div>
    ))}
  </dl>
);

const Distribution = ({ title, rows }: { title: string; rows: [string, number][] }) => (
  <section className={sectionPanelClassName}>
    <h2 className="mb-3 font-bold">{title}</h2>
    <dl className="space-y-3 text-sm">
      {rows.map(([label, count]) => (
        <div key={label} className="flex items-baseline justify-between gap-3">
          <dt>{label}</dt>
          <dd className="shrink-0 font-bold tabular-nums text-amber-200">{count} 筆</dd>
        </div>
      ))}
    </dl>
  </section>
);

const TransactionSummaryPage: React.FC<Props> = ({ heading, emptyMessage, transactions, paymentMethodDisplayMode, onTransactionClick }) => {
  const summary = useMemo(() => summarizeTransactions(transactions), [transactions]);
  if (!transactions.length) {
    return <p role="status" className={sectionPanelClassName}>{emptyMessage}</p>;
  }

  return (
    <div className="mx-auto max-w-3xl space-y-4 wrap-anywhere">
      <section className={sectionPanelClassName}>
        <h2 className="text-xl font-black text-amber-200">{heading}</h2>
        <p className="mb-5 mt-2 text-xs leading-relaxed text-slate-400">
          全部分類共 {transactions.length} 筆 · 最近交易 {format(toEpochMillis(transactions[0].timestamp), 'yyyy-MM-dd HH:mm')}
        </p>
        <Amounts totals={summary.totals} />
      </section>
      <section className={sectionPanelClassName}>
        <h2 className="font-bold">每月收支</h2>
        <p className="mt-1 text-xs text-slate-400">最近 6 個有交易的月份</p>
        <div className="mt-2 divide-y divide-white/10">
          {summary.months.map(({ month, totals }) => (
            <div key={month} className="space-y-2 py-3 last:pb-0">
              <h3 className="text-xs font-bold text-cyan-200">{month}</h3>
              <Amounts totals={totals} />
            </div>
          ))}
        </div>
      </section>
      <div className="grid gap-4 sm:grid-cols-2">
        <Distribution title="常用類別" rows={summary.categories} />
        <Distribution title="付款方式" rows={summary.payments} />
      </div>
      <section>
        <h2 className="mb-3 pl-2 font-bold">最近交易 · {summary.recent.length} 筆</h2>
        <div className="overflow-hidden rounded-2xl border border-white/10 bg-white/5">
          {summary.recent.map(tx => (
            <TransactionItem key={tx.id} transaction={tx} onClick={onTransactionClick}
              paymentMethodDisplayMode={paymentMethodDisplayMode} showDateTime dateTimeDisplayMode="compact" />
          ))}
        </div>
      </section>
    </div>
  );
};

export default TransactionSummaryPage;
