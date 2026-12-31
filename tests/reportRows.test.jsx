// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import PullReportsPage from '../components/PullReportsPage';

const before = {
  id: 'demo', type: '支出', name: 'Before name', merchant: '7-11', categoryId: 'food',
  timestamp: 1735722001, paymentMethod: 'cash', currency: 'JPY', amount: -12345678.91,
  version: 2, updatedAt: 1735722001000, syncStatus: 'synced',
};
const after = { ...before, name: 'After name', timestamp: 1735722019, merchant: 'x'.repeat(180) };
const pair = { transactionId: before.id, before, after, action: 'updatedFromCloud', reason: 'content_mismatch' };
const onEdit = vi.fn();
const onRestore = vi.fn();
let root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function open(entry, transactions, category) {
  const report = {
    id: 'report', createdAt: 123, year: '2025', status: 'success', entries: [entry],
    summary: { fetched: 1, insertedFromCloud: 0, updatedFromCloud: 0, unchanged: 0,
      failed: 0, pushedBackToCloud: 0, [entry.action]: 1 },
  };
  await act(async () => root.render(
    <PullReportsPage reports={[report]} transactions={transactions} onEdit={onEdit} onRestore={onRestore} />
  ));
  await act(async () => Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes(category)).click());
  expect(document.body.textContent).not.toContain('編輯交易');
}
const rows = () => Array.from(document.querySelectorAll('h3'));
const editable = () => document.querySelector('[role="button"][aria-label^="編輯本機最新交易"]');

test('Before is read-only and After requests the live ID, even after a later edit', async () => {
  await open(pair, [{ ...after, version: 3, name: 'Latest' }], '雲端覆蓋本機');
  expect(rows().map(h => h.textContent)).toEqual(['Before name', 'After name']);
  expect(document.body.textContent).toContain(after.merchant);
  expect(document.body.textContent).toMatch(/:01.*:19/s);
  rows()[0].click();
  expect(onEdit).not.toHaveBeenCalled();
  rows()[1].click();
  expect(onEdit.mock.calls).toEqual([['demo', before]]);
  expect(onRestore).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain('無法還原');
});

test.each([
  ['雲端新增本機', { action: 'insertedFromCloud', reason: 'cloud_only', after }],
  ['未變更', { action: 'unchanged', reason: 'identical' }],
  ['雲端讀取', { action: 'unchanged', reason: 'identical' }],
])('direct activation of current rows in %s', async (category, entry) => {
  await open({ transactionId: 'demo', ...entry }, [after], category);
  editable().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(onEdit.mock.calls).toEqual([['demo', undefined]]);
});

test.each([
  [pair, [], '雲端覆蓋本機'],
  [{ ...pair, action: 'failed', reason: 'deleted_during_pull' }, [after], '失敗'],
  [{ ...pair, after: { ...after, id: 'other' } }, [after], '雲端覆蓋本機'],
  [{ ...pair, after: undefined }, [after], '雲端覆蓋本機'],
])('missing, failed or historical records stay read-only (%#)', async (entry, transactions, category) => {
  await open(entry, transactions, category);
  expect(editable()).toBeNull();
  rows().forEach(h => h.click());
  expect(onEdit).not.toHaveBeenCalled();
});

test('only changed values are marked inside the two shared rows', async () => {
  const next = { ...before, merchant: 'other', syncStatus: 'pending', updatedAt: 123, readableDateTime: 'ignored' };
  await open({ ...pair, after: next }, [next], '雲端覆蓋本機');
  const marks = Array.from(document.querySelectorAll('mark'));
  expect(marks.map(m => m.textContent)).toEqual(['商家：7-11', '商家：other']);
  expect(marks.every(m => m.closest('.group')?.querySelector('h3'))).toBe(true);
  expect(document.body.textContent).not.toContain('有變更');
  expect(document.body.textContent).toContain('還原交易');
});

test('hidden, empty and composite fields are legible without a separate diff', async () => {
  const next = { ...after, amount: -12.34567, currency: 'USD', categoryId: 'transport',
    subCategoryId: 'bus', name: '', note: 'N'.repeat(160), tags: 'one two', paymentMethod: 'card' };
  await open({ ...pair, after: next }, [next], '雲端覆蓋本機');
  const marked = key => Array.from(document.querySelectorAll('mark[title="' + key + '"]')).map(m => m.textContent);
  expect(marked('名稱')).toContain('名稱：（空白）');
  expect(marked('商家').at(-1)).toContain(next.merchant);
  expect(marked('金額')).toEqual(['12,345,678.91', '12.34567']);
  expect(marked('幣別')).toEqual(['JPY', 'USD']);
  expect(marked('日期時間')[1]).toMatch(/:19$/);
  expect(marked('備註')).toEqual(['備註：（空白）', '備註：' + next.note]);
  expect(marked('Tag')).toEqual(['Tag：（空白）', '#one', '#two']);
  expect(marked('付款方式')).toEqual(['cash', 'card']);
  expect(marked('類別')).toHaveLength(2);
  expect(marked('子類別')[0]).toContain('空白');
});

test('unknown historical category IDs stay distinct in fallback titles', async () => {
  const a = { ...before, name: '', merchant: '', categoryId: 'legacy-A' };
  const b = { ...a, categoryId: 'legacy-B' };
  await open({ ...pair, before: a, after: b }, [b], '雲端覆蓋本機');
  expect(rows().map(h => h.textContent)).toEqual(['類別：legacy-A', '類別：legacy-B']);
});

test('unchanged tag chips and amount stay plain on a currency and tag change', async () => {
  const a = { ...before, tags: 'common old' };
  const b = { ...a, tags: 'common new', currency: 'USD' };
  await open({ ...pair, before: a, after: b }, [b], '雲端覆蓋本機');
  expect(Array.from(document.querySelectorAll('mark')).map(m => m.textContent)).toEqual(['JPY', '#old', 'USD', '#new']);
});
