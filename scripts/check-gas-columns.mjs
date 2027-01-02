// Offline preflight for the repository's GAS source. No Google services.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../docs/google-apps-script-phase1.js', import.meta.url), 'utf8');
const gas = runInNewContext(source + '\n({ SHEET_HEADERS, loadRecordMap, processGetItems, processCreateItems })');

// Keep the expected order independent of the implementation under test.
const sample = {
  id: 'synthetic-1', type: '支出', amount: 123.5, currency: 'TWD',
  categoryId: 'food', subCategoryId: 'lunch', name: 'Demo', merchant: 'Cafe',
  note: 'sample note', timestamp: 1718452800, readableDateTime: '2024-06-15 12:00',
  paymentMethod: 'cash', tags: 'a b', updatedAt: 1718452800123, version: 7, deleted: '',
};
const columns = Object.keys(sample);
assert.deepEqual([...gas.SHEET_HEADERS], columns, 'Unexpected sheet layout');

const rows = [columns];
const sheet = {
  getName: () => '2024',
  getMaxColumns: () => 26,
  getLastRow: () => rows.length,
  getRange(start, column, height, width) {
    assert.ok(column === 1 || column === 14 || column === rows[0].indexOf('deleted') + 1 || column === 16);
    return {
      getFormulas: () => [],
      getValues: () => rows.slice(start - 1, start - 1 + height).map(row => Array.from({ length: width }, (_, i) => row[column - 1 + i] ?? '')),
      setNumberFormat(format) { assert.equal(format, '@'); },
      setValue(value) { rows[start - 1][column - 1] = value; },
      setValues(values) {
        assert.equal(values.length, height);
        values.forEach((row, i) => {
          assert.equal(row.length, width);
          rows[start - 1 + i] ??= [];
          rows[start - 1 + i].splice(column - 1, width, ...row);
        });
      },
    };
  },
};
const book = { getSheets: () => [sheet], getSheetByName: year => year === '2024' ? sheet : null };
assert.equal(gas.processGetItems(book, '2023').length, 0);
assert.equal(gas.processGetItems(book, '2024').length, 0);
assert.deepEqual(Object.keys(gas.loadRecordMap(sheet)), []);
console.log('PASS header contract, missing sheet, header only');

const second = { ...sample, id: 'synthetic-2', updatedAt: 1718452820000, version: 13 };
const inserted = gas.processCreateItems(book, [sample, second]);
assert.equal(inserted.length, 2);
assert.deepEqual(Array.from(inserted, result => result.id), [sample.id, second.id]);
for (const result of inserted) {
  assert.equal(result.status, 'success');
}
assert.deepEqual(rows.slice(1), [Object.values(sample), Object.values(second)]);
console.log('PASS two synthetic writes, all 16 columns');

// A blank ID must not shift the physical row used by the map.
rows.splice(2, 0, columns.map(() => ''));
const records = gas.loadRecordMap(sheet);
assert.deepEqual(Object.keys(records).sort(), [sample.id, second.id]);
for (const [item, row] of [[sample, 2], [second, 4]]) {
  const record = records[item.id];
  assert.equal(record.row, row);
  assert.equal(record.updatedAt, item.updatedAt);
  assert.equal(record.version, item.version);
}
const items = gas.processGetItems(book, '2024');
assert.deepEqual(Array.from(items, item => ({ ...item })), [sample, second]);
console.log('PASS record map, physical rows, blank ID and all fetch fields');

// Only physical row 4 should change, even with a blank ID above it.
const updated = {
  ...second, type: '收入', amount: 456, currency: 'USD',
  categoryId: 'work', subCategoryId: 'bonus', name: 'Bonus', merchant: 'Demo Inc',
  note: 'updated note', timestamp: 1718456400, readableDateTime: '2024-06-15 13:00',
  paymentMethod: 'transfer', tags: 'c d', updatedAt: 1718456400000, version: 14,
};
const expectedRows = rows.map(row => [...row]);
expectedRows[3] = Object.values(updated);
const changes = gas.processCreateItems(book, [updated]);
assert.equal(changes.length, 1);
assert.equal(changes[0].id, second.id);
assert.equal(changes[0].status, 'success');
assert.deepEqual(rows, expectedRows);
assert.deepEqual(Array.from(gas.processGetItems(book, '2024'), item => ({ ...item })), [sample, updated]);
console.log('PASS update only row 4 and read back all 16 columns');

// An older version must lose even when its timestamp is newer.
const stale = { ...second, updatedAt: updated.updatedAt + 1000 };
const rejected = gas.processCreateItems(book, [stale]);
assert.equal(rejected.length, 1);
assert.equal(rejected[0].id, second.id);
assert.equal(rejected[0].status, 'error');
assert.equal(rejected[0].message, 'Conflict: stale version');
assert.deepEqual(rows, expectedRows);
console.log('PASS stale version rejected without changing any row');

