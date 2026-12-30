import { cleanCredential, finishCredentialChange, generationKey, readCredentials, type Credentials } from './syncCredentialsService';
import { isPullReport } from './pullReportValidationService';
import { snapshot, type Snapshot } from './recurringSnapshot';
import { BOOK, bookKey, books, readBook, type Book } from './recurringService';
import { channel } from '../channel';
import { format } from 'date-fns';
import { db, type AppSetting } from '../db';
import { PullReport } from '../types';
import { GEMINI_API_KEY_SETTING_KEY } from '../preferences';

export const SETTINGS_BACKUP_SCHEMA_VERSION = 1;

export const SYNC_TOKEN_SETTING_KEY = 'syncToken';
export const SYNC_API_URL_SETTING_KEY = 'syncApiUrl';

export interface SettingsBackupOptions {
  includeGeminiApiKey: boolean;
  includeSyncToken: boolean;
  includePullReports: boolean;
}

export interface SettingsBackupFile {
  recurring?: Snapshot;
  schemaVersion: number;
  exportedAt: string;
  dbVersion: number;
  settings: AppSetting[];
  pullReports?: PullReport[];
}

export interface SettingsBackupPreview {
  exportedAt: string;
  schemaVersion: number;
  settingKeys: string[];
  pullReportCount: number;
  includesGeminiApiKey: boolean;
  includesSyncCredentials: boolean;
  syncNotice: string;
  syncAction: SyncAction;
  skippedEntryCount: number;
}

export interface SettingsBackupRestoreResult {
  settingCount: number;
  pullReportCount: number;
}

const downloadJsonFile = (fileName: string, content: string): void => {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', fileName);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

export const buildSettingsBackup = async (
  options: SettingsBackupOptions
): Promise<SettingsBackupFile> => {
  if (channel) throw new Error('測試版不支援設定備份');
  const storedSettings = await db.settings.toArray();
  const excludedKeys = new Set<string>([generationKey, BOOK]);
  if (!options.includeGeminiApiKey) excludedKeys.add(GEMINI_API_KEY_SETTING_KEY);
  if (!options.includeSyncToken) excludedKeys.add(SYNC_TOKEN_SETTING_KEY);

  // The whole settings table is dumped rather than a key allowlist, so a
  // preference added later is backed up without anyone remembering to update
  // this file.
  const backup: SettingsBackupFile = {
    schemaVersion: SETTINGS_BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    dbVersion: db.verno,
    settings: storedSettings.filter((setting) => typeof setting.key === 'string' && !excludedKeys.has(setting.key)),
  };

  const book = await readBook();
  if (book) backup.recurring = snapshot(book);
  if (options.includePullReports) {
    backup.pullReports = await db.pullReports.toArray();
  }

  return backup;
};

export const exportSettingsBackup = async (options: SettingsBackupOptions): Promise<void> => {
  const backup = await buildSettingsBackup(options);
  const fileName = `cozy_pocket_settings_${format(new Date(), 'yyyyMMdd')}.json`;
  downloadJsonFile(fileName, JSON.stringify(backup, null, 2));
};

const isRecord = (value: unknown): value is Record<string, unknown> => (
  typeof value === 'object' && value !== null && !Array.isArray(value)
);

const sanitizeSettings = (raw: unknown): { settings: AppSetting[]; skipped: number } => {
  if (!Array.isArray(raw)) return { settings: [], skipped: 0 };
  const settings: AppSetting[] = [];
  let skipped = 0;
  for (const entry of raw) {
    if (!isRecord(entry) || typeof entry.key !== 'string' || !entry.key.trim() || entry.key === BOOK || entry.key === generationKey || !('value' in entry)) {
      skipped++;
      continue;
    }
    settings.push({ key: entry.key, value: entry.value });
  }
  return { settings, skipped };
};

const sanitizePullReports = (raw: unknown): { reports: PullReport[]; skipped: number } => {
  if (raw === undefined) return { reports: [], skipped: 0 };
  if (!Array.isArray(raw)) return { reports: [], skipped: 1 };
  const reports: PullReport[] = [];
  let skipped = 0;
  for (const entry of raw) {
    if (!isPullReport(entry)) {
      skipped++;
      continue;
    }
    reports.push(entry);
  }
  return { reports, skipped };
};

type SyncAction = 'unchanged' | 'replace' | 'retain' | 'disable';

const planSync = (settings: AppSetting[], current?: Credentials): {
  action: SyncAction;
  notice: string;
} => {
  const urls = settings.filter(s => s.key === SYNC_API_URL_SETTING_KEY);
  const tokens = settings.filter(s => s.key === SYNC_TOKEN_SETTING_KEY);
  if (urls.length > 1 || tokens.length > 1) throw new Error('備份檔含重複的同步設定');
  const apiUrl = cleanCredential(urls[0]?.value);
  const token = cleanCredential(tokens[0]?.value);
  if (apiUrl && apiUrl !== 'mock://cloud-sync' &&
      (!URL.canParse(apiUrl) || !['https:', 'http:'].includes(new URL(apiUrl).protocol))) {
    throw new Error('同步 URL 格式錯誤，未還原');
  }
  const presence = (included: boolean, value: string) => !included ? '未包含' : value ? '包含' : '空白或無效';
  const prefix = `同步 URL：${presence(!!urls.length, apiUrl)}，Token：${presence(!!tokens.length, token)}。`;
  if (!urls.length) {
    return { action: 'unchanged', notice: prefix + (tokens.length ? '略過單獨的 Token，' : '') + '同步設定不變。' };
  }
  if (apiUrl && token) return { action: 'replace', notice: prefix + '套用備份的配對，無需重新授權。' };
  if (!tokens.length && apiUrl && apiUrl === current?.apiUrl && current.token) {
    return { action: 'retain', notice: prefix + '網址相同，保留本機 Token，無需重新授權。' };
  }
  return { action: 'disable', notice: prefix + '停用同步並清除本機 Token，請重新輸入 Token 授權。' };
};

export const parseSettingsBackup = (
  raw: unknown, current?: Credentials
): { backup: SettingsBackupFile; preview: SettingsBackupPreview } => {
  if (!isRecord(raw) || typeof raw.schemaVersion !== 'number') {
    throw new Error('這不是 Cozy Pocket 的設定備份檔');
  }
  if (raw.schemaVersion > SETTINGS_BACKUP_SCHEMA_VERSION) {
    throw new Error(`備份檔版本 (${raw.schemaVersion}) 比目前 App 支援的版本 (${SETTINGS_BACKUP_SCHEMA_VERSION}) 新，請先更新 App`);
  }

  const { settings, skipped: skippedSettings } = sanitizeSettings(raw.settings);
  const { reports, skipped: skippedReports } = sanitizePullReports(raw.pullReports);

  const recurring = raw.recurring ? snapshot(raw.recurring as Snapshot) : undefined;
  if (!recurring && settings.length === 0 && reports.length === 0) {
    throw new Error(`備份檔內沒有可還原的設定，略過無效項目 ${skippedSettings + skippedReports} 項`);
  }

  const settingKeys = settings.map((setting) => setting.key);
  const backup: SettingsBackupFile = {
    schemaVersion: raw.schemaVersion,
    exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
    dbVersion: typeof raw.dbVersion === 'number' ? raw.dbVersion : 0,
    settings, recurring,
    ...(reports.length > 0 ? { pullReports: reports } : {}),
  };

  const plan = planSync(settings, current);
  const preview: SettingsBackupPreview = {
    exportedAt: backup.exportedAt,
    schemaVersion: backup.schemaVersion,
    settingKeys,
    pullReportCount: reports.length,
    includesGeminiApiKey: settingKeys.includes(GEMINI_API_KEY_SETTING_KEY),
    syncNotice: plan.notice,
    syncAction: plan.action,
    includesSyncCredentials: settingKeys.includes(SYNC_TOKEN_SETTING_KEY) || settingKeys.includes(SYNC_API_URL_SETTING_KEY),
    skippedEntryCount: skippedSettings + skippedReports,
  };

  return { backup, preview };
};

export const parseSettingsBackupFile = async (
  file: File
): Promise<{ backup: SettingsBackupFile; preview: SettingsBackupPreview }> => {
  const text = await file.text();
  if (!text.trim()) throw new Error('檔案內容為空');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('檔案不是有效的 JSON');
  }
  return parseSettingsBackup(raw, await readCredentials());
};

