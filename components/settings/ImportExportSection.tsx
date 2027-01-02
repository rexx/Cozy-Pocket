import React, { useRef, useState } from 'react';
import { Download, ShieldAlert, Upload } from 'lucide-react';
import { format } from 'date-fns';
import { SyncOutcome } from '../../types';
import { confirmAction } from '../../services/dialogService';
import {
  exportSettingsBackup,
  parseSettingsBackupFile,
  restoreSettingsBackup,
  type SettingsBackupFile,
  type SettingsBackupOptions,
  type SettingsBackupPreview,
} from '../../services/settingsBackupService';
import SettingsSection, {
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
import { buildSyncedOperationMessage } from '../../services/notificationMessageService';
import SettingsFeedbackCard, { SettingsStatusCard } from './SettingsFeedbackCard';
import type { ImportPreview } from '../../services/csvService';

export interface ImportCommitResult extends SyncOutcome {
  syncError?: boolean;
}

// Every option here is opt-in: the two credentials are plaintext in the
// exported file, and pull reports are sync history rather than settings.
const SETTINGS_BACKUP_OPTION_ITEMS: Array<{
  key: keyof SettingsBackupOptions;
  label: string;
  hint: string;
  isSensitive: boolean;
}> = [
  { key: 'includeGeminiApiKey', label: '包含 Gemini API key', hint: '重裝後免重新申請', isSensitive: true },
  { key: 'includeSyncToken', label: '包含同步 token', hint: '重裝後免重新輸入', isSensitive: true },
  { key: 'includePullReports', label: '包含同步紀錄', hint: '歷次雲端同步的稽核報告', isSensitive: false },
];

const DEFAULT_SETTINGS_BACKUP_OPTIONS: SettingsBackupOptions = {
  includeGeminiApiKey: false,
  includeSyncToken: false,
  includePullReports: false,
};

const formatBackupTimestamp = (isoValue: string): string => {
  if (!isoValue) return '未知時間';
  const parsed = new Date(isoValue);
  return Number.isNaN(parsed.getTime()) ? '未知時間' : format(parsed, 'yyyy-MM-dd HH:mm');
};

interface ImportExportSectionProps {
  onExportToCsv: () => Promise<void>;
  onParseImportFile: (file: File) => Promise<ImportPreview>;
  onCommitImport: (preview: ImportPreview, mode: 'overwrite' | 'append', signal: AbortSignal) => Promise<ImportCommitResult>;
  onOpenSyncProgress: () => void;
  onNotify: (message: string) => void;
}

const ImportExportSection: React.FC<ImportExportSectionProps> = ({
  onExportToCsv,
  onParseImportFile,
  onCommitImport,
  onOpenSyncProgress,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const settingsFileInputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<SettingsStatus>(idleStatus);
  const [selectedImportFileName, setSelectedImportFileName] = useState('');
  const importLock = useRef<AbortController | null>(null);
  React.useLayoutEffect(() => () => importLock.current?.abort(), []);
  const [importBusy, setImportBusy] = useState(false);
  const withImportLock = async (action: (signal: AbortSignal) => Promise<void>, replace = false) => {
    if (replace) {
      importLock.current?.abort();
      importLock.current = null;
    }
    if (importLock.current) return;
    const controller = new AbortController();
    importLock.current = controller;
    setImportBusy(true);
    try {
      await action(controller.signal);
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatus({ type: 'error', message: `匯入失敗: ${error instanceof Error ? error.message : String(error)}` });
    } finally {
      if (!controller.signal.aborted) {
        importLock.current = null;
        setImportBusy(false);
      }
    }
  };
  const [isParsingImportFile, setIsParsingImportFile] = useState(false);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [backupOptions, setBackupOptions] = useState<SettingsBackupOptions>(DEFAULT_SETTINGS_BACKUP_OPTIONS);
  const [selectedSettingsFileName, setSelectedSettingsFileName] = useState('');
  const [isParsingSettingsFile, setIsParsingSettingsFile] = useState(false);
  const [settingsBackup, setSettingsBackup] = useState<SettingsBackupFile | null>(null);
  const [settingsPreview, setSettingsPreview] = useState<SettingsBackupPreview | null>(null);
  const openSyncProgressAction: SettingsStatusAction = { label: '查看同步狀態', onClick: onOpenSyncProgress };
  const hasSensitiveBackupOption = backupOptions.includeGeminiApiKey || backupOptions.includeSyncToken;

  const handleExportToCsv = async () => {
    try {
      await onExportToCsv();
      onNotify('匯出成功');
      setStatus(idleStatus);
    } catch (err: any) {
      setStatus({ type: 'error', message: `匯出失敗: ${err.message}` });
    }
  };

  const handleBackupOptionToggle = (key: keyof SettingsBackupOptions) => {
    setBackupOptions((current) => ({ ...current, [key]: !current[key] }));
  };

  const handleExportSettings = async () => {
    try {
      await exportSettingsBackup(backupOptions);
      onNotify(hasSensitiveBackupOption ? '設定已匯出，檔案含金鑰請妥善保管' : '設定已匯出');
      setStatus(idleStatus);
    } catch (err: any) {
      setStatus({ type: 'error', message: `設定匯出失敗: ${err.message}` });
    }
  };

  const selection = useRef(0);
  const restoreLock = useRef(false);
  const [restoring, setRestoring] = useState(false);
  React.useLayoutEffect(() => () => { selection.current++; }, []);

  const resetSettingsFileSelection = () => {
    selection.current++;
    setIsParsingSettingsFile(false);
    setSettingsBackup(null);
    setSettingsPreview(null);
    setSelectedSettingsFileName('');
    if (settingsFileInputRef.current) settingsFileInputRef.current.value = '';
  };

  const handleSettingsFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (restoreLock.current) return;
    const file = e.target.files?.[0];
    resetSettingsFileSelection();
    setStatus(idleStatus);
    if (!file) return;
    const request = selection.current;
    setSelectedSettingsFileName(file.name);

    try {
      setIsParsingSettingsFile(true);
      const { backup, preview } = await parseSettingsBackupFile(file);
      if (selection.current !== request) return;
      setSettingsBackup(backup);
      setSettingsPreview(preview);
    } catch (err: any) {
      if (selection.current !== request) return;
      setStatus({ type: 'error', message: `設定檔預覽失敗: ${err.message}` });
    } finally {
      if (selection.current === request) setIsParsingSettingsFile(false);
    }
  };

  const handleRestoreSettings = async () => {
    if (!settingsBackup || !settingsPreview) {
      setStatus({ type: 'warning', message: '請先選擇設定備份檔並完成預覽' });
      return;
    }

    if (restoreLock.current) return;
    restoreLock.current = true;
    setRestoring(true);
    const request = selection.current;
    try {
      const confirmed = await confirmAction({
        title: '還原設定？',
        text: `將以 ${formatBackupTimestamp(settingsPreview.exportedAt)} 的備份覆蓋同名設定。\n${settingsPreview.syncNotice}`,
        confirmButtonText: '確認還原',
        cancelButtonText: '取消',
        tone: settingsPreview.includesSyncCredentials ? 'danger' : 'default',
      });
      if (!confirmed || selection.current !== request) return;
      const result = await restoreSettingsBackup(settingsBackup, settingsPreview.syncAction);
      if (selection.current !== request) return;
      resetSettingsFileSelection();
      const summary = `已還原設定 ${result.settingCount} 項${
        result.pullReportCount > 0 ? `、同步紀錄 ${result.pullReportCount} 筆` : ''
      }`;
      // Preferences are read into React state at app boot, so the running
      // session keeps showing the pre-restore values until a reload.
      const shouldReload = await confirmAction({
        title: '設定已還原',
        text: `${summary}。需要重新載入才會套用。`,
        confirmButtonText: '立即重新載入',
        cancelButtonText: '稍後',
        icon: 'success',
      });
      if (shouldReload) {
        window.location.reload();
        return;
      }
      setStatus({ type: 'success', message: `${summary}\n重新載入 App 後才會套用` });
    } catch (err: any) {
      setStatus({ type: 'error', message: `設定還原失敗: ${err.message}` });
    } finally {
      restoreLock.current = false;
      setRestoring(false);
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>, signal: AbortSignal) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setStatus(idleStatus);
    setImportPreview(null);
    setSelectedImportFileName(file?.name || '');
    setIsParsingImportFile(Boolean(file));
    if (!file) return;

    try {
      const preview = await onParseImportFile(file);
      if (signal.aborted) return;
      setImportPreview(preview);
      if (preview.validRows === 0) {
        setStatus({ type: 'warning', message: '預覽完成，但找不到可匯入的有效交易紀錄' });
      } else {
        setStatus(idleStatus);
      }
    } catch (err: any) {
      if (signal.aborted) return;
      setStatus({ type: 'error', message: `檔案預覽失敗: ${err.message}` });
    } finally {
      if (!signal.aborted) setIsParsingImportFile(false);
    }
  };

  const handleImportFromPreview = async (mode: 'overwrite' | 'append', signal: AbortSignal) => {
    if (!importPreview || importPreview.validRows === 0) {
      setStatus({ type: 'warning', message: '請先選擇可匯入的 CSV 檔案並完成預覽' });
      return;
    }

    const deletions = importPreview.transactions.filter(tx => tx.deleted).length;
    if (deletions && (!await confirmAction({ title: '同步刪除？', text: deletions + ' 筆刪除標記將永久生效並同步至雲端。', confirmButtonText: '繼續', cancelButtonText: '取消', tone: 'danger' }) || signal.aborted)) return;

    if (mode === 'overwrite') {
      if (importPreview.invalidRows) return;
      const firstConfirm = await confirmAction({
        title: '覆蓋匯入資料？',
        text: `保留刪除標記，覆蓋其他資料，並匯入 ${importPreview.validRows} 筆。確定要繼續嗎？`,
        confirmButtonText: '繼續',
        cancelButtonText: '取消',
        tone: 'danger',
      });
      if (signal.aborted || !firstConfirm) return;
      const secondConfirm = await confirmAction({
        title: '再次確認覆蓋匯入',
        text: '此操作會保留刪除標記並清空其他資料，且無法復原。確定要「完全覆蓋」嗎？',
        confirmButtonText: '完全覆蓋',
        cancelButtonText: '取消',
        tone: 'danger',
      });
      if (signal.aborted || !secondConfirm) return;
    }

    const hasDuplicateOverwriteRisk = (
      (mode === 'append' && importPreview.duplicateWithExistingCount > 0) ||
      importPreview.duplicateInFileCount > 0
    );
    if (hasDuplicateOverwriteRisk) {
      const duplicateConfirm = await confirmAction({
        title: '偵測到重複 ID',
        text: `既有 ${importPreview.duplicateWithExistingCount} 筆、檔案內 ${importPreview.duplicateInFileCount} 筆，刪除標記優先，其他資料會被覆蓋。確定要匯入嗎？`,
        confirmButtonText: '仍要匯入',
        cancelButtonText: '取消',
      });
      if (signal.aborted || !duplicateConfirm) return;
    }
    const { validRows, invalidRows, duplicateInFileCount, duplicateWithExistingCount } = importPreview;
    const details = [
      invalidRows && `略過 ${invalidRows} 筆格式不符`,
      duplicateWithExistingCount && `與既有資料重複 ${duplicateWithExistingCount} 個 ID，刪除標記優先`,
      duplicateInFileCount && `檔案內 ${duplicateInFileCount} 個重複 ID 優先保留刪除標記，否則以最後一列為準`,
    ].filter(Boolean).join('，');
    const summary = `有效 ${validRows} 列，寫入 ${new Set(importPreview.transactions.map(tx => tx.id)).size} 筆${details ? '，' + details : ''}`;
    const finalConfirm = await confirmAction({
      title: mode === 'overwrite' ? '執行覆寫匯入？' : '執行附加匯入？',
      text: `${summary}。寫入後將嘗試同步，確定執行？`,
      confirmButtonText: '確認匯入',
      cancelButtonText: '取消',
      tone: mode === 'overwrite' ? 'danger' : 'default',
    });
    if (signal.aborted || !finalConfirm) return;

    const result = await onCommitImport(importPreview, mode, signal);
    if (signal.aborted) return;
    setImportPreview(null);
    setSelectedImportFileName('');
    if (result.syncError) {
      setStatus({ type: 'error', message: `本機已匯入，${summary}。同步失敗，請到同步狀態重試。` });
      return;
    }
    applyOperationMessage(
      buildSyncedOperationMessage(`匯入成功，${summary}`, result, {
        successSurface: details ? 'status' : 'toast',
      }),
      { notify: onNotify, setStatus, syncProgressAction: openSyncProgressAction }
    );
  };

  return (
    <SettingsSection>
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <div className={`${sectionPanelClassName} flex h-full flex-col`}>
          <div className="mb-4 space-y-1">
            <p className={sectionLabelClassName}>Export Backup</p>
            <p className="text-sm text-slate-300">將目前所有記帳紀錄匯出為 CSV。</p>
          </div>
          <div className="mt-auto">
            <button type="button" onClick={() => void handleExportToCsv()} className={`${sectionSecondaryButtonClassName} w-full`}>
              <Download size={16} />
              匯出 CSV
            </button>
          </div>
        </div>

        <div className={`${sectionPanelClassName} flex h-full flex-col space-y-4`}>
          <div className="space-y-1">
            <p className={sectionLabelClassName}>Import From CSV</p>
            <p className="text-sm text-slate-300">選擇備份檔，先看預覽再決定如何匯入。</p>
          </div>

          <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={(e) => void withImportLock(signal => handleImportFileChange(e, signal), true)} />
          <button
            type="button"
            disabled={importBusy}
            onClick={() => fileInputRef.current?.click()}
            className={`${sectionSecondaryButtonClassName} w-full justify-center`}
          >
            <Upload size={16} />
            {selectedImportFileName || '匯入 CSV'}
          </button>

          {isParsingImportFile && (
            <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-slate-300">
              解析檔案中，正在建立匯入預覽...
            </div>
          )}

          {importPreview && (
            <SettingsFeedbackCard title="匯入預覽" tone="warning">
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                <p>資料列：{importPreview.totalRows} 行</p>
                <p>可匯入：{importPreview.validRows} 筆</p>
                <p className="text-amber-200">重複 ID（既有資料）：{importPreview.duplicateWithExistingCount} 筆</p>
                <p className="text-amber-200">重複 ID（檔案內）：{importPreview.duplicateInFileCount} 筆</p>
              </div>
              {importPreview.invalidRows > 0 && (
                <details className="text-red-300">
                  <summary>略過 {importPreview.invalidRows} 筆格式不符，已停用覆寫。查看原因</summary>
                  {importPreview.rejected.map(row => (
                    <p key={row.rowNumber}>第 {row.rowNumber} 行：{row.reason}</p>
                  ))}
                </details>
              )}
            </SettingsFeedbackCard>
          )}

          {importPreview && importPreview.validRows > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={importBusy}
                onClick={() => void withImportLock(signal => handleImportFromPreview('append', signal))}
                className={sectionSecondaryButtonClassName}
              >
                <Upload size={16} />
                附加匯入
              </button>
              <button
                type="button"
                disabled={importBusy || importPreview.invalidRows > 0}
                onClick={() => void withImportLock(signal => handleImportFromPreview('overwrite', signal))}
                className={sectionSecondaryButtonClassName}
              >
                <Upload size={16} />
                覆寫匯入
              </button>
            </div>
          )}
        </div>

        {!__CHANNEL__ && <>
        <div className={`${sectionPanelClassName} flex h-full flex-col space-y-4`}>
          <div className="space-y-1">
            <p className={sectionLabelClassName}>Export Settings</p>
            <p className="text-sm text-slate-300">把偏好設定匯出為 JSON，重裝 App 後可一次還原。</p>
          </div>

          <div className="space-y-2">
            {SETTINGS_BACKUP_OPTION_ITEMS.map((option) => {
              const checked = backupOptions[option.key];
              return (
                <label
                  key={option.key}
                  className={`flex items-center gap-3 rounded-2xl border px-3 py-3 text-sm font-bold transition-colors ${
                    checked
                      ? 'border-cyan-400/25 bg-cyan-500/12 text-white'
                      : 'border-white/10 bg-[#0f1321] text-slate-400'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => handleBackupOptionToggle(option.key)}
                    className="h-4 w-4 accent-cyan-400"
                  />
                  <span className="min-w-0">
                    {option.label}
                    <span className="ml-2 text-xs font-medium text-slate-500">{option.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>

          {hasSensitiveBackupOption && (
            <div className="flex items-start gap-2 rounded-2xl border border-amber-400/20 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-200">
              <ShieldAlert size={16} className="mt-0.5 shrink-0" />
              <p>匯出的檔案會含明文金鑰，請勿分享或上傳到公開空間。</p>
            </div>
          )}

          <div className="mt-auto">
            <button type="button" onClick={() => void handleExportSettings()} className={`${sectionSecondaryButtonClassName} w-full`}>
              <Download size={16} />
              匯出設定 JSON
            </button>
          </div>
        </div>

        <div className={`${sectionPanelClassName} flex h-full flex-col space-y-4`}>
          <div className="space-y-1">
            <p className={sectionLabelClassName}>Restore Settings</p>
            <p className="text-sm text-slate-300">選擇設定備份檔，先看預覽再決定是否還原。</p>
          </div>

          <input
            disabled={restoring}
            ref={settingsFileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => void handleSettingsFileChange(e)}
          />
          <button
            type="button"
            disabled={restoring}
            onClick={() => settingsFileInputRef.current?.click()}
            className={`${sectionSecondaryButtonClassName} w-full justify-center`}
          >
            <Upload size={16} />
            {selectedSettingsFileName || '選擇設定 JSON'}
          </button>

          {isParsingSettingsFile && (
            <div className="rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-xs text-slate-300">
              解析檔案中，正在建立還原預覽...
            </div>
          )}

          {settingsPreview && (
            <SettingsFeedbackCard title="還原預覽" tone="warning">
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                <p>匯出時間：{formatBackupTimestamp(settingsPreview.exportedAt)}</p>
                <p>設定項目：{settingsPreview.settingKeys.length} 項</p>
                <p>同步紀錄：{settingsPreview.pullReportCount} 筆</p>
                <p className={settingsPreview.includesGeminiApiKey ? 'text-amber-200' : ''}>
                  Gemini API key：{settingsPreview.includesGeminiApiKey ? '包含' : '未包含'}
                </p>
                <p className={settingsPreview.includesSyncCredentials ? 'text-amber-200' : ''}>
                  {settingsPreview.syncNotice}
                </p>
              </div>
              {settingsPreview.skippedEntryCount > 0 && (
                <p className="text-red-300">略過無效項目：{settingsPreview.skippedEntryCount} 項</p>
              )}
            </SettingsFeedbackCard>
          )}

          {settingsPreview && (
            <button
              type="button"
              disabled={restoring}
              onClick={() => void handleRestoreSettings()}
              className={`${sectionSecondaryButtonClassName} w-full justify-center`}
            >
              <Upload size={16} />
              還原設定
            </button>
          )}
        </div>
        </>}
      </div>

      <SettingsStatusCard status={status} />
    </SettingsSection>
  );
};

export default ImportExportSection;
