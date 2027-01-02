import { expect, it } from 'vitest';
import { getSettingsSection, getSettingsView } from '../settingsRoutes';

it.each(['preferences', 'ai', 'sync', 'sync-connection', 'tags', 'merchant', 'import-export', 'danger'])(
  'preserves the history key for %s',
  (section) => {
    const view = `settings-${section}`;
    expect(getSettingsView(section)).toBe(view);
    expect(getSettingsSection(view)).toBe(section);
  },
);

it.each(['home', 'search', 'stats', 'settings', 'sync', 'pull-reports'])(
  'keeps %s outside settings subpages',
  (view) => expect(getSettingsSection(view)).toBeNull(),
);

it('resolves merchant detail history without changing the merchant entry point', () => {
  const section = getSettingsSection('settings-merchant-detail');
  expect(section).toBe('merchant');
  expect(getSettingsView(section)).toBe('settings-merchant');
});