// Re-evaluate inside the write transaction. A concurrent edit that changes
// the confirmed outcome must go through preview again.
export const restoreSettingsBackup = async (
  backup: SettingsBackupFile, expectedAction?: SyncAction
): Promise<SettingsBackupRestoreResult> => {
  if (channel) throw new Error('測試版不支援還原設定');
  if (backup.settings.some(entry => typeof entry.key !== 'string' || entry.key === BOOK)) throw new Error('無法還原裝置專用紀錄');
  return db.transaction('rw', [db.settings, db.transactions, db.pullReports], async () => {
    const current = await readCredentials();
    const plan = planSync(backup.settings, current);
    if (expectedAction !== undefined && expectedAction !== plan.action) {
      throw new Error('同步設定已變更，請重新選檔預覽');
    }
    if (backup.recurring) {
      if (await readBook()) throw new Error('已有規則紀錄，為避免覆蓋請在空白裝置還原');
      const data = snapshot(backup.recurring);
      const value: Book = { ...data, owner: '', retired: false,
        link: { reader: true, id: '', epoch: 0, endpoint: '', revision: 0, released: false } };
      await books().add({ key: bookKey(), value });
    }
    const settings = backup.settings.filter(s =>
      s.key !== generationKey && (s.key !== SYNC_TOKEN_SETTING_KEY || plan.action === 'replace')
    ).map(s => s.key === SYNC_API_URL_SETTING_KEY || s.key === SYNC_TOKEN_SETTING_KEY
      ? { key: s.key, value: cleanCredential(s.value) } : s);
    if (plan.action === 'disable') await db.settings.delete(SYNC_TOKEN_SETTING_KEY);
    if (settings.length) await db.settings.bulkPut(settings);
    if (plan.action !== 'unchanged') await finishCredentialChange(current);
    const reports = backup.pullReports ?? [];
    if (!reports.every(isPullReport)) throw new Error('同步紀錄格式錯誤');
    if (reports.length) await db.pullReports.bulkPut(reports);
    return { settingCount: settings.length, pullReportCount: reports.length };
  });
};
