import React from 'react';
import { Plus, Globe, ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import Calendar from './Calendar';
import TransactionItem from './TransactionItem';
import { CalendarViewMode, PaymentMethodDisplayMode, Transaction } from '../types';
import { useHorizontalSwipe } from './useHorizontalSwipe';

interface HomePageProps {
  selectedDate: Date;
  calendarViewMode: CalendarViewMode;
  transactions: Transaction[];
  dailyTransactions: Transaction[];
  monthlyStatsByCurrency: Record<string, { income: number; expense: number }>;
  dailyStatsByCurrency: Record<string, { income: number; expense: number }>;
  defaultCurrency: string;
  isOffline: boolean;
  isSyncProgressVisible: boolean;
  showNavArrows: boolean;
  paymentMethodDisplayMode: PaymentMethodDisplayMode;
  onDateSelect: (date: Date) => void;
  onCalendarViewModeChange: (mode: CalendarViewMode) => void;
  onPrevDay: () => void;
  onNextDay: () => void;
  onOpenSearch: () => void;
  onOpenSettings: () => void;
  onOpenSyncStatus: () => void;
  onOpenStats: () => void;
  onOpenAddTransaction: () => void;
  onTransactionClick: (transaction: Transaction) => void;
  formatStatAmount: (value: number, currency: string) => string;
}

const HomePage: React.FC<HomePageProps> = ({
  selectedDate,
  calendarViewMode,
  transactions,
  dailyTransactions,
  monthlyStatsByCurrency,
  dailyStatsByCurrency,
  defaultCurrency,
  isOffline,
  isSyncProgressVisible,
  showNavArrows,
  paymentMethodDisplayMode,
  onDateSelect,
  onCalendarViewModeChange,
  onPrevDay,
  onNextDay,
  onOpenSearch,
  onOpenSettings,
  onOpenSyncStatus,
  onOpenStats,
  onOpenAddTransaction,
  onTransactionClick,
  formatStatAmount,
}) => {
  const dailyCurrencyCount = Object.keys(dailyStatsByCurrency).length;
  const monthlyCurrencyCount = Object.keys(monthlyStatsByCurrency).length;
  const nextCalendarViewMode: CalendarViewMode = calendarViewMode === 'week' ? 'month' : 'week';
  const CalendarToggleIcon = calendarViewMode === 'week' ? ChevronDown : ChevronUp;
  const calendarToggleLabel = calendarViewMode === 'week' ? '展開月曆' : '收合為週曆';
  const { swipeHandlers, shouldSuppressClick } = useHorizontalSwipe({
    onSwipeLeft: onNextDay,
    onSwipeRight: onPrevDay,
  });

  const buildVisibleStatLines = (stats: { income: number; expense: number }, currency: string) => {
    const lines: Array<{ key: 'income' | 'expense'; text: string; className: string }> = [];

    if (stats.income > 0) {
      lines.push({
        key: 'income',
        text: `+${formatStatAmount(stats.income, currency)}`,
        className: 'text-rose-400/80 light:text-negative font-bold text-[11px] tabular-nums truncate',
      });
    }

    if (stats.expense > 0) {
      lines.push({
        key: 'expense',
        text: `-${formatStatAmount(stats.expense, currency)}`,
        className: 'text-emerald-400/80 light:text-positive font-bold text-[11px] tabular-nums truncate',
      });
    }

    return lines;
  };

  const buildVisibleDailyStatLines = (stats: { income: number; expense: number }, currency: string) => {
    const lines: Array<{ key: 'income' | 'expense'; text: string; className: string }> = [];

    if (stats.income > 0) {
      lines.push({
        key: 'income',
        text: `+${formatStatAmount(stats.income, currency)}`,
        className: 'text-rose-400 light:text-negative font-black text-[11px] tabular-nums tracking-tighter leading-none truncate',
      });
    }

    if (stats.expense > 0) {
      lines.push({
        key: 'expense',
        text: `-${formatStatAmount(stats.expense, currency)}`,
        className: 'text-emerald-400 light:text-positive font-black text-[11px] tabular-nums tracking-tighter leading-none truncate',
      });
    }

    return lines;
  };

  return (
    <div className="flex flex-col h-full w-full bg-canvas overflow-hidden relative font-sans text-body">
      <div className="relative flex-none z-30 bg-canvas shadow-lg shadow-black/40">
        <Calendar 
          selectedDate={selectedDate}
          viewMode={calendarViewMode}
          onDateSelect={onDateSelect}
          onSearchClick={onOpenSearch}
          onSettingsClick={onOpenSettings}
          onSyncProgressClick={onOpenSyncStatus}
          isSyncProgressVisible={isSyncProgressVisible}
          isOffline={isOffline}
          showNavArrows={showNavArrows}
          transactions={transactions}
        />
        <button
          type="button"
          onClick={() => onCalendarViewModeChange(nextCalendarViewMode)}
          className="absolute bottom-0 left-1/2 z-50 inline-flex h-8 w-8 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full border border-edge/10 bg-panel text-label shadow-[0_6px_18px_rgba(0,0,0,0.35)] ring-4 ring-canvas transition-all hover:text-heading active:scale-95"
          aria-expanded={calendarViewMode === 'month'}
          aria-label={calendarToggleLabel}
          title={calendarToggleLabel}
        >
          <CalendarToggleIcon size={18} />
        </button>
      </div>
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {showNavArrows && (
          <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 z-40 flex items-center justify-between px-6">
            <button
              onClick={onPrevDay}
              className="pointer-events-auto w-8 h-8 rounded-full bg-panel/80 border border-edge/10 text-label flex items-center justify-center shadow-lg hover:text-heading active:scale-90 transition-all"
              aria-label="切換到昨天"
              title="昨天"
            >
              <ChevronLeft size={18} />
            </button>
            <button
              onClick={onNextDay}
              className="pointer-events-auto w-8 h-8 rounded-full bg-panel/80 border border-edge/10 text-label flex items-center justify-center shadow-lg hover:text-heading active:scale-90 transition-all"
              aria-label="切換到明天"
              title="明天"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        )}
        <div className="absolute right-8 bottom-8 z-40">
          <button onClick={onOpenAddTransaction} className="w-16 h-16 bg-cyan-500 text-black rounded-full flex items-center justify-center shadow-[0_8px_30px_rgba(34,211,238,0.4)] active:scale-90 transition-all hover:brightness-110">
            <Plus size={36} strokeWidth={2.5} />
          </button>
        </div>
        <div
          className="overflow-y-auto no-scrollbar overscroll-contain h-full min-h-0"
          style={{ touchAction: 'pan-y' }}
          {...swipeHandlers}
        >
          <div className="mt-2 min-h-[calc(100%+1px)] space-y-1 pb-[8.5rem]">
            {dailyTransactions.length > 0 ? (
              dailyTransactions.map(tx => (
                <TransactionItem
                  key={tx.id}
                  transaction={tx}
                  onClick={onTransactionClick}
                  paymentMethodDisplayMode={paymentMethodDisplayMode}
                  shouldSuppressClick={shouldSuppressClick}
                />
              ))
            ) : (
              <div className="flex flex-col items-center justify-center py-20 px-10 text-center">
                <div className="text-7xl mb-6 filter grayscale opacity-40">☕</div>
                <p className="text-caption font-medium text-lg">今天還沒有任何紀錄</p>
              </div>
            )}

            <div className="px-6 pt-12">
              <button
                type="button"
                onClick={() => {
                  if (shouldSuppressClick()) return;
                  onOpenStats();
                }}
                className="w-full bg-panel/50 border border-edge/5 rounded-[1.2rem] p-4 flex items-start shadow-xl text-left transition-all hover:border-cyan-500/20 hover:bg-raised/70 active:scale-[0.99]"
              >
                <div className="flex-1 self-stretch border-r border-edge/5 pr-4 space-y-1.5 opacity-60 light:opacity-100">
                  <div className="flex items-center gap-1 mb-1">
                    <span className="text-hint text-[9px] font-black uppercase tracking-[0.1em]">本月</span>
                    {monthlyCurrencyCount > 1 && <Globe size={10} className="text-cyan-500 light:text-action" aria-hidden="true" />}
                  </div>
                  {Object.entries(monthlyStatsByCurrency).length > 0 ? (
                    Object.entries(monthlyStatsByCurrency).map(([curr, stats]) => (
                      <div key={curr} className="mb-2 last:mb-0">
                        {buildVisibleStatLines(stats, curr).map((line) => (
                          <div key={line.key} className={line.className}>{line.text}</div>
                        ))}
                      </div>
                    )).slice(0, 2)
                  ) : (
                    <div className="text-faint font-bold text-[11px]">{formatStatAmount(0, defaultCurrency)}</div>
                  )}
                  {monthlyCurrencyCount > 2 && <div className="text-[8px] text-subtle font-black">+ 更多幣別</div>}
                </div>

                <div className="flex-[1.2] pl-4 space-y-1.5 text-right">
                  <div className="flex items-center justify-end gap-1 mb-1">
                    <span className="text-caption text-[10px] font-black uppercase tracking-[0.2em]">本日</span>
                    {dailyCurrencyCount > 1 && <Globe size={10} className="text-cyan-500 light:text-action" aria-hidden="true" />}
                  </div>
                  {Object.entries(dailyStatsByCurrency).length > 0 ? (
                    Object.entries(dailyStatsByCurrency).map(([curr, stats]) => (
                      <div key={curr} className="mb-3 last:mb-0">
                        {buildVisibleDailyStatLines(stats, curr).map((line) => (
                          <div key={line.key} className={line.className}>{line.text}</div>
                        ))}
                      </div>
                    ))
                  ) : (
                    <div className="text-faint font-black text-[11px]">{formatStatAmount(0, defaultCurrency)}</div>
                  )}
                </div>
              </button>
              <p className="text-center text-[10px] text-faint font-bold uppercase tracking-[0.4em] mt-12 opacity-15">Cozy Pocket • Minimalism</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default HomePage;
