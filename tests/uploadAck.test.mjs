import 'fake-indexeddb/auto';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { db } from '../db';
import { pullTransactionsFromCloud, syncCreateItems, syncPendingTransactions } from '../services/cloudSyncService';

const original = {
  id: 'synthetic', type: 'expense', amount: 25, currency: 'TWD', categoryId: 'food',
  name: 'Demo', paymentMethod: 'cash', timestamp: 1700000040,
  updatedAt: 1700000040000, version: 1, syncStatus: 'pending',
};
const edited = { ...original, amount: 50, version: 2, updatedAt: original.updatedAt + 1 };

beforeEach(async () => {
  await db.open();
  await db.settings.bulkPut([
    { key: 'syncApiUrl', value: 'https://synthetic.invalid' },
    { key: 'syncToken', value: 'test' },
  ]);
  await db.transactions.put(original);
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await db.delete();
});

function delayUpload() {
  const sent = Promise.withResolvers();
  const ack = Promise.withResolvers();
  const uploads = [];
  vi.stubGlobal('fetch', async (_, { body }) => {
    const { action, items } = JSON.parse(body.get('payload'));
    if (action === 'get') return Response.json({ status: 'success', items: [] });
    uploads.push(items);
    if (uploads.length === 1) {
      sent.resolve();
      return ack.promise;
    }
    return Response.json({ status: 'success', results: items.map(({ id }) => ({ id, status: 'success' })) });
  });
  const finish = (status = 'success') => ack.resolve(Response.json({
    status: 'success', results: [{ id: original.id, status, message: 'test' }],
  }));
  return { sent: sent.promise, finish, uploads, reject: ack.reject };
}

test.each([
  ['direct', () => syncCreateItems([original])],
  ['pending', () => syncPendingTransactions()],
  ['year push back', () => pullTransactionsFromCloud('2023')],
])('%s keeps a later edit eligible for retry', async (_, start) => {
  const { sent, finish, uploads } = delayUpload();
  const running = start();
  await sent;
  expect(uploads[0][0]).toMatchObject({ version: 1, amount: 25 });
  await db.transactions.put(edited);
  finish();
  await running;
  expect(await db.transactions.get(original.id)).toEqual(edited);
  await syncPendingTransactions();
  expect(uploads[1][0]).toMatchObject({ version: 2, amount: 50 });
  expect(await db.transactions.get(original.id)).toMatchObject({ syncStatus: 'synced' });
});

test.each([
  ['success', { amount: 77 }],
  ['skipped', { updatedAt: original.updatedAt + 1 }],
  ['error', { version: 2 }],
  ['network', { version: 2, syncStatus: 'synced' }],
])('ignores a stale %s for the same id', async (status, changes) => {
  const { sent, finish, reject } = delayUpload();
  const input = { ...original };
  const running = syncCreateItems([input]);
  await sent;
  Object.assign(input, changes);
  await db.transactions.put(input);
  if (status === 'network') reject(new Error('offline'));
  else finish(status);
  await running;
  expect(await db.transactions.get(input.id)).toEqual(input);
});

test('an acknowledgement cannot resurrect a deleted transaction', async () => {
  const { sent, finish } = delayUpload();
  const running = syncPendingTransactions();
  await sent;
  await db.transactions.delete(original.id);
  finish();
  await running;
  expect(await db.transactions.get(original.id)).toBeUndefined();
});

test.each(['success', 'skipped', 'error'])('applies %s to the unchanged revision', async (status) => {
  const { sent, finish } = delayUpload();
  const running = syncPendingTransactions();
  await sent;
  expect((await db.transactions.get(original.id)).syncStatus).toBe('syncing');
  finish(status);
  await running;
  expect(await db.transactions.get(original.id)).toMatchObject({
    syncStatus: status === 'error' ? 'error' : 'synced',
    lastSyncError: status === 'error' ? 'test' : undefined,
  });
});

test('a late failure cannot downgrade a successful retry of the same revision', async () => {
  const { sent, finish } = delayUpload();
  const running = syncCreateItems([original]);
  await sent;
  await syncPendingTransactions();
  finish('error');
  await running;
  expect((await db.transactions.get(original.id)).syncStatus).toBe('synced');
});

test('a stale upload cannot mark an already edited row as syncing', async () => {
  await db.transactions.put(edited);
  const { sent, finish } = delayUpload();
  const running = syncCreateItems([original]);
  await sent;
  const during = await db.transactions.get(original.id);
  finish();
  await running;
  expect(during).toEqual(edited);
  expect(await db.transactions.get(original.id)).toEqual(edited);
});
