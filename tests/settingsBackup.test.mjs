import 'fake-indexeddb/auto';
// Keep transport race barriers on data requests. syncProtocol.test covers negotiation.
vi.mock('../services/syncProtocol', async importOriginal => ({
  ...await importOriginal(), protocolError: async () => undefined,
}));
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { db } from '../db';
import { buildSettingsBackup, parseSettingsBackup, parseSettingsBackupFile, restoreSettingsBackup } from '../services/settingsBackupService';
import { syncPendingTransactions, syncCreateItems, pullTransactionsFromCloud } from '../services/cloudSyncService';
import { readCredentials, saveCredentials, generationKey } from '../services/syncCredentialsService';

const url = 'https://old.invalid';
const mock = 'mock://cloud-sync';
const file = (apiUrl, token) => ({
  schemaVersion: 1,
  settings: [
    { key: 'syncApiUrl', value: apiUrl },
    ...(token === undefined ? [] : [{ key: 'syncToken', value: token }]),
  ],
});
const report = {
  id: 'valid', createdAt: 12345, year: '2025', status: 'success',
  summary: { fetched: 1, insertedFromCloud: 0, updatedFromCloud: 0, pushedBackToCloud: 0, unchanged: 1, failed: 0 },
  entries: [{ transactionId: 'demo', action: 'unchanged', reason: 'identical' }],
};
const pending = {
  id: 'pending', type: '支出', amount: 25, currency: 'TWD', categoryId: 'food',
  name: 'Demo', paymentMethod: 'cash', timestamp: 1700000040,
  updatedAt: 1700000040000, version: 1, syncStatus: 'pending',
};
const broken = { id: 'demo', createdAt: 12345 };

beforeEach(async () => {
  await db.open();
  vi.stubGlobal('fetch', vi.fn());
  await db.settings.bulkPut(file(url, 'old').settings);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete();
});

test.each([
  [url, undefined, 'old'], [url, ' replacement ', 'replacement'], [url, '', ''],
  [mock, undefined, ''], [mock, '  ', ''], [mock, {}, ''], [mock, 'new', 'new'],
  [' ', 'new', ''], [null, 'new', ''],
])('restores URL %j with token %j safely', async (apiUrl, token, expected) => {
  const { backup, preview } = await parseSettingsBackupFile({ text: async () => JSON.stringify(file(apiUrl, token)) });
  expect(preview.syncNotice.includes('停用同步')).toBe(!expected);
  await restoreSettingsBackup(backup);
  expect(await readCredentials()).toMatchObject({ apiUrl: apiUrl?.trim() || '', token: expected });
});

test('default export cannot pair a new URL with an existing token or send pending data', async () => {
  const backup = await buildSettingsBackup({});
  await db.settings.bulkPut(file(mock, 'other').settings);
  await db.transactions.put(pending);
  await restoreSettingsBackup(backup);
  await syncPendingTransactions();
  expect(fetch).not.toHaveBeenCalled();
  expect(await db.transactions.get('pending')).toEqual(pending);
  expect(await db.settings.get('syncToken')).toBeUndefined();
});

const nextUrl = 'https://new.invalid';
const ack = items => Response.json({ protocolVersion: 2,
  status: 'success', results: items.map(({ id }) => ({ id, status: 'success' })),
});

test('a restore during the first upload leaves all 51 rows eligible on the new endpoint', async () => {
  const rows = Array.from({ length: 51 }, (_, i) => ({ ...pending, id: String(i) }));
  await db.transactions.bulkPut(rows);
  const sent = Promise.withResolvers();
  const reply = Promise.withResolvers();
  fetch.mockImplementationOnce(async (_, { body }) => {
    sent.resolve(JSON.parse(body.get('payload')).items);
    return reply.promise;
  });
  const run = syncPendingTransactions();
  const first = await sent.promise;
  expect(first).toHaveLength(50);
  await restoreSettingsBackup(file(nextUrl));
  reply.resolve(ack(first));
  await run;
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await db.transactions.toArray()).every(tx => tx.syncStatus === 'pending')).toBe(true);

  await restoreSettingsBackup(file(nextUrl, 'new'));
  const uploads = [];
  fetch.mockImplementation(async (endpoint, { body }) => {
    const { items, token } = JSON.parse(body.get('payload'));
    uploads.push(...items.map(({ id }) => ({ id, endpoint, token })));
    return ack(items);
  });
  await syncPendingTransactions();
  expect(uploads.sort((a, b) => Number(a.id) - Number(b.id))).toEqual(
    rows.map(({ id }) => ({ id, endpoint: nextUrl, token: 'new' }))
  );
  expect((await db.transactions.toArray()).filter(tx => tx.syncStatus === 'synced')).toHaveLength(51);
});

