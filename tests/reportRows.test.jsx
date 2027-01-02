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
const onMissingTransaction = vi.fn();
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
    <PullReportsPage reports={[report]} transactions={transactions} onEdit={onEdit} onMissingTransaction={onMissingTransaction} pullYearOptions={[]} onPullFromCloud={vi.fn()} onNotify={vi.fn()} />
  ));
  await act(async () => Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes(category)).click());
  expect(document.body.textContent).not.toContain('編輯交易');
}
const rows = () => Array.from(document.querySelectorAll('h3'));
const editable = () => document.querySelector('[role="button"][aria-label^="編輯本機最新交易"]');

test('Both rows request the same live ID and historical pair, even after a later edit', async () => {
  await open(pair, [{ ...after, version: 3, name: 'Latest' }], '雲端覆蓋本機');
  expect(rows().map(h => h.textContent)).toEqual(['Before name', 'After name']);
  expect(document.body.textContent).toContain(after.merchant);
  expect(document.body.textContent).toMatch(/:01.*:19/s);
  rows()[0].click();
  rows()[1].click();
  expect(onEdit.mock.calls).toEqual([['demo', { before, after }], ['demo', { before, after }]]);
  expect(rows()[0].closest('.overflow-hidden')).toBe(rows()[1].closest('.overflow-hidden'));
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
  [{ ...pair, action: 'failed', reason: 'deleted_during_pull' }, [after], '失敗'],
  [{ ...pair, action: 'failed', reason: 'deleted_during_pull' }, [], '失敗'],
  [{ ...pair, after: { ...after, id: 'other' } }, [], '雲端覆蓋本機'],
  [{ ...pair, after: { ...after, id: 'other' } }, [after], '雲端覆蓋本機'],
  [{ ...pair, after: undefined }, [after], '雲端覆蓋本機'],
])('failed or invalid historical records stay read-only (%#)', async (entry, transactions, category) => {
  await open(entry, transactions, category);
  expect(editable()).toBeNull();
  rows().forEach(h => h.click());
  expect(onEdit).not.toHaveBeenCalled();
  expect(onMissingTransaction).not.toHaveBeenCalled();
});

test('deleted transaction snapshots show feedback instead of entering edit', async () => {
  await open(pair, [], '雲端覆蓋本機');
  expect(editable()).toBeNull();
  const missing = Array.from(document.querySelectorAll('[role="button"][aria-label^="此筆交易已不存在"]'));
  expect(missing).toHaveLength(2);
  missing[0].click();
  missing[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(onMissingTransaction).toHaveBeenCalledTimes(2);
  expect(onEdit).not.toHaveBeenCalled();
});

test.each(['雲端讀取', '未變更'])('missing summary card notifies in %s', async category => {
  await open({ transactionId: 'demo', action: 'unchanged', reason: 'identical' }, [], category);
  const header = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('ID demo'));
  expect(header.textContent).toContain('本機無此交易');
  header.click();
  expect(onMissingTransaction).toHaveBeenCalledOnce();
  expect(onEdit).not.toHaveBeenCalled();
});

test('only changed values are marked inside the two shared rows', async () => {
  const next = { ...before, merchant: 'other', syncStatus: 'pending', updatedAt: 123, readableDateTime: 'ignored' };
  await open({ ...pair, after: next }, [next], '雲端覆蓋本機');
  const marks = Array.from(document.querySelectorAll('mark'));
  expect(marks.map(m => m.textContent)).toEqual(['商家：7-11', '商家：other']);
  expect(marks.every(m => m.closest('.group')?.querySelector('h3'))).toBe(true);
  expect(document.body.textContent).not.toContain('有變更');
  expect(document.body.textContent).not.toContain('還原交易');
});

test('hidden, empty and composite fields are legible without a separate diff', async () => {
  const next = { ...after, amount: -12.34567, currency: 'USD', categoryId: 'transport',
    subCategoryId: 'bus', name: '', note: 'N'.repeat(160), tags: 'one two', paymentMethod: 'card' };
  await open({ ...pair, after: next }, [next], '雲端覆蓋本機');
  const marked = key => Array.from(document.querySelectorAll('mark[title="' + key + '"]')).map(m => m.textContent);
  expect(marked('名稱')).toContain('名稱：未填');
  expect(marked('商家').at(-1)).toContain(next.merchant);
  expect(marked('金額')).toEqual(['12,345,678.91', '12.34567']);
  expect(marked('幣別')).toEqual(['JPY', 'USD']);
  expect(marked('日期時間')[1]).toMatch(/:19$/);
  expect(marked('備註')).toEqual(['備註：未填', '備註：' + next.note]);
  expect(marked('Tag')).toEqual(['Tag：未填', '#one', '#two']);
  expect(marked('付款方式')).toEqual(['cash', 'card']);
  expect(marked('類別')).toHaveLength(2);
  expect(marked('子類別')[0]).toContain('未填');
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


test('annual sync stays on its history page, with an action even before the first report', async () => {
  const newReport = { id:'new-report', createdAt:456, year:'2026', status:'success', entries:[],
    summary: { fetched:0, insertedFromCloud:0, updatedFromCloud:0, unchanged:0, failed:0, pushedBackToCloud:0 } };
  const oldReport = { ...newReport, id:'old-report', createdAt:123, year:'2025' };
  const pull = vi.fn(async () => ({ report:newReport }));
  const notify = vi.fn();
  const Harness = () => {
    const [reports, setReports] = React.useState([]);
    return <PullReportsPage reports={reports} transactions={[]} pullYearOptions={['2026','2025']}
       onPullFromCloud={async year => { const result = await pull(year); setReports([oldReport,result.report]); return result; }} onNotify={notify} />;
  };
  await act(async () => root.render(<Harness />));
  expect(document.body.textContent).toContain('目前還沒有同步紀錄');
  const button = label => Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === label);
  await act(async () => button('執行年度雲端同步').click());
  expect(pull).not.toHaveBeenCalled();
  await act(async () => button('取消').click());
  expect(pull).not.toHaveBeenCalled();
  await act(async () => button('執行年度雲端同步').click());
  await act(async () => button('開始同步').click());
  expect(pull).toHaveBeenCalledWith('2026');
  expect(notify).toHaveBeenCalledOnce();
  expect(document.querySelector('h2').textContent).toBe('2026 年同步報告');
  expect(button('執行年度雲端同步')).toBeTruthy();
});
