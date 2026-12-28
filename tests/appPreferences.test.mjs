import { expect, test, vi } from 'vitest';
import { db } from '../db';
import { initialPreferences, readPreferences, selectDefaultCurrency, setCurrencyEnabled, writePreferences } from '../services/appPreferences';

vi.mock('../db', () => ({
  db: {
    settings: { bulkGet: vi.fn(), bulkPut: vi.fn() },
    transaction: vi.fn((_mode, _table, run) => run()),
  },
}));

test('normalizes legacy preferences and falls back to the first enabled currency', async () => {
  db.settings.bulkGet.mockResolvedValueOnce([
    { value: ['USD', 'invalid', 'USD'] }, { value: 'TWD' },
    { value: 'invalid' }, { value: 'false' }, { value: 'true' },
  ]);
  expect(await readPreferences()).toEqual({
    ...initialPreferences, enabledCurrencies: ['USD'], defaultCurrency: 'USD',
  });
});

test('writes only the currency pair in one transaction and surfaces failures', async () => {
  db.settings.bulkPut.mockRejectedValueOnce(new Error('write failed'));
  await expect(writePreferences({ enabledCurrencies: ['JPY'], defaultCurrency: 'JPY' }))
    .rejects.toThrow('write failed');
  expect(db.transaction).toHaveBeenCalledWith('rw', db.settings, expect.any(Function));
  expect(db.settings.bulkPut).toHaveBeenCalledWith([
    { key: 'enabledCurrencies', value: ['JPY'] },
    { key: 'defaultCurrency', value: 'JPY' },
  ]);
});

test('tab A removing JPY preserves the USD default and list saved by tab B', async () => {
  const tabA = await readPreferencesFrom(['TWD', 'JPY', 'USD', 'EUR'], 'TWD');
  db.settings.bulkGet.mockResolvedValueOnce([{ value: ['TWD', 'JPY', 'USD'] }, { value: 'USD' }]);
  const result = await setCurrencyEnabled('JPY', !tabA.enabledCurrencies.includes('JPY'));
  expect(result).toEqual({ blocked: false, enabledCurrencies: ['TWD', 'USD'], defaultCurrency: 'USD' });
  expect(db.settings.bulkPut).toHaveBeenLastCalledWith([{ key: 'enabledCurrencies', value: ['TWD', 'USD'] }]);
});

function readPreferencesFrom(list, currency) {
  db.settings.bulkGet.mockResolvedValueOnce([{ value: list }, { value: currency }]);
  return readPreferences();
}

test('removing the default updates both keys and the last currency cannot be removed', async () => {
  db.settings.bulkGet.mockResolvedValueOnce([{ value: ['TWD', 'USD'] }, { value: 'USD' }]);
  await setCurrencyEnabled('USD', false);
  expect(db.settings.bulkPut).toHaveBeenLastCalledWith([
    { key: 'enabledCurrencies', value: ['TWD'] },
    { key: 'defaultCurrency', value: 'TWD' },
  ]);
  db.settings.bulkPut.mockClear();
  db.settings.bulkGet.mockResolvedValueOnce([{ value: ['TWD'] }, { value: 'TWD' }]);
  expect((await setCurrencyEnabled('TWD', false)).blocked).toBe(true);
  expect(db.settings.bulkPut).not.toHaveBeenCalled();
});

test('a stale JPY option refreshes the list and preserves USD without writing', async () => {
  db.settings.bulkPut.mockClear();
  db.transaction.mockClear();
  db.settings.bulkGet.mockResolvedValueOnce([{ value: ['TWD', 'USD'] }, { value: 'USD' }]);
  expect(await selectDefaultCurrency('JPY')).toEqual({
    blocked: true, enabledCurrencies: ['TWD', 'USD'], defaultCurrency: 'USD',
  });
  expect(db.transaction).toHaveBeenCalledWith('rw', db.settings, expect.any(Function));
  expect(db.settings.bulkPut).not.toHaveBeenCalled();
});
