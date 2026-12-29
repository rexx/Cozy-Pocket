import type { Reviewed } from '../services/managementWriteService';
import { channel, clearLocalKeys, staging, preview, testSheetKey, readTestSheet, mockConfig, testSheetConfig } from '../channel';

import React, { useState, useEffect } from 'react';
import {
  Repeat,
  Wrench,
  ArrowLeft,
  ArrowUpDown,
  ChevronRight,
  CloudUpload,
  Globe,
  Sparkles,
  Store,
  Tags,
  type LucideIcon,
} from 'lucide-react';
import { PaymentMethodDisplayMode, PullReport, SyncOutcome, Transaction } from '../types';
import { db } from '../db';
import { format } from 'date-fns';
import { SUPPORTED_CURRENCIES, getEnabledCurrencies, getPreferredCurrency } from '../constants';
import PageHeader from './PageHeader';
import { TagReplacementPreview, TagUsageSummary } from '../services/tagService';
import { MerchantRenamePreview, MerchantUsageSummary } from '../services/merchantService';
import { previewImport, commitCsvImport } from '../services/csvImportService';
import { buildTransactionsCSV, downloadCSV, type ImportPreview } from '../services/csvService';
import PreferencesSection from './settings/PreferencesSection';
import AiSection from './settings/AiSection';
import SyncSection from './settings/SyncSection';
import TagManagementSection from './settings/TagManagementSection';
import MerchantManagementSection from './settings/MerchantManagementSection';
import ImportExportSection, { type ImportCommitResult } from './settings/ImportExportSection';
import DangerZoneSection from './settings/DangerZoneSection';
import { SETTINGS_SECTION_COPY } from './settings/settingsSectionCopy';
import { GEMINI_API_KEY_SETTING_KEY, PAYMENT_METHOD_DISPLAY_MODE_SETTING_KEY, HOME_NAV_ARROWS_VISIBLE_SETTING_KEY, ERROR_BANNER_VISIBLE_SETTING_KEY, getGeminiApiKey } from '../preferences';

export type SettingsSectionPage = keyof typeof SETTINGS_SECTION_COPY;

interface SettingsPageProps {
  showTagDetail: boolean;
  onOpenTagDetail: () => void;
  showMerchantDetail: boolean;
  onOpenMerchantDetail: () => void;
  section?: SettingsSectionPage | null;
  onClose: () => void;
  onCloseSection: () => void;
  onOpenSection: (section: SettingsSectionPage) => void;
  onDataChange: () => void;
  onInsertExamples: () => Promise<number>;
  onPreviewDeleteExamples: () => Promise<Transaction[]>;
  onDeleteExamples: (ids: string[]) => Promise<number>;
  onTriggerSync: (label: string) => Promise<SyncOutcome>;
  onOpenSyncProgress: () => void;
  onOpenPullReports: (reportId?: string) => void;
  onPullFromCloud: (year: string) => Promise<{ report: PullReport }>;
  pullYearOptions: string[];
  onNotify: (message: string) => void;
  isOffline: boolean;
  paymentMethodDisplayMode: PaymentMethodDisplayMode;
  onPaymentMethodDisplayModeChange: (mode: PaymentMethodDisplayMode) => void;
  homeNavArrowsVisible: boolean;
  onHomeNavArrowsVisibleChange: (visible: boolean) => void;
  errorBannerVisible: boolean;
  onErrorBannerVisibleChange: (visible: boolean) => void;
  tagSummaries: TagUsageSummary[];
  merchantTransactionsSource: readonly Transaction[];
  merchantSummaries: MerchantUsageSummary[];
  onPreviewTagReplacement: (oldTag: string, replacementTags: string[]) => Promise<Reviewed<TagReplacementPreview>>;
  onReplaceTag: (reviewed: Reviewed<TagReplacementPreview>) => Promise<TagReplacementPreview & { syncResult: SyncOutcome }>;
  onGetTagTransactions: (tag: string) => Promise<Transaction[]>;
  onTagTransactionClick: (transaction: Transaction) => void;
  onPreviewMerchantRename: (oldMerchant: string, newMerchant: string) => Promise<Reviewed<MerchantRenamePreview>>;
  onRenameMerchant: (reviewed: Reviewed<MerchantRenamePreview>) => Promise<MerchantRenamePreview & { syncResult: SyncOutcome }>;
  onGetMerchantTransactions: (merchant: string) => Promise<Transaction[]>;
  onMerchantTransactionClick: (transaction: Transaction) => void;
}

