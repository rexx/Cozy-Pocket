// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../App';
import { db } from '../db';
import * as sync from '../services/cloudSyncService';

const rows = ['pending', 'pending', 'syncing', 'error', 'synced'].map((syncStatus, i) => ({
  id: String(i), name: 'Fixture-' + i, syncStatus,
  type: '\u652f\u51fa', amount: 10, currency: 'TWD', categoryId: 'food', paymentMethod: 'cash',
  timestamp: 1700000040, updatedAt: 1700000040000, version: 1,
}));

const button = label => [...document.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label));
const visible = () => rows.filter(row => document.body.textContent.includes(row.name)).map(row => row.id);
let root, sweep, upload;

beforeEach(async () => {
  vi.stubGlobal('scrollTo', vi.fn());
  upload = vi.fn(async (_, { body }) => {
    const { items, action } = JSON.parse(body.get('payload'));
    if (action === 'capabilities') return Response.json({ status: 'success', protocolVersion: 2, softDelete: true });
    return Response.json({ status: 'success', protocolVersion: 2, results: items.map(({ id }) => ({ id, status: 'success' })) });
  });
  vi.stubGlobal('fetch', upload);
  await db.open();
  await db.transactions.bulkPut(rows);
  await db.settings.bulkPut([
    { key: 'syncApiUrl', value: 'https://synthetic.invalid' },
    { key: 'syncToken', value: 'test' },
  ]);
  // Bypass only the startup sweep so the manual retry sees all four statuses.
  sweep = vi.spyOn(sync, 'syncPendingTransactions').mockResolvedValueOnce([]);
  history.replaceState({ view: 'sync', syncReturnView: 'settings' }, '');
  root = createRoot(document.body.appendChild(document.createElement('div')));
  root.render(<App />);
  // The startup sweep can run while the lazy sync page is still loading.
  await vi.waitFor(() => {
    expect(sweep).toHaveBeenCalledOnce();
    expect(button('失敗')).toBeDefined();
  }, { timeout: 3000 });
  sweep.mockClear();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(async () => {
  act(() => root?.unmount());
  document.body.replaceChildren();
  history.replaceState(null, '');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await db.delete();
});

it('filters the visible rows while keeping counts for all transactions', () => {
  for (const [label, ids] of [
    ['失敗', ['3']], ['待同步', ['0', '1']], ['同步中', ['2']], ['已同步', ['4']],
    ['全部', ['0', '1', '2', '3', '4']], ['未完成', ['0', '1', '2', '3']],
  ]) {
    act(() => button(label).click());
    expect(button(label).getAttribute('aria-pressed')).toBe('true');
    expect(visible()).toEqual(ids);
    for (const [status, count] of [['待同步', 2], ['同步中', 1], ['失敗', 1], ['已同步', 1]]) {
      expect(button(status).textContent).toBe(status + count);
    }
  }
});

it('coalesces rapid retries from the failed filter into one upload of every unfinished row', async () => {
  act(() => button('失敗').click());
  expect(visible()).toEqual(['3']);
  const retry = button('重新同步所有未完成項目');
  const header = document.querySelector('[aria-label="立即同步"]');
  // Dispatch in one turn, before React can disable either button.
  await act(async () => {
    retry.click();
    retry.click();
    header.click();
    await Promise.all(sweep.mock.results.map(result => result.value));
  });
  expect(sweep).toHaveBeenCalledOnce();
  expect(upload).toHaveBeenCalledTimes(2);
  expect(JSON.parse(upload.mock.calls[0][1].body.get('payload')).action).toBe('capabilities');
  const payload = JSON.parse(upload.mock.calls[1][1].body.get('payload'));
  expect(payload.items.map(item => item.id).sort()).toEqual(['0', '1', '2', '3']);
  expect((await db.transactions.toArray()).every(row => row.syncStatus === 'synced')).toBe(true);
});