test.each([false, true])('late yearly pull cannot overwrite pending v12 (ABA=%s)', async aba => {
  const local = { ...pending, amount: 999, version: 12 };
  await db.transactions.put(local);
  const sent = Promise.withResolvers();
  const reply = Promise.withResolvers();
  fetch.mockImplementationOnce(async () => {
    sent.resolve();
    return reply.promise;
  });
  const run = pullTransactionsFromCloud('2023');
  await sent.promise;
  await restoreSettingsBackup(file(nextUrl));
  if (aba) await restoreSettingsBackup(file(url, 'old'));
  reply.resolve(Response.json({ protocolVersion: 2, status: 'success', items: [{ ...local, amount: 10, version: 13 }] }));
  await expect(run).rejects.toThrow(/同步設定已變更/);
  expect(await db.transactions.get(local.id)).toEqual(local);
  expect(await db.pullReports.count()).toBe(0);
  expect(fetch).toHaveBeenCalledTimes(1);
});

test.each(['direct', 'failure', 'pushBack'])('ignore a late %s response after manual ABA', async path => {
  await db.transactions.put(pending);
  const initial = await readCredentials();
  const sent = Promise.withResolvers();
  const reply = Promise.withResolvers();
  fetch.mockImplementation(async (_, { body }) => {
    const { action } = JSON.parse(body.get('payload'));
    if (action === 'getV2') return Response.json({ protocolVersion: 2, status: 'success', items: [] });
    sent.resolve();
    return reply.promise;
  });
  const run = path === 'pushBack' ? pullTransactionsFromCloud('2023') : syncCreateItems([pending]);
  await sent.promise;
  const changed = await saveCredentials(initial, { apiUrl: nextUrl, token: 'new' });
  await saveCredentials(changed, initial);
  await expect(saveCredentials(initial, changed)).rejects.toThrow(/同步設定已變更/);
  if (path === 'failure') reply.reject(new Error('late failure'));
  else reply.resolve(ack([pending]));
  if (path === 'pushBack') await expect(run).rejects.toThrow(/同步設定已變更/);
  else expect(await run).toMatchObject([{ status: 'error', message: expect.stringContaining('同步設定已變更') }]);
  expect(await db.transactions.get(pending.id)).toMatchObject(pending);
  expect(await db.pullReports.count()).toBe(0);
});

test('the generation is local only and cannot be replayed by a backup', async () => {
  await restoreSettingsBackup(file(nextUrl, 'new'));
  const before = await readCredentials();
  const backup = await buildSettingsBackup({ includeSyncToken: true });
  expect(backup.settings.map(s => s.key)).not.toContain(generationKey);
  backup.settings.push({ key: generationKey, value: 'replay' });
  expect(parseSettingsBackup(backup).preview.skippedEntryCount).toBe(1);
  await restoreSettingsBackup(backup);
  expect(await readCredentials()).toEqual(before);
});

test('rejects a stale same-URL preview', async () => {
  const { backup, preview } = await parseSettingsBackupFile({ text: async () => JSON.stringify(file(url)) });
  await db.settings.bulkPut(file(mock, 'other').settings);
  await expect(restoreSettingsBackup(backup, preview.syncAction)).rejects.toThrow(/重新選檔/);
  expect(await readCredentials()).toMatchObject({ apiUrl: mock, token: 'other' });
});

test('round trips a complete backup including a legacy report', async () => {
  await db.pullReports.put(report);
  const data = await buildSettingsBackup({ includeSyncToken: true, includePullReports: true });
  await db.settings.clear();
  await db.pullReports.clear();
  await restoreSettingsBackup(parseSettingsBackup(JSON.parse(JSON.stringify(data))).backup);
  expect(await readCredentials()).toMatchObject({ apiUrl: url, token: 'old' });
  expect(await db.pullReports.toArray()).toEqual([report]);
});

test('rejects empty reports and counts malformed rows without replacing good history', async () => {
  expect(() => parseSettingsBackup({ schemaVersion: 1, pullReports: [broken] })).toThrow(/1 項/);
  await db.pullReports.put({ ...report, id: broken.id });
  const { preview, backup } = parseSettingsBackup({ schemaVersion: 1, pullReports: [
    report, broken, { ...report, entries: [null] }, { ...report, status: 'oops' },
    { ...report, entries: [{ ...report.entries[0], after: {} }] },
  ] });
  expect(preview.skippedEntryCount).toBe(4);
  await restoreSettingsBackup(backup);
  expect(await db.pullReports.count()).toBe(2);
  expect((await db.pullReports.get('demo')).summary).toEqual(report.summary);
});

test('a token without a URL never replaces the local token', async () => {
  await restoreSettingsBackup({ schemaVersion: 1, settings: [{ key: 'syncToken', value: 'other' }] });
  expect(await readCredentials()).toMatchObject({ apiUrl: url, token: 'old' });
});

test('rejects ambiguous credentials and invalid URLs before writing', () => {
  expect(() => parseSettingsBackup({ schemaVersion: 1, settings: [...file(url).settings, ...file(mock).settings] })).toThrow(/重複/);
  expect(() => parseSettingsBackup(file('not a url', 'secret'))).toThrow(/格式錯誤/);
});
