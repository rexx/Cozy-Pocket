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
  paymentMethod: 'cash', tags: 'a b', updatedAt: 1718452800123, version: 7,
};
const columns = Object.keys(sample);
assert.deepEqual([...gas.SHEET_HEADERS], columns, 'Unexpected sheet layout');

const rows = [columns];
const sheet = {
  getLastRow: () => rows.length,
  getRange(start, column, height, width) {
    assert.equal(column, 1);
    assert.equal(width, columns.length);
    return {
      getValues: () => rows.slice(start - 1, start - 1 + height),
      setValues(values) {
        assert.equal(values.length, height);
        values.forEach((row, i) => {
          assert.equal(row.length, width);
          rows[start - 1 + i] = [...row];
        });
      },
    };
  },
};
const book = { getSheetByName: year => year === '2024' ? sheet : null };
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
console.log('PASS two synthetic writes, all 15 columns');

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
console.log('PASS update only row 4 and read back all 15 columns');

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

// Move every field in a read-only fixture to expose any remaining positional reads.
const rotated = [...columns.slice(1), columns[0]];
const alternate = source.replace(/const SHEET_HEADERS = \[[^\]]*\];/,
  'const SHEET_HEADERS = ' + JSON.stringify(rotated) + ';');
const reader = runInNewContext(alternate + '\n({ SHEET_HEADERS, loadRecordMap, processGetItems })');
assert.deepEqual([...reader.SHEET_HEADERS], rotated);
rows.splice(0, rows.length, rotated, rotated.map(key => sample[key]));
assert.deepEqual({ ...reader.loadRecordMap(sheet)[sample.id] }, { ...records[sample.id] });
assert.deepEqual(Array.from(reader.processGetItems(book, '2024'), item => ({ ...item })), [sample]);
console.log('PASS record map and pull after rotating all 15 read positions');
