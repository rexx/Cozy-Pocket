import { activeTransactions } from './transactionRevision';
import { db } from '../db';
import type { Transaction } from '../types';
import { getMerchantComparisonKey, renameMerchantInTransactions, type MerchantRenamePreview } from './merchantService';
import { replaceTagInTransactions, splitTags, type TagReplacementPreview } from './tagService';

type Preview = MerchantRenamePreview | TagReplacementPreview;
export type Reviewed<T extends Preview> = T & { snapshot: ReadonlyMap<string, Transaction> };

export class StaleManagementPreview extends Error {
  constructor() {
    super('交易資料已變更，本次未寫入。請重新預覽後再確認。');
  }
}

// Include possible merge destinations, even if no such row exists yet.
function relevantRows(rows: Transaction[], preview: Preview) {
  rows = activeTransactions(rows);
  if ('oldMerchant' in preview) {
    const keys = new Set([preview.oldMerchant, preview.newMerchant].map(getMerchantComparisonKey));
    return rows.filter(row => keys.has(getMerchantComparisonKey(row.merchant || '')));
  }
  const tags = new Set([preview.oldTag, ...preview.replacementTags]);
  return rows.filter(row => splitTags(row.tags).some(tag => tags.has(tag)));
}

export function reviewManagementChange<T extends Preview>(rows: Transaction[], preview: T): Reviewed<T> {
  const snapshot = new Map(relevantRows(rows, preview).map(row => [row.id, { ...row }]));
  return { ...preview, snapshot };
}

// All transaction fields are primitive. Equal versions alone do not prove
// equality after imports or concurrent edits.
function unchanged(before: Transaction, current: Transaction) {
  const keys = Object.keys(before) as (keyof Transaction)[];
  return keys.length === Object.keys(current).length && keys.every(key =>
    Object.prototype.hasOwnProperty.call(current, key) && Object.is(before[key], current[key]));
}

export function commitManagementChange(reviewed: Reviewed<Preview>) {
  return db.transaction('rw', db.transactions, async () => {
    // Re-scan inside the write lock: bulkGet of the old IDs would miss new
    // matches. Never restore a removed row or write the React snapshot.
    const rows = relevantRows(await db.transactions.toArray(), reviewed);
    const byId = new Map(rows.map(row => [row.id, row]));
    if (byId.size !== reviewed.snapshot.size) throw new StaleManagementPreview();

    // Preserve the preview order: the first spelling of a merge target wins.
    const current: Transaction[] = [];
    for (const [id, before] of reviewed.snapshot) {
      const row = byId.get(id);
      if (!row || !unchanged(before, row)) throw new StaleManagementPreview();
      current.push(row);
    }

    const { updatedTransactions } = 'oldMerchant' in reviewed
      ? renameMerchantInTransactions(current, reviewed.oldMerchant, reviewed.normalizedInput)
      : replaceTagInTransactions(current, reviewed.oldTag, reviewed.replacementTags);
    if (!updatedTransactions.length || updatedTransactions.length !== reviewed.affectedCount) {
      throw new StaleManagementPreview();
    }

    const timestamp = Date.now();
    const updates = updatedTransactions.map((tx, index) => ({
      ...tx,
      updatedAt: timestamp + index,
      version: (tx.version || 0) + 1,
      syncStatus: 'pending' as const,
      lastSyncError: undefined,
    }));
    await db.transactions.bulkPut(updates);
    return updates;
  });
}