for (const [delta, status] of [[0, 'skipped'], [-1, 'error'], [1, 'success']]) {
  const candidate = { ...updated, amount: 789, updatedAt: updated.updatedAt + delta };
  const results = gas.processCreateItems(book, [candidate]);
  assert.deepEqual(Array.from(results, r => [r.id, r.status]), [[updated.id, status]]);
  if (delta > 0) expectedRows[3] = Object.values(candidate);
  assert.deepEqual(rows, expectedRows);
  const current = delta > 0 ? candidate : updated;
  assert.equal(gas.loadRecordMap(sheet)[updated.id].updatedAt, current.updatedAt);
  assert.deepEqual({ ...gas.processGetItems(book, '2024')[1] }, current);
}
console.log('PASS equal versions with tied, older and newer timestamps');

const original = rows[1].slice(0, 13);
rows.forEach(row => row.pop());
assert.equal(gas.processGetItems(book, '2024')[0].deleted, '');
assert.equal(rows[0][15], 'deleted');
const deletion = { ...sample, name: 'stale', version: 2, deleted: 'DELETE' };
rows[1][14] = Number.MAX_SAFE_INTEGER;
assert.equal(gas.processCreateItems(book, [deletion])[0].status, 'error');
assert.ok(!rows[1][15]);
rows[1][14] = sample.version;
assert.equal(gas.processCreateItems(book, [deletion])[0].status, 'success');
assert.deepEqual(rows[1].slice(0, 13), original);
assert.deepEqual(rows[1].slice(13), [sample.updatedAt + 1, 8, 'DELETE']);
const snapshot = JSON.stringify(rows);
assert.equal(gas.processCreateItems(book, [deletion])[0].status, 'success');
assert.equal(gas.processCreateItems(book, [{ ...sample, version: 100, timestamp: 1700000040 }])[0].status, 'error');
assert.equal(JSON.stringify(rows), snapshot);
assert.equal(gas.processGetItems(book, '2023')[0].deleted, 'DELETE');
rows[1][15] = 'yes';
assert.throws(() => gas.processGetItems(book, '2024'), /Invalid deletion/);
console.log('PASS legacy migration, immutable cross-year deletion and invalid marker');

// Move every field in a read-only fixture to expose any remaining positional reads.
const rotated = [...columns.slice(1), columns[0]];
const alternate = source.replace(/const SHEET_HEADERS = \[[^\]]*\];/,
  'const SHEET_HEADERS = ' + JSON.stringify(rotated) + ';');
const reader = runInNewContext(alternate + '\n({ SHEET_HEADERS, loadRecordMap, processGetItems })');
assert.deepEqual([...reader.SHEET_HEADERS], rotated);
rows.splice(0, rows.length, rotated, rotated.map(key => sample[key]));
assert.deepEqual({ ...reader.loadRecordMap(sheet)[sample.id] }, { ...records[sample.id] });
assert.deepEqual(Array.from(reader.processGetItems(book, '2024'), item => ({ ...item })), [sample]);
console.log('PASS record map and pull after rotating all 16 read positions');

let accesses = 0;
const handler = runInNewContext(source + '\ndoPost', {
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'fixture' }) },
  ContentService: { createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }), MimeType: {} },
  SpreadsheetApp: { getActiveSpreadsheet() { accesses++; return book; }, flush() {} },
  LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
});
const request = body => handler({ postData: { contents: JSON.stringify({ token: 'fixture', ...body }) } });
assert.equal(request({ action: 'capabilities', token: 'wrong' }).status, 'unauthorized');
assert.deepEqual(request({ action: 'capabilities' }), { status: 'success', protocolVersion: 2, softDelete: true });
for (const action of ['create', 'get', 'createV2', 'getV2']) {
  for (const protocolVersion of [undefined, 1, '2', 3]) {
    assert.equal(request({ action, protocolVersion, year: '2024', items: [sample] }).status, 'error');
  }
}
assert.equal(accesses, 0);
rows.splice(0, rows.length, [...gas.SHEET_HEADERS]);
const write = request({ action: 'createV2', protocolVersion: 2, items: [{ ...sample, deleted: 'DELETE' }] });
assert.equal(write.protocolVersion, 2);
assert.equal(write.results[0].status, 'success');
const pull = request({ action: 'getV2', protocolVersion: 2, year: '2025' });
assert.equal(pull.items[0].deleted, 'DELETE');
assert.equal(pull.protocolVersion, 2);
console.log('PASS authenticated, read-only capabilities, version gate and v2 round trip');
