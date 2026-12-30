// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../App';
import { db } from '../db';
import { EXAMPLE_TRANSACTIONS } from '../constants';
import { commitCsvImport } from '../services/csvImportService';

vi.mock('../db', () => ({
  db: {
    transaction: vi.fn((_mode, _table, run) => run()),
    settings: { get: async () => undefined, bulkGet: async keys => keys.map(() => undefined), bulkPut: async () => {} },
    transactions: { count: async () => 1, toArray: async () => rows, bulkPut: async updated => { rows = updated; } },
    pullReports: { orderBy: () => ({ reverse: () => ({ toArray: async () => [] }) }) },
  },
}));
vi.mock('../services/cloudSyncService', () => ({ syncPendingTransactions: async () => [] }));
vi.mock('../services/dialogService', () => ({ confirmAction: async () => true }));
vi.mock('../services/csvImportService', () => ({
  previewImport: async () => ({
    totalRows: 2, validRows: 2, invalidRows: 0,
    duplicateInFileCount: 0, duplicateWithExistingCount: 0,
    transactions: [{ id: 'a' }, { id: 'b' }],
  }),
  commitCsvImport: vi.fn(),
}));

let root, rows;
const toast = () => document.querySelector('.fixed.pointer-events-none.w-max');
const advance = ms => act(() => { vi.advanceTimersByTime(ms); });
const reconnect = () => act(() => { window.dispatchEvent(new Event('online')); });

beforeEach(async () => {
  vi.useFakeTimers();
  rows = [{ ...EXAMPLE_TRANSACTIONS[0], id: 'test', tags: 'old' }];
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  HTMLElement.prototype.scrollTo = vi.fn();
  history.replaceState({ view: 'settings-import-export' }, '');
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(<App />));
  await act(async () => vi.dynamicImportSettled()); // Wait for the lazy settings page before using its controls.
  act(() => { vi.runOnlyPendingTimers(); }); // Let the empty startup sync finish its own hide timer.
});

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
  delete HTMLElement.prototype.scrollTo;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('restarts the short toast on identical events during both hold and exit', () => {
  reconnect();
  advance(1000);
  reconnect();
  advance(1799);
  expect(toast().textContent).toBe('已恢復連線，可再次同步');
  expect(toast().classList.contains('opacity-0')).toBe(false);
  advance(1);
  expect(toast().classList.contains('opacity-0')).toBe(true);
  advance(100);
  reconnect();
  advance(101);
  expect(toast().classList.contains('opacity-0')).toBe(false);
  advance(1699);
  expect(toast().classList.contains('translate-y-3')).toBe(true);
  advance(199);
  expect(toast()).not.toBeNull();
  advance(1);
  expect(toast()).toBeNull();
});

it.each([0, 1850])('cancels the active toast timer on unmount at %i ms', elapsed => {
  reconnect();
  advance(elapsed);
  expect(vi.getTimerCount()).toBe(1);
  act(() => root.unmount());
  root = null;
  expect(vi.getTimerCount()).toBe(0);
});

const button = label => [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label);

async function appendCsv(outcome) {
  commitCsvImport.mockResolvedValueOnce({ total: 2, failed: 0, skippedOffline: false, ...outcome });
  const input = document.querySelector('input[accept=".csv"]');
  Object.defineProperty(input, 'files', { value: [{ name: 'test.csv', text: async () => 'a,b' }] });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  await act(async () => button('附加匯入').click());
}

it('shows one longer CSV success toast with reduced-motion and wrapping styles', async () => {
  await appendCsv({});
  expect(document.body.textContent.match(/匯入成功/g)).toHaveLength(1);
  expect(toast().textContent).toContain('匯入成功');
  expect(toast().classList.contains('motion-reduce:transition-none')).toBe(true);
  expect(toast().querySelector('.line-clamp-2')).not.toBeNull();
  advance(toast().textContent.length * 150 - 1);
  expect(toast().classList.contains('opacity-0')).toBe(false);
  advance(1);
  expect(toast().classList.contains('opacity-0')).toBe(true);
  advance(200);
  expect(document.body.textContent).not.toContain('匯入成功');
});

it.each([
  [{ failed: 1 }, '同步失敗 1/2 筆', true],
  [{ skippedOffline: true }, '目前離線，待恢復連線後再同步', false],
])('keeps CSV feedback inline for %o', async (result, detail, actionable) => {
  await appendCsv(result);
  expect(toast()).toBeNull();
  expect(document.body.textContent).toContain(detail);
  expect(document.body.textContent.match(/匯入成功/g)).toHaveLength(1);
  expect(Boolean(button('查看同步狀態'))).toBe(actionable);
});

it('caps a long tag rename toast at 4500 ms without duplicating it inline', async () => {
  const tag = 'synthetic-long-tag-name';
  await act(async () => window.dispatchEvent(new PopStateEvent('popstate', {
    state: { view: 'settings-tags' },
  })));
  await act(async () => button('#old · 1 筆').click());
  await act(async () => document.querySelector('button[aria-label="編輯 Tag"]').click());
  const input = document.querySelector('input[aria-label="新的 Tag"]');
  // Use the native setter so React observes the change on the input event.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, tag);
  await act(async () => input.dispatchEvent(new Event('input', { bubbles: true })));
  await act(async () => button('預覽影響筆數').click());
  await act(async () => button('確認更名').click());
  expect(db.transaction).toHaveBeenCalledWith('rw', db.transactions, expect.any(Function));
  expect(rows[0].tags).toBe(tag);
  expect(toast().textContent).toContain('#old 更名為 #' + tag);
  expect(document.body.textContent.match(/更名為/g)).toHaveLength(1);
  advance(4499);
  expect(toast().classList.contains('opacity-0')).toBe(false);
  advance(1);
  expect(toast().classList.contains('opacity-0')).toBe(true);
});
