import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getTransactionsByMerchant } from '../services/merchantService';
import { summarizeTransactions } from '../services/statsService';

const tx = (month, amount, currency = 'TWD', type = '支出') => ({
  timestamp: new Date(2026, month - 1, 1, 0, 1).getTime() / 1000,
  merchant: ' Test  Shop ', categoryId: 'food', paymentMethod: ' cash ',
  amount, currency, type,
});

test('merchant totals group magnitudes by type and currency across active local months', () => {
  const rows = [1, 2, 3, 4, 5, 7, 8].map(month => tx(month, -10));
  rows.push(tx(8, 2), tx(8, -4, 'USD'), tx(8, -6, 'USD', '收入'), tx(7, 1, 'USD', '收入'));
  rows.push({ ...tx(9, 999), merchant: 'Other' });
  const selected = getTransactionsByMerchant(rows, 'test shop');
  const summary = summarizeTransactions(selected);
  assert.deepEqual(summary.totals, {
    TWD: { expense: 72, income: 0 }, USD: { expense: 4, income: 7 },
  });
  assert.deepEqual(summary.months.map(row => row.month), [
    '2026-08', '2026-07', '2026-05', '2026-04', '2026-03', '2026-02',
  ]);
  assert.deepEqual(summary.months[0].totals.USD, { expense: 4, income: 6 });
  assert.deepEqual(summary.payments, [['cash', 11]]);
  assert.equal(summary.categories[0][1], 11);
  assert.deepEqual(summary.recent, selected.slice(0, 10));
});

test('empty merchant has no stale rows', () => {
  assert.deepEqual(summarizeTransactions([]), {
    totals: {}, months: [], categories: [], payments: [], recent: [],
  });
});

test('legacy rows without a payment method share the blank payment bucket', () => {
  const legacy = tx(7, -10);
  delete legacy.paymentMethod;
  const summary = summarizeTransactions([legacy, { ...tx(7, -5), paymentMethod: '  ' }, tx(7, -2)]);
  assert.deepEqual(summary.payments, [['未指定', 2], ['cash', 1]]);
  assert.equal(summary.totals.TWD.expense, 17);
});
