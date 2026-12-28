import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Eye, LoaderCircle, PencilLine } from 'lucide-react';
import { PaymentMethodDisplayMode, SyncOutcome, Transaction } from '../../types';
import { MerchantRenamePreview, MerchantUsageSummary, normalizeMerchantName } from '../../services/merchantService';
import ManagementSearch from './ManagementSearch';
import { CATEGORIES } from '../../constants';
import { getCategoryMerchants, matchesListSearch } from '../../services/managementFilters';
import MerchantDetailPage from '../MerchantDetailPage';
import TransactionItem from '../TransactionItem';
import SettingsSection, {
  sectionCyanButtonClassName,
  sectionEmeraldButtonClassName,
  sectionInputClassName,
  sectionLabelClassName,
  sectionPanelClassName,
  sectionSecondaryButtonClassName,
} from './SettingsSection';
import {
  applyOperationMessage,
  idleStatus,
  type SettingsStatus,
  type SettingsStatusAction,
} from './settingsStatus';
import {
  buildSyncedOperationMessage,
  describeUpdatedCount,
} from '../../services/notificationMessageService';
import SettingsFeedbackCard, { SettingsStatusCard } from './SettingsFeedbackCard';

const MERCHANT_PAGE_SIZE = 200;

interface MerchantManagementSectionProps {
  showMerchantDetail: boolean;
  onOpenMerchantDetail: () => void;
  transactions: readonly Transaction[];
  merchantSummaries: MerchantUsageSummary[];
  paymentMethodDisplayMode: PaymentMethodDisplayMode;
  onPreviewMerchantRename: (oldMerchant: string, newMerchant: string) => Promise<MerchantRenamePreview>;
  onRenameMerchant: (oldMerchant: string, newMerchant: string) => Promise<MerchantRenamePreview & { syncResult: SyncOutcome }>;
  onGetMerchantTransactions: (merchant: string) => Promise<Transaction[]>;
  onMerchantTransactionClick: (transaction: Transaction) => void;
  onDataChange: () => void;
  onOpenSyncProgress: () => void;
  onNotify: (message: string) => void;
}

