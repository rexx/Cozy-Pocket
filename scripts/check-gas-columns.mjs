// Offline preflight for the repository's GAS source. No Google services.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../docs/google-apps-script-phase1.js', import.meta.url), 'utf8');
// Model the unsafe input path separately from RAW. Never evaluate fixture formulas.
const parsed = value => {
  if (typeof value !== 'string') return value;
  if (value.startsWith('=')) return '<formula>';
  if (value === '7-11') return new Date('2026-07-11T00:00:00+08:00');
  return value && Number.isFinite(Number(value)) ? Number(value) : value;
};
let flushed = false;
let locked = false;
let maxRows = 10;
const expansions = [];
const lock = {
  waitLock(ms) {
    assert.equal(ms, 10000);
    if (locked) throw Error('lock timeout');
    locked = true;
    flushed = false;
  },
  releaseLock() {
    assert.ok(locked);
    locked = false;
  },
};
const services = {
  LockService: { getScriptLock: () => lock },
  PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'fixture' }) },
  ContentService: { MimeType: { JSON: 'json' }, createTextOutput: text => ({ setMimeType: () => JSON.parse(text) }) },
  SpreadsheetApp: { getActiveSpreadsheet: () => book, flush: () => { assert.ok(locked); flushed = true; } },
  Sheets: { Spreadsheets: { Values: { batchUpdate } } },
};
function batchUpdate(request, id) {
  assert.ok(locked);
  assert.equal(id, 'offline');
  assert.equal(flushed, true);
  flushed = false;
  assert.equal(request.valueInputOption, 'RAW');
  for (const { range, values } of JSON.parse(JSON.stringify(request.data))) {
    const [, start, end] = /^'2024'!A(\d+):O(\d+)$/.exec(range);
    assert.ok(Number(end) <= maxRows);
    assert.equal(values.length, Number(end) - Number(start) + 1);
    values.forEach((row, i) => {
      assert.equal(row.length, columns.length);
      rows[Number(start) - 1 + i] = row;
    });
  }
}
const gas = runInNewContext(source + '\n({ SHEET_HEADERS, loadRecordMap, processGetItems, withSheetLock, processCreateItems, doPost })', services);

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
const write = items => gas.withSheetLock(() => gas.processCreateItems(book, items));
const sheet = {
  getMaxRows: () => maxRows,
  insertRowsAfter(after, count) {
    assert.ok(locked);
    assert.equal(after, maxRows);
    assert.ok(count > 0);
    expansions.push(count);
    maxRows += count;
    flushed = false;
  },
  getLastRow: () => rows.length,
  getRange(start, column, height, width) {
    if (start === 1) assert.ok(locked, "header and index preparation require the lock");
    assert.equal(column, 1);
    assert.equal(width, columns.length);
    return {
      getValues: () => rows.slice(start - 1, start - 1 + height),
      setValues(values) {
        assert.equal(values.length, height);
        values.forEach((row, i) => {
          assert.equal(row.length, width);
          rows[start - 1 + i] = Array.from(row, parsed);
        });
      },
    };
  },
};
const book = { getId: () => 'offline', getSheetByName: year => year === '2024' ? sheet : null };
assert.equal(gas.processGetItems(book, '2023').length, 0);
assert.equal(gas.processGetItems(book, '2024').length, 0);
assert.deepEqual(Object.keys(gas.loadRecordMap(sheet)), []);
console.log('PASS header contract, missing sheet, header only');

const second = { ...sample, id: 'synthetic-2', updatedAt: 1718452820000, version: 13 };
const inserted = write([sample, second]);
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
const changes = write([updated]);
assert.equal(changes.length, 1);
assert.equal(changes[0].id, second.id);
assert.equal(changes[0].status, 'success');
assert.deepEqual(rows, expectedRows);
assert.deepEqual(Array.from(gas.processGetItems(book, '2024'), item => ({ ...item })), [sample, updated]);
console.log('PASS update only row 4 and read back all 15 columns');

// An older version must lose even when its timestamp is newer.
const stale = { ...second, updatedAt: updated.updatedAt + 1000 };
const rejected = write([stale]);
assert.equal(rejected.length, 1);
assert.equal(rejected[0].id, second.id);
assert.equal(rejected[0].status, 'error');
assert.equal(rejected[0].message, 'Conflict: stale version');
assert.deepEqual(rows, expectedRows);
console.log('PASS stale version rejected without changing any row');

for (const [delta, status] of [[0, 'skipped'], [-1, 'error'], [1, 'success']]) {
  const candidate = { ...updated, amount: 789, updatedAt: updated.updatedAt + delta };
  const results = write([candidate]);
  assert.deepEqual(Array.from(results, r => [r.id, r.status]), [[updated.id, status]]);
  if (delta > 0) expectedRows[3] = Object.values(candidate);
  assert.deepEqual(rows, expectedRows);
  const current = delta > 0 ? candidate : updated;
  assert.equal(gas.loadRecordMap(sheet)[updated.id].updatedAt, current.updatedAt);
  assert.deepEqual({ ...gas.processGetItems(book, '2024')[1] }, current);
}
console.log('PASS equal versions with tied, older and newer timestamps');

