import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CozyPocketDB, db } from '../db';
import { saveRevision, deleteRevision, changes, canRestore, reportBefore } from '../services/transactionRevision';
import { syncCreateItems } from '../services/cloudSyncService';

const before = {
  id: 'synthetic', type: '支出', amount: 25, currency: 'TWD', categoryId: 'food',
  name: 'Demo', paymentMethod: 'cash', timestamp: 1700000040, merchant: '7-11',
  updatedAt: 1700000040000, version: 2, syncStatus: 'error', lastSyncError: 'old',
};
const after = { ...before, merchant: 'Sat Jul 11 ' + 'x'.repeat(300), syncStatus: 'synced', lastSyncError: undefined };
const entry = { before, after, transactionId: before.id, action: 'updatedFromCloud', reason: 'content_mismatch' };
beforeEach(async () => {
  await db.open();
  await db.transactions.put(after);
  await db.pullReports.put({ id: 'report', entries: [entry] });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete();
});

test('same version restore survives offline and uploads one new revision to mock', async () => {
  expect(canRestore(entry)).toBe(true);
  vi.stubGlobal('navigator', { onLine: false });
  const next = await saveRevision(after, before);
  expect(next).toMatchObject({ id: before.id, merchant: before.merchant, version: 3, syncStatus: 'pending' });
  expect(next.updatedAt).toBeGreaterThan(before.updatedAt);
  expect(next).not.toHaveProperty('lastSyncError');
  expect(await db.transactions.get(before.id)).toEqual(next);
  let store = '{"items":{}}';
  vi.stubGlobal('localStorage', { getItem: () => store, setItem: (_, value) => { store = value; } });
  vi.stubGlobal('navigator', { onLine: true });
  await db.settings.bulkPut([{ key: 'syncApiUrl', value: 'mock://cloud-sync' }, { key: 'syncToken', value: 'fake' }]);
  await syncCreateItems([next]);
  expect(JSON.parse(store).items.synthetic).toMatchObject({ merchant: '7-11', version: 3 });
  expect((await db.transactions.get(before.id)).syncStatus).toBe('synced');
  expect((await db.pullReports.get('report')).entries).toEqual([entry]);
});

test.each([null, { version: 3 }, { updatedAt: 42 }, { merchant: 'changed' }, { amount: 40 }])(
  'another tab changes the transaction during confirmation %j', async patch => {
    const other = new CozyPocketDB();
    try {
      if (patch) await other.transactions.update(before.id, patch);
      else await other.transactions.delete(before.id);
      expect(await saveRevision(after, before)).toBeNull();
      expect(await deleteRevision(after)).toBe(false);
      expect(await db.transactions.get(before.id)).toEqual(patch ? { ...after, ...patch } : undefined);
    } finally { other.close(); }
  });

test('only one competing restore commits and normal editing continues', async () => {
  const results = await Promise.all([saveRevision(after, before), saveRevision(after, before)]);
  expect(results.filter(Boolean)).toHaveLength(1);
  const current = results.find(Boolean);
  expect(await saveRevision(current, { ...current, name: 'Edited' })).toMatchObject({ name: 'Edited', version: 4 });
});

test('only actual inbound changes qualify', () => {
  for (const action of ['failed', 'insertedFromCloud', 'pushedLocalUpdateToCloud', 'pushedBackToCloud', 'unchanged']) {
    expect(canRestore({ ...entry, action })).toBe(false);
  }
  for (const patch of [{ before: undefined }, { after: undefined }, { transactionId: 'other' }, { after: before }, { before: { id: before.id } }]) {
    expect(canRestore({ ...entry, ...patch })).toBe(false);
  }
});

test('full business values with no status or mirror noise', () => {
  expect(changes(before, { ...after, readableDateTime: 'mirror', updatedAt: 99, version: 8 }))
    .toEqual([{ label: '商家', before: '7-11', after: after.merchant }]);
  const diff = changes(before, { ...after, amount: 1.25, currency: 'USD', timestamp: before.timestamp + 86400, tags: 'a b' });
  expect(diff.map(d => d.label)).toEqual(['商家', '金額', '幣別', '日期時間', 'Tag']);
  expect(diff[1].after).toBe('USD 1.25');
  expect(diff[3].before).not.toBe(diff[3].after);
  expect(diff[4].after).toBe('a b');
});

test('delete accepts the current revision once and keeps history', async () => {
  expect(await deleteRevision(after)).toBe(true);
  expect(await deleteRevision(after)).toBe(false);
  expect(await db.transactions.get(after.id)).toBeUndefined();
  expect((await db.pullReports.get('report')).entries).toEqual([entry]);
});

test('same minute differences retain seconds in both directions', () => {
  const a = { ...before, timestamp: 1735722001 };
  const b = { ...before, timestamp: 1735722019 };
  expect(changes(a, b)[0].before).toMatch(/:01$/);
  expect(changes(b, a)[0].before).toMatch(/:19$/);
});

test('report edits and deletes reject a new device generation even with identical credentials', async () => {
  const config = { apiUrl: '', token: '' };
  await db.settings.put({ key: 'syncConfigGeneration', value: 'other-tab' });
  await expect(saveRevision(after, { ...after, merchant: before.merchant }, config)).rejects.toThrow(/同步設定/);
  await expect(deleteRevision(after, config)).rejects.toThrow(/同步設定/);
  expect(await db.transactions.get(after.id)).toEqual(after);
});

test('only valid paired history for this ID can supply draft choices', () => {
  for (const patch of [{ before: undefined }, { before: { ...before, timestamp: NaN } },
    { before: { ...before, id: 'another' } }, { after: undefined }, { action: 'failed' }]) {
    expect(reportBefore({ ...entry, ...patch })).toBeUndefined();
  }
  const pushed = { ...entry, action: 'pushedLocalUpdateToCloud', reason: 'local_newer_version' };
  expect(reportBefore(pushed)).toEqual(before);
  expect(canRestore(pushed)).toBe(false);
});
