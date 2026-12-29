import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID, createHash } from 'node:crypto';
import { test, expect } from 'vitest';

const source = readFileSync(new URL('../docs/google-apps-script-phase1.js', import.meta.url), 'utf8');

function fixture() {
  let cell;
  const sheet = { getRange: () => ({
    getValue: () => cell,
    setValue: value => { cell = value; },
  }) };
  const ss = {
    getSheetByName: () => cell === undefined ? null : sheet,
    insertSheet: () => sheet,
    getSheets: () => [],
  };
  const exchange = runInNewContext(source + '\nrecurringExchange', {
    Utilities: {
      getUuid: randomUUID,
      DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (algorithm, key) => createHash(algorithm).update(key).digest(),
      base64Encode: digest => digest.toString('base64'),
    },
  });
  const writer = randomUUID();
  const data = { zone: 'UTC', revision: 1, rules: [], removed: [], receipts: {}, proofs: {}, receiptCount: 0 };
  const { id } = exchange(ss, { op: 'init', data, writer }).book;
  const run = (op, overrides = {}) => exchange(ss, {
    op, id, writer, base: 1, epoch: 1, data, ...overrides,
  }).book;
  return { run, data, sheet };
}

test('release fences stale writes, competing claims and retired devices', () => {
  const { run } = fixture();
  const writer = randomUUID();
  expect(() => run('claim', { writer })).toThrow();
  expect(() => run('put', { writer })).toThrow();
  expect(run('release').released).toBe(true);
  expect(() => run('claim', { epoch: 2 })).toThrow();
  expect(run('claim', { epoch: 2, writer }).mine).toBe(true);
  expect(() => run('claim', { epoch: 2, writer: randomUUID() })).toThrow();
  expect(() => run('put')).toThrow();
  expect(run('read')).not.toHaveProperty('holder');
});

test('missing transactions, oversized or corrupt state cannot authorize handoff', () => {
  const { run, data, sheet } = fixture();
  const receipts = { [randomUUID() + '/2026-01-01']: '1700000000000' };
  expect(() => run('release', { data: { ...data, revision: 2, receiptCount: 1, receipts } })).toThrow(/Unverified/);
  const removed = Array.from({ length: 1200 }, () => randomUUID());
  expect(() => run('put', { data: { ...data, revision: 2, removed } })).toThrow(/capacity/);
  expect(run('read').data).toEqual(data);
  sheet.getRange().setValue('null');
  expect(() => run('read')).toThrow(/Incomplete/);
});

test('preflight leaves ownership intact and a fence rejects delayed release', () => {
  const { run, data } = fixture();
  const receipts = { [randomUUID() + '/2026-01-01']: '1700000000000' };
  const missing = { ...data, revision: 2, receiptCount: 1, receipts };
  expect(() => run('preflight', { data: missing })).toThrow(/Unverified/);
  expect(run('preflight')).toMatchObject({ epoch: 1, mine: true, released: false });
  expect(() => run('fence', { writer: randomUUID() })).toThrow();
  expect(run('fence')).toMatchObject({ epoch: 2, mine: true });
  expect(() => run('release')).toThrow(/Refresh/);
  expect(run('release', { epoch: 2 }).released).toBe(true);
  expect(() => run('fence', { epoch: 3 })).toThrow();
});