// Exercise the form-encoded Web App entry point with simulated Google services.
function post(body) {
  const payload = JSON.stringify({ token: 'fixture', ...body });
  return gas.doPost({ postData: { contents: 'payload=' + encodeURIComponent(payload) }, parameter: { payload } });
}
const create = items => post({ action: 'create', items }).results;
const pull = () => post({ action: 'get', year: '2024' }).items;
assert.ok(parsed('7-11') instanceof Date);
assert.equal(parsed('=1+1'), '<formula>');
rows.length = 0;
const literal = {
  ...sample, id: '00042', type: '001', currency: '1e3', categoryId: '10%',
  subCategoryId: '2026-07-11', name: "'quoted", merchant: '7-11', note: '  中文 🍵\n第二行  ',
  paymentMethod: '12345678901234567890', tags: '["001","7-11"]',
};
const formula = { ...sample, id: '=1+1', merchant: '=1+1', name: '', note: '', tags: '' };
assert.deepEqual(create([literal, formula]).map(r => r.status), ['success', 'success']);
assert.deepEqual(rows, [columns, Object.values(literal), Object.values(formula)]);
assert.deepEqual(pull(), [literal, formula]);
const changed = { ...literal, merchant: "'7-11", name: '=1+1', note: '', version: 8 };
const extra = { ...sample, id: 'constructor', merchant: '000', note: "'=1+1" };
assert.deepEqual(create([changed, extra]).map(r => r.message), ['Updated', 'Inserted']);
assert.deepEqual(pull(), [changed, formula, extra]);
assert.equal(create([literal])[0].message, 'Conflict: stale version');
assert.deepEqual(pull(), [changed, formula, extra]);
console.log('PASS doPost RAW batch, mixed update/append, literal strings, empty cells and conflict');

const padded = { ...sample, id: '  00009  ', merchant: '  7-11  ' };
assert.equal(create([padded])[0].id, '00009');
assert.deepEqual(rows[4], Object.values(padded));
assert.deepEqual(pull()[3], { ...padded, id: '00009' });
assert.equal(create([{ ...sample, amount: 'invalid' }])[0].status, 'error');
assert.deepEqual(expansions, []);
maxRows = rows.length;
const contender = { ...sample, id: 'concurrent' };
const first = { ...sample, id: 'first' };
const next = { ...changed, version: 9 };
let blocked;
services.Sheets.Spreadsheets.Values.batchUpdate = (request, id) => {
  // Another request reaches doPost after A selected its append row, before A writes.
  blocked = post({ action: 'create', items: [contender] });
  assert.ok(locked);
  batchUpdate(request, id);
};
assert.deepEqual(create([next, first, sample]).map(r => r.status), ['success', 'success', 'success']);
assert.equal(blocked.status, 'error');
assert.equal(blocked.message, 'lock timeout');
assert.equal(locked, false);
assert.deepEqual(expansions, [2]);
assert.deepEqual(pull().slice(-2), [first, sample]);
services.Sheets.Spreadsheets.Values.batchUpdate = batchUpdate;
assert.equal(create([contender])[0].status, 'success');
assert.deepEqual(pull().slice(-3), [first, sample, contender]);
assert.deepEqual(expansions, [2, 1]);
assert.throws(() => gas.withSheetLock(() => { throw Error('task failure'); }), /task failure/);
assert.equal(locked, false);
console.log('PASS concurrent create times out, retries safely and releases lock on error');

const snapshot = structuredClone(rows);
const fresh = { ...sample, id: 'fresh' };
const expand = sheet.insertRowsAfter;
sheet.insertRowsAfter = () => { throw Error('grid limit'); };
assert.deepEqual(create([{ ...next, version: 10 }, fresh]).map(r => r.status), ['error', 'error']);
assert.deepEqual(rows, snapshot);
assert.equal(locked, false);
sheet.insertRowsAfter = expand;
console.log('PASS exact grid expansion and mixed batch failure at capacity');
services.Sheets.Spreadsheets.Values.batchUpdate = () => { throw Error('offline write failure'); };
const failure = create([{ ...next, version: 10 }, fresh, fresh, formula]);
assert.deepEqual(failure.map(r => r.status), ['error', 'error', 'error', 'skipped']);
assert.deepEqual(rows, snapshot);
services.Sheets = undefined;
assert.match(create([sample])[0].message, /Google Sheets API/);
assert.deepEqual(rows, snapshot);
assert.deepEqual(pull()[0], next);
assert.equal(locked, false);
console.log('PASS RAW failure and missing service fail closed, reads still work');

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
