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
for (const result of gas.processCreateItems(book, [sample, second])) {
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
