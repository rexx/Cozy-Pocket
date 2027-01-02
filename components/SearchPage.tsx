import React from 'react';
import { format } from 'date-fns';
import { PaymentMethodDisplayMode, Transaction } from '../types';
import { toEpochMillis } from '../time';
import TransactionItem from './TransactionItem';

interface SearchPageProps {
  searchQuery: string;
  filteredTransactions: Transaction[];
  paymentMethodDisplayMode: PaymentMethodDisplayMode;
  onTransactionClick: (transaction: Transaction) => void;
}

const SearchPage: React.FC<SearchPageProps> = ({
  searchQuery,
  filteredTransactions,
  paymentMethodDisplayMode,
  onTransactionClick,
}) => {
  return (
    <div className="flex-1 overflow-y-auto no-scrollbar overscroll-contain">
      <div className="mt-2 min-h-[calc(100%+1px)] space-y-1">
        {searchQuery.trim() === '' ? (
          <div className="flex flex-col items-center justify-center py-20 px-10 text-center">
            <div className="text-7xl mb-6 grayscale opacity-20 select-none">🔍</div>
            <p className="text-hint font-bold text-lg tracking-tight opacity-60 light:opacity-100">請輸入關鍵字開始搜尋</p>
          </div>
        ) : filteredTransactions.length > 0 ? (
          <>
            <div className="px-5 py-2"><span className="text-[10px] text-cyan-400 light:text-action font-black uppercase tracking-widest">搜尋結果 ({filteredTransactions.length})</span></div>
            {filteredTransactions.map(tx => (
              <div key={tx.id}>
                <div className="px-5 py-1 bg-tint/5 border-l-2 border-cyan-500/50"><span className="text-[10px] text-hint font-bold">{format(new Date(toEpochMillis(tx.timestamp)), 'yyyy-MM-dd')}</span></div>
                <TransactionItem
                  transaction={tx}
                  onClick={onTransactionClick}
                  paymentMethodDisplayMode={paymentMethodDisplayMode}
                />
              </div>
            ))}
          </>
        ) : (
          <div className="flex flex-col items-center justify-center py-20 px-10 text-center opacity-40 light:opacity-100"><div className="text-6xl mb-4">🙊</div><p className="text-caption font-medium">找不到符合「{searchQuery}」的紀錄</p></div>
        )}
      </div>
    </div>
  );
};

export default SearchPage;
