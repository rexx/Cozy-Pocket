import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { CozyPocketDB, db } from '../db';
import { initializePreferences, initialPreferences, readPreferences, setCurrencyEnabled, writePreferences } from '../services/appPreferences';
import { restoreSettingsBackup } from '../services/settingsBackupService';

beforeEach(async () => { await db.open(); });
afterEach(async () => {
  vi.restoreAllMocks();
  await db.delete();
});

test('startup seeds defaults once and only repairs invalid fields', async () => {
  await initializePreferences();
  expect(await readPreferences()).toEqual(initialPreferences);
  const put = vi.spyOn(db.settings, 'bulkPut');
  await initializePreferences();
  expect(put).not.toHaveBeenCalled();
  await db.settings.put({ key: 'defaultCurrency', value: 'invalid' });
  await initializePreferences();
  expect(put).toHaveBeenCalledExactlyOnceWith([{ key: 'defaultCurrency', value: 'TWD' }]);
});

test('a second tab saving after the startup read wins even when repairs are needed', async () => {
  await writePreferences({ ...initialPreferences, paymentMethodDisplayMode: 'legacy' });
  const other = new CozyPocketDB();
  await other.open();
  const edits = [
    { key: 'defaultCurrency', value: 'USD' },
    { key: 'enabledCurrencies', value: ['TWD', 'USD'] },
    { key: 'paymentMethodDisplayMode', value: 'icon' },
  ];
  const bulkGet = db.settings.bulkGet.bind(db.settings);
  let save;
  vi.spyOn(db.settings, 'bulkGet').mockImplementationOnce(async keys => {
    const rows = await bulkGet(keys);
    expect(Dexie.currentTransaction?.mode).toBe('readwrite');
    // Queue a separate connection's write between the read and repair.
    // Awaiting it here would deadlock behind the startup transaction.
    save = Dexie.ignoreTransaction(() => other.settings.bulkPut(edits));
    return rows;
  });
  try {
    await initializePreferences();
    await save;
    expect(await db.settings.bulkGet(edits.map(row => row.key))).toEqual(edits);
  } finally {
    other.close();
  }
});

test('read failure does not replace saved preferences with defaults', async () => {
  await writePreferences({ defaultCurrency: 'USD' });
  vi.spyOn(db.settings, 'bulkGet').mockRejectedValueOnce(new Error('read failed'));
  await expect(initializePreferences()).rejects.toThrow('read failed');
  expect((await db.settings.get('defaultCurrency')).value).toBe('USD');
});

test('re-enabling JPY after a USD-only partial restore preserves the effective default', async () => {
  await writePreferences({ ...initialPreferences, defaultCurrency: 'JPY' });
  await restoreSettingsBackup({ schemaVersion: 1, settings: [{ key: 'enabledCurrencies', value: ['USD'] }] });
  expect((await readPreferences()).defaultCurrency).toBe('USD');

  const result = await setCurrencyEnabled('JPY', true);
  expect(result).toEqual({ blocked: false, enabledCurrencies: ['JPY', 'USD'], defaultCurrency: 'USD' });
  expect((await readPreferences()).defaultCurrency).toBe('USD');
});
