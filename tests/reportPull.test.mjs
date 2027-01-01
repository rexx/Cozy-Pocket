import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { db } from '../db';
import { pullTransactionsFromCloud, syncCreateItems } from '../services/cloudSyncService';
import { reportHistory, changedFields, deleteRevision, saveRevision } from '../services/transactionRevision';
import { readCredentials, saveCredentials, generationKey } from '../services/syncCredentialsService';
import { restoreSettingsBackup, buildSettingsBackup } from '../services/settingsBackupService';

const pending = {
  id: 'test', type: '支出', amount: 25, currency: 'TWD', categoryId: 'food',
  name: 'Demo', paymentMethod: 'cash', timestamp: 1700000040,
  updatedAt: 1700000040000, version: 1, syncStatus: 'pending',
};
const url = 'https://old.invalid';
const nextUrl = 'https://new.invalid';
const file = (apiUrl, token = 'new') => ({ schemaVersion: 1, settings: [
  { key: 'syncApiUrl', value: apiUrl }, { key: 'syncToken', value: token },
] });
const ack = items => Response.json({
  status: 'success', results: items.map(({ id }) => ({ id, status: 'success' })),
});

beforeEach(async () => {
  await db.open();
  vi.stubGlobal('fetch', vi.fn());
  await db.settings.bulkPut(file(url, 'old').settings);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete();
});

test('confirmation and immediate dispatch cannot follow a changed endpoint', async () => {
  await db.transactions.put(pending);
  const opened = await readCredentials();
  const restored = await saveRevision(pending, { ...pending, amount: 55 }, opened);
  await saveCredentials(opened, { apiUrl: nextUrl, token: 'new' });
  await expect(saveRevision(restored, pending, opened)).rejects.toThrow(/同步設定已變更/);
  expect(await syncCreateItems([restored], undefined, opened)).toMatchObject([{ status: 'error' }]);
  expect(fetch).not.toHaveBeenCalled();
  expect(await db.transactions.get(pending.id)).toEqual(restored);
});

test('a late upload ACK after ABA cannot mark a report restore synced', async () => {
  await db.transactions.put(pending);
  const opened = await readCredentials();
  const restored = await saveRevision(pending, { ...pending, amount: 55 }, opened);
  const sent = Promise.withResolvers();
  const reply = Promise.withResolvers();
  fetch.mockImplementationOnce(() => { sent.resolve(); return reply.promise; });
  const run = syncCreateItems([restored], undefined, opened);
  await sent.promise;
  await saveCredentials(opened, { apiUrl: nextUrl, token: 'new' });
  const backup = file(url, 'old');
  backup.settings.push({ key: generationKey, value: 'replayed' });
  await restoreSettingsBackup(backup);
  expect((await readCredentials()).generation).not.toBe('replayed');
  expect((await buildSettingsBackup({})).settings.map(s => s.key)).not.toContain(generationKey);
  reply.resolve(ack([restored]));
  expect(await run).toMatchObject([{ status: 'error' }]);
  expect(await db.transactions.get(pending.id)).toEqual(restored);
});

test.each(['delete', 'move', 'same-year', 'delete-ABA'])('in-flight yearly pull respects %s', async change => {
  const old = { ...pending, amount: 10, version: 12, syncStatus: 'synced' };
  await db.transactions.put(old);
  const sent = Promise.withResolvers();
  const reply = Promise.withResolvers();
  fetch.mockImplementationOnce(() => {
    sent.resolve();
    return reply.promise;
  }).mockResolvedValueOnce(ack([old]));
  const run = pullTransactionsFromCloud('2023');
  await sent.promise;
  if (change.startsWith('delete')) expect(await deleteRevision(old)).toBe(true);
  else await saveRevision(old, { ...old, amount: 999, timestamp: change === 'move' ? 1720000020 : old.timestamp });
  if (change === 'delete-ABA') {
    await restoreSettingsBackup(file(nextUrl));
    await restoreSettingsBackup(file(url, 'old'));
  }
  reply.resolve(Response.json({status:'success', items:[old]}));
  if (change === 'delete-ABA') {
    await expect(run).rejects.toThrow(/同步設定已變更/);
    expect(await db.pullReports.count()).toBe(0);
    expect(await db.transactions.get(old.id)).toBeUndefined();
    return;
  }
  const { report } = await run;
  const current = await db.transactions.get(old.id);
  if (change === 'same-year') {
    expect(current).toMatchObject({amount:999, version:13, syncStatus:'synced'});
    expect(fetch).toHaveBeenCalledTimes(2);
    return;
  }
  if (change === 'delete') expect(current).toBeUndefined();
  else expect(current).toMatchObject({amount:999, version:13, timestamp:1720000020, syncStatus:'pending'});
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(reportHistory(report.entries[0])).toBeUndefined();
  expect(report.entries).toMatchObject([{transactionId:old.id, action:'failed',
    reason: change === 'delete' ? 'deleted_during_pull' : 'year_conflict'}]);
});

