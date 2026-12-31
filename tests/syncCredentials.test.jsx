// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { db } from '../db';
import SettingsPage from '../components/SettingsPage';
import { syncPendingTransactions } from '../services/cloudSyncService';
import { readCredentials } from '../services/syncCredentialsService';

let root;
afterEach(async () => {
  act(() => root?.unmount());
  document.body.replaceChildren();
  delete HTMLElement.prototype.scrollTo;
  vi.unstubAllGlobals();
  await db.delete();
});

const change = (input, value) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

test('editing only the endpoint disables sync until a fresh token is entered', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => ({ text: async () => JSON.stringify({
    status: 'success', results: [{ id: 'demo', status: 'success' }],
  }) })));
  HTMLElement.prototype.scrollTo = vi.fn();
  await db.open();
  await db.settings.bulkPut([{ key: 'syncApiUrl', value: 'https://old.invalid' }, { key: 'syncToken', value: 'old' }]);
  await db.transactions.put({ id: 'demo', type: '支出', amount: 999, name: 'Fixture', categoryId: 'food',
    currency: 'TWD', paymentMethod: 'cash', timestamp: 1700000040, version: 12, updatedAt: 1700000040000, syncStatus: 'pending' });
  root = createRoot(document.body.appendChild(document.createElement('div')));
  const notify = vi.fn();
  const trigger = async () => {
    const results = await syncPendingTransactions();
    return { total: results.length, failed: 0, skippedOffline: false };
  };
  await act(async () => root.render(<SettingsPage section="sync" tagSummaries={[]} merchantSummaries={[]}
    pullYearOptions={[]} onDataChange={() => {}} onNotify={notify} onTriggerSync={trigger} />));
  const token = document.querySelector('input[type=password]');
  const save = async () => {
    notify.mockClear();
    await act(async () => {
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('儲存同步設定')).click();
      await vi.waitFor(() => expect(notify).toHaveBeenCalled());
    });
  };
  await act(async () => { await db.settings.toArray(); });
  expect(token.value).toBe('old');
  change(document.querySelector('input[type=text]'), 'https://new.invalid');
  expect(token.value).toBe('');
  expect(document.body.textContent).toContain('重新輸入 Token');
  await save();
  expect(fetch).not.toHaveBeenCalled();
  expect(await readCredentials()).toMatchObject({ apiUrl: 'https://new.invalid', token: '' });
  change(token, 'new');
  await save();
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toBe('https://new.invalid');
  expect(JSON.parse(fetch.mock.calls[0][1].body.get('payload')).token).toBe('new');
  change(token, 'rotated');
  await save();
  expect((await readCredentials()).token).toBe('rotated');
});