const RecurringSection = React.lazy(() => import('./settings/RecurringSection'));

const SECTION_GLOW_COLORS: Record<SettingsSectionPage | 'overview', string> = {
  overview: 'rgba(34,211,238,0.1)',
  preferences: 'rgba(34,211,238,0.1)',
  recurring: 'rgba(34,211,238,0.1)',
  ai: 'rgba(34,211,238,0.1)',
  sync: 'rgba(99,102,241,0.12)',
  tags: 'rgba(34,211,238,0.1)',
  merchant: 'rgba(245,158,11,0.12)',
  'import-export': 'rgba(245,158,11,0.12)',
  danger: 'color-mix(in oklab, var(--color-slate-500) 12%, transparent)',
};

interface SettingsOverviewItem {
  section: SettingsSectionPage;
  title: string;
  description: string;
  meta: string;
  icon: LucideIcon;
  accentClassName: string;
}

const SettingsPage: React.FC<SettingsPageProps> = ({
  showTagDetail,
  onOpenTagDetail,
  showMerchantDetail,
  onOpenMerchantDetail,
  section = null,
  onClose,
  onCloseSection,
  onOpenSection,
  onDataChange,
  onInsertExamples,
  onPreviewDeleteExamples,
  onDeleteExamples,
  onTriggerSync,
  onOpenSyncProgress,
  onOpenPullReports,
  onPullFromCloud,
  pullYearOptions,
  onNotify,
  isOffline,
  paymentMethodDisplayMode,
  onPaymentMethodDisplayModeChange,
  homeNavArrowsVisible,
  onHomeNavArrowsVisibleChange,
  errorBannerVisible,
  onErrorBannerVisibleChange,
  tagSummaries,
  merchantTransactionsSource,
  merchantSummaries,
  onPreviewTagReplacement,
  onReplaceTag,
  onGetTagTransactions,
  onTagTransactionClick,
  onPreviewMerchantRename,
  onRenameMerchant,
  onGetMerchantTransactions,
  onMerchantTransactionClick,
}) => {
  const [defaultCurrency, setDefaultCurrency] = useState('TWD');
  const [enabledCurrencies, setEnabledCurrencies] = useState<string[]>([...SUPPORTED_CURRENCIES]);
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState('');
  const [hasGeminiApiKey, setHasGeminiApiKey] = useState(false);
  const [syncApiUrl, setSyncApiUrl] = useState('');
  const [syncToken, setSyncToken] = useState('');
  const [testSheetEnabled, setTestSheetEnabled] = useState(false);

  useEffect(() => {
    Promise.all([
      db.settings.get('defaultCurrency'),
      db.settings.get('enabledCurrencies'),
      db.settings.get(GEMINI_API_KEY_SETTING_KEY),
      db.settings.get(staging ? testSheetKey : 'syncApiUrl'),
      db.settings.get('syncToken')
    ]).then(([currencySetting, enabledCurrenciesSetting, geminiApiKeySetting, apiUrlSetting, tokenSetting]) => {
      const nextEnabledCurrencies = getEnabledCurrencies(enabledCurrenciesSetting?.value);
      const savedGeminiApiKey = getGeminiApiKey(geminiApiKeySetting?.value);
      setEnabledCurrencies(nextEnabledCurrencies);
      setDefaultCurrency(getPreferredCurrency(currencySetting?.value, nextEnabledCurrencies));
      setGeminiApiKeyInput(savedGeminiApiKey);
      setHasGeminiApiKey(savedGeminiApiKey.length > 0);
      if (channel) {
        const config = readTestSheet(apiUrlSetting?.value);
        if (config !== mockConfig) {
          setTestSheetEnabled(true);
          setSyncApiUrl(config.apiUrl);
          setSyncToken(config.token);
        }
        return;
      }
      if (apiUrlSetting?.value) setSyncApiUrl(apiUrlSetting.value);
      if (tokenSetting?.value) setSyncToken(tokenSetting.value);
    });
  }, []);

  const handleDefaultCurrencyChange = async (e: React.ChangeEvent<HTMLSelectElement>) => {
    const newVal = e.target.value;
    setDefaultCurrency(newVal);
    await db.settings.put({ key: 'defaultCurrency', value: newVal });
    onDataChange();
  };

  const handleEnabledCurrencyToggle = async (currency: string) => {
    const isEnabled = enabledCurrencies.includes(currency);
    // Defensive invariant: never disable the last currency. The user-facing
    // warning for this case lives in PreferencesSection.
    if (isEnabled && enabledCurrencies.length === 1) return;

    const nextEnabledCurrencies = isEnabled
      ? enabledCurrencies.filter((item) => item !== currency)
      : SUPPORTED_CURRENCIES.filter((item) => item === currency || enabledCurrencies.includes(item));
    const nextDefaultCurrency = getPreferredCurrency(defaultCurrency, nextEnabledCurrencies);

    setEnabledCurrencies(nextEnabledCurrencies);
    setDefaultCurrency(nextDefaultCurrency);

    await db.settings.bulkPut([
      { key: 'enabledCurrencies', value: nextEnabledCurrencies },
      { key: 'defaultCurrency', value: nextDefaultCurrency }
    ]);
    onDataChange();
  };

  const handlePaymentMethodDisplayModeChange = async (mode: PaymentMethodDisplayMode) => {
    onPaymentMethodDisplayModeChange(mode);
    await db.settings.put({ key: PAYMENT_METHOD_DISPLAY_MODE_SETTING_KEY, value: mode });
    onDataChange();
  };

  const handleHomeNavArrowsVisibleChange = async (visible: boolean) => {
    onHomeNavArrowsVisibleChange(visible);
    await db.settings.put({ key: HOME_NAV_ARROWS_VISIBLE_SETTING_KEY, value: visible });
    onDataChange();
  };

  const handleErrorBannerVisibleChange = async (visible: boolean) => {
    onErrorBannerVisibleChange(visible);
    await db.settings.put({ key: ERROR_BANNER_VISIBLE_SETTING_KEY, value: visible });
    onDataChange();
  };

  const saveGeminiApiKey = async (): Promise<void> => {
    const trimmedApiKey = geminiApiKeyInput.trim();
    if (trimmedApiKey) {
      await db.settings.put({ key: GEMINI_API_KEY_SETTING_KEY, value: trimmedApiKey });
    } else {
      await db.settings.delete(GEMINI_API_KEY_SETTING_KEY);
    }
    setGeminiApiKeyInput(trimmedApiKey);
    setHasGeminiApiKey(trimmedApiKey.length > 0);
    onNotify(trimmedApiKey ? 'AI 設定已儲存' : 'AI 設定已清除');
    onDataChange();
  };

  const saveSyncConfig = async (enableTestSheet: boolean): Promise<SyncOutcome> => {
    if (preview) throw new Error('PR 預覽僅使用 mock');
    if (staging) {
      if (enableTestSheet) {
        const value = testSheetConfig(syncApiUrl.trim(), syncToken);
        await db.settings.put({ key: testSheetKey, value });
        setTestSheetEnabled(true);
      } else {
        await db.settings.delete(testSheetKey);
        setTestSheetEnabled(false);
        setSyncApiUrl('');
        setSyncToken('');
      }
      onDataChange();
      return onTriggerSync('同步設定後立即同步');
    }
    await db.settings.bulkPut([
      { key: 'syncApiUrl', value: syncApiUrl.trim() },
      { key: 'syncToken', value: syncToken.trim() }
    ]);
    onDataChange();
    return onTriggerSync('同步設定後立即同步');
  };

  const exportToCSV = async (): Promise<void> => {
    const transactions = await db.transactions.toArray();
    const fileName = `cozy_pocket_backup_${format(new Date(), 'yyyyMMdd')}.csv`;
    downloadCSV(buildTransactionsCSV(transactions), fileName);
  };

  const parseImportFile = async (file: File) => previewImport(await file.text());

  const commitImport = (
    preview: ImportPreview,
    mode: 'overwrite' | 'append',
    signal: AbortSignal,
  ): Promise<ImportCommitResult> => commitCsvImport(preview, mode, signal, async () => {
    onDataChange();
    try {
      return await onTriggerSync('匯入後立即同步');
    } catch {
      // The local transaction has already committed. Do not invite a retry.
      return { total: 0, failed: 0, skippedOffline: false, syncError: true };
    }
  });

  const resetLocalData = async (): Promise<void> => {
    clearLocalKeys();
    await db.delete();
  };

  const scrollArea = React.useRef<HTMLDivElement>(null);
  const overviewScroll = React.useRef(0);
  const tagScroll = React.useRef(0);
  const merchantScroll = React.useRef(0);
  React.useLayoutEffect(() => {
    if (section === 'tags') {
      scrollArea.current?.scrollTo(0, showTagDetail ? 0 : tagScroll.current);
      return;
    }
    tagScroll.current = 0;
    if (section !== 'merchant') {
      scrollArea.current?.scrollTo(0, section ? 0 : overviewScroll.current);
      return;
    }
    scrollArea.current?.scrollTo(0, showMerchantDetail ? 0 : merchantScroll.current);
    if (!showMerchantDetail) merchantScroll.current = 0;
  }, [section, showMerchantDetail, showTagDetail]);

  const pageTitle = section ? SETTINGS_SECTION_COPY[section].title : '資料與設定';
  const pageBackgroundStyle: React.CSSProperties = {
    background: `radial-gradient(circle at top, ${SECTION_GLOW_COLORS[section || 'overview']}, transparent 28%), linear-gradient(180deg, #1f2235 0%, #171a29 48%, #121520 100%)`,
  };
  const overviewItems: SettingsOverviewItem[] = [
    {
      section: 'preferences',
      title: SETTINGS_SECTION_COPY.preferences.title,
      description: SETTINGS_SECTION_COPY.preferences.description,
      meta: `${defaultCurrency} · ${enabledCurrencies.length} 個可用幣別`,
      icon: Globe,
      accentClassName: 'border-cyan-400/20 bg-cyan-500/12 text-cyan-200',
    },
    {
      section: 'recurring',
      ...SETTINGS_SECTION_COPY.recurring,
      meta: '單一執行裝置',
      icon: Repeat,
      accentClassName: 'border-cyan-400/20 bg-cyan-500/12 text-cyan-200',
    },
    {
      section: 'ai',
      title: SETTINGS_SECTION_COPY.ai.title,
      description: SETTINGS_SECTION_COPY.ai.description,
      meta: hasGeminiApiKey ? 'API key 已設定' : '尚未設定 API key',
      icon: Sparkles,
      accentClassName: 'border-cyan-400/20 bg-cyan-500/12 text-cyan-200',
    },
    {
      section: 'sync',
      title: SETTINGS_SECTION_COPY.sync.title,
      description: SETTINGS_SECTION_COPY.sync.description,
      meta: isOffline ? '目前離線' : '可執行同步',
      icon: CloudUpload,
      accentClassName: 'border-indigo-400/20 bg-indigo-500/12 text-indigo-200',
    },
    {
      section: 'tags',
      title: SETTINGS_SECTION_COPY.tags.title,
      description: SETTINGS_SECTION_COPY.tags.description,
      meta: `${tagSummaries.length} 個 tag`,
      icon: Tags,
      accentClassName: 'border-cyan-400/20 bg-cyan-500/12 text-cyan-200',
    },
    {
      section: 'merchant',
      title: SETTINGS_SECTION_COPY.merchant.title,
      description: SETTINGS_SECTION_COPY.merchant.description,
      meta: `${merchantSummaries.length} 個商家`,
      icon: Store,
      accentClassName: 'border-amber-400/20 bg-amber-500/12 text-amber-200',
    },
    {
      section: 'import-export',
      title: SETTINGS_SECTION_COPY['import-export'].title,
      description: SETTINGS_SECTION_COPY['import-export'].description,
      meta: '交易與設定備份',
      icon: ArrowUpDown,
      accentClassName: 'border-amber-400/20 bg-amber-500/12 text-amber-200',
    },
    {
      section: 'danger',
      title: SETTINGS_SECTION_COPY.danger.title,
      description: SETTINGS_SECTION_COPY.danger.description,
      meta: '建置資訊 / Toast 測試',
      icon: Wrench,
      accentClassName: 'border-slate-400/20 bg-slate-500/12 text-slate-200',
    },
  ];

  const renderOverview = () => (
    <>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {overviewItems.filter(item => !channel || item.section !== 'ai').map((item) => {
          const Icon = item.icon;

          return (
            <button
              key={item.section}
              type="button"
              onClick={() => {
                overviewScroll.current = scrollArea.current?.scrollTop ?? 0;
                onOpenSection(item.section);
              }}
              className="group flex min-h-[9.5rem] items-stretch gap-4 rounded-[28px] border border-white/8 bg-white/[0.045] p-5 text-left shadow-[0_18px_50px_rgba(0,0,0,0.24)] backdrop-blur-sm transition-colors hover:bg-white/[0.065] active:scale-[0.99] sm:p-6"
            >
              <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${item.accentClassName}`}>
                <Icon size={20} />
              </div>
              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <h3 className="text-base font-black tracking-[0.02em] text-white">{item.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-400">{item.description}</p>
                  </div>
                  <ChevronRight size={20} className="mt-0.5 shrink-0 text-slate-500 transition-colors group-hover:text-white" />
                </div>
                <p className="mt-auto pt-4 text-xs font-black uppercase tracking-[0.18em] text-slate-500">{item.meta}</p>
              </div>
            </button>
          );
        })}
      </div>
    </>
  );

  const renderSection = () => {
    switch (section) {
      case 'recurring':
        if (preview) return <p>預覽版只支援模擬交易，無法指定重複事件執行裝置。</p>;
        return <React.Suspense fallback={<p>讀取中…</p>}><RecurringSection currency={defaultCurrency} onDataChange={onDataChange}
          offline={isOffline} onSync={() => onTriggerSync('重複事件入帳後同步')} /></React.Suspense>;
      case 'preferences':
        return (
          <PreferencesSection
            defaultCurrency={defaultCurrency}
            enabledCurrencies={enabledCurrencies}
            paymentMethodDisplayMode={paymentMethodDisplayMode}
            homeNavArrowsVisible={homeNavArrowsVisible}
            errorBannerVisible={errorBannerVisible}
            onDefaultCurrencyChange={handleDefaultCurrencyChange}
            onEnabledCurrencyToggle={(currency) => void handleEnabledCurrencyToggle(currency)}
            onPaymentMethodDisplayModeChange={(mode) => void handlePaymentMethodDisplayModeChange(mode)}
            onHomeNavArrowsVisibleChange={(visible) => void handleHomeNavArrowsVisibleChange(visible)}
            onErrorBannerVisibleChange={(visible) => void handleErrorBannerVisibleChange(visible)}
            onNotify={onNotify}
          />
        );
      case 'ai':
        if (channel) return null;
        return (
          <AiSection
            geminiApiKeyInput={geminiApiKeyInput}
            hasGeminiApiKey={hasGeminiApiKey}
            isOffline={isOffline}
            onGeminiApiKeyInputChange={setGeminiApiKeyInput}
            onSaveGeminiApiKey={saveGeminiApiKey}
          />
        );
      case 'sync':
        return (
          <SyncSection
            testSheetEnabled={testSheetEnabled}
            syncApiUrl={syncApiUrl}
            syncToken={syncToken}
            setSyncApiUrl={setSyncApiUrl}
            setSyncToken={setSyncToken}
            onSaveSyncConfig={saveSyncConfig}
            onOpenSyncProgress={onOpenSyncProgress}
            onOpenPullReports={onOpenPullReports}
            onPullFromCloud={onPullFromCloud}
            pullYearOptions={pullYearOptions}
            onNotify={onNotify}
            isOffline={isOffline}
          />
        );
      case 'tags':
        return (
          <TagManagementSection
            showTagDetail={showTagDetail}
            onOpenTagDetail={() => {
              tagScroll.current = scrollArea.current?.scrollTop ?? 0;
              onOpenTagDetail();
            }}
            tagSummaries={tagSummaries}
            paymentMethodDisplayMode={paymentMethodDisplayMode}
            onPreviewTagReplacement={onPreviewTagReplacement}
            onReplaceTag={onReplaceTag}
            onGetTagTransactions={onGetTagTransactions}
            onTagTransactionClick={onTagTransactionClick}
            onDataChange={onDataChange}
            onOpenSyncProgress={onOpenSyncProgress}
            onNotify={onNotify}
          />
        );
      case 'merchant':
        return (
          <MerchantManagementSection
            showMerchantDetail={showMerchantDetail}
            onOpenMerchantDetail={() => {
              merchantScroll.current = scrollArea.current?.scrollTop ?? 0;
              onOpenMerchantDetail();
            }}
            transactions={merchantTransactionsSource}
            merchantSummaries={merchantSummaries}
            paymentMethodDisplayMode={paymentMethodDisplayMode}
            onPreviewMerchantRename={onPreviewMerchantRename}
            onRenameMerchant={onRenameMerchant}
            onGetMerchantTransactions={onGetMerchantTransactions}
            onMerchantTransactionClick={onMerchantTransactionClick}
            onDataChange={onDataChange}
            onOpenSyncProgress={onOpenSyncProgress}
            onNotify={onNotify}
          />
        );
      case 'import-export':
        return (
          <ImportExportSection
            onExportToCsv={exportToCSV}
            onParseImportFile={parseImportFile}
            onCommitImport={commitImport}
            onOpenSyncProgress={onOpenSyncProgress}
            onNotify={onNotify}
          />
        );
      case 'danger':
        return (
          <DangerZoneSection
            onCountUnsyncedTransactions={() => db.transactions.filter(tx => tx.syncStatus !== 'synced').count()}
            onResetLocalData={resetLocalData}
            onInsertExamples={onInsertExamples}
            onPreviewDeleteExamples={onPreviewDeleteExamples}
            onDeleteExamples={onDeleteExamples}
            onDataChange={onDataChange}
            onNotify={onNotify}
          />
        );
      default:
        return renderOverview();
    }
  };

  return (
    <div className="flex h-full w-full flex-col bg-[#1a1c2c] select-none overflow-hidden text-slate-200">
      <div className="flex-none">
        <PageHeader
          title={showTagDetail ? '標籤詳情' : showMerchantDetail ? '商家詳情' : pageTitle}
          leftAction={<ArrowLeft size={26} />}
          onLeftAction={section ? onCloseSection : onClose}
        />
      </div>

      <div
        ref={scrollArea}
        onScroll={section === 'tags' && !showTagDetail
          ? event => { tagScroll.current = event.currentTarget.scrollTop; }
          : undefined}
        className="flex-1 overflow-y-auto px-4 pt-6 sm:px-6 sm:pt-8 no-scrollbar"
        style={pageBackgroundStyle}
      >
        <div className="mx-auto max-w-6xl space-y-6 pb-10">
          {section && !showMerchantDetail && !showTagDetail && (
            <p className="mx-auto max-w-3xl text-center text-sm font-semibold leading-relaxed text-slate-400">
              {SETTINGS_SECTION_COPY[section].description}
            </p>
          )}
          {renderSection()}
        </div>
      </div>
    </div>
  );
};

export default SettingsPage;