test('URL-only restore never forwards an in-flight row with the old token', async () => {
  await db.transactions.put({ ...pending, syncStatus: 'syncing' });
  await restoreSettingsBackup({ settings: [{ key: 'syncApiUrl', value: nextUrl }] });
  await restoreSettingsBackup({ settings: [{ key: 'syncToken', value: 'unpaired' }] });
  expect(await readCredentials()).toMatchObject({ apiUrl: nextUrl, token: '' });
  expect((await db.transactions.get(pending.id)).syncStatus).toBe('pending');
  await syncCreateItems([pending]);
  expect(fetch).not.toHaveBeenCalled();
});

test('annual mock covers all fields and both empty directions without leaking fixtures to another endpoint', async () => {
  let store = '{"items":{}}';
  vi.stubGlobal('localStorage', { getItem: () => store, setItem: (_, value) => { store = value; } });
  await db.settings.bulkPut(file('mock://cloud-sync').settings);
  const { report } = await pullTransactionsFromCloud('2025');
  const pair = name => reportHistory(report.entries.find(e => e.transactionId.endsWith('report-' + name)));
  const { before, after } = pair('all-fields');
  expect(changedFields(before, after)).toHaveLength(11);
  const currency = pair('currency-only');
  expect(currency.before).toMatchObject({ amount: -185, currency: 'TWD' });
  expect(currency.after).toMatchObject({ amount: -185, currency: 'USD' });
  expect(changedFields(currency.before, currency.after).map(change => change.key)).toEqual(['currency']);
  for (const side of ['before', 'after']) {
    const history = pair('empty-' + side);
    for (const field of ['merchant', 'note', 'tags', 'name']) {
      expect(history[side][field]).toBeFalsy();
      expect(history[side === 'before' ? 'after' : 'before'][field]).toBeTruthy();
    }
  }
  expect(fetch).not.toHaveBeenCalled();
  await saveRevision(await db.transactions.get(after.id), { ...before, name: 'Edited after pull' });
  await pullTransactionsFromCloud('2025');
  const latest = await db.transactions.get(after.id);
  expect(latest).toMatchObject({ version: 3, name: 'Edited after pull' });
  await db.settings.bulkPut(file(url).settings);
  const edited = await saveRevision(latest, before);
  expect(await syncCreateItems([edited])).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(Response.json({ status: 'success', items: [] }));
  await pullTransactionsFromCloud('2025');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await db.transactions.get(after.id)).syncStatus).toBe('pending');
});

test('recurring annual mock preserves a conflicting v99, imported rows and deliberate deletions', async () => {
  let store = '{"items":{}}';
  vi.stubGlobal('localStorage', { getItem: () => store, setItem: (_, value) => { store = value; } });
  await db.settings.bulkPut(file('mock://cloud-sync').settings);
  const pull = async () => (await pullTransactionsFromCloud('2025')).report.entries;
  const first = await pull();
  const id = 'mock-demo-2025-report-all-fields';
  const row = await db.transactions.get(id);
  const edit = await saveRevision(row, { ...row, merchant: 'local v3' });
  expect(edit.version).toBe(3);
  const cloud = JSON.parse(store);
  const remote = { ...cloud.items[id], merchant: 'remote v99', version: 99 };
  cloud.items[id] = remote;
  store = JSON.stringify(cloud);
  expect(await syncCreateItems([edit])).toMatchObject([{ status: 'error', message: 'Mock conflict: stale version' }]);
  const imported = first.filter(e => e.action === 'insertedFromCloud');
  expect(imported).toHaveLength(2);
  const second = await pull();
  expect(JSON.parse(store).items[id]).toEqual(remote);
  expect(await db.transactions.get(id)).toMatchObject({ version: 99, merchant: remote.merchant });
  expect(second.some(e => e.reason === 'deleted_during_pull')).toBe(false);
  for (const entry of imported) {
    expect(second.find(e => e.transactionId === entry.transactionId)?.action).toBe('unchanged');
    await db.transactions.delete(entry.transactionId);
  }
  await db.transactions.delete(id);
  await pull();
  for (const key of [id, ...imported.map(e => e.transactionId)]) expect(await db.transactions.get(key)).toBeUndefined();
  expect(JSON.parse(store).items[id]).toEqual(remote);
  expect(fetch).not.toHaveBeenCalled();
});

test('a deletion after mock seeding and before merge wins even on the first pull', async () => {
  let store = '{"items":{}}';
  vi.stubGlobal('localStorage', { getItem: () => store, setItem: (_, value) => { store = value; } });
  await db.settings.bulkPut(file('mock://cloud-sync').settings);
  const id = 'mock-demo-2025-report-all-fields';
  const transaction = db.transaction.bind(db);
  const spy = vi.spyOn(db, 'transaction').mockImplementation(async (...args) => {
    const result = await transaction(...args);
    if (result?.items?.some(item => item.id === id)) await db.transactions.delete(id);
    return result;
  });
  try {
    const { report } = await pullTransactionsFromCloud('2025');
    expect(report.entries.find(e => e.transactionId === id)?.reason).toBe('deleted_during_pull');
    expect(await db.transactions.get(id)).toBeUndefined();
  } finally { spy.mockRestore(); }
});
