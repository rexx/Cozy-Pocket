import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { db } from '../db';
import { buildMerchantRenamePreview } from '../services/merchantService';
import { buildTagReplacementPreview } from '../services/tagService';
import { commitManagementChange, reviewManagementChange, StaleManagementPreview } from '../services/managementWriteService';

const row = {
  id: 'a', name: 'synthetic', amount: 10, type: '收入', currency: 'TWD',
  categoryId: 'salary', paymentMethod: 'cash', merchant: 'Multi', tags: 'Old',
  timestamp: 1782892800, updatedAt: 1782892800000, version: 11, syncStatus: 'synced',
};
const rows = [row, { ...row, id: 'b', merchant: ' MULTI ', tags: 'Old Extra' },
  { ...row, id: 'c', merchant: 'Other', tags: 'OldPlus' }];
const merchant = (data = rows) => reviewManagementChange(data, buildMerchantRenamePreview(data, 'Multi', 'New'));
const tags = (targets = ['New']) => reviewManagementChange(rows, buildTagReplacementPreview(rows, 'Old', targets));

beforeEach(async () => {
  await db.open();
  await db.transactions.bulkPut(rows);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await db.delete();
});

test.each([
  ['merchant', merchant], ['tag rename', tags], ['tag removal', () => tags([])], ['tag split', () => tags(['New', 'Next'])],
])('%s cannot overwrite a later tab edit', async (_, prepare) => {
  const reviewed = prepare();
  await db.transactions.update('a', { merchant: 'New', amount: 999, version: 12 });
  const saved = await db.transactions.toArray();
  await expect(commitManagementChange(reviewed)).rejects.toBeInstanceOf(StaleManagementPreview);
  expect(await db.transactions.toArray()).toStrictEqual(saved);
});

test.each([
  ['equal revision, edited content', () => db.transactions.update('a', { amount: 999 })],
  ['removed row', () => db.transactions.delete('b')],
  ['new matching row', () => db.transactions.add({ ...row, id: 'd' })],
  ['new merge destination', () => db.transactions.update('c', { merchant: 'new', tags: 'New' })],
  ['equal count, different IDs', async () => {
    await db.transactions.delete('a');
    await db.transactions.add({ ...row, id: 'd' });
  }],
])('rejects the whole batch after %s', async (_, change) => {
  const previews = [merchant(), tags()];
  await change();
  const saved = await db.transactions.toArray();
  for (const reviewed of previews) {
    await expect(commitManagementChange(reviewed)).rejects.toBeInstanceOf(StaleManagementPreview);
    expect(await db.transactions.toArray()).toStrictEqual(saved);
  }
});

test('fresh rename preserves unrelated edits, revision semantics and target spelling', async () => {
  const targets = [{ ...rows[2], id: 'z', merchant: 'NEW' }, { ...rows[2], id: 'd', merchant: 'new' }];
  await db.transactions.bulkAdd(targets);
  const reviewed = merchant([...targets, ...rows]);
  await db.transactions.update('c', { amount: 999 });
  const start = Date.now();
  const updates = await commitManagementChange(reviewed);
  expect(updates.map(tx => tx.id)).toEqual(['a', 'b']);
  for (const tx of updates) {
    expect(tx).toMatchObject({ merchant: 'NEW', amount: 10, version: 12, syncStatus: 'pending' });
    expect(tx.updatedAt).toBeGreaterThanOrEqual(start);
    expect(tx.lastSyncError).toBeUndefined();
  }
  expect((await db.transactions.get('c')).amount).toBe(999);
  expect(await db.transactions.bulkGet(['z', 'd'])).toStrictEqual(targets);
});

test.each([[[], ['', 'Extra']], [['New', 'Extra'], ['Extra New', 'Extra New']]])(
  'tag replacement %j keeps the original transactions and exact token scope', async (replacement, expected) => {
    await commitManagementChange(tags(replacement));
    const all = await db.transactions.toArray();
    expect(all.map(tx => tx.tags)).toEqual([...expected, 'OldPlus']);
    expect(all.map(tx => tx.version)).toEqual([12, 12, 11]);
  },
);

test('concurrent confirmations serialize and only one succeeds', async () => {
  const results = await Promise.allSettled([commitManagementChange(merchant()), commitManagementChange(tags())]);
  expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  expect(results.find(r => r.status === 'rejected').reason).toBeInstanceOf(StaleManagementPreview);
  expect((await db.transactions.toArray()).map(tx => tx.version)).toEqual([12, 12, 11]);
});

test('a failure after the first write rolls back the transaction', async () => {
  vi.spyOn(db.transactions, 'bulkPut').mockImplementationOnce(async updates => {
    expect(Dexie.currentTransaction.mode).toBe('readwrite');
    await db.transactions.put(updates[0]);
    throw new Error('synthetic failure');
  });
  await expect(commitManagementChange(merchant())).rejects.toThrow('synthetic failure');
  expect(await db.transactions.toArray()).toStrictEqual(rows);
});
