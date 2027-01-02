import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { beforeEach, expect, test, vi } from 'vitest';
import { db } from '../db';
import { buildTransactionsCSV } from '../services/csvService';
import { commitCsvImport, previewImport } from '../services/csvImportService';

const local = {
  id: 'local', version: 1, updatedAt: 1710000000000, timestamp: 1710000000,
  amount: 12, type: '\u652f\u51fa', categoryId: 'food', paymentMethod: 'cash',
};
const preview = (...ids) => previewImport(buildTransactionsCSV(ids.map(id => ({ ...local, id, amount: 99 }))));
const sync = vi.fn(async () => {
  expect(Dexie.currentTransaction).toBeNull();
  return db.transactions.toArray();
});
const commit = (file, mode, signal = new AbortController().signal) => commitCsvImport(file, mode, signal, sync);

beforeEach(async () => {
  sync.mockClear();
  await db.transactions.clear();
  await db.transactions.put(local);
});

test.each([{ version: 2 }, { updatedAt: local.updatedAt + 1 }, { amount: 24 }])(
  'append protects changes after duplicate confirmation %o', async change => {
    const file = await preview('local', 'new');
    await db.transactions.update('local', change);
    await expect(commit(file, 'append')).rejects.toThrow();
    expect(await db.transactions.toArray()).toEqual([{ ...local, ...change }]);
    expect(sync).not.toHaveBeenCalled();
  });

test.each(['insert', 'delete', 'replace', 'edit'])('overwrite protects concurrent %s', async action => {
  const file = await preview('new');
  if (action === 'delete' || action === 'replace') await db.transactions.delete('local');
  if (action === 'insert' || action === 'replace') await db.transactions.put({ ...local, id: 'other' });
  if (action === 'edit') await db.transactions.update('local', { note: 'changed' });
  const before = await db.transactions.toArray();
  await expect(commit(file, 'overwrite')).rejects.toThrow();
  expect(await db.transactions.toArray()).toEqual(before);
  expect(sync).not.toHaveBeenCalled();
});

test.each([' local', 'local ', 'local\t'])('reject ID alias %j before matching', async id => {
  const file = await preview(id, 'new');
  expect(file.rejected[0].reason).toContain('ID');
  expect(file.duplicateWithExistingCount).toBe(0);
  await expect(commit(file, 'overwrite')).rejects.toThrow();
  expect(sync).not.toHaveBeenCalled();
  expect((await commit(file, 'append')).map(tx => tx.id)).toEqual(['local', 'new']);
});

test('second put clone failure rolls back clear and first write without sync', async () => {
  const file = await preview('a', 'b');
  file.transactions[1].note = () => {};
  await expect(commit(file, 'overwrite')).rejects.toThrow(/clone/i);
  expect(await db.transactions.toArray()).toEqual([local]);
  expect(sync).not.toHaveBeenCalled();
});

test('cancel before commit leaves data alone', async () => {
  await expect(commit(await preview('new'), 'overwrite', AbortSignal.abort())).rejects.toThrow();
  expect(await db.transactions.toArray()).toEqual([local]);
  expect(sync).not.toHaveBeenCalled();
});

test('append ignores unrelated changes and sync sees committed rows exactly once', async () => {
  const file = await preview('local');
  await db.transactions.put({ ...local, id: 'other' });
  expect(await commit(file, 'append')).toMatchObject([{ amount: 99 }, { id: 'other' }]);
  expect(sync).toHaveBeenCalledTimes(1);
});

test.each(['append', 'overwrite'])('%s keeps deleted IDs across stale files, duplicates and missing rows', async mode => {
  const marker = { ...local, deleted: 'DELETE', version: 2 };
  const file = await previewImport(buildTransactionsCSV([marker, local]));
  expect(file.transactions[0].deleted).toBe('DELETE');
  await commit(file, mode);
  await commit(await preview('local'), mode);
  await commit(await preview('other'), mode);
  expect(await db.transactions.get(local.id)).toMatchObject({ ...marker, syncStatus: 'pending' });
});
