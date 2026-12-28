import { expect, test } from 'vitest';
import { buildTransactionsCSV, parseTransactionsFromCSV as parse } from '../services/csvService';

const tx = {
  id: 'demo', type: '\u652f\u51fa', amount: -15.5, currency: 'USD',
  categoryId: 'food', paymentMethod: 'cash', timestamp: 1710000000,
  name: 'A "quoted" name', note: 'one, two\r\nthree', tags: 'a b',
  merchant: 'store', subCategoryId: 'fruit', updatedAt: 1710000000000, version: 2,
};
const csv = (...changes) => '\uFEFF' + buildTransactionsCSV(changes.map(change => ({ ...tx, ...change })));

test('export round trip preserves signed amounts, counters and escaped text', () => {
  expect(parse(csv({})).transactions).toMatchObject([tx]);
});

test('physical lines and duplicate IDs count only accepted records for collisions', () => {
  const result = parse(csv({}, { type: 'invalid' }, { id: 'b', amount: NaN }, {}));
  expect(result.rejected.map(row => row.rowNumber)).toEqual([4, 6]);
  expect(result.rejected.every(row => row.reason.length > 0)).toBe(true);
  expect(result).toMatchObject({ validRows: 2, invalidRows: 2, uniqueIds: ['demo'], duplicateInFileCount: 1 });
});

test.each(['id', 'type', 'paymentMethod', 'categoryId', 'amount'])('blank %s rejects the entire row', key => {
  expect(parse(csv({ [key]: '  ' }))).toMatchObject({ validRows: 0, transactions: [], invalidRows: 1 });
});

test.each(['bad', 'NaN', 'Infinity', '0', '-1'])('invalid timestamp %s cannot use the display fallback', timestamp => {
  expect(parse(csv({ timestamp, readableDateTime: '2024-01-01T00:00:00Z' })).validRows).toBe(0);
});

test.each(['', 'NaN', '2oops', '-1', '1.5'])('invalid optional counters %s become undefined', value => {
  expect(parse(csv({ updatedAt: value, version: value })).transactions[0])
    .toMatchObject({ updatedAt: undefined, version: undefined });
});

test('ambiguous headers and unfinished quotes cannot silently shift data', () => {
  expect(() => parse(csv({}).replace('id,type', 'id,id'))).toThrow();
  expect(() => parse(csv({}) + '"')).toThrow();
  expect(parse(csv({}) + ',extra').invalidRows).toBe(1);
});

test('display date fallback converts milliseconds even before 2001', () => {
  const result = parse(csv({ timestamp: '', readableDateTime: '2000-01-01T00:00:00Z' }));
  expect(result.transactions[0].timestamp).toBe(946684800);
});
