import 'fake-indexeddb/auto';
// Keep transport race barriers on data requests. syncProtocol.test covers negotiation.
vi.mock('../services/syncProtocol', async importOriginal => ({
  ...await importOriginal(), protocolError: async () => undefined,
}));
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
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await db.delete();
});

function delayUpload() {
  const sent = Promise.withResolvers();
  const ack = Promise.withResolvers();
  const uploads = [];
  vi.stubGlobal('fetch', async (_, { body }) => {
    const { action, items } = JSON.parse(body.get('payload'));
    if (action === 'getV2') return Response.json({ protocolVersion: 2, status: 'success', items: [] });
    uploads.push(items);
    if (uploads.length === 1) {
      sent.resolve();
      return ack.promise;
    }
    return Response.json({ protocolVersion: 2, status: 'success', results: items.map(({ id }) => ({ id, status: 'success' })) });
  });
  const finish = (status = 'success') => ack.resolve(Response.json({ protocolVersion: 2,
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

test('direct upload omits all stale rows, including a deletion queued at initial progress', async () => {
  const { uploads } = delayUpload();
  const deleted = { ...original, id: 'deleted' };
  await db.transactions.bulkPut([edited, deleted]);
  const progress = vi.fn().mockImplementationOnce(() => db.transactions.delete(deleted.id));
  expect(await syncCreateItems([original, deleted], progress)).toEqual([]);
  expect(progress).toHaveBeenLastCalledWith({ processed: 0, total: 0, failed: 0 });
  expect(uploads).toEqual([]);
  expect(await db.transactions.get(original.id)).toEqual(edited);
  expect(await db.transactions.get(deleted.id)).toBeUndefined();
});

test('direct batch sends and acknowledges only the remaining current revision', async () => {
  const { uploads, sent, finish } = delayUpload();
  const others = ['missing', 'content', 'version', 'synced'].map(id => ({ ...original, id }));
  const preserved = [{ ...others[1], amount: 88 }, { ...others[2], version: 3 }, { ...others[3], syncStatus: 'synced' }];
  await db.transactions.bulkPut(preserved);
  const running = syncCreateItems([...others, original]);
  await sent;
  expect(uploads[0]).toMatchObject([{ id: original.id }]);
  finish();
  expect(await running).toMatchObject([{ id: original.id, status: 'success' }]);
  expect((await db.transactions.get(original.id)).syncStatus).toBe('synced');
  expect(await db.transactions.bulkGet(others.map(t => t.id))).toEqual([undefined, ...preserved]);
});

test('a direct request already dispatched cannot revive a subsequent deletion', async () => {
  const { uploads, sent, finish } = delayUpload();
  const running = syncCreateItems([original]);
  await sent;
  await db.transactions.delete(original.id);
  finish();
  await running;
  expect(uploads).toHaveLength(1);
  expect(await db.transactions.get(original.id)).toBeUndefined();
});

test.each(['missing', 'older'])('year push to %s cloud skips a replaced snapshot', async (cloud) => {
  const read = db.transactions.toArray.bind(db.transactions);
  vi.spyOn(db.transactions, 'toArray').mockImplementationOnce(async () => {
    const snapshot = await read();
    await db.transactions.put(edited);
    return snapshot;
  });
  const uploads = [];
  vi.stubGlobal('fetch', async (_, { body }) => {
    const { action, items } = JSON.parse(body.get('payload'));
    if (action === 'getV2') {
      const older = { ...original, type: '\u652f\u51fa', updatedAt: original.updatedAt - 1 };
      return Response.json({ protocolVersion: 2, status: 'success', items: cloud === 'missing' ? [] : [older] });
    }
    uploads.push(...items);
    return Response.json({ protocolVersion: 2, status: 'success', results: [{ id: original.id, status: 'success' }] });
  });
  const { report } = await pullTransactionsFromCloud('2023');
  expect.soft(report.status).toBe('partial');
  expect(uploads).toEqual([]);
  expect(report.entries).toMatchObject([{ transactionId: original.id, reason: 'local_write_failed' }]);
  expect(await db.transactions.get(original.id)).toEqual(edited);
});

test.each(['deleted', 'edited', 'synced', 'mixed'])('pending sweep skips the %s row in the next batch', async (change) => {
  // Numeric strings sort before "synthetic", placing it first in batch two.
  await db.transactions.bulkPut(Array.from({ length: 50 }, (_, i) => ({ ...original, id: String(i) })));
  if (change === 'mixed') await db.transactions.put({ ...original, id: 'z' });
  const sent = Promise.withResolvers();
  const resume = Promise.withResolvers();
  const uploads = [];
  vi.stubGlobal('fetch', async (_, { body }) => {
    const { items } = JSON.parse(body.get('payload'));
    uploads.push(items);
    if (uploads.length === 1) {
      sent.resolve();
      await resume.promise;
    } else if (uploads.length > 2) {
      throw new Error('duplicate upload failed');
    }
    return Response.json({ protocolVersion: 2, status: 'success', results: items.map(({ id }) => ({ id, status: 'success' })) });
  });

  const progress = vi.fn();
  const running = syncPendingTransactions(progress);
  await sent.promise;
  expect(uploads[0]).toHaveLength(50);
  if (change === 'deleted' || change === 'mixed') await db.transactions.delete(original.id);
  if (change === 'edited') await db.transactions.put(edited);
  if (change === 'synced') await syncCreateItems([original]);
  resume.resolve();
  const results = await running;
  const current = await db.transactions.get(original.id);
  if (change === 'mixed') {
    expect(uploads[1]).toMatchObject([{ id: 'z' }]);
    expect(results.at(-1)).toMatchObject({ id: 'z', status: 'success' });
    expect((await db.transactions.get('z')).syncStatus).toBe('synced');
    return;
  }
  if (change === 'synced') expect.soft(current.syncStatus).toBe('synced');
  if (change === 'deleted') expect(current).toBeUndefined();
  if (change === 'edited') expect(current).toEqual(edited);
  expect(uploads).toHaveLength(change === 'synced' ? 2 : 1);
  expect(results).toHaveLength(50);
  expect(progress).toHaveBeenLastCalledWith({ processed: 51, total: 51, failed: 0 });
});

test('annual reconciliation still pushes a synced row missing from the cloud', async () => {
  await db.transactions.update(original.id, { syncStatus: 'synced' });
  const { sent, finish, uploads } = delayUpload();
  const running = pullTransactionsFromCloud('2023');
  await sent;
  finish();
  const { report } = await running;
  expect(uploads[0]).toMatchObject([{ id: original.id, version: 1 }]);
  expect(report.summary.insertedLocalOnlyToCloud).toBe(1);
  expect((await db.transactions.get(original.id)).syncStatus).toBe('synced');
});
