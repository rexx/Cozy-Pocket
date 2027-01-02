import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { db } from '../db';
import { syncCreateItems, syncPendingTransactions, pullTransactionsFromCloud } from '../services/cloudSyncService';
import { saveCredentials, readCredentials } from '../services/syncCredentialsService';
import { mockCapabilities } from '../services/syncProtocol';

const row = { id: 'synthetic', type: '支出', amount: 42, name: 'Demo', categoryId: 'food',
  currency: 'TWD', timestamp: 1700000040, paymentMethod: 'cash', version: 3,
  updatedAt: 1700000040000, deleted: 'DELETE', syncStatus: 'pending' };
const config = { apiUrl: 'https://synthetic.invalid', token: 'fixture' };
const calls = () => fetch.mock.calls.map(([, req]) => JSON.parse(req.body.get('payload')));
beforeEach(async () => {
  vi.stubGlobal('fetch', vi.fn());
  await db.open();
  await saveCredentials(await readCredentials(), config);
  await db.transactions.put(row);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete();
});

test.each([
  [{ status: 'error', message: 'Invalid action' }, /更新 GAS/],
  [{ ...mockCapabilities, protocolVersion: 1 }, /更新 GAS/],
  [{ ...mockCapabilities, softDelete: false }, /更新 GAS/],
  [{ status: 'unauthorized' }, /驗證失敗/],
  [null, /連線/],
])('blocked endpoint %j receives only authenticated probes', async (reply, reason) => {
  fetch.mockImplementation(async () => {
    if (!reply) throw Error('network');
    return Response.json(reply);
  });
  expect((await syncPendingTransactions())[0].message).toMatch(reason);
  expect((await syncCreateItems([row]))[0].message).toMatch(reason);
  expect((await pullTransactionsFromCloud('2023')).report.runError).toMatch(reason);
  expect(calls()).toEqual(Array(3).fill({ token: config.token, protocolVersion: 2, action: 'capabilities' }));
  expect(await db.transactions.get(row.id)).toEqual(row);
});

test('reject an unversioned success after negotiation and probe again on retry', async () => {
  const ack = { status: 'success', results: [{ id: row.id, status: 'success' }] };
  for (const version of [undefined, 2]) {
    fetch.mockResolvedValueOnce(Response.json(mockCapabilities))
      .mockResolvedValueOnce(Response.json({ ...ack, protocolVersion: version }));
    await syncPendingTransactions();
    expect((await db.transactions.get(row.id)).syncStatus).toBe(version ? 'synced' : 'error');
  }
  expect(calls().map(r => r.action)).toEqual(['capabilities', 'createV2', 'capabilities', 'createV2']);
  expect(calls().every(r => r.protocolVersion === 2)).toBe(true);
});

test('credential change while probing never dispatches the batch', async () => {
  fetch.mockImplementationOnce(async () => {
    await saveCredentials(await readCredentials(), { ...config, token: 'changed' });
    return Response.json(mockCapabilities);
  });
  expect((await syncPendingTransactions())[0].status).toBe('error');
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await db.transactions.get(row.id)).toEqual(row);
});

test('pull rechecks before push-back and never treats absence as a delete', async () => {
  const live = { ...row, deleted: undefined, syncStatus: 'synced' };
  await db.transactions.put(live);
  fetch.mockResolvedValueOnce(Response.json(mockCapabilities))
    .mockResolvedValueOnce(Response.json({ status: 'success', protocolVersion: 2, items: [] }))
    .mockResolvedValueOnce(Response.json({ status: 'error' }));
  const { report } = await pullTransactionsFromCloud('2023');
  expect(report.entries[0].reason).toBe('push_back_failed');
  expect(calls().map(r => r.action)).toEqual(['capabilities', 'getV2', 'capabilities']);
  expect(await db.transactions.get(row.id)).toMatchObject({ ...live, syncStatus: 'pending' });
});

test.each(['malformed', 'duplicate'])('reject %s ACK', async kind => {
  const ok = { id: row.id, status: 'success' };
  const results = kind === 'duplicate' ? [ok, ok] : [{ id: row.id, status: 'ok' }];
  fetch.mockResolvedValueOnce(Response.json(mockCapabilities))
    .mockResolvedValueOnce(Response.json({ status: 'success', protocolVersion: 2, results }));
  expect((await syncPendingTransactions())[0].status).toBe('error');
  expect((await db.transactions.get(row.id)).syncStatus).toBe('error');
});

test('wrong response year aborts before merge or push-back', async () => {
  fetch.mockResolvedValueOnce(Response.json(mockCapabilities))
    .mockResolvedValueOnce(Response.json({ status: 'success', protocolVersion: 2, year: '2024', items: [] }));
  expect((await pullTransactionsFromCloud('2023')).report.runError).toMatch(/year/);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(await db.transactions.get(row.id)).toEqual(row);
});
