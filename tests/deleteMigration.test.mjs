import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { test, expect } from 'vitest';
import { db } from '../db';

test('v2 rows remain active and settings and reports survive the additive v3 upgrade', async () => {
  const legacy = new Dexie(db.name);
  legacy.version(2).stores({
    transactions: '++id, timestamp, categoryId, type, currency',
    settings: 'key', pullReports: 'id, createdAt, year, status',
  });
  const original = { id: 'legacy', name: 'demo', timestamp: 1700000040 };
  await legacy.table('transactions').put(original);
  await legacy.table('settings').put({ key: 'test', value: true });
  await legacy.table('pullReports').put({ id: 'report' });
  legacy.close();
  await db.open();
  try {
    expect(await db.transactions.get('legacy')).toEqual(original);
    expect(await db.transactions.where('deleted').equals('DELETE').count()).toBe(0);
    expect(await db.settings.count()).toBe(1);
    expect(await db.pullReports.count()).toBe(1);
  } finally { await db.delete(); }
});
