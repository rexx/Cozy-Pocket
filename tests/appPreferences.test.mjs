import { expect, test, vi } from 'vitest';
import { db } from '../db';
import { initialPreferences, readPreferences, writePreferences } from '../services/appPreferences';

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
