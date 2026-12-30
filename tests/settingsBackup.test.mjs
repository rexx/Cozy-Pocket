import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { db } from '../db';
import { buildSettingsBackup, parseSettingsBackup, parseSettingsBackupFile, restoreSettingsBackup } from '../services/settingsBackupService';
import { syncPendingTransactions } from '../services/cloudSyncService';
import { readCredentials } from '../services/syncCredentialsService';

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
  expect(await readCredentials()).toEqual({ apiUrl: apiUrl?.trim() || '', token: expected });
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

test('a restore during the first upload stops the next batch', async () => {
  await db.transactions.bulkPut(Array.from({ length: 51 }, (_, i) => ({ ...pending, id: String(i) })));
  fetch.mockImplementationOnce(async (_, { body }) => {
    const { items } = JSON.parse(body.get('payload'));
    await restoreSettingsBackup(file(mock));
    return Response.json({ status: 'success', results: items.map(({ id }) => ({ id, status: 'success' })) });
  });
  await syncPendingTransactions();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await readCredentials()).token).toBe('');
  expect(await db.transactions.count()).toBe(51);
});

test('rejects a stale same-URL preview', async () => {
  const { backup, preview } = await parseSettingsBackupFile({ text: async () => JSON.stringify(file(url)) });
  await db.settings.bulkPut(file(mock, 'other').settings);
  await expect(restoreSettingsBackup(backup, preview.syncAction)).rejects.toThrow(/重新選檔/);
  expect(await readCredentials()).toEqual({ apiUrl: mock, token: 'other' });
});

test('round trips a complete backup including a legacy report', async () => {
  await db.pullReports.put(report);
  const data = await buildSettingsBackup({ includeSyncToken: true, includePullReports: true });
  await db.settings.clear();
  await db.pullReports.clear();
  await restoreSettingsBackup(parseSettingsBackup(JSON.parse(JSON.stringify(data))).backup);
  expect(await readCredentials()).toEqual({ apiUrl: url, token: 'old' });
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
  expect(await readCredentials()).toEqual({ apiUrl: url, token: 'old' });
});

test('rejects ambiguous credentials and invalid URLs before writing', () => {
  expect(() => parseSettingsBackup({ schemaVersion: 1, settings: [...file(url).settings, ...file(mock).settings] })).toThrow(/重複/);
  expect(() => parseSettingsBackup(file('not a url', 'secret'))).toThrow(/格式錯誤/);
});
