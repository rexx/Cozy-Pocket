import { afterEach, test, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { applyAction, bookKey, BOOK, DEVICE, readBook, writerSlot } from '../services/recurringService';
import { syncRules } from '../services/recurringCloud';
import { proof, snapshot } from '../services/recurringSnapshot';
import { parseSettingsBackup } from '../services/settingsBackupService';

const db = vi.hoisted(() => {
  const rows = new Map();
  const settings = {
    get: async key => structuredClone(rows.get(JSON.stringify(key))),
    put: async row => rows.set(JSON.stringify(row.key), structuredClone(row)),
    bulkGet: keys => Promise.all(keys.map(settings.get)),
  };
  return { settings, table: () => settings, rows, transactions: { get: vi.fn(), add: vi.fn() },
    transaction: (_mode, _settings, _transactions, task) => task() };
});
vi.mock('../db', () => ({ db }));
afterEach(() => { vi.unstubAllGlobals(); db.rows.clear(); vi.clearAllMocks(); });

async function setup() {
  const endpoint = 'https://example.invalid';
  const owner = randomUUID();
  const id = randomUUID();
  const day = '2025-01-31';
  const rule = { id, enabled: true, since: day, start: day, end: day, interval: 1, frequency: 'month',
    name: 'Sample', type: '支出', currency: 'TWD', categoryId: 'food', amount: 12, paymentMethod: 'cash' };
  const book = { owner, retired: false, zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    revision: 1, rules: [rule], receipts: {}, receiptCount: 0, proofs: {}, removed: [],
    link: { id: randomUUID(), epoch: 1, endpoint, reader: false, revision: 1 } };
  const marker = new Map([[DEVICE, owner], [writerSlot(endpoint), randomUUID()]]);
  vi.stubGlobal('localStorage', { getItem: key => marker.get(key) });
  vi.stubGlobal('navigator', { onLine: true, locks: { request: (_, task) => task() } });
  await db.settings.put({ key: bookKey(), value: book });
  await db.settings.put({ key: 'syncApiUrl', value: endpoint });
  await db.settings.put({ key: 'syncToken', value: 'fixture' });
  return { book, action: { kind: 'post', id, day } };
}

test('legacy string-only restore cannot roll back a confirmed occurrence', async () => {
  const { book, action } = await setup();
  const backup = Array.from(db.rows.values());
  await applyAction(book, action);
  for (const row of backup.filter(row => typeof row.key === 'string')) await db.settings.put(row);
  await db.settings.put({ key: BOOK, value: book });
  expect((await readBook()).receiptCount).toBe(1);
  expect(await applyAction(book, action)).toBe('processed');
  expect(db.transactions.add).toHaveBeenCalledTimes(1);
  expect(parseSettingsBackup({ schemaVersion: 1, settings: backup }).backup.settings).toHaveLength(2);
});

test.each(['edited','deleted','offline'])('%s leaves original writer active before release', async scenario => {
  const { book, action } = await setup();
  await applyAction(book, action);
  const current = await readBook();
  const tx = db.transactions.add.mock.calls[0][0];
  expect(Object.values(current.proofs)).toEqual([proof(tx)]);
  db.transactions.get.mockResolvedValue(scenario === 'deleted' ? undefined :
    { ...tx, version: 2, syncStatus: 'synced' });
  navigator.onLine = scenario !== 'offline';
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({
    protocol: 1, status: 'success', book: { ...book.link, data: snapshot(book), mine: true, released: false },
  }) })));
  await expect(syncRules(false, { book: current, mode: 'release' })).rejects.toThrow(
    scenario === 'offline' ? /Online/ : /reconciled/);
  expect(await readBook()).toEqual(current);
  expect(fetch).toHaveBeenCalledTimes(scenario === 'offline' ? 0 : 1);
});

test.each([true, false])('lost release response with server commit=%s stays blocked until reconciled', async committed => {
  const { book, action } = await setup();
  let epoch = 1;
  let mine = true;
  const operations = [];
  vi.stubGlobal('fetch', vi.fn(async (_, { body }) => {
    const req = JSON.parse(body.get('payload'));
    operations.push(req.op);
    if (req.op === 'release') {
      expect((await readBook()).releasing).toBe(true);
      if (committed) { mine = false; epoch++; }
      throw Error('Lost response');
    }
    if (req.op === 'fence') {
      expect(mine).toBe(true);
      expect(req.epoch).toBe(epoch);
      epoch++;
    }
    return { ok: true, json: async () => ({
      protocol: 1, status: 'success', ready: req.op === 'preflight',
      book: { verified: 0, id: book.link.id, epoch, mine, released: !mine, data: snapshot(book) },
    }) };
  }));
  await expect(syncRules(false, { book, mode: 'release' })).rejects.toThrow(/Lost response/);
  const pending = await readBook();
  await expect(applyAction(book, action)).rejects.toThrow();
  expect(db.transactions.add).not.toHaveBeenCalled();
  await syncRules(false, { book: pending, mode: 'cancel' });
  const resolved = await readBook();
  expect(resolved.retired).toBe(committed);
  expect(resolved.link.epoch).toBe(2);
  expect(operations.includes('fence')).toBe(!committed);
  if (committed) await expect(applyAction(resolved, action)).rejects.toThrow();
  else expect(await applyAction(resolved, action)).toBe('posted');
});

test('older preflight cannot suspend a writer without support for verified history', async () => {
  const { book } = await setup();
  const ops = [];
  vi.stubGlobal('fetch', vi.fn(async (_, { body }) => {
    const { op } = JSON.parse(body.get('payload'));
    ops.push(op);
    return { ok: true, json: async () => ({
      protocol: 1, status: 'success', ready: true,
      book: { id: book.link.id, epoch: 1, mine: true, released: false, data: snapshot(book) },
    }) };
  }));
  await expect(syncRules(false, { book, mode: 'release' })).rejects.toThrow(/history support/);
  expect(ops).toEqual(['read', 'put', 'preflight']);
  expect(await readBook()).toEqual(book);
});
