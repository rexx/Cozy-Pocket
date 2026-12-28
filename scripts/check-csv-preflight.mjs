// Offline regression checks. Never accept a file or invoke a database.
import assert from 'node:assert/strict';
import { CSV_HEADERS, parseTransactionsFromCSV as parse } from '../services/csvService';

const header = CSV_HEADERS.join(',');
const row = (id, changes = {}) => {
  const values = {
    id, type: '\u652f\u51fa', amount: '12', categoryId: 'food', name: 'Demo',
    timestamp: '1710000000', paymentMethod: 'cash', updatedAt: '1710000000',
    version: '1', ...changes,
  };
  return CSV_HEADERS.map(key => '"' + (values[key] ?? '').replaceAll('"', '""') + '"').join(',');
};
const csv = rows => ['\uFEFF' + header, ...rows].join('\r\n');
assert.throws(() => parse(''), /\u7a7a/);
assert.throws(() => parse(header), /\u8cc7\u6599/);
const sample = [
  row('a', { note: 'one, "two"\nthree' }),
  row('a', { type: 'transfer' }),
  row('b', { categoryId: '' }),
  row('c', { paymentMethod: '   ' }),
  row('d', { amount: 'bad' }),
  row('e', { type: '\u6536\u5165', updatedAt: '', version: '' }),
  row('f'), row('f'),
];
const current = parse(csv(sample));
assert.equal(current.totalRows, 8);
assert.equal(current.transactions[0].note, 'one, "two"\nthree');
assert.equal(current.validRows + current.invalidRows, current.totalRows);
assert(!current.uniqueIds.includes('d'));
assert.deepEqual(current.rejected.map(r => r.rowNumber), [4, 5, 6, 7]);
assert.deepEqual(current.transactions.map(t => t.id), ['a', 'e', 'f', 'f']);
assert.equal(current.duplicateInFileCount, 1);
assert.equal(current.transactions[1].version, undefined);
assert.equal(current.transactions[1].updatedAt, undefined);
assert.equal(parse(csv(sample.slice(1, 4))).validRows, 0);
for (const bad of [{ id: '' }, { amount: '2oops' }, { amount: 'Infinity' }, { timestamp: 'bad' }]) {
  assert.equal(parse(csv([row('bad', bad)])).validRows, 0);
}
assert.throws(() => parse(csv(['"broken'])));
assert.equal(parse(csv([row('time', { timestamp: '', readableDateTime: '2024-01-01T00:00:00Z' })])).transactions[0].timestamp, 1704067200);
console.log('PASS CSV preview, physical lines, counters, duplicate IDs and invalid input');
