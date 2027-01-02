// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, test, vi } from 'vitest';
import { db } from '../db';
import { initialPreferences } from '../services/appPreferences';
import { restoreSettingsBackup } from '../services/settingsBackupService';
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
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => JSON.stringify({ protocolVersion: 2, softDelete: true,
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
  await act(async () => root.render(<SettingsPage preferences={initialPreferences} section="sync" tagSummaries={[]} merchantSummaries={[]}
    pullYearOptions={[]} onDataChange={() => {}} onNotify={notify} onTriggerSync={trigger} />));
  const token = document.querySelector('input[type=password]');
  const save = async () => {
    notify.mockClear();
    await act(async () => {
      [...document.querySelectorAll('button')].find(b => b.textContent.includes('儲存同步設定')).click();
      await vi.waitFor(() => expect(notify).toHaveBeenCalled());
    });
  };
  await act(async () => { await db.transaction('rw', db.settings, () => db.settings.count()); });
  expect(token.value).toBe('old');
  change(document.querySelector('input[type=text]'), 'https://new.invalid');
  expect(token.value).toBe('');
  expect(document.body.textContent).toContain('重新輸入 Token');
  await save();
  expect(fetch).not.toHaveBeenCalled();
  expect(await readCredentials()).toMatchObject({ apiUrl: 'https://new.invalid', token: '' });
  change(token, 'new');
  await save();
  expect(fetch.mock.calls.map(([, request]) => JSON.parse(request.body.get('payload')).action))
    .toEqual(['capabilities', 'capabilities', 'createV2']);
  expect(fetch.mock.calls[0][0]).toBe('https://new.invalid');
  expect(JSON.parse(fetch.mock.calls[0][1].body.get('payload')).token).toBe('new');
  change(token, 'rotated');
  await save();
  expect((await readCredentials()).token).toBe('rotated');
});

test('a draft survives section changes but cannot overwrite an A-B-A backup restore', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  HTMLElement.prototype.scrollTo = vi.fn();
  await db.open();
  const backup = apiUrl => ({ schemaVersion: 1, settings: [
    { key: 'syncApiUrl', value: apiUrl }, { key: 'syncToken', value: 'fixture' },
  ] });
  await restoreSettingsBackup(backup('mock://cloud-sync'));
  const opened = await readCredentials();
  const trigger = vi.fn();
  const notify = vi.fn();
  const show = async section => {
    await act(async () => root.render(<SettingsPage preferences={initialPreferences} section={section}
      tagSummaries={[]} merchantSummaries={[]} pullYearOptions={[]} onDataChange={() => {}}
      onNotify={notify} onTriggerSync={trigger} />));
    await act(async () => { await db.transaction('rw', db.settings, () => db.settings.count()); });
  };
  root = createRoot(document.body.appendChild(document.createElement('div')));
  const token = () => document.querySelector('input[type=password]');
  await show('sync');
  expect(token().value).toBe('fixture');
  change(token(), 'draft');
  await show('preferences');
  await restoreSettingsBackup(backup('https://other.invalid'));
  await restoreSettingsBackup(backup('mock://cloud-sync'));
  const current = await readCredentials();
  expect(current.generation).not.toBe(opened.generation);
  await show('sync');
  expect(token().value).toBe('draft');
  await act(async () => {
    [...document.querySelectorAll('button')].find(b => b.textContent.includes('儲存同步設定')).click();
    await db.transaction('rw', db.settings, () => db.settings.count());
  });
  await vi.waitFor(async () => {
    await act(async () => { await db.transaction('rw', db.settings, () => db.settings.count()); });
    expect(document.body.textContent).toContain('同步設定已變更');
  });
  expect(trigger).not.toHaveBeenCalled();
  expect(await readCredentials()).toEqual(current);
  expect(token().value).toBe('draft');
  act(() => root.unmount());
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await show('sync');
  expect(token().value).toBe('fixture');
});

test('saving credentials against old GAS shows upgrade instructions without triggering writes', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 'error', message: 'Invalid action' })));
  HTMLElement.prototype.scrollTo = vi.fn();
  const trigger = vi.fn();
  await db.open();
  await db.settings.bulkPut([{ key: 'syncApiUrl', value: 'https://old.invalid' }, { key: 'syncToken', value: 'old' }]);
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(<SettingsPage preferences={initialPreferences} section="sync"
    tagSummaries={[]} merchantSummaries={[]} pullYearOptions={[]} onDataChange={() => {}}
    onNotify={vi.fn()} onTriggerSync={trigger} />));
  await act(async () => { await db.transaction('rw', db.settings, () => db.settings.count()); });
  change(document.querySelector('input[type=password]'), 'replacement');
  await act(async () => {
    [...document.querySelectorAll('button')].find(b => b.textContent.includes('儲存同步設定')).click();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await db.transaction('rw', db.settings, () => db.settings.count());
  });
  expect(document.body.textContent).toContain('請更新 GAS');
  expect(document.body.textContent).toContain('設定已儲存');
  expect(trigger).not.toHaveBeenCalled();
  expect((await readCredentials()).token).toBe('replacement');
});
