import { readCredentials, sameCredentials, SyncConfigChanged, type Credentials } from './syncCredentialsService';
import { db } from '../db';
import { formatReadableDateTime, toEpochSeconds } from '../time';
import type { PullReportEntry, Transaction } from '../types';

export const activeTransactions = (rows: Transaction[]) => rows.filter(row => !row.deleted);

const fields = {
  merchant: '商家', name: '名稱', amount: '金額', currency: '幣別',
  timestamp: '日期時間', tags: 'Tag', note: '備註', paymentMethod: '付款方式',
  type: '收支', categoryId: '類別', subCategoryId: '子類別',
};
const keys = Object.keys(fields) as (keyof typeof fields)[];

export function changedFields(before: Transaction, after: Transaction) {
  return keys.filter(k => (before[k] ?? '') !== (after[k] ?? '')).map(key => ({ key, label: fields[key] }));
}

// Reports can also come from a settings backup, outside TypeScript's checks.
function validSnapshot(tx: Transaction | undefined): tx is Transaction {
  return !!tx && (tx.type === '收入' || tx.type === '支出') &&
    Number.isFinite(tx.amount) && tx.timestamp > 0 && toEpochSeconds(tx.timestamp) === tx.timestamp &&
    typeof tx.name === 'string' &&
    [tx.categoryId, tx.currency, tx.paymentMethod].every(v => typeof v === 'string' && v.trim()) &&
    [tx.subCategoryId, tx.merchant, tx.note, tx.tags].every(v => v === undefined || typeof v === 'string');
}

export type ReportHistory = Readonly<{ before: Transaction; after: Transaction }>;

export function reportHistory(entry: PullReportEntry): ReportHistory | undefined {
  const paired = (entry.action === 'updatedFromCloud' &&
    ['cloud_newer_version', 'cloud_newer_updatedAt', 'content_mismatch'].includes(entry.reason)) ||
    (['pushedLocalUpdateToCloud', 'pushedBackToCloud'].includes(entry.action) &&
      ['local_newer_version', 'local_newer_updatedAt'].includes(entry.reason));
  if (paired && entry.transactionId && validSnapshot(entry.before) && validSnapshot(entry.after) &&
      entry.before.id === entry.transactionId && entry.after.id === entry.transactionId) {
    return { before: entry.before, after: entry.after };
  }
}

// Serialize competing tabs. Sync acknowledgments may change local status without
// invalidating an edit, but even a same-version business change invalidates it.
export function matchesRevision(current: Transaction | undefined, expected: Transaction): boolean {
  return !!current && !current.deleted && current.id === expected.id && current.version === expected.version &&
    current.updatedAt === expected.updatedAt && keys.every(k => current[k] === expected[k]);
}

export function deleteRevision(expected: Transaction, config?: Credentials) {
  return db.transaction('rw', db.transactions, db.settings, async () => {
    if (config && !sameCredentials(config, await readCredentials())) throw new SyncConfigChanged();
    if (!matchesRevision(await db.transactions.get(expected.id), expected)) return false;
    const version = (expected.version || 1) + 1;
    const updatedAt = Math.max(Date.now(), (expected.updatedAt || 0) + 1);
    if (!Number.isSafeInteger(version) || version < 1 || !Number.isSafeInteger(updatedAt)) return false;
    await db.transactions.update(expected.id, {
      deleted: 'DELETE', syncStatus: 'pending', lastSyncError: undefined, version, updatedAt,
    });
    return true;
  });
}

export function saveRevision(expected: Transaction, source: Transaction, restoreConfig?: Credentials) {
  return db.transaction('rw', db.transactions, db.settings, async () => {
    if (restoreConfig && !sameCredentials(restoreConfig, await readCredentials())) throw new SyncConfigChanged();
    const current = await db.transactions.get(expected.id);
    if (!current || source.id !== current.id || !matchesRevision(current, expected)) return null;

    const { type, amount, currency, categoryId, subCategoryId, name, note, timestamp, paymentMethod, merchant, tags } = source;
    const next: Transaction = {
      id: current.id, type, amount, currency, categoryId, subCategoryId, name, note,
      timestamp, paymentMethod, merchant, tags, readableDateTime: formatReadableDateTime(timestamp),
      version: (current.version ?? 0) + 1,
      updatedAt: Math.max(Date.now(), (current.updatedAt ?? 0) + 1),
      syncStatus: 'pending',
    };
    await db.transactions.put(next);
    return next;
  });
}
