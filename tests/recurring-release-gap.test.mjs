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
    getId: () => 'synthetic',
    getSheets: () => [...sheets.values()],
    getSheetByName: name => sheets.get(name),
    insertSheet(name) {
      const rows = [];
      let capacity = 1;
      const sheet = {
        getMaxRows: () => capacity,
        insertRowsAfter(after, n) { expect(after).toBe(capacity); capacity += n; },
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
  const trace = [];
  const hooks = {};
  let held = false;
  const gas = runInNewContext(source + '\n({ recurringExchange, processCreateItems, processGetItems, doPost })', {
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'fixture' }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }) },
    LockService: { getScriptLock: () => ({
      waitLock(ms) {
        trace.push('wait');
        if (held || ms !== 10000) throw Error('lock timeout');
        held = true;
      },
      releaseLock() { trace.push('release'); held = false; },
    }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss, flush() { trace.push('flush'); hooks.flush?.(); } },
    Sheets: { Spreadsheets: { Values: { batchUpdate(request, id) {
      expect(id).toBe('synthetic');
      expect(request.valueInputOption).toBe('RAW');
      hooks.write?.();
      for (const { range, values } of request.data) {
        const [, year, start, end] = /^'(\d{4})'!A(\d+):O(\d+)$/.exec(range);
        const sheet = sheets.get(year);
        expect(Number(end)).toBeLessThanOrEqual(sheet.getMaxRows());
        sheet.getRange(Number(start), 1).setValues(values);
      }
    } } } },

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
  const post = body => gas.doPost({ postData: { contents: JSON.stringify({ token: 'fixture', ...body }) } });
  const exchange = (op, args = {}) => post({ action: 'recurringV1', op, id, writer, epoch: 1, base: 1, data, ...args });
  trace.length = 0;
  return { post, exchange, trace, hooks, run, release, upload, edit, evidence, writer, data, key, ss, original,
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

test('one shared script lock fences recurring and RAW requests in both directions', () => {
  expect(source.match(/function withSheetLock\(/g)).toHaveLength(1);
  const { post, exchange, hooks, trace, edit, ss, data } = fixture();
  const create = () => post({ action: 'create', items: [edit] });
  let blocked;
  hooks.write = () => { blocked = exchange('release'); };
  expect(create().results[0].status).toBe('success');
  expect(blocked.message).toBe('lock timeout');
  expect(trace.splice(0)).toEqual(['wait', 'flush', 'wait', 'flush', 'release']);
  delete hooks.write;
  const cell = ss.getSheetByName('_CozyRecurringV1');
  const range = cell.getRange;
  cell.getRange = (...args) => {
    blocked = create();
    return range(...args);
  };
  expect(exchange('read').book).toMatchObject({ mine: true, data });
  expect(blocked.message).toBe('lock timeout');
  expect(trace.splice(0)).toEqual(['wait', 'wait', 'flush', 'release']);
  cell.getRange = range;
  expect(exchange('release').message).toBe('Unverified transaction');
  expect(trace.splice(0)).toEqual(['wait', 'flush', 'release']);
  hooks.flush = () => { throw Error('flush failed'); };
  expect(exchange('read').message).toBe('flush failed');
  expect(trace.splice(0)).toEqual(['wait', 'flush', 'release']);
  delete hooks.flush;
  expect(create().results[0].status).toBe('skipped');
});

test('literal rule, receipt and mixed RAW transaction writes survive retry and handoff', () => {
  const { post, exchange, hooks, original, edit, ss, data, get } = fixture();
  const ruleId = randomUUID();
  const tx = { ...original, id: '1700000000001', name: '=SUM(1,2)', merchant: '7-11',
    note: '00123', tags: '2024-01-01', paymentMethod: '+001' };
  const key = ruleId + '/2023-11-14';
  const rule = { id: ruleId, name: tx.name, paymentMethod: tx.paymentMethod, start: '2023-11-14',
    categoryId: 'food', amount: 12, currency: 'TWD', type: '支出', enabled: true, since: '2023-11-14',
    frequency: 'month', interval: 1, end: '' };
  const next = { ...data, revision: 2, rules: [rule], receiptCount: 2,
    receipts: { ...data.receipts, [key]: tx.id }, proofs: { ...data.proofs, [key]: proof(tx) } };
  const year = ss.getSheetByName('2023');
  expect(year.getMaxRows()).toBe(year.getLastRow());
  const other = { ...edit, id: '1700000000002' };
  const create = items => post({ action: 'create', items }).results.map(r => r.status);
  expect(create([other])).toEqual(['success']);
  const mixed = [{ ...other, version: 3 }, tx];
  hooks.write = () => { throw Error('RAW unavailable'); };
  expect(create(mixed)).toEqual(['error', 'error']);
  expect(get()).toHaveLength(2);
  expect(exchange('put', { data: next }).book.data).toEqual(next);
  const encoded = ss.getSheetByName('_CozyRecurringV1').rows[0][0];
  expect(encoded.startsWith('{')).toBe(true);
  expect(JSON.parse(encoded).data).toEqual(next);
  const args = { base: 2, data: next };
  expect(exchange('preflight', args).message).toBe('Unverified transaction');
  delete hooks.write;
  expect(create(mixed)).toEqual(['success', 'success']);
  expect(create(mixed)).toEqual(['skipped', 'skipped']);
  expect(get()).toHaveLength(3);
  expect(get()[2]).toMatchObject(tx);
  expect(year.getMaxRows()).toBe(4);
  expect(exchange('preflight', args).ready).toBe(true);
  expect(exchange('release', args).book.released).toBe(true);
  const successor = { ...tx, timestamp: tx.timestamp + 60, version: 2, name: '=1+2' };
  expect(create([successor])).toEqual(['success']);
  const claim = { writer: randomUUID(), epoch: 2, base: 2 };
  expect(exchange('claim', claim).message).toBe('Unverified transaction');
  expect(exchange('claim', { ...claim, evidence: { [key]: proof(successor) } }).book)
    .toMatchObject({ mine: true, epoch: 3, data: next });
  expect(exchange('claim', claim).message).toBe('Refresh required');
});
