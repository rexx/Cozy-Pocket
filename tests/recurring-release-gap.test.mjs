import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { randomUUID, createHash } from 'node:crypto';
import { test, expect } from 'vitest';
import { proof } from '../services/recurringSnapshot';

const source = readFileSync(new URL('../docs/google-apps-script-phase1.js', import.meta.url), 'utf8');

// Use the deployed transaction code paths, including physical row updates.
function fixture() {
  const sheets = new Map();
  const ss = {
    getSheets: () => [...sheets.values()],
    getSheetByName: name => sheets.get(name),
    insertSheet(name) {
      const rows = [];
      const sheet = {
        rows, getName: () => name, getLastRow: () => rows.length,
        getRange(start, column, height = 1) {
          expect(column).toBe(1);
          return {
            getValue: () => rows[start - 1][0],
            setValue: value => { rows[start - 1] = [value]; },
            getValues: () => rows.slice(start - 1, start - 1 + height),
            setValues: values => values.forEach((row, i) => { rows[start - 1 + i] = [...row]; }),
          };
        },
      };
      sheets.set(name, sheet);
      return sheet;
    },
  };
  const gas = runInNewContext(source + '\n({ recurringExchange, processCreateItems, processGetItems })', {
    Utilities: {
      getUuid: randomUUID, DigestAlgorithm: { SHA_256: 'sha256' },
      computeDigest: (algorithm, key) => createHash(algorithm).update(key).digest(),
      base64Encode: digest => digest.toString('base64'),
    },
  });
  const original = {
    id: '1700000000000', name: 'Original', amount: -12, currency: 'TWD', type: '支出',
    paymentMethod: 'cash', categoryId: 'food', timestamp: 1700000040,
    readableDateTime: '2023-11-14 22:14', updatedAt: 1700000000000, version: 1,
  };
  const upload = tx => expect(gas.processCreateItems(ss, [tx])[0].status).toBe('success');
  upload(original);
  const writer = randomUUID();
  const receiver = randomUUID();
  const rule = randomUUID();
  const key = rule + '/2023-11-14';
  const data = { revision: 1, zone: 'UTC', rules: [], removed: [rule],
    receipts: { [key]: original.id }, receiptCount: 1, proofs: { [key]: proof(original) } };
  const { id } = gas.recurringExchange(ss, { op: 'init', writer, data }).book;
  const run = (op, args = {}) => gas.recurringExchange(ss, {
    op, writer: receiver, epoch: 2, base: 1, id, data, ...args,
  }).book;
  const edit = { ...original, version: 2, updatedAt: original.updatedAt + 5000, name: 'Edited' };
  const evidence = { [key]: proof(edit) };
  const release = () => run('release', { writer, epoch: 1 });
  return { run, release, upload, edit, evidence, writer, data, key, ss, original,
    submit: tx => gas.processCreateItems(ss, [tx])[0],
    get: () => gas.processGetItems(ss, '2023') };
}

test('legacy create after release requires a fresh pull and retains v2 and the original receipt', () => {
  const { release, run, upload, edit, evidence, writer, data, get } = fixture();
  release();
  upload(edit);
  expect(get()[0]).toMatchObject(edit);
  expect(() => run('claim')).toThrow(/Unverified/);
  expect(() => run('claim', { evidence, epoch: 1 })).toThrow(/Refresh/);
  expect(() => run('claim', { evidence, writer })).toThrow(/released/);
  expect(run('read').released).toBe(true);
  expect(run('claim', { evidence })).toMatchObject({ epoch: 3, mine: true, data });
  // Simulate a lost response and competing retry.
  expect(() => run('claim', { evidence, writer: randomUUID() })).toThrow(/Refresh/);
  expect(() => run('verifyClaim', { epoch: 3, evidence, writer })).toThrow(/writer/);
  expect(run('verifyClaim', { epoch: 3, evidence }).mine).toBe(true);
  expect(run('release', { epoch: 3, evidence }).released).toBe(true);
  expect(get()).toHaveLength(1);
  expect(get()[0]).toMatchObject(edit);
});

test('an unverified edit cannot be certified by supplying matching evidence', () => {
  const { run, writer, upload, edit, evidence } = fixture();
  upload(edit);
  expect(() => run('release', { writer, epoch: 1, evidence })).toThrow(/Unverified/);
  expect(run('read', { writer }).mine).toBe(true);
});

test.each(['missing','duplicate','stale pull','wrong proof'])(
  'claim remains closed for %s', reason => {
    const { release, upload, run, edit, key, ss } = fixture();
    release();
    upload(edit);
    const rows = ss.getSheetByName('2023').rows;
    if (reason === 'missing') rows.pop();
    if (reason === 'duplicate') rows.push([...rows[1]]);
    if (reason === 'stale pull') upload({ ...edit, version: 3, updatedAt: edit.updatedAt + 1 });
    if (reason === 'wrong proof') edit.amount = -999;
    expect(() => run('claim', { evidence: { [key]: proof(edit) } })).toThrow(/Unverified/);
    expect(run('read').released).toBe(true);
  },
);

test('old receipts cannot be reordered to certify a new unscreened receipt', () => {
  const { run, release, data } = fixture();
  release();
  run('claim');
  const receipts = { [randomUUID() + '/2024-01-01']: 'skip', ...data.receipts };
  expect(() => run('put', { epoch: 3, data: { ...data, revision: 2, receipts, receiptCount: 2 } }))
    .toThrow(/Reordered/);
});

test.each([
  ['amount', { amount: -46 }],
  ['higher version, unchanged clock', { updatedAt: 1700000000000 }],
  ['higher version, older clock', { updatedAt: 1699999999999 }],
  ['editable time', { timestamp: 1700000100 }],
  ['same version, newer clock', { version: 1 }],
  ['time and amount, unchanged clock', { timestamp: 1700000100, amount: -48, updatedAt: 1700000000000 }],
])('claim accepts a pulled GAS successor: %s', (_, patch) => {
  const { release, run, edit, key, data, upload, get } = fixture();
  release();
  upload({ ...edit, ...patch });
  const [current] = get();
  expect(current).toMatchObject(patch);
  expect(() => run('claim', { evidence: data.proofs })).toThrow(/Unverified/);
  const evidence = { [key]: proof(current) };
  const claimed = run('claim', { evidence });
  expect(claimed.data).toEqual(data);
  expect(claimed.mine).toBe(true);
  expect(run('verifyClaim', { epoch: 3, evidence }).mine).toBe(true);
  expect(get()).toEqual([current]);
});

test.each([
  ['tie', 1700000000000, 'skipped'],
  ['stale', 1699999999999, 'error'],
])('a %s upload never authorizes different claim content', (_, updatedAt, status) => {
  const { release, submit, original, run, get, key } = fixture();
  release();
  const other = { ...original, updatedAt, amount: -91 };
  expect(submit(other).status).toBe(status);
  expect(get()[0]).toMatchObject(original);
  expect(() => run('claim', { evidence: { [key]: proof(other) } })).toThrow(/Unverified/);
  expect(run('claim').mine).toBe(true);
});

test('a divergent physical row with equal version and clock is not a successor', () => {
  const { release, ss, run, get, key } = fixture();
  release();
  ss.getSheetByName('2023').rows[1][2] = -99;
  expect(() => run('claim', { evidence: { [key]: proof(get()[0]) } })).toThrow(/Unverified/);
});
