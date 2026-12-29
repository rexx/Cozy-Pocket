import type { Reviewed } from '../../services/managementWriteService';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CheckCircle2, Eye, LoaderCircle, PencilLine, Trash2, X } from 'lucide-react';
import { PaymentMethodDisplayMode, SyncOutcome, Transaction } from '../../types';
import { useManagementPreview } from './useManagementPreview';
import ManagementSearch from './ManagementSearch';
import { matchesListSearch } from '../../services/managementFilters';
import { TagReplacementPreview, TagUsageSummary, normalizeTag, splitTags } from '../../services/tagService';
import TransactionSummaryPage from '../TransactionSummaryPage';
import TransactionItem from '../TransactionItem';
import SettingsSection, {
  sectionCyanButtonClassName,
  sectionEmeraldButtonClassName,
  sectionInputClassName,
  sectionLabelClassName,
  sectionPanelClassName,
  sectionRedButtonClassName,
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

type TagReplacementResult = TagReplacementPreview & { syncResult: SyncOutcome };

interface TagManagementSectionProps {
  showTagDetail: boolean;
  onOpenTagDetail: () => void;
  tagSummaries: TagUsageSummary[];
  paymentMethodDisplayMode: PaymentMethodDisplayMode;
  onPreviewTagReplacement: (oldTag: string, replacementTags: string[]) => Promise<Reviewed<TagReplacementPreview>>;
  onReplaceTag: (reviewed: Reviewed<TagReplacementPreview>) => Promise<TagReplacementResult>;
  onGetTagTransactions: (tag: string) => Promise<Transaction[]>;
  onTagTransactionClick: (transaction: Transaction) => void;
  onDataChange: () => void;
  onOpenSyncProgress: () => void;
  onNotify: (message: string) => void;
}

const describeReplacement = (preview: TagReplacementPreview) => {
  if (preview.operation === 'remove') {
    return `已移除 #${preview.oldTag}`;
  }
  if (preview.operation === 'rename') {
    return `已將 #${preview.oldTag} 更名為 #${preview.replacementTags[0]}`;
  }
  return `已將 #${preview.oldTag} 拆分為 ${preview.replacementTags.map((tag) => `#${tag}`).join('、')}`;
};

const previewTitle: Record<TagReplacementPreview['operation'], string> = {
  remove: '移除預覽',
  rename: '更名預覽',
  split: '拆分預覽',
};

const confirmLabel: Record<TagReplacementPreview['operation'], string> = {
  remove: '確認移除',
  rename: '確認更名',
  split: '確認拆分',
};

const submittingLabel: Record<TagReplacementPreview['operation'], string> = {
  remove: '移除中...',
  rename: '更名中...',
  split: '拆分中...',
};

const TagChipList: React.FC<{ tags: string[] }> = ({ tags }) => (
  <span className="inline-flex max-w-full flex-wrap items-center gap-1.5 align-middle">
    {tags.map((tag) => (
      <span
        key={tag}
        className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-black text-white"
      >
        #{tag}
      </span>
    ))}
  </span>
);

const TagManagementSection: React.FC<TagManagementSectionProps> = ({
  showTagDetail,
  onOpenTagDetail,
  tagSummaries,
  paymentMethodDisplayMode,
  onPreviewTagReplacement,
  onReplaceTag,
  onGetTagTransactions,
  onTagTransactionClick,
  onDataChange,
  onOpenSyncProgress,
  onNotify,
}) => {
  const [status, setStatus] = useState<SettingsStatus>(idleStatus);
  const [query, setQuery] = useState<string | null>(null);
  const searchTerm = normalizeTag(query ?? '');
  const filteredTags = searchTerm ? tagSummaries.filter(({ tag }) => matchesListSearch(tag, searchTerm)) : tagSummaries;
  const [selectedTag, setSelectedTag] = useState('');
  const [tagDraft, setTagDraft] = useState<string | null>(null);
  const replacementInput = tagDraft ?? '';
  const editing = tagDraft !== null;
  const editLabel = editing ? '取消編輯 Tag' : '編輯 Tag';
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [readError, setReadError] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);
  const { preview, loading: previewLoadingFor, run, clear } = useManagementPreview<Reviewed<TagReplacementPreview>>(
    tagSummaries, isSubmitting, selectedTag, replacementInput, setStatus,
  );
  const [tagTransactions, setTagTransactions] = useState<Transaction[]>([]);
  const [isTagTransactionsLoading, setIsTagTransactionsLoading] = useState(false);
  const [scrollResetToken, setScrollResetToken] = useState(0);
  const tagListPanelRef = useRef<HTMLDivElement>(null);
  const openSyncProgressAction: SettingsStatusAction = { label: '查看同步狀態', onClick: onOpenSyncProgress };
  const isBusy = previewLoadingFor !== null || isSubmitting;
  const isReplacementPreviewDisabled = !replacementInput.trim() || isBusy;
  const isRemovePreview = preview?.operation === 'remove';

  // Browser Forward can enter detail without clicking the open button.
  useLayoutEffect(() => {
    if (showTagDetail) {
      setTagDraft(null);
      clear();
    }
  }, [showTagDetail, clear]);

  useEffect(() => {
    // The local write lands before the sync round trip finishes, which drops
    // the target tag from the summaries mid-operation. Holding the selection
    // until the handler is done keeps the in-progress button on screen instead
    // of unmounting the panel under the user.
    if (!selectedTag || isSubmitting) return;
    const normalizedSelectedTag = normalizeTag(selectedTag);
    const hasSelectedTag = tagSummaries.some(({ tag }) => tag === normalizedSelectedTag);
    if (!hasSelectedTag) {
      setSelectedTag('');
      setTagDraft(null);
      setTagTransactions([]);
    }
  }, [isSubmitting, selectedTag, tagSummaries]);

  useEffect(() => {
    // Same reason as above: reloading against half-applied data would empty the
    // list and collapse the panel while the operation is still running.
    if (isSubmitting) return;

    setReadError(false);
    if (!selectedTag) {
      setTagTransactions([]);
      setIsTagTransactionsLoading(false);
      return;
    }

    let isMounted = true;

    const loadTagTransactions = async () => {
      try {
        setIsTagTransactionsLoading(true);
        const results = await onGetTagTransactions(selectedTag);
        if (!isMounted) return;
        setTagTransactions(results);
      } catch (err: any) {
        if (!isMounted) return;
        setReadError(true);
        setTagTransactions([]);
        setStatus({ type: 'error', message: err.message || '讀取 tag 項目失敗' });
      } finally {
        if (isMounted) {
          setIsTagTransactionsLoading(false);
        }
      }
    };

    void loadTagTransactions();

    return () => {
      isMounted = false;
    };
  }, [isSubmitting, onGetTagTransactions, selectedTag, readAttempt]);

  const findScroller = () => {
    let node = tagListPanelRef.current?.parentElement ?? null;
    while (node) {
      if (/auto|scroll/.test(window.getComputedStyle(node).overflowY)) return node;
      node = node.parentElement;
    }
    return null;
  };

  // Completing an operation collapses the tag detail panel, so a view scrolled
  // deep into the transaction list ends up parked past the shortened content
  // with nothing to scroll back to. Runs as a layout effect so the content has
  // already shrunk, and toggling overflow cancels any in-flight iOS momentum
  // scroll that would otherwise carry the view straight back out of bounds.
  useLayoutEffect(() => {
    if (scrollResetToken === 0) return;

    const scroller = findScroller();
    if (!scroller) {
      window.scrollTo(0, 0);
      return;
    }

    const previousOverflowY = scroller.style.overflowY;
    scroller.style.overflowY = 'hidden';
    scroller.scrollTop = 0;

    const frame = requestAnimationFrame(() => {
      scroller.style.overflowY = previousOverflowY;
      scroller.scrollTop = 0;
    });

    return () => {
      cancelAnimationFrame(frame);
      scroller.style.overflowY = previousOverflowY;
    };
  }, [scrollResetToken]);

  const resetTagState = (nextSelectedTag = '') => {
    const currentTagKey = normalizeTag(selectedTag);
    const nextTagKey = normalizeTag(nextSelectedTag);
    const willSwitchTag = currentTagKey !== nextTagKey;

    setSelectedTag(nextSelectedTag);
    setTagDraft(null);
    clear();
    setIsSubmitting(false);
    if (!nextSelectedTag || willSwitchTag) {
      setTagTransactions([]);
      setIsTagTransactionsLoading(Boolean(nextSelectedTag));
    }
  };

  const handleSelectTag = (tag: string) => {
    setStatus({ type: 'idle', message: '' });
    resetTagState(tag);
  };

  const handleReplacementInputChange = (value: string) => {
    setTagDraft(value);
    // The confirm button is shared, so any stale preview has to go: the text
    // on screen must always describe what confirming would actually do.
    clear();
  };

  const handlePreviewReplacement = async () => {
    // An empty list is the remove intent, which only the trash control may
    // request. Input that normalizes away has to fail here instead of falling
    // through to a removal preview wearing a rename label.
    const replacementTags = splitTags(replacementInput);
    if (replacementTags.length === 0) {
      clear();
      setStatus({ type: 'warning', message: '請輸入新的 tag 名稱' });
      return;
    }

    await run('replacement', () => onPreviewTagReplacement(selectedTag, replacementTags));
  };

  const handlePreviewRemoval = async () => {
    await run('removal', () => onPreviewTagReplacement(selectedTag, []));
  };

  const handleConfirm = async (reviewed: Reviewed<TagReplacementPreview>) => {
    try {
      setIsSubmitting(true);
      setStatus({ type: 'idle', message: '' });
      const result = await onReplaceTag(reviewed);
      await onDataChange();
      // A rename leaves a single successor tag worth keeping selected; a split
      // or a removal has no single target left to point at.
      const isRename = result.operation === 'rename';
      if (isRename && !matchesListSearch(result.replacementTags[0], searchTerm)) setQuery('');
      resetTagState(isRename ? result.replacementTags[0] : '');
      // Every completed operation shrinks the panel and puts the result message
      // at the top, so the view goes back there regardless of which one ran.
      setScrollResetToken((token) => token + 1);
      const summary = describeReplacement(result);

      applyOperationMessage(
        buildSyncedOperationMessage(
          describeUpdatedCount(summary, result.affectedCount),
          result.syncResult,
          // A split or a removal leaves the successor tags worth reading, so it
          // keeps the result in the status card; a rename is short enough for
          // the toast.
          { successSurface: isRename ? 'toast' : 'status' }
        ),
        { notify: onNotify, setStatus, syncProgressAction: openSyncProgressAction }
      );
    } catch (err: any) {
      clear();
      setStatus({ type: 'error', message: err.message || 'Tag 更新失敗' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const statusMessage = status.type !== 'idle' ? <SettingsStatusCard status={status} /> : null;
  const inlineFeedbackMessage = !preview && status.type !== 'idle' ? statusMessage : null;
  const resultStatusMessage = !selectedTag && status.type !== 'idle' ? statusMessage : null;

  if (showTagDetail) {
    if (isTagTransactionsLoading) return <p role="status">讀取標籤交易中…</p>;
    if (readError) return <p role="alert">讀取標籤交易失敗，請返回 Tag 管理重試。</p>;
    return (
      <TransactionSummaryPage
        heading={`#${selectedTag}`}
        emptyMessage="目前沒有此標籤的交易，請返回 Tag 管理重新選取。"
        transactions={tagTransactions}
        onTransactionClick={onTagTransactionClick}
        paymentMethodDisplayMode={paymentMethodDisplayMode}
      />
    );
  }

  return (
    <SettingsSection>
      {tagSummaries.length === 0 && statusMessage}
      {tagSummaries.length === 0 ? (
        <div className={`${sectionPanelClassName} text-sm text-slate-400`}>目前還沒有可管理的 tag。</div>
      ) : (
        <>
          <div ref={tagListPanelRef} className={sectionPanelClassName}>
            <ManagementSearch
              label="Tag"
              query={query}
              onChange={next => {
                if ((next ?? '') !== (query ?? '')) handleSelectTag('');
                setQuery(next);
              }}
              disabled={isBusy}
            >
              <p className={sectionLabelClassName}>Select Tag</p>
            </ManagementSearch>
            {filteredTags.length === 0 && (
              <p role="status" className="mt-4 text-sm text-slate-400">找不到符合條件的 Tag。</p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              {filteredTags.map(({ tag, count }) => (
                <button
                  key={tag}
                  disabled={isBusy}
                  type="button"
                  onClick={() => handleSelectTag(tag)}
                  className={`min-w-0 max-w-full wrap-anywhere rounded-full border px-3 py-2 text-xs font-black transition-colors ${
                    selectedTag === tag
                      ? 'border-cyan-400/25 bg-cyan-500/12 text-cyan-100'
                      : 'border-white/10 bg-[#0f1321] text-slate-300 hover:text-white'
                  }`}
                >
                  #{tag} · {count} 筆
                </button>
              ))}
            </div>
          </div>

          {resultStatusMessage}

          {selectedTag ? (
            <div className={`${sectionPanelClassName} space-y-4 wrap-anywhere`}>
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className={sectionLabelClassName}>Current Tag</span>
                  <button
                    type="button"
                    aria-label={editLabel}
                    title={editLabel}
                    aria-expanded={editing}
                    disabled={isBusy}
                    onClick={() => editing ? handleSelectTag(selectedTag) : setTagDraft('')}
                    className="flex size-11 shrink-0 items-center justify-center rounded-full text-cyan-200 hover:bg-white/10 disabled:opacity-40"
                  >
                    {editing ? <X size={19} /> : <PencilLine size={19} />}
                  </button>
                </div>
                <div className="wrap-anywhere rounded-2xl border border-white/10 bg-[#0f1321] px-3 py-3 text-sm font-bold text-white">
                  #{selectedTag}
                </div>
                <button
                  type="button"
                  disabled={isBusy || isTagTransactionsLoading}
                  className={`${sectionSecondaryButtonClassName} w-full`}
                  onClick={() => {
                    if (readError) {
                      setStatus(idleStatus);
                      setReadAttempt(value => value + 1);
                      return;
                    }
                    onOpenTagDetail();
                  }}
                >
                  {readError ? '重新讀取標籤交易' : '查看標籤詳情'}
                </button>
              </div>
              {editing && (
                <div className="space-y-2">
                  <label className={sectionLabelClassName}>New Tags</label>
                  <div className="relative">
                    <PencilLine size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <input
                      type="text"
                      value={replacementInput}
                      onChange={(e) => handleReplacementInputChange(e.target.value)}
                      aria-label="新的 Tag"
                      placeholder="輸入新的 tag，用空白分隔可拆成多個"
                      className={`${sectionInputClassName} pl-10`}
                      disabled={isBusy}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handlePreviewReplacement()}
                    disabled={isReplacementPreviewDisabled}
                    className={`${sectionCyanButtonClassName} w-full`}
                  >
                    <Eye size={16} />
                    {previewLoadingFor === 'replacement' ? '預覽中...' : '預覽影響筆數'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handlePreviewRemoval()}
                    disabled={isBusy}
                    title={`移除 #${selectedTag}`}
                    aria-label={`預覽移除 Tag #${selectedTag}`}
                    className={`${sectionRedButtonClassName} w-full`}
                  >
                    {previewLoadingFor === 'removal' ? (
                      <LoaderCircle size={16} className="animate-spin" />
                    ) : (
                      <Trash2 size={16} />
                    )}
                    預覽移除 Tag
                  </button>
                </div>
              )}

              {preview && (
                <SettingsFeedbackCard
                  title={previewTitle[preview.operation]}
                  tone={isRemovePreview ? 'error' : 'warning'}
                >
                  {isRemovePreview ? (
                    <p>#{preview.oldTag} → 從交易上移除</p>
                  ) : (
                    <p className="flex flex-wrap items-center gap-1.5">
                      <span>#{preview.oldTag} →</span>
                      <TagChipList tags={preview.replacementTags} />
                    </p>
                  )}
                  {preview.operation === 'split' && (
                    <p>拆分後為 {preview.replacementTags.length} 個獨立 tag，可各自查詢與彙整。</p>
                  )}
                  <p>預計影響：{preview.affectedCount} 筆交易</p>
                  {isRemovePreview && (
                    <>
                      <p>移除後沒有任何 tag：{preview.willBecomeUntaggedCount} 筆</p>
                      <p>只移除 tag，不會刪除交易。</p>
                    </>
                  )}
                  {preview.existingReplacementTags.length > 0 && (
                    <p className="flex flex-wrap items-center gap-1.5 text-amber-200">
                      <span>提醒：</span>
                      <TagChipList tags={preview.existingReplacementTags} />
                      <span>已存在；確認後會合併為同一個 tag，每筆交易會自動去除重複 tag。</span>
                    </p>
                  )}
                </SettingsFeedbackCard>
              )}

              {preview && (
                <div className="grid grid-cols-1 gap-3">
                  <button
                    type="button"
                    onClick={() => void run(
                      'confirm',
                      () => onPreviewTagReplacement(selectedTag, preview.replacementTags),
                      handleConfirm,
                    )}
                    disabled={preview.affectedCount === 0 || isBusy}
                    className={isRemovePreview ? sectionRedButtonClassName : sectionEmeraldButtonClassName}
                  >
                    {isSubmitting ? (
                      <LoaderCircle size={16} className="animate-spin" />
                    ) : isRemovePreview ? (
                      <Trash2 size={16} />
                    ) : (
                      <CheckCircle2 size={16} />
                    )}
                    {isSubmitting
                      ? submittingLabel[preview.operation]
                      // The target tag stays in the label for the destructive
                      // action, where applying it to the wrong tag costs most.
                      : isRemovePreview
                        ? `${confirmLabel.remove} #${preview.oldTag}`
                        : confirmLabel[preview.operation]}
                  </button>
                </div>
              )}
              {inlineFeedbackMessage}

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className={sectionLabelClassName}>Related Transactions</p>
                  <span className="text-xs font-bold text-slate-400">
                    #{selectedTag} · {tagTransactions.length} 筆
                  </span>
                </div>
                <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0f1321]">
                  {isTagTransactionsLoading ? (
                    <div className="px-4 py-6 text-center text-sm text-slate-400">載入中...</div>
                  ) : tagTransactions.length > 0 ? (
                    tagTransactions.map((tx) => (
                      <TransactionItem
                        key={tx.id}
                        transaction={tx}
                        onClick={onTagTransactionClick}
                        paymentMethodDisplayMode={paymentMethodDisplayMode}
                        showDateTime
                      />
                    ))
                  ) : (
                    <div className="px-4 py-6 text-center text-sm text-slate-400">目前沒有符合這個 tag 的交易。</div>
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

export default TagManagementSection;