const MerchantManagementSection: React.FC<MerchantManagementSectionProps> = ({
  showMerchantDetail,
  onOpenMerchantDetail,
  transactions,
  merchantSummaries,
  paymentMethodDisplayMode,
  onPreviewMerchantRename,
  onRenameMerchant,
  onGetMerchantTransactions,
  onMerchantTransactionClick,
  onDataChange,
  onOpenSyncProgress,
  onNotify,
}) => {
  const [status, setStatus] = useState<SettingsStatus>(idleStatus);
  const [selectedMerchantToRename, setSelectedMerchantToRename] = useState('');
  const [renamedMerchantInput, setRenamedMerchantInput] = useState('');
  const [merchantRenamePreview, setMerchantRenamePreview] = useState<MerchantRenamePreview | null>(null);
  const [isMerchantPreviewLoading, setIsMerchantPreviewLoading] = useState(false);
  const [isMerchantRenameSubmitting, setIsMerchantRenameSubmitting] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);
  const [readError, setReadError] = useState(false);
  const [merchantTransactions, setMerchantTransactions] = useState<Transaction[]>([]);
  const [isMerchantTransactionsLoading, setIsMerchantTransactionsLoading] = useState(false);
  const [merchantSearchQuery, setMerchantSearchQuery] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const merchantList = React.useRef<HTMLDivElement>(null);
  const [visibleMerchantCount, setVisibleMerchantCount] = useState(MERCHANT_PAGE_SIZE);
  const openSyncProgressAction: SettingsStatusAction = { label: '查看同步狀態', onClick: onOpenSyncProgress };
  const normalizedMerchantInput = normalizeMerchantName(renamedMerchantInput);
  const isBusy = isMerchantPreviewLoading || isMerchantRenameSubmitting;
  const isPreviewDisabled = !normalizedMerchantInput || isBusy;
  const affectedTransactionCount = merchantRenamePreview?.affectedCount ?? merchantTransactions.length;

  const categoryMerchants = useMemo(() => (
    categoryId ? getCategoryMerchants(transactions, categoryId) : merchantSummaries
  ), [categoryId, transactions, merchantSummaries]);
  const filteredMerchantSummaries = useMemo(() => (
    merchantSearchQuery ? categoryMerchants.filter(({ merchant }) => matchesListSearch(merchant, merchantSearchQuery)) : categoryMerchants
  ), [categoryMerchants, merchantSearchQuery]);

  const visibleMerchantSummaries = useMemo(() => {
    const page = filteredMerchantSummaries.slice(0, visibleMerchantCount);
    // A rename can move the selected merchant past the first page.
    const selectedIndex = filteredMerchantSummaries.findIndex(({ merchant }) => merchant === selectedMerchantToRename);
    if (selectedIndex >= visibleMerchantCount) page.unshift(filteredMerchantSummaries[selectedIndex]);
    return page;
  }, [filteredMerchantSummaries, visibleMerchantCount, selectedMerchantToRename]);

  const hasMoreMerchants = visibleMerchantSummaries.length < filteredMerchantSummaries.length;

  useEffect(() => {
    setVisibleMerchantCount(MERCHANT_PAGE_SIZE);
  }, [merchantSummaries]);

  useEffect(() => {
    if (!selectedMerchantToRename || isMerchantRenameSubmitting) return;
    const selectedMerchantKey = normalizeMerchantName(selectedMerchantToRename).toLocaleLowerCase();
    const hasSelectedMerchant = merchantSummaries.some(({ merchant }) => (
      normalizeMerchantName(merchant).toLocaleLowerCase() === selectedMerchantKey
    ));
    if (!hasSelectedMerchant) {
      setSelectedMerchantToRename('');
      setRenamedMerchantInput('');
      setMerchantRenamePreview(null);
      setMerchantTransactions([]);
    }
  }, [isMerchantRenameSubmitting, merchantSummaries, selectedMerchantToRename]);

  useEffect(() => {
    setReadError(false);
    if (!selectedMerchantToRename) {
      setMerchantTransactions([]);
      setIsMerchantTransactionsLoading(false);
      return;
    }

    let isMounted = true;

    const loadMerchantTransactions = async () => {
      try {
        setIsMerchantTransactionsLoading(true);
        const results = await onGetMerchantTransactions(selectedMerchantToRename);
        if (!isMounted) return;
        setMerchantTransactions(results);
      } catch (err: unknown) {
        if (!isMounted) return;
        setReadError(true);
        setMerchantTransactions([]);
        setStatus({ type: 'error', message: err instanceof Error ? err.message : '讀取商家項目失敗' });
      } finally {
        if (isMounted) {
          setIsMerchantTransactionsLoading(false);
        }
      }
    };

    void loadMerchantTransactions();

    return () => {
      isMounted = false;
    };
  }, [onGetMerchantTransactions, selectedMerchantToRename, readAttempt]);

  const resetMerchantRenameState = (nextSelectedMerchant = '') => {
    const currentMerchantKey = normalizeMerchantName(selectedMerchantToRename).toLocaleLowerCase();
    const nextMerchantKey = normalizeMerchantName(nextSelectedMerchant).toLocaleLowerCase();
    const willSwitchMerchant = currentMerchantKey !== nextMerchantKey;

    setSelectedMerchantToRename(nextSelectedMerchant);
    setRenamedMerchantInput('');
    setMerchantRenamePreview(null);
    setIsMerchantPreviewLoading(false);
    setIsMerchantRenameSubmitting(false);
    if (!nextSelectedMerchant || willSwitchMerchant) {
      setMerchantTransactions([]);
      setIsMerchantTransactionsLoading(Boolean(nextSelectedMerchant));
    }
  };

  const handleSelectMerchantToRename = (merchant: string) => {
    setStatus({ type: 'idle', message: '' });
    resetMerchantRenameState(merchant);
  };

  const changeFilters = (query: string | null, category: string) => {
    if ((query ?? '') !== (merchantSearchQuery ?? '') || category !== categoryId) {
      handleSelectMerchantToRename('');
      merchantList.current?.scrollTo(0, 0);
      setVisibleMerchantCount(MERCHANT_PAGE_SIZE);
    }
    setMerchantSearchQuery(query);
    setCategoryId(category);
  };

  const handleRenamedMerchantInputChange = (value: string) => {
    setRenamedMerchantInput(value);
    setMerchantRenamePreview(null);
  };

  const handlePreviewMerchantRename = async () => {
    try {
      setIsMerchantPreviewLoading(true);
      setStatus({ type: 'idle', message: '' });
      const preview = await onPreviewMerchantRename(selectedMerchantToRename, renamedMerchantInput);
      setMerchantRenamePreview(preview);
      if (preview.affectedCount === 0) {
        setStatus({ type: 'warning', message: '預覽結果為 0 筆，無法執行更名' });
      }
    } catch (err: any) {
      setMerchantRenamePreview(null);
      setStatus({ type: 'error', message: err.message || '商家預覽失敗' });
    } finally {
      setIsMerchantPreviewLoading(false);
    }
  };

  const handleRenameMerchant = async () => {
    if (!merchantRenamePreview || merchantRenamePreview.affectedCount === 0) {
      setStatus({ type: 'warning', message: '請先預覽受影響筆數後再執行更名' });
      return;
    }

    try {
      setIsMerchantRenameSubmitting(true);
      setStatus({ type: 'idle', message: '' });
      const result = await onRenameMerchant(
        merchantRenamePreview.oldMerchant,
        merchantRenamePreview.newMerchant
      );
      await onDataChange();
      resetMerchantRenameState(result.newMerchant);
      if (!matchesListSearch(result.newMerchant, merchantSearchQuery)) setMerchantSearchQuery('');
      const actionMessage = result.willMerge
        ? `已將 ${result.oldMerchant} 合併到 ${result.newMerchant}`
        : `已將 ${result.oldMerchant} 更名為 ${result.newMerchant}`;

      applyOperationMessage(
        buildSyncedOperationMessage(
          describeUpdatedCount(actionMessage, result.affectedCount),
          result.syncResult
        ),
        { notify: onNotify, setStatus, syncProgressAction: openSyncProgressAction }
      );
    } catch (err: any) {
      setStatus({ type: 'error', message: err.message || '商家更名失敗' });
    } finally {
      setIsMerchantRenameSubmitting(false);
    }
  };

  const statusMessage = status.type !== 'idle' ? <SettingsStatusCard status={status} /> : null;
  const renameFeedbackMessage = !merchantRenamePreview && status.type !== 'idle' ? statusMessage : null;
  const resultStatusMessage = !selectedMerchantToRename && status.type !== 'idle'
    ? statusMessage
    : null;

  if (showMerchantDetail) {
    if (isMerchantTransactionsLoading) return <p role="status">讀取商家交易中…</p>;

    if (readError) return <p role="alert">讀取商家交易失敗，請返回商家管理重試。</p>;
    return (
      <MerchantDetailPage
        merchant={selectedMerchantToRename}
        transactions={merchantTransactions}
        onTransactionClick={onMerchantTransactionClick}
        paymentMethodDisplayMode={paymentMethodDisplayMode}
      />
    );
  }

  return (
    <SettingsSection>
      {merchantSummaries.length === 0 ? (
        <div className={`${sectionPanelClassName} text-sm text-slate-400`}>目前還沒有可管理的商家。</div>
      ) : (
        <>
          <div className={sectionPanelClassName}>
            <ManagementSearch
              label="商家"
              query={merchantSearchQuery}
              onChange={query => changeFilters(query, categoryId)}
              disabled={isBusy}
            >
              <select
                aria-label="商家大分類"
                value={categoryId}
                disabled={isBusy}
                onChange={event => changeFilters(merchantSearchQuery, event.target.value)}
                className="min-w-0 flex-1 rounded-xl border border-white/10 bg-[#0f1321] px-3 py-2.5 text-base font-bold text-white focus:border-cyan-400"
              >
                <option value="">全部分類</option>
                {CATEGORIES.map(category => (
                  <option key={category.id} value={category.id}>{category.name}</option>
                ))}
                <option value="uncategorized">未分類</option>
              </select>
            </ManagementSearch>
            <p role="status" className="mt-3 text-xs font-bold text-slate-400">
              顯示 {visibleMerchantSummaries.length} / {filteredMerchantSummaries.length} 個商家
              {categoryId && ' · 筆數僅計所選分類'}
            </p>

            {filteredMerchantSummaries.length > 0 ? (
              <>
                <div ref={merchantList} className="mt-4 flex max-h-[50vh] flex-wrap gap-2 overflow-y-auto overscroll-contain pr-1 no-scrollbar">
                  {visibleMerchantSummaries.map(({ merchant, count }) => (
                    <button
                      key={merchant}
                      disabled={isBusy}
                      type="button"
                      onClick={() => handleSelectMerchantToRename(merchant)}
                      className={`min-w-0 max-w-full break-words rounded-2xl border px-3 py-2 text-left text-xs font-black leading-snug transition-colors ${
                        selectedMerchantToRename === merchant
                          ? 'border-amber-400/25 bg-amber-500/12 text-amber-100'
                          : 'border-white/10 bg-[#0f1321] text-slate-300 hover:text-white'
                      }`}
                    >
                      {merchant} · {count} 筆
                    </button>
                  ))}
                </div>

                {hasMoreMerchants && (
                  <button
                    type="button"
                    onClick={() => setVisibleMerchantCount((current) => current + MERCHANT_PAGE_SIZE)}
                    className={`${sectionSecondaryButtonClassName} mt-4 w-full sm:w-auto`}
                  >
                    載入更多商家
                  </button>
                )}
              </>
            ) : (
              <div className="mt-4 rounded-2xl border border-white/10 bg-[#0f1321] px-4 py-6 text-center text-sm text-slate-400">
                找不到符合條件的商家。
              </div>
            )}
          </div>

          {resultStatusMessage}

          {selectedMerchantToRename ? (
            <div className={`${sectionPanelClassName} space-y-4 wrap-anywhere`}>
              <p className="text-sm font-bold leading-relaxed text-amber-200">
                詳情包含全部分類。更名或合併會更新此商家在所有分類的交易。
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <label className={sectionLabelClassName}>Current Merchant</label>
                  <div className="wrap-anywhere rounded-2xl border border-white/10 bg-[#0f1321] px-3 py-3 text-sm font-bold text-white">
                    {selectedMerchantToRename}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (readError) {
                        setStatus(idleStatus);
                        setReadAttempt(value => value + 1);
                        return;
                      }
                      setMerchantRenamePreview(null);
                      onOpenMerchantDetail();
                    }}
                    disabled={isBusy || isMerchantTransactionsLoading}
                    className={`${sectionSecondaryButtonClassName} w-full`}
                  >
                    {readError ? '重新讀取商家交易' : '查看商家詳情'}
                  </button>
                </div>
                <div className="space-y-2">
                  <label className={sectionLabelClassName}>New Merchant Name</label>
                  <div className="relative">
                    <PencilLine size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={renamedMerchantInput}
                      onChange={(e) => handleRenamedMerchantInputChange(e.target.value)}
                      placeholder="輸入新的商家名稱"
                      className={`${sectionInputClassName} pl-10`}
                      disabled={isBusy}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <button
                  type="button"
                  onClick={() => void handlePreviewMerchantRename()}
                  disabled={isPreviewDisabled}
                  className={sectionCyanButtonClassName}
                >
                  <Eye size={16} />
                  {isMerchantPreviewLoading ? '預覽中...' : '預覽影響筆數'}
                </button>
              </div>

              {merchantRenamePreview && (
                <SettingsFeedbackCard title="更名預覽" tone="warning">
                  <p>{merchantRenamePreview.oldMerchant} → {merchantRenamePreview.newMerchant}</p>
                  <p>全部分類共影響 {merchantRenamePreview.affectedCount} 筆交易</p>
                  {merchantRenamePreview.normalizedInput !== renamedMerchantInput.trim() && (
                    <p className="text-slate-300">輸入會整理為：{merchantRenamePreview.normalizedInput}</p>
                  )}
                  {merchantRenamePreview.willMerge && (
                    <p className="text-amber-200">
                      提醒：{merchantRenamePreview.newMerchant} 已存在；確認後會合併到既有商家，不會新增重複商家。
                    </p>
                  )}
                </SettingsFeedbackCard>
              )}
              {renameFeedbackMessage}

              {merchantRenamePreview && (
                <div className="grid grid-cols-1 gap-3">
                  <button
                    type="button"
                    onClick={() => void handleRenameMerchant()}
                    disabled={merchantRenamePreview.affectedCount === 0 || isBusy}
                    className={sectionEmeraldButtonClassName}
                  >
                    {isMerchantRenameSubmitting ? (
                      <LoaderCircle size={16} className="animate-spin" />
                    ) : (
                      <CheckCircle2 size={16} />
                    )}
                    {isMerchantRenameSubmitting ? '更名中...' : '確認更名'}
                  </button>
                </div>
              )}

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className={sectionLabelClassName}>{merchantRenamePreview ? 'Affected Transactions' : 'Related Transactions'}</p>
                  <span className="text-xs font-bold text-slate-400">
                    {selectedMerchantToRename} · {affectedTransactionCount} 筆
                  </span>
                </div>
                <div className="max-h-[50vh] overflow-y-auto overscroll-contain rounded-2xl border border-white/10 bg-[#0f1321] no-scrollbar">
                  {isMerchantTransactionsLoading ? (
                    <div className="px-4 py-6 text-center text-sm text-slate-400">載入中...</div>
                  ) : merchantTransactions.length > 0 ? (
                    merchantTransactions.map((tx) => (
                      <TransactionItem
                        key={tx.id}
                        transaction={tx}
                        onClick={onMerchantTransactionClick}
                        paymentMethodDisplayMode={paymentMethodDisplayMode}
                        showDateTime
                      />
                    ))
                  ) : (
                    <div className="px-4 py-6 text-center text-sm text-slate-400">目前沒有符合這個商家的交易。</div>
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </>
      )}
    </SettingsSection>
  );
};

export default MerchantManagementSection;
