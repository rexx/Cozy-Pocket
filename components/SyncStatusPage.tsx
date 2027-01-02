import React, { useMemo, useState } from 'react';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { PaymentMethodDisplayMode, Transaction } from '../types';
import { toEpochMillis } from '../time';
import TransactionItem from './TransactionItem';
import PageHeader from './PageHeader';

interface SyncStatusPageProps {
  transactions: Transaction[];
  onClose: () => void;
  onSyncNow: () => Promise<void>;
  isSyncing: boolean;
  isOffline: boolean;
  paymentMethodDisplayMode: PaymentMethodDisplayMode;
  onTransactionClick: (transaction: Transaction) => void;
}

type SyncStatusKey = 'pending' | 'syncing' | 'synced' | 'error';

type SyncFilter = SyncStatusKey | 'actionable' | 'all';

const STATUS_META: Record<SyncStatusKey, { label: string }> = {
  pending: {
    label: '待同步',
  },
  syncing: {
    label: '同步中',
  },
  synced: {
    label: '已同步',
  },
  error: {
    label: '失敗',
  },
};

const getSyncStatusKey = (tx: Transaction): SyncStatusKey => (
  tx.syncStatus === 'syncing'
    ? 'syncing'
    : tx.syncStatus === 'synced'
      ? 'synced'
      : tx.syncStatus === 'error'
        ? 'error'
        : 'pending'
);

const SyncStatusPage: React.FC<SyncStatusPageProps> = ({
  transactions,
  onClose,
  onSyncNow,
  isSyncing,
  isOffline,
  paymentMethodDisplayMode,
  onTransactionClick,
}) => {
  const [filter, setFilter] = useState<SyncFilter>('actionable');

  const groupedCounts = useMemo(() => {
    const counts: Record<SyncStatusKey, number> = { pending: 0, syncing: 0, synced: 0, error: 0 };
    for (const tx of transactions) counts[getSyncStatusKey(tx)]++;
    return counts;
  }, [transactions]);

  const visibleTransactions = useMemo(() => {
    return transactions.filter((tx) => {
      const status = getSyncStatusKey(tx);
      return filter === 'all' || (filter === 'actionable' ? status !== 'synced' : status === filter);
    }).sort((a, b) => toEpochMillis(b.timestamp) - toEpochMillis(a.timestamp));
  }, [filter, transactions]);

  const emptyText = filter === 'actionable' || filter === 'all'
    ? '目前沒有未完成的同步項目'
    : `目前沒有「${STATUS_META[filter].label}」項目`;
  const filterClass = (key: SyncFilter) => (
    `min-h-11 rounded-xl border px-2 py-2 text-center text-xs font-bold ${filter === key
      ? 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
      : 'border-white/10 bg-[#24273c]/60 text-gray-300'}`
  );

  const statusOrder: SyncStatusKey[] = ['pending', 'syncing', 'error', 'synced'];

  return (
    <div className="h-full w-full bg-[#1a1c2c] text-slate-200">
      <div className="h-full flex flex-col">
        <PageHeader
          title="上傳同步"
          leftAction={<ArrowLeft size={26} />}
          onLeftAction={onClose}
          rightSlot={(
            <button
              onClick={onSyncNow}
              disabled={isSyncing || isOffline}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 disabled:opacity-40 disabled:cursor-not-allowed"
              title={isSyncing ? '同步中' : isOffline ? '離線中' : '立即同步'}
              aria-label={isSyncing ? '同步中' : isOffline ? '離線中' : '立即同步'}
            >
              <RefreshCw size={15} className={isSyncing ? 'animate-spin' : ''} />
            </button>
          )}
        />
        <div className="px-4 py-2 border-b border-white/5 bg-[#1e1e2d]">
          <p className="text-[10px] font-bold text-gray-500">待同步與同步結果總覽</p>
        </div>
        {isOffline && (
          <div className="px-4 py-2 border-b border-amber-400/10 bg-amber-500/10 text-[11px] font-bold text-amber-200">
            目前離線，待同步資料會保留在本機，恢復連線後再手動或自動補送。
          </div>
        )}

        <div className="px-4 py-3 border-b border-white/5 grid grid-cols-4 gap-2 bg-[#1c1f30]">
          {statusOrder.map((statusKey) => (
            <button
              key={statusKey}
              type="button"
              className={filterClass(statusKey)}
              aria-pressed={filter === statusKey}
              onClick={() => setFilter(statusKey)}
            >
              {STATUS_META[statusKey].label}
              <span className="block text-sm font-black mt-1 tabular-nums">{groupedCounts[statusKey]}</span>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-2 px-4 pt-3">
          {(['actionable', 'all'] as const).map((key) => (
            <button key={key} type="button" className={filterClass(key)} aria-pressed={filter === key} onClick={() => setFilter(key)}>
              {key === 'all' ? '全部' : '未完成'}
            </button>
          ))}
        </div>

        {groupedCounts.error > 0 && (
          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing || isOffline}
            className="mx-4 mt-3 inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-cyan-500/15 text-xs font-bold text-cyan-200 disabled:opacity-50"
          >
            <RefreshCw size={15} className={isSyncing ? 'animate-spin' : ''} />
            {isOffline ? '離線中，連線後可重試' : isSyncing ? '同步中' : '重新同步所有未完成項目'}
          </button>
        )}

        <div key={filter} className="flex-1 overflow-y-auto no-scrollbar px-4 pt-4">
          {visibleTransactions.length > 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#24273c]/40 overflow-hidden">
              {visibleTransactions.map((tx) => (
                <div key={tx.id} className="border-b border-white/5 last:border-0">
                  <TransactionItem
                    transaction={tx}
                    onClick={onTransactionClick}
                    paymentMethodDisplayMode={paymentMethodDisplayMode}
                    showDateTime
                  />
                  {tx.syncStatus === 'error' && tx.lastSyncError && (
                    <div className="px-4 py-4">
                      <div className="rounded-none border border-rose-400/20 bg-rose-500/10 px-3 py-2">
                        <p className="text-[10px] font-black uppercase tracking-[0.2em] text-rose-200">詳細錯誤</p>
                        <p className="mt-1 break-all text-[11px] font-medium leading-relaxed text-rose-100">
                          {tx.lastSyncError}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-white/10 px-3 py-4 text-[11px] text-gray-600 font-bold text-center">
              {transactions.length === 0 ? '目前沒有同步資料' : emptyText}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default SyncStatusPage;
