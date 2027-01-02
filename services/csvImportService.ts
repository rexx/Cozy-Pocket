import { db } from '../db';
import type { Transaction } from '../types';
import { parseTransactionsFromCSV, type ImportPreview } from './csvService';

export const previewImport = async (text: string): Promise<ImportPreview> => {
  const { uniqueIds, ...parsed } = parseTransactionsFromCSV(text);
  // Overwrite can remove any row, including IDs absent from the file.
  const snapshot = new Map((await db.transactions.toArray()).map(tx => [tx.id, tx]));
  const duplicateWithExistingCount = uniqueIds.filter(id => snapshot.has(id)).length;
  return { ...parsed, snapshot, duplicateWithExistingCount };
};

// Transaction fields are primitives. Compare content even when revisions tie.
const unchanged = (before?: Transaction, after?: Transaction) => {
  if (!before || !after) return before === after;
  const keys = Object.keys(before) as (keyof Transaction)[];
  return keys.length === Object.keys(after).length && keys.every(key =>
    Object.prototype.hasOwnProperty.call(after, key) && Object.is(before[key], after[key]));
};

export const commitCsvImport = async <T>(
  preview: ImportPreview,
  mode: 'overwrite' | 'append',
  signal: AbortSignal,
  afterCommit: () => Promise<T>,
): Promise<T> => {
  const { transactions, invalidRows, snapshot } = preview;
  if (!transactions.length || (mode === 'overwrite' && invalidRows > 0)) {
    throw new Error('請修正 CSV 後再匯入');
  }
  signal.throwIfAborted();
  const overwrite = mode === 'overwrite';
  const ids = overwrite ? [] : Array.from(new Set(transactions.map(tx => tx.id)));
  let abort: (() => void) | undefined;
  try {
    await db.transaction('rw', db.transactions, async tx => {
      signal.throwIfAborted();
      abort = () => tx.abort();
      signal.addEventListener('abort', abort, { once: true });
      const current = overwrite ? await db.transactions.toArray() : await db.transactions.bulkGet(ids);
      signal.throwIfAborted();
      if ((overwrite && current.length !== snapshot.size) ||
          current.some((row, i) => !unchanged(snapshot.get(row?.id ?? ids[i]), row))) {
        throw new Error('既有資料已變更，請重新選擇 CSV 並確認預覽');
      }
      // Existing tombstones survive even an overwrite. Within a backup a
      // tombstone wins regardless of duplicate order.
      const writes = new Map(transactions.map(row => [row.id, row]));
      for (const row of transactions) if (row.deleted) {
        const old = snapshot.get(row.id);
        writes.set(row.id, old ? { ...old, deleted: row.deleted, version: row.version,
          updatedAt: row.updatedAt, syncStatus: 'pending', lastSyncError: undefined } : row);
      }
      for (const row of current) if (row?.deleted) writes.set(row.id, row);
      if (overwrite) await db.transactions.clear();
      signal.throwIfAborted();
      await db.transactions.bulkPut([...writes.values()]);
    });
  } finally {
    if (abort) signal.removeEventListener('abort', abort);
  }
  return afterCommit();
};
